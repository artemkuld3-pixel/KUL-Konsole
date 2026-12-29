package ch.kul3d.screenmix;

import android.app.Activity;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.wifi.WifiManager;
import android.os.*;
import android.view.*;
import android.widget.*;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

/** Екран проектора: приймає всіх, розкладає картинки, дає вибрати режим. */
public class HostActivity extends Activity {
    private static final int MAX = 8, BG = 0xFF0B0E11, MUTED = 0xFFA9B5BF, ACCENT = 0xFFFFB52E;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Map<String, Tile> tiles = new LinkedHashMap<>();
    private final Map<Integer, VideoDecoder> air = new ConcurrentHashMap<>();
    private final Map<Integer, String> airNames = new ConcurrentHashMap<>();
    private final Semaphore places = new Semaphore(MAX);
    private FrameLayout root, stage;
    private LinearLayout intro, bar;
    private ImageView qrBig, qrSmall;
    private TextView hint, autoButton, qrButton;
    private final TextView[] modeButtons = new TextView[3];
    private int mode, counter;
    private boolean auto = true, corner;
    private String main, code, ip;
    private long lastSwitch;
    private Servers servers;
    private WifiManager.MulticastLock lock;
    private volatile boolean active;

    private final class Tile {
        final String id;
        final FrameLayout box;
        final TextureView view;
        final TextView label;
        final VideoDecoder decoder;
        float aspect = 16 / 9f;
        long seen;
        final IdleWatch idle = new IdleWatch();
        Servers.Reply reply;
        boolean alert, red, remote; // remote: телефон рахує дотики сам
        double score;
        Tile(String id, String name, VideoDecoder d) {
            this.id = id; decoder = d;
            box = new FrameLayout(HostActivity.this);
            view = new TextureView(HostActivity.this);
            label = text(name, 16, Color.WHITE);
            label.setSingleLine();
            label.setPadding(dp(10), dp(3), dp(10), dp(3));
            label.setBackground(round(0xBB000000, 7));
            box.addView(view, new FrameLayout.LayoutParams(-1, -1));
            FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.START);
            p.setMargins(dp(8), dp(8), dp(8), dp(8));
            box.addView(label, p);
            box.setFocusable(true);
            box.setClickable(true);
            box.setOnFocusChangeListener((v, f) -> frame());
            box.setOnClickListener(v -> { main = id; auto = false; setMode(Layout.FOCUS); });
            view.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
                Surface s;
                @Override public void onSurfaceTextureAvailable(SurfaceTexture t, int w, int h) { s = new Surface(t); decoder.setSurface(s); }
                @Override public void onSurfaceTextureSizeChanged(SurfaceTexture t, int w, int h) {}
                @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture t) {
                    // декодер зупиняємо у фоні, а поверхню звільняємо лише після нього
                    new Thread(() -> { decoder.finish(); if (s != null) s.release(); t.release(); }).start();
                    return false;
                }
                @Override public void onSurfaceTextureUpdated(SurfaceTexture t) {}
            });
        }
        void frame() {
            GradientDrawable g = round(0, 0);
            if (red) g.setStroke(dp(9), 0xFFFF1E1E); else if (box.isFocused()) g.setStroke(dp(4), ACCENT);
            box.setForeground(red || box.isFocused() ? g : null);
        }
        /** Двічі на секунду: чи не завмер Duolingo. */
        void check(long now) {
            if (!remote && idle.isOpen() && view.isAvailable()) {
                Bitmap b = view.getBitmap(IdleWatch.W, IdleWatch.H);
                if (b != null) {
                    int[] px = new int[IdleWatch.W * IdleWatch.H];
                    b.getPixels(px, 0, IdleWatch.W, 0, 0, IdleWatch.W, IdleWatch.H);
                    b.recycle();
                    idle.look(px, now);
                }
            }
            boolean a = remote ? alert : idle.alert(now);
            if (a != alert) { alert = a; if (reply != null) reply.send(a ? Duo.ALERT : Duo.CALM); }
            boolean r = a && !red;
            if (r != red) { red = r; frame(); }
        }
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        SharedPreferences p = getSharedPreferences("s", 0);
        code = p.getString("code", null);
        if (code == null) { code = String.valueOf(1000 + new Random().nextInt(9000)); p.edit().putString("code", code).apply(); }
        mode = p.getInt("mode", Layout.GRID);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        build();
        setContentView(root);
        refresh();
    }
    @Override protected void onStart() {
        super.onStart();
        Updater.shown(this);
        active = true;
        WifiManager w = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
        if (w != null) { lock = w.createMulticastLock("screenmix"); lock.setReferenceCounted(false); try { lock.acquire(); } catch (RuntimeException ignored) {} }
        ui.post(network);
        ui.post(activity);
        poke();
    }
    @Override protected void onStop() {
        active = false;
        ui.removeCallbacksAndMessages(null);
        disconnect();
        for (String id : new ArrayList<>(tiles.keySet())) remove(id);
        if (lock != null && lock.isHeld()) lock.release();
        ip = null;
        Updater.hidden(this);
        super.onStop();
    }

    // ---------- мережа ----------
    private final Runnable network = new Runnable() {
        @Override public void run() {
            String now = Net.localIp();
            if (!Objects.equals(now, ip) || now != null && servers == null) { disconnect(); ip = now; if (ip != null) connect(); refresh(); }
            ui.postDelayed(this, 3000);
        }
    };
    private void connect() {
        try {
            servers = new Servers(code, new File(getApplicationInfo().sourceDir), page(), Net.WEB_PORT, Net.STREAM_PORT, Net.FIND_PORT, this::openStream);
        } catch (IOException e) { hint.setText("Не вдалося запустити приймання: " + e.getMessage()); return; }
        AirPlay.begin(this, code, new AirPlay.Listener() {
            @Override public void client(int slot, String name) { airNames.put(slot, name.isEmpty() ? "iPhone" : name); }
            @Override public void video(int slot, byte[] f) {
                VideoDecoder d = air.get(slot);
                if (d == null) {
                    if (H264.scan(f).sps == null) return; // перший кадр завжди з описом потоку
                    String n = airNames.get(slot);
                    d = openTile("air" + slot, n == null ? "iPhone" : n);
                    if (d == null) return;
                    air.put(slot, d);
                }
                d.frame(f);
            }
            @Override public void stop(int slot) { VideoDecoder d = air.remove(slot); if (d != null) closeTile("air" + slot, d); }
        });
        String url = "http://" + ip + ":" + Net.WEB_PORT + "/?c=" + code;
        qrBig.setImageBitmap(qr(url));
        qrSmall.setImageBitmap(qr(url));
    }
    private void disconnect() {
        if (servers != null) { servers.close(); servers = null; }
        AirPlay.end();
        for (Integer s : new ArrayList<>(air.keySet())) { VideoDecoder d = air.remove(s); if (d != null) closeTile("air" + s, d); }
    }
    private Servers.Feed openStream(String name, Servers.Reply reply) {
        String id = "s" + System.nanoTime();
        VideoDecoder d = openTile(id, name.trim().isEmpty() ? "Android" : name.trim());
        if (d == null) return null;
        return new Servers.Feed() {
            @Override public void frame(byte[] f) { d.frame(f); }
            @Override public void event(int e) {
                ui.post(() -> {
                    Tile t = tiles.get(id);
                    if (t == null) return;
                    long now = SystemClock.elapsedRealtime();
                    t.reply = reply;
                    if (e == Duo.FRAME_ON || e == Duo.FRAME_OFF) { t.remote = true; t.alert = e == Duo.FRAME_ON; t.check(now); return; }
                    if (e == Duo.TOUCH) t.idle.touch(now); else t.idle.open(e == Duo.OPEN, now);
                    if (t.alert) t.check(now);
                });
            }
            @Override public void close() { closeTile(id, d); }
        };
    }
    /** Викликається з мережевих потоків. */
    private VideoDecoder openTile(String id, String name) {
        if (!active || !places.tryAcquire()) return null;
        Tile[] box = new Tile[1];
        VideoDecoder d = new VideoDecoder((w, h) -> ui.post(() -> {
            if (box[0] != null && w > 0 && h > 0) { box[0].aspect = (float) w / h; layout(); }
        }));
        d.start();
        ui.post(() -> {
            if (!active || !d.isAlive()) { d.finish(); return; }
            Tile old = tiles.get(id);
            if (old != null) remove(id);
            box[0] = new Tile(id, name, d);
            tiles.put(id, box[0]);
            stage.addView(box[0].box, new FrameLayout.LayoutParams(1, 1));
            if (main == null) main = id;
            refresh();
            poke();
        });
        return d;
    }
    private void closeTile(String id, VideoDecoder d) {
        places.release();
        d.interrupt();
        new Thread(d::finish).start();
        ui.post(() -> { Tile t = tiles.get(id); if (t != null && t.decoder == d) remove(id); });
    }
    private void remove(String id) {
        Tile t = tiles.remove(id);
        if (t == null) return;
        stage.removeView(t.box); // далі onSurfaceTextureDestroyed
        if (id.equals(main)) main = tiles.isEmpty() ? null : tiles.keySet().iterator().next();
        refresh();
    }

    // ---------- хто активний: на екрані, де щось рухається, йде помітно більше даних ----------
    private final Runnable activity = new Runnable() {
        @Override public void run() {
            Tile top = null;
            for (Tile t : tiles.values()) {
                t.check(SystemClock.elapsedRealtime());
                long b = t.decoder.bytes;
                t.score = t.score * .7 + (b - t.seen) * .3;
                t.seen = b;
                if (top == null || t.score > top.score) top = t;
            }
            Tile cur = tiles.get(main);
            long now = SystemClock.elapsedRealtime();
            if (mode == Layout.FOCUS && auto && top != null && cur != null && top != cur && top.score > 15_000
                    && top.score > cur.score * 1.8 && now - lastSwitch > 4000) { main = top.id; lastSwitch = now; layout(); }
            ui.postDelayed(this, 500);
        }
    };

    // ---------- вигляд ----------
    private void refresh() {
        boolean empty = tiles.isEmpty();
        intro.setVisibility(empty ? View.VISIBLE : View.GONE);
        qrSmall.setVisibility(corner && !empty && ip != null ? View.VISIBLE : View.GONE);
        qrBig.setVisibility(ip != null ? View.VISIBLE : View.INVISIBLE);
        hint.setText(ip == null ? "Немає мережі. Підключи проектор до Wi‑Fi."
                : "iPhone: Центр керування → «Повтор екрана» → ScreenMix 1. Кожен наступний iPhone обирає наступний вільний номер.\n\n"
                + "Samsung та інші Android: скануй QR-код, а в програмі введи код нижче.");
        for (int i = 0; i < 3; i++) mark(modeButtons[i], i == mode);
        autoButton.setVisibility(mode == Layout.FOCUS ? View.VISIBLE : View.GONE);
        mark(autoButton, auto);
        mark(qrButton, corner);
        layout();
    }
    private void setMode(int m) { mode = m; getSharedPreferences("s", 0).edit().putInt("mode", m).apply(); refresh(); }
    private void layout() {
        int W = root.getWidth(), H = root.getHeight();
        if (W == 0 || tiles.isEmpty()) return;
        List<Tile> l = new ArrayList<>(tiles.values());
        float[] a = new float[l.size()];
        int big = 0;
        for (int i = 0; i < a.length; i++) { a[i] = l.get(i).aspect; if (l.get(i).id.equals(main)) big = i; }
        List<float[]> r = Layout.arrange(mode, a, big, W, H, dp(8));
        for (int i = 0; i < a.length; i++) {
            Tile t = l.get(i);
            float[] q = r.get(i);
            FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(Math.round(q[2]), Math.round(q[3]));
            p.leftMargin = Math.round(q[0]); p.topMargin = Math.round(q[1]);
            p.gravity = Gravity.TOP | Gravity.LEFT;
            t.box.setLayoutParams(p);
            t.view.setAlpha(mode == Layout.MIX ? 1f / (i + 1) : 1f); // так усі шари мають однакову вагу
            t.label.setVisibility(mode == Layout.MIX ? View.GONE : View.VISIBLE);
        }
    }
    private final Runnable hide = () -> { if (!tiles.isEmpty()) { bar.setVisibility(View.GONE); fullscreen(); } };
    /** Показує кнопки на кілька секунд. */
    private void poke() {
        if (bar.getVisibility() != View.VISIBLE) { bar.setVisibility(View.VISIBLE); modeButtons[mode].requestFocus(); }
        ui.removeCallbacks(hide);
        ui.postDelayed(hide, 6000);
    }
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        boolean hidden = bar.getVisibility() != View.VISIBLE;
        if (e.getKeyCode() != KeyEvent.KEYCODE_BACK && e.getKeyCode() != KeyEvent.KEYCODE_VOLUME_UP && e.getKeyCode() != KeyEvent.KEYCODE_VOLUME_DOWN) {
            if (e.getAction() == KeyEvent.ACTION_DOWN) poke();
            if (hidden) return true; // перше натискання лише показує кнопки
        }
        return super.dispatchKeyEvent(e);
    }
    @Override public boolean dispatchTouchEvent(MotionEvent e) { if (e.getAction() == MotionEvent.ACTION_DOWN) poke(); return super.dispatchTouchEvent(e); }
    @Override public boolean dispatchGenericMotionEvent(MotionEvent e) { poke(); return super.dispatchGenericMotionEvent(e); }
    @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f) fullscreen(); }
    private void fullscreen() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    private void build() {
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        stage = new FrameLayout(this);
        root.addView(stage, new FrameLayout.LayoutParams(-1, -1));
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> { if (r - l != or - ol || b - t != ob - ot) ui.post(this::layout); });

        intro = new LinearLayout(this);
        intro.setGravity(Gravity.CENTER);
        intro.setPadding(dp(40), dp(16), dp(40), dp(72));
        int side = Math.min(getResources().getDisplayMetrics().heightPixels, getResources().getDisplayMetrics().widthPixels) / 2;
        qrBig = new ImageView(this);
        intro.addView(qrBig, new LinearLayout.LayoutParams(side, side));
        LinearLayout right = new LinearLayout(this);
        right.setOrientation(LinearLayout.VERTICAL);
        right.setPadding(dp(36), 0, 0, 0);
        TextView title = text("Підключайся", 30, Color.WHITE);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        right.addView(title);
        hint = text("", 17, MUTED);
        hint.setPadding(0, dp(10), 0, dp(10));
        right.addView(hint);
        TextView big = text(code, 54, 0xFFFFCF73);
        big.setTypeface(Typeface.DEFAULT_BOLD);
        big.setLetterSpacing(.15f);
        right.addView(big);
        intro.addView(right, new LinearLayout.LayoutParams(0, -2, 1));
        root.addView(intro, new FrameLayout.LayoutParams(-1, -1));

        qrSmall = new ImageView(this);
        FrameLayout.LayoutParams q = new FrameLayout.LayoutParams(dp(130), dp(130), Gravity.BOTTOM | Gravity.RIGHT);
        q.setMargins(0, 0, dp(14), dp(14));
        root.addView(qrSmall, q);

        bar = new LinearLayout(this);
        bar.setBackground(round(0xEE1A2128, 12));
        bar.setPadding(dp(4), dp(4), dp(4), dp(4));
        String[] names = {"Сітка", "Головний екран", "Змішати"};
        for (int i = 0; i < 3; i++) { int m = i; modeButtons[i] = button(names[i], () -> setMode(m)); }
        autoButton = button("Активний стає великим", () -> { auto = !auto; refresh(); });
        qrButton = button("QR-код", () -> { corner = !corner; refresh(); });
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        p.bottomMargin = dp(12);
        root.addView(bar, p);
    }
    private TextView button(String t, Runnable r) {
        TextView b = text(t, 15, Color.WHITE);
        b.setPadding(dp(13), dp(9), dp(13), dp(9));
        b.setFocusable(true);
        b.setClickable(true);
        b.setOnClickListener(v -> { r.run(); poke(); });
        b.setOnFocusChangeListener((v, f) -> mark(b, Boolean.TRUE.equals(b.getTag())));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, -2);
        p.setMargins(dp(3), 0, dp(3), 0);
        bar.addView(b, p);
        return b;
    }
    private void mark(TextView b, boolean on) {
        b.setTag(on);
        GradientDrawable g = round(on ? ACCENT : 0xFF2B3741, 8);
        g.setStroke(dp(3), b.isFocused() ? 0xFF6BB8FF : 0);
        b.setBackground(g);
        b.setTextColor(on ? 0xFF1B1300 : Color.WHITE);
    }
    private TextView text(String s, int sp, int color) { TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(color); return t; }
    private GradientDrawable round(int color, int r) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(dp(r)); return g; }
    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private static Bitmap qr(String s) {
        try {
            BitMatrix m = new QRCodeWriter().encode(s, BarcodeFormat.QR_CODE, 480, 480);
            int w = m.getWidth(), h = m.getHeight();
            int[] px = new int[w * h];
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) px[y * w + x] = m.get(x, y) ? Color.BLACK : Color.WHITE;
            return Bitmap.createBitmap(px, w, h, Bitmap.Config.RGB_565);
        } catch (com.google.zxing.WriterException e) { throw new IllegalStateException(e); }
    }
    private String page() throws IOException {
        try (InputStream in = getAssets().open("join.html")) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
            return o.toString("UTF-8");
        }
    }
}
