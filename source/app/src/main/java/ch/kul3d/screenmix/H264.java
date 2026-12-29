package ch.kul3d.screenmix;

import java.util.*;

/** Мінімальний розбір потоку H.264 (Annex B): шукає SPS/PPS і дістає розмір картинки. */
final class H264 {
    byte[] sps, pps;
    boolean key;

    static H264 scan(byte[] d) {
        H264 r = new H264();
        int start = next(d, 0);
        while (start >= 0) {
            int nal = start + 3, type = nal < d.length ? d[nal] & 31 : 0;
            if (type == 5) { r.key = true; break; }
            if (type == 1) break; // далі йдуть лише дані картинки
            int end = next(d, nal), stop = end < 0 ? d.length : end;
            if (end > 0) while (stop > nal && d[stop - 1] == 0) stop--;
            if (type == 7) r.sps = Arrays.copyOfRange(d, nal, stop);
            else if (type == 8) r.pps = Arrays.copyOfRange(d, nal, stop);
            start = end;
        }
        return r;
    }
    private static int next(byte[] d, int i) {
        for (; i + 3 < d.length; i++) if (d[i] == 0 && d[i + 1] == 0 && d[i + 2] == 1) return i;
        return -1;
    }
    static byte[] withStartCode(byte[] nal) {
        byte[] r = new byte[nal.length + 4];
        r[3] = 1;
        System.arraycopy(nal, 0, r, 4, nal.length);
        return r;
    }

    /** @return {ширина, висота} видимої частини */
    static int[] size(byte[] sps) {
        Bits b = new Bits(sps);
        b.u(8);
        int profile = b.u(8);
        b.u(16);
        b.ue();
        int chroma = 1;
        if (Arrays.asList(100, 110, 122, 244, 44, 83, 86, 118, 128).contains(profile)) {
            chroma = b.ue();
            if (chroma == 3) b.u(1);
            b.ue(); b.ue(); b.u(1);
            if (b.u(1) == 1) for (int i = 0; i < (chroma == 3 ? 12 : 8); i++) if (b.u(1) == 1) {
                int last = 8, nx = 8;
                for (int j = 0; j < (i < 6 ? 16 : 64); j++) {
                    if (nx != 0) nx = (last + b.se() + 256) % 256;
                    if (nx != 0) last = nx;
                }
            }
        }
        b.ue();
        int poc = b.ue();
        if (poc == 0) b.ue();
        else if (poc == 1) { b.u(1); b.se(); b.se(); int n = b.ue(); for (int i = 0; i < n && i < 256; i++) b.se(); }
        b.ue(); b.u(1);
        int w = (b.ue() + 1) * 16, h = (b.ue() + 1) * 16, frame = b.u(1);
        if (frame == 0) { h *= 2; b.u(1); }
        b.u(1);
        if (b.u(1) == 1) {
            int sx = chroma == 1 || chroma == 2 ? 2 : 1, sy = (chroma == 1 ? 2 : 1) * (2 - frame);
            w -= (b.ue() + b.ue()) * sx;
            h -= (b.ue() + b.ue()) * sy;
        }
        return new int[]{w, h};
    }
    private static final class Bits {
        final byte[] d; final int n; int p;
        Bits(byte[] s) { // прибираємо службові байти 00 00 03
            byte[] o = new byte[s.length];
            int k = 0, z = 0;
            for (byte x : s) {
                if (z >= 2 && x == 3) { z = 0; continue; }
                z = x == 0 ? z + 1 : 0;
                o[k++] = x;
            }
            d = o; n = k * 8;
        }
        int u(int c) { int v = 0; while (c-- > 0) { int bit = p < n ? d[p >> 3] >> (7 - (p & 7)) & 1 : 0; p++; v = v << 1 | bit; } return v; }
        int ue() { int z = 0; while (z < 31 && p < n && u(1) == 0) z++; return (1 << z) - 1 + u(z); }
        int se() { int v = ue(); return (v & 1) == 1 ? (v + 1) / 2 : -v / 2; }
    }
}
