package ch.kul3d.screenmix;

import android.content.*;
import android.os.*;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

/** Кілька AirPlay-приймачів поруч: кожен iPhone обирає свій вільний «ScreenMix N». */
final class AirPlay {
    static final int SLOTS = 4;
    interface Listener { void video(int slot, byte[] frame); void client(int slot, String name); void stop(int slot); }

    private static volatile Listener listener;
    private static Handler worker;
    private static HandlerThread thread;
    private static Context app;
    private static String host;
    private static final long[] handles = new long[SLOTS];
    private static final boolean[] live = new boolean[SLOTS];
    private static boolean loaded;

    static void begin(Context c, String code, Listener l) {
        app = c.getApplicationContext();
        host = "ScreenMix-" + code;
        listener = l;
        if (thread == null) { thread = new HandlerThread("airplay"); thread.start(); worker = new Handler(thread.getLooper()); }
        worker.post(() -> {
            try {
                if (!loaded) { System.loadLibrary("screenmix"); loaded = true; }
            } catch (UnsatisfiedLinkError e) { android.util.Log.e("ScreenMix", "AirPlay unavailable", e); return; }
            for (int i = 0; i < SLOTS; i++) open(i);
            worker.removeCallbacks(watch);
            worker.postDelayed(watch, 3000);
        });
    }
    static void end() {
        listener = null;
        if (worker != null) worker.post(() -> { worker.removeCallbacks(watch); for (int i = 0; i < SLOTS; i++) shut(i); });
    }
    private static final Runnable watch = new Runnable() {
        @Override public void run() {
            for (int i = 0; i < SLOTS; i++)
                if (handles[i] == 0 || live[i] && idle(handles[i]) > 20) { shut(i); onStop(i); open(i); }
            worker.postDelayed(this, 3000);
        }
    };
    private static void open(int i) {
        if (handles[i] != 0 || listener == null) return;
        handles[i] = start(i, "ScreenMix " + (i + 1), mac(i), new File(app.getFilesDir(), "airplay" + i + ".pem").getPath(), host, 1280, 720);
    }
    private static void shut(int i) { if (handles[i] != 0) { stop(handles[i]); handles[i] = 0; } live[i] = false; }

    /** Адреса має бути сталою, інакше iPhone щоразу бачить новий пристрій. */
    private static byte[] mac(int i) {
        SharedPreferences p = app.getSharedPreferences("s", 0);
        long base = p.getLong("mac", 0);
        if (base == 0) { base = (new SecureRandom().nextLong() & 0xFFFFFFFFF0L) | 0x100000000000L; p.edit().putLong("mac", base).apply(); }
        byte[] m = new byte[6];
        for (int k = 5; k >= 0; k--) { m[k] = (byte) base; base >>= 8; }
        m[0] = (byte) (m[0] & 0xFC | 0x02);
        m[5] = (byte) (m[5] & 0xF0 | i);
        return m;
    }

    // ---- викликається з C ----
    static void onVideo(int slot, byte[] f) { live[slot] = true; Listener l = listener; if (l != null) l.video(slot, f); }
    static void onClient(int slot, byte[] name) { Listener l = listener; if (l != null) l.client(slot, new String(name, StandardCharsets.UTF_8)); }
    static void onStop(int slot) { live[slot] = false; Listener l = listener; if (l != null) l.stop(slot); }
    static void onLost(int slot) { onStop(slot); worker.post(() -> { shut(slot); open(slot); }); }

    private static native long start(int slot, String name, byte[] mac, String keyFile, String host, int w, int h);
    private static native int idle(long handle);
    private static native void stop(long handle);
}
