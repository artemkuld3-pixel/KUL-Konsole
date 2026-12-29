package ch.kul3d.screenmix;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Point;
import android.hardware.display.*;
import android.media.*;
import android.media.projection.*;
import android.os.*;
import android.util.Log;
import android.view.*;
import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;

/** Знімає екран телефона й шле його на проектор. Живе у фоні, поки йде показ. */
public class ShareService extends Service {
    static volatile boolean running;
    static volatile String status = "";
    private static final String STOP = "stop";
    private volatile boolean on;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private MediaProjection projection;
    private VirtualDisplay display;
    private volatile Socket socket;
    private volatile int width, height;
    private volatile boolean resized;
    private Thread thread;
    private Duo duo;
    private Handler sender;
    private volatile DataOutputStream control; // є, лише коли проектор уміє нагадування

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (i == null || STOP.equals(i.getAction())) { stopSelf(); return START_NOT_STICKY; }
        if (on) return START_NOT_STICKY;
        Notification n = notification();
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        else startForeground(1, n);
        @SuppressWarnings("deprecation") Intent data = i.getParcelableExtra("data");
        projection = ((MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE)).getMediaProjection(i.getIntExtra("result", 0), data);
        if (projection == null) { status = "Android не дозволив показ екрана."; stopSelf(); return START_NOT_STICKY; }
        projection.registerCallback(new MediaProjection.Callback() {
            @Override public void onStop() { stopSelf(); }
            @Override public void onCapturedContentResize(int w, int h) { resize(w, h); }
        }, ui);
        on = running = true;
        status = "Шукаю проектор…";
        measure();
        String code = i.getStringExtra("code"), name = i.getStringExtra("name"), host = i.getStringExtra("host");
        thread = new Thread(() -> work(code, name, host), "share");
        thread.start();
        duo = new Duo(this, e -> {
            DataOutputStream o = control;
            if (o != null) sender.post(() -> { try { synchronized (o) { o.writeInt(-1); o.writeByte(e); o.flush(); } } catch (IOException ignored) {} });
        });
        HandlerThread t = new HandlerThread("control");
        t.start();
        sender = new Handler(t.getLooper());
        duo.start();
        return START_NOT_STICKY;
    }
    @Override public void onDestroy() {
        on = false;
        running = false;
        if (status.startsWith("Показую") || status.startsWith("Зв") || status.startsWith("Шукаю")) status = "Показ зупинено";
        if (duo != null) duo.stop();
        if (sender != null) sender.getLooper().quitSafely();
        close(socket);
        if (thread != null) thread.interrupt();
        super.onDestroy();
    }
    @Override public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); measure(); }

    private void measure() {
        Point p = new Point();
        ((DisplayManager) getSystemService(DISPLAY_SERVICE)).getDisplay(Display.DEFAULT_DISPLAY).getRealSize(p);
        resize(p.x, p.y);
    }
    private void resize(int w, int h) {
        if (w <= 0 || h <= 0) return;
        double k = Math.min(1, 1280.0 / Math.max(w, h));
        int nw = Math.max(16, (int) Math.round(w * k / 16) * 16), nh = Math.max(16, (int) Math.round(h * k / 16) * 16);
        if (nw != width || nh != height) { width = nw; height = nh; resized = true; }
    }

    private void work(String code, String name, String host) {
        int fails = 0;
        try {
            while (on) {
                try {
                    String h = host != null ? host : Net.find(code, Net.FIND_PORT);
                    if (!on) return;
                    if (h == null) {
                        if (++fails >= 3) { status = "Не знайшов проектор із кодом " + code + ". Перевір код і чи обидва пристрої в одному Wi‑Fi."; return; }
                        continue;
                    }
                    try (Socket s = new Socket()) {
                        socket = s;
                        s.connect(new InetSocketAddress(h, Net.STREAM_PORT), 4000);
                        s.setTcpNoDelay(true);
                        s.setSendBufferSize(256 * 1024); // малий буфер, щоб картинка не відставала
                        s.setSoTimeout(6000);
                        DataOutputStream out = new DataOutputStream(new BufferedOutputStream(s.getOutputStream(), 1 << 16));
                        out.writeInt(Net.MAGIC); out.writeUTF(code); out.writeUTF(name); out.flush();
                        int r = s.getInputStream().read();
                        if (r == Net.WRONG_CODE) { status = "Неправильний код."; return; }
                        if (r == Net.FULL) { status = "На проекторі вже немає вільних місць."; return; }
                        if (r != Net.OK) throw new IOException("no answer");
                        status = "Показую екран на проекторі";
                        fails = 0;
                        s.setSoTimeout(0);
                        listen(s, out);
                        stream(out);
                    }
                } catch (IOException e) {
                    control = null;
                    ui.post(() -> { if (duo != null) duo.resend(); });
                    if (!on) return;
                    if (++fails > 15) { status = "Зв'язок із проектором утрачено."; return; }
                    status = "Зв'язок пропав, пробую ще раз…";
                    if (host != null && fails % 3 == 0) host = null; // адреса могла змінитися, шукаємо за кодом
                    Servers.pause(1500);
                }
            }
        } catch (RuntimeException e) {
            Log.e("ScreenMix", "share", e);
            status = "Не вдалося почати показ: " + e.getMessage();
        } finally {
            if (display != null) display.release();
            projection.stop();
            ui.post(this::stopSelf);
        }
    }

    /** Слухає, що каже проектор: чи вмикати червону рамку. */
    private void listen(Socket s, DataOutputStream out) {
        new Thread(() -> {
            try {
                InputStream in = s.getInputStream();
                for (int b; (b = in.read()) >= 0; ) {
                    int v = b;
                    ui.post(() -> {
                        if (!on || socket != s || duo == null) return;
                        if (v == Duo.HELLO) { control = out; duo.resend(); }
                        else if (v == Duo.HELLO2) duo.newProjector();
                        else if (v == Duo.ALERT || v == Duo.CALM) duo.fromProjector(v == Duo.ALERT);
                    });
                }
            } catch (IOException ignored) {}
        }, "listen").start();
    }

    private void stream(DataOutputStream out) throws IOException {
        long lastSent = 0;
        while (on) {
            resized = false;
            int w = width, h = height;
            MediaCodec enc = encoder(w, h);
            Surface in = null;
            try {
                in = enc.createInputSurface();
                enc.start();
                // один дозвіл дає лише один віртуальний екран, тому його не створюємо вдруге, а змінюємо
                if (display == null) display = projection.createVirtualDisplay("ScreenMix", w, h, getResources().getDisplayMetrics().densityDpi,
                        DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, in, null, null);
                else { display.resize(w, h, getResources().getDisplayMetrics().densityDpi); display.setSurface(in); }
                byte[] config = new byte[0];
                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                while (on && !resized) {
                    int i = enc.dequeueOutputBuffer(info, 200_000);
                    long now = SystemClock.elapsedRealtime();
                    if (i < 0) {
                        if (now - lastSent > 1500) { synchronized (out) { out.writeInt(0); out.flush(); } lastSent = now; }
                        continue;
                    }
                    ByteBuffer b = enc.getOutputBuffer(i);
                    b.position(info.offset).limit(info.offset + info.size);
                    boolean conf = (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0, key = (info.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0;
                    byte[] d = new byte[info.size];
                    b.get(d);
                    enc.releaseOutputBuffer(i, false);
                    if (conf) { config = d; continue; }
                    if (d.length == 0) continue;
                    byte[] head = key ? config : new byte[0]; // опис потоку перед кожним ключовим кадром
                    synchronized (out) {
                        out.writeInt(head.length + d.length);
                        out.write(head); out.write(d);
                        out.flush();
                    }
                    lastSent = now;
                }
            } finally {
                if (display != null) display.setSurface(null);
                try { enc.stop(); } catch (IllegalStateException ignored) {}
                enc.release();
                if (in != null) in.release();
            }
        }
    }
    private static MediaCodec encoder(int w, int h) throws IOException {
        MediaCodec c = MediaCodec.createEncoderByType("video/avc");
        MediaFormat f = MediaFormat.createVideoFormat("video/avc", w, h);
        f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
        f.setInteger(MediaFormat.KEY_BIT_RATE, 4_000_000);
        f.setInteger(MediaFormat.KEY_FRAME_RATE, 30);
        f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2);
        f.setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 200_000);
        f.setFloat("max-fps-to-encoder", 30);
        try { c.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE); } catch (RuntimeException e) { c.release(); throw e; }
        return c;
    }

    private Notification notification() {
        NotificationManager m = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            m.createNotificationChannel(new NotificationChannel("share", "Показ екрана", NotificationManager.IMPORTANCE_LOW));
            b = new Notification.Builder(this, "share");
        } else b = new Notification.Builder(this);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, ShareService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        return b.setSmallIcon(android.R.drawable.ic_menu_slideshow).setContentTitle("ScreenMix показує твій екран")
                .setContentIntent(open).setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "Зупинити", stop).build()).build();
    }
    private static void close(Closeable c) { try { if (c != null) c.close(); } catch (IOException ignored) {} }
}
