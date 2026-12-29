package ch.kul3d.screenmix;

import java.util.*;

/** Чиста математика розкладок: вхід — пропорції екранів, вихід — прямокутники {x, y, w, h}. */
final class Layout {
    static final int GRID = 0, FOCUS = 1, MIX = 2;

    static List<float[]> arrange(int mode, float[] aspects, int main, float W, float H, float gap) {
        int n = aspects.length;
        List<float[]> r = new ArrayList<>();
        if (mode == MIX) {
            for (float a : aspects) { float k = Math.max(W, H * a); r.add(new float[]{(W - k) / 2, (H - k / a) / 2, k, k / a}); }
            return r;
        }
        if (mode == GRID || n < 2) return grid(aspects, 0, 0, W, H, gap);
        float side = W * .22f;
        float[] rest = new float[n - 1];
        for (int i = 0, k = 0; i < n; i++) if (i != main) rest[k++] = aspects[i];
        r.addAll(grid(rest, W - side, 0, side, H, gap));
        r.add(main, fit(aspects[main], gap, gap, W - side - gap, H - 2 * gap));
        return r;
    }
    private static float[] fit(float a, float x, float y, float w, float h) {
        float k = Math.min(w, h * a);
        return new float[]{x + (w - k) / 2, y + (h - k / a) / 2, k, k / a};
    }
    /** Рядки однакової висоти, кожен екран займає ширину за своєю пропорцією. Беремо кількість рядків, за якої картинки найбільші. */
    private static List<float[]> grid(float[] as, float X, float Y, float W, float H, float gap) {
        List<float[]> best = new ArrayList<>();
        float bestArea = -1;
        int n = as.length;
        for (int rows = 1; rows <= n; rows++) {
            float maxH = (H - gap * (rows + 1)) / rows;
            if (maxH <= 0) break;
            List<float[]> cur = new ArrayList<>();
            float area = 0, total = 0;
            float[] hs = new float[rows];
            for (int r = 0, i = 0; r < rows; r++) {
                int cnt = n / rows + (r < n % rows ? 1 : 0);
                float sum = 0;
                for (int k = 0; k < cnt; k++) sum += as[i + k];
                hs[r] = Math.min(maxH, (W - gap * (cnt + 1)) / sum);
                total += hs[r];
                i += cnt;
            }
            float y = Y + (H - total - gap * (rows - 1)) / 2;
            for (int r = 0, i = 0; r < rows; r++) {
                int cnt = n / rows + (r < n % rows ? 1 : 0);
                float sum = 0;
                for (int k = 0; k < cnt; k++) sum += as[i + k];
                float x = X + (W - sum * hs[r] - gap * (cnt - 1)) / 2;
                for (int k = 0; k < cnt; k++, i++) {
                    float w = as[i] * hs[r];
                    cur.add(new float[]{x, y, w, hs[r]});
                    area += w * hs[r];
                    x += w + gap;
                }
                y += hs[r] + gap;
            }
            if (area > bestArea) { bestArea = area; best = cur; }
        }
        return best;
    }
}
