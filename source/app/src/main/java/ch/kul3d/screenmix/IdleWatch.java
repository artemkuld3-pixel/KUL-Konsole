package ch.kul3d.screenmix;

/** Вирішує, чи пора нагадати: Duolingo відкрито, а на екрані 10 секунд нічого не відбувається. */
final class IdleWatch {
    static final int W = 30, H = 30, LIMIT_MS = 10_000;
    private boolean open;
    private long since;
    private int[] prev;

    void open(boolean o, long now) { if (o != open) { open = o; since = now; prev = null; } }
    boolean isOpen() { return open; }
    void touch(long now) { since = now; }

    /** Маленька копія екрана W×H. Краї не враховуємо: там годинник і сама червона рамка. */
    void look(int[] px, long now) {
        if (prev != null) {
            int changed = 0, all = 0;
            for (int y = 3; y < H - 3; y++) for (int x = 3; x < W - 3; x++) {
                int a = px[y * W + x], b = prev[y * W + x];
                int d = Math.abs((a >> 16 & 255) - (b >> 16 & 255)) + Math.abs((a >> 8 & 255) - (b >> 8 & 255)) + Math.abs((a & 255) - (b & 255));
                if (d > 60) changed++;
                all++;
            }
            if (changed * 100 > all * 5) since = now; // менше 5 % площі: персонаж моргає, це не дія
        }
        prev = px;
    }
    boolean alert(long now) { return open && now - since >= LIMIT_MS; }
}
