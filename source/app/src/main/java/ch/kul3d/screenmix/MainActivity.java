package ch.kul3d.screenmix;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.text.*;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;

/** Вибір ролі: проектор чи телефон, що показує свій екран. */
public class MainActivity extends Activity {
    private EditText code, name;
    private TextView share, status, seeApps, drawOver, duoText, update, version;
    private String host; // адреса з QR-коду, якщо є
    private final Handler ui = new Handler(Looper.getMainLooper());

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(0xFF0B0E11);
        scroll.setFillViewport(true);
        scroll.setFitsSystemWindows(true);
        FrameLayout wrap = new FrameLayout(this);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(20), dp(24), dp(20), dp(24));
        int w = Math.min(getResources().getDisplayMetrics().widthPixels, dp(460));
        wrap.addView(col, new FrameLayout.LayoutParams(w, -2, Gravity.CENTER));
        scroll.addView(wrap, new ScrollView.LayoutParams(-1, -2));

        TextView t = text("ScreenMix", 30, Color.WHITE);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(t);
        version = text("", 14, 0xFFA9B5BF);
        col.addView(version);
        update = button("", false);
        update.setOnClickListener(v -> Updater.install(this));
        col.addView(update, margin(12));
        TextView projector = button("Це проектор: приймати екрани", true);
        projector.setOnClickListener(v -> startActivity(new Intent(this, HostActivity.class)));
        col.addView(projector, margin(20));

        col.addView(text("Це телефон: показати мій екран", 18, Color.WHITE), margin(32));
        code = field("Код із проектора", InputType.TYPE_CLASS_NUMBER, 4);
        code.setTextSize(28);
        col.addView(code, margin(10));
        name = field("Ім'я на екрані", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS, 24);
        String def = Build.VERSION.SDK_INT >= 25 ? Settings.Global.getString(getContentResolver(), Settings.Global.DEVICE_NAME) : null;
        name.setText(getSharedPreferences("s", 0).getString("name", def == null ? Build.MODEL : def));
        col.addView(name, margin(10));
        share = button("", false);
        share.setOnClickListener(v -> { if (ShareService.running) stopService(new Intent(this, ShareService.class)); else ask(); });
        col.addView(share, margin(14));
        status = text("", 16, 0xFFFFCF73);
        col.addView(status, margin(12));
        duoText = text("", 15, 0xFFA9B5BF);
        col.addView(duoText, margin(24));
        seeApps = button("1. Дозволити бачити, що відкрито Duolingo", false);
        seeApps.setOnClickListener(v -> settings(Settings.ACTION_USAGE_ACCESS_SETTINGS));
        col.addView(seeApps, margin(10));
        drawOver = button("2. Дозволити рамку поверх програм", false);
        drawOver.setOnClickListener(v -> settings(Settings.ACTION_MANAGE_OVERLAY_PERMISSION));
        col.addView(drawOver, margin(10));
        setContentView(scroll);
        projector.requestFocus();
        link(getIntent());
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); link(i); }
    private void link(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (u == null || !"screenmix".equals(u.getScheme())) return;
        String h = u.getQueryParameter("h"), c = u.getQueryParameter("c");
        if (h == null || c == null || !h.matches("[0-9.]{7,15}") || !c.matches("\\d{4}")) return;
        code.setText(c);
        host = h;
    }
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            share.setText(ShareService.running ? "Зупинити показ" : "Показати мій екран");
            status.setText(ShareService.status);
            String r = Updater.ready;
            update.setVisibility(r == null ? View.GONE : View.VISIBLE);
            update.setText("Оновити до версії " + r);
            version.setText("Версія " + mine() + (Updater.message.isEmpty() ? "" : ". " + Updater.message));
            ui.postDelayed(this, 400);
        }
    };
    @Override protected void onResume() {
        super.onResume();
        tick.run();
        boolean see = Duo.canSeeApps(this), draw = Duo.canDraw(this);
        seeApps.setVisibility(see ? View.GONE : View.VISIBLE);
        drawOver.setVisibility(draw ? View.GONE : View.VISIBLE);
        duoText.setTextColor(see && draw ? 0xFFA9B5BF : 0xFFFF6B5E);
        duoText.setText(!see || !draw ? "Нагадування Duolingo ВИМКНЕНО. На телефоні натисни кнопки нижче й увімкни ScreenMix у списку:"
                : "Нагадування Duolingo увімкнено. Під час показу екрана: 10 секунд без дотику, і рамка блимає червоним."
                + (Duo.seenAt == 0 ? "" : "\nDuolingo востаннє бачив о " + android.text.format.DateFormat.getTimeFormat(this).format(Duo.seenAt) + ", нагадав разів: " + Duo.reminded));
    }
    private void settings(String action) {
        Updater.busy = true;
        try { startActivity(new Intent(action, Uri.parse("package:" + getPackageName()))); }
        catch (ActivityNotFoundException e) { // не всі телефони відкривають одразу сторінку програми
            try { startActivity(new Intent(action)); } catch (ActivityNotFoundException x) { ShareService.status = "Цей телефон не має такого налаштування."; }
        }
    }
    private String mine() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (android.content.pm.PackageManager.NameNotFoundException e) { return "?"; }
    }
    @Override protected void onStart() { super.onStart(); Updater.busy = false; Updater.shown(this); }
    @Override protected void onStop() { Updater.hidden(this); super.onStop(); }
    @Override protected void onPause() { ui.removeCallbacks(tick); super.onPause(); }

    private void ask() {
        if (code.length() != 4) { code.setError("Введи 4 цифри з екрана проектора"); code.requestFocus(); return; }
        getSharedPreferences("s", 0).edit().putString("name", name.getText().toString()).apply();
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
        else capture();
    }
    @Override public void onRequestPermissionsResult(int r, String[] p, int[] g) { if (r == 2) capture(); } // без сповіщення теж працює
    private void capture() {
        MediaProjectionManager m = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        Updater.busy = true;
        try { startActivityForResult(m.createScreenCaptureIntent(), 1); }
        catch (ActivityNotFoundException e) { ShareService.status = "Цей пристрій не дозволяє показувати екран."; }
    }
    @Override protected void onActivityResult(int r, int result, Intent data) {
        if (r != 1) return;
        if (result != RESULT_OK || data == null) { ShareService.status = "Немає дозволу на показ екрана."; return; }
        startForegroundService26(new Intent(this, ShareService.class).putExtra("data", data).putExtra("result", result)
                .putExtra("code", code.getText().toString()).putExtra("name", name.getText().toString()).putExtra("host", host));
    }
    private void startForegroundService26(Intent i) { if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i); }

    private LinearLayout.LayoutParams margin(int top) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.topMargin = dp(top); return p; }
    private EditText field(String h, int type, int max) {
        EditText e = new EditText(this);
        e.setHint(h); e.setInputType(type); e.setTextColor(Color.WHITE); e.setHintTextColor(0xFFA9B5BF);
        e.setImeOptions(EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_ACTION_DONE);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        if (max == 4) e.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            public void onTextChanged(CharSequence s, int a, int b, int c) { host = null; }
            public void afterTextChanged(Editable s) {}
        });
        return e;
    }
    private TextView button(String s, boolean main) {
        TextView b = text(s, 18, main ? 0xFF1B1300 : Color.WHITE);
        b.setGravity(Gravity.CENTER);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setPadding(dp(14), dp(15), dp(14), dp(15));
        b.setFocusable(true); b.setClickable(true);
        GradientDrawable g = new GradientDrawable();
        g.setColor(main ? 0xFFFFB52E : 0xFF2B3741); g.setCornerRadius(dp(10));
        b.setBackground(g);
        b.setOnFocusChangeListener((v, f) -> g.setStroke(dp(3), f ? 0xFF6BB8FF : 0));
        return b;
    }
    private TextView text(String s, int sp, int c) { TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(c); return t; }
    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
