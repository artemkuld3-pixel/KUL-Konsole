package ch.kul3d.screenmix;

import android.app.AppOpsManager;
import android.app.usage.*;
import android.content.Context;
import android.graphics.*;
import android.os.*;
import android.provider.Settings;
import android.view.*;

/** Телефонна частина нагадування: чи відкрито Duolingo, чи торкаються екрана, червона рамка по краях. Лише головний потік. */
final class Duo {
    interface Out { void send(int event); }
    static final int CLOSED = 0, OPEN = 1, TOUCH = 2, FRAME_ON = 3, FRAME_OFF = 4; // телефон → проектор
    static final int HELLO = 10, HELLO2 = 11, CALM = 20, ALERT = 21;   // проектор → телефон

    static boolean canSeeApps(Context c) {
        AppOpsManager m = (AppOpsManager) c.getSystemService(Context.APP_OPS_SERVICE);
        return m.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), c.getPackageName()) == AppOpsManager.MODE_ALLOWED;
    }
    static boolean canDraw(Context c) { return Settings.canDrawOverlays(c); }

    private final Context c;
    private final Out out;
    private final WindowManager wm;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final View[] edges = new View[4];
    private View watcher;
    private long from = System.currentTimeMillis() - 3 * 3600_000L, lastTouch;
    private boolean open, sent, alert, red, newer;
    private final IdleWatch idle = new IdleWatch();
    static long seenAt; static int reminded; // для підказки в програмі

    Duo(Context c, Out out) { this.c = c; this.out = out; wm = (WindowManager) c.getSystemService(Context.WINDOW_SERVICE); }

    void start() { ui.post(poll); }
    void stop() { ui.removeCallbacksAndMessages(null); setAlert(false); watch(false); }
    /** Після нового з'єднання проектор ще нічого не знає. */
    void resend() { sent = false; newer = false; setAlert(false); }
    void newProjector() { newer = true; if (local()) out.send(alert ? FRAME_ON : FRAME_OFF); }
    /** Чуємо дотики, тож рахуємо самі. Рух на екрані не враховуємо: персонажі Duolingo рухаються завжди. */
    private boolean local() { return watcher != null; }
    void fromProjector(boolean a) { if (!local()) setAlert(a); }
    private void mine(boolean a) {
        if (a == alert) return;
        setAlert(a);
        if (a) reminded++;
        if (newer) out.send(a ? FRAME_ON : FRAME_OFF);
    }

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            boolean now = canSeeApps(c) && foreground();
            if (now != open || !sent) { open = now; sent = true; out.send(open ? OPEN : CLOSED); }
            watch(open);
            long t = SystemClock.elapsedRealtime();
            idle.open(open, t);
            if (open) seenAt = System.currentTimeMillis();
            if (local()) mine(idle.alert(t)); else if (!open) mine(false);
            ui.postDelayed(this, 1000);
        }
    };
    private boolean foreground() {
        UsageEvents ev = ((UsageStatsManager) c.getSystemService(Context.USAGE_STATS_SERVICE)).queryEvents(from, System.currentTimeMillis() + 1000);
        boolean r = open;
        UsageEvents.Event e = new UsageEvents.Event();
        while (ev != null && ev.getNextEvent(e)) {
            if (e.getTimeStamp() < from) continue;
            int t = e.getEventType();
            if (t == UsageEvents.Event.MOVE_TO_FOREGROUND) r = "com.duolingo".equals(e.getPackageName());
            else if (t == 16) r = false; // SCREEN_NON_INTERACTIVE
            from = e.getTimeStamp() + 1;
        }
        return r;
    }

    private WindowManager.LayoutParams params(int w, int h, int gravity, int flags) {
        int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(w, h, type, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | flags, PixelFormat.TRANSLUCENT);
        p.gravity = gravity;
        return p;
    }
    /** Невидиме вікно 1×1: Android повідомляє його лише про сам факт дотику, без координат. */
    private void watch(boolean on) {
        if (on && watcher == null && canDraw(c)) {
            View v = new View(c);
            v.setOnTouchListener((x, e) -> {
                long now = SystemClock.elapsedRealtime();
                if (now - lastTouch > 400) { lastTouch = now; idle.touch(now); mine(false); if (!newer) out.send(TOUCH); }
                return false;
            });
            try { wm.addView(v, params(1, 1, Gravity.TOP | Gravity.LEFT, WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH)); watcher = v; }
            catch (RuntimeException ignored) {}
        } else if (!on && watcher != null) { wm.removeView(watcher); watcher = null; }
    }
    /** Рамка з чотирьох вузьких смуг: суцільне вікно на весь екран Android не дав би натискати крізь себе. */
    void setAlert(boolean a) {
        if (a && !open || a == alert) return;
        alert = a;
        ui.removeCallbacks(blink);
        if (a && canDraw(c)) {
            int d = Math.round(9 * c.getResources().getDisplayMetrics().density), full = WindowManager.LayoutParams.MATCH_PARENT;
            int[][] s = {{full, d, Gravity.TOP}, {full, d, Gravity.BOTTOM}, {d, full, Gravity.LEFT}, {d, full, Gravity.RIGHT}};
            for (int i = 0; i < 4; i++) {
                View v = new View(c);
                v.setBackgroundColor(0xFFFF1E1E);
                try { wm.addView(v, params(s[i][0], s[i][1], s[i][2], WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)); edges[i] = v; } catch (RuntimeException ignored) {}
            }
            red = true;
            ui.postDelayed(blink, 500);
        } else for (int i = 0; i < 4; i++) if (edges[i] != null) { wm.removeView(edges[i]); edges[i] = null; }
    }
    private final Runnable blink = new Runnable() {
        @Override public void run() {
            red = !red;
            for (View v : edges) if (v != null) v.setVisibility(red ? View.VISIBLE : View.INVISIBLE);
            ui.postDelayed(this, 500);
        }
    };
}
