package ch.kul3d.screenmix;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.os.*;
import android.util.Log;
import java.io.*;
import java.net.*;
import java.security.*;
import org.json.JSONObject;

/** Оновлення з GitHub: перевіряє версію, сама завантажує файл, а ставить його Android. Чужий підпис Android не прийме. */
public class Updater extends BroadcastReceiver {
    static volatile String ready;   // назва завантаженої нової версії або null
    static volatile String message = "";
    static volatile boolean busy;   // відкрито системний запит, програму зараз не можна закривати
    private static final Handler ui = new Handler(Looper.getMainLooper());
    private static volatile boolean working;
    private static long checked = -1;
    private static int visible;

    /** Викликати, коли екран програми з'являється. */
    static void shown(Context c) {
        visible++;
        long now = SystemClock.elapsedRealtime();
        if (working || checked >= 0 && now - checked < 10 * 60_000) return;
        checked = now;
        working = true;
        Context app = c.getApplicationContext();
        new Thread(() -> {
            try { check(app); }
            catch (Exception e) { Log.w("ScreenMix", "update check", e); checked = -1; } // немає інтернету: спробуємо наступного разу
            finally { working = false; }
        }, "update").start();
    }
    /** Програму сховали: якщо Android уже дозволяє оновлюватися без запитань, робимо це зараз. */
    static void hidden(Context c) {
        visible--;
        Context app = c.getApplicationContext();
        ui.postDelayed(() -> { if (visible == 0 && !busy && !ShareService.running && ready != null && silent(app)) install(app); }, 5000);
    }
    private static boolean silent(Context c) {
        if (Build.VERSION.SDK_INT < 31 || !c.getPackageManager().canRequestPackageInstalls()) return false;
        try { return c.getPackageName().equals(c.getPackageManager().getInstallSourceInfo(c.getPackageName()).getInstallingPackageName()); }
        catch (PackageManager.NameNotFoundException e) { return false; }
    }
    private static File file(Context c) { return new File(c.getCacheDir(), "update.apk"); }

    private static void check(Context c) throws Exception {
        String base = c.getString(R.string.update_base);
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        load(base + "version.json", o, 100_000);
        JSONObject j = new JSONObject(o.toString("UTF-8"));
        @SuppressWarnings("deprecation") int mine = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode;
        File f = file(c);
        if (j.getInt("code") <= mine) { ready = null; f.delete(); return; }
        String want = j.getString("sha256");
        if (!f.exists() || !want.equals(sha(f))) {
            File part = new File(c.getCacheDir(), "update.part");
            try (OutputStream out = new FileOutputStream(part)) { load(base + j.getString("apk"), out, 200_000_000); }
            if (!want.equals(sha(part))) { part.delete(); throw new IOException("bad checksum"); }
            f.delete();
            if (!part.renameTo(f)) throw new IOException("rename");
        }
        ready = j.getString("name");
    }
    private static void load(String url, OutputStream out, long max) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(10_000); h.setReadTimeout(20_000);
        h.setUseCaches(false);
        try (InputStream in = h.getInputStream()) {
            byte[] b = new byte[1 << 16];
            long all = 0;
            for (int n; (n = in.read(b)) > 0; ) { if ((all += n) > max) throw new IOException("too big"); out.write(b, 0, n); }
        } finally { h.disconnect(); }
    }
    static String sha(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            MessageDigest d = MessageDigest.getInstance("SHA-256");
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0; ) d.update(b, 0, n);
            StringBuilder s = new StringBuilder();
            for (byte x : d.digest()) s.append(String.format("%02x", x));
            return s.toString();
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    static void install(Context c) {
        Context app = c.getApplicationContext();
        message = "Готую оновлення…";
        new Thread(() -> {
            try {
                PackageInstaller pi = app.getPackageManager().getPackageInstaller();
                for (PackageInstaller.SessionInfo s : pi.getMySessions()) try { pi.abandonSession(s.getSessionId()); } catch (RuntimeException ignored) {}
                PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                p.setAppPackageName(app.getPackageName());
                if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                File f = file(app);
                int id = pi.createSession(p);
                try (PackageInstaller.Session s = pi.openSession(id)) {
                    try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("app", 0, f.length())) {
                        byte[] b = new byte[1 << 16];
                        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
                        s.fsync(out);
                    }
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    s.commit(PendingIntent.getBroadcast(app, id, new Intent(app, Updater.class), flags).getIntentSender());
                }
            } catch (Exception e) { Log.e("ScreenMix", "install", e); message = "Не вдалося оновити: " + e.getMessage(); }
        }, "install").start();
    }
    @Override public void onReceive(Context c, Intent i) {
        int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            if (visible == 0) { message = ""; return; }
            message = "Підтвердь встановлення.";
            @SuppressWarnings("deprecation") Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask != null) try { c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (ActivityNotFoundException e) { message = "Цей пристрій не дозволяє оновлення з програми."; }
        } else if (s == PackageInstaller.STATUS_SUCCESS) message = "Оновлено.";
        else if (s == PackageInstaller.STATUS_FAILURE_ABORTED) message = "Оновлення скасовано.";
        else if (s == PackageInstaller.STATUS_FAILURE_STORAGE) message = "Не вистачає місця для оновлення.";
        else message = "Не вдалося оновити: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
    }
}
