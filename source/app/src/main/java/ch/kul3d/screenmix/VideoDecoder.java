package ch.kul3d.screenmix;

import android.media.*;
import android.os.Build;
import android.util.Log;
import android.view.Surface;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.concurrent.*;

/** Показує один потік H.264 на одній поверхні. frame() можна викликати з будь-якого потоку. */
final class VideoDecoder extends Thread {
    interface OnSize { void size(int w, int h); }
    private final ArrayBlockingQueue<byte[]> queue = new ArrayBlockingQueue<>(30);
    private final CompletableSurface surface = new CompletableSurface();
    private final OnSize onSize;
    private volatile boolean running = true;
    private byte[] sps, pps;
    private MediaCodec codec;
    private int fails;
    volatile long bytes; // скільки прийшло: за цим видно, хто зараз активний

    VideoDecoder(OnSize s) { super("decoder"); onSize = s; }

    void setSurface(Surface s) { surface.set(s); }
    void frame(byte[] f) {
        bytes += f.length;
        try { while (running && !queue.offer(f, 200, TimeUnit.MILLISECONDS)) {} } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
    /** Чекає завершення, щоб поверхню можна було безпечно звільнити. */
    void finish() { running = false; interrupt(); try { join(1500); } catch (InterruptedException ignored) {} }

    @Override public void run() {
        try {
            Surface out = surface.get();
            boolean waitKey = true;
            while (running) {
                byte[] f = queue.poll(10, TimeUnit.MILLISECONDS);
                try {
                    if (f != null) {
                        H264 h = H264.scan(f);
                        if (h.sps != null && h.pps != null && (codec == null || !Arrays.equals(sps, h.sps) || !Arrays.equals(pps, h.pps))) {
                            sps = h.sps; pps = h.pps;
                            open(out);
                            waitKey = true;
                        }
                        if (h.key && codec != null) waitKey = false;
                        if (codec != null && !waitKey) input(f, h.key);
                    }
                    if (codec != null) drain();
                } catch (RuntimeException | java.io.IOException e) { // декодер збився: починаємо з наступного ключового кадру
                    Log.w("ScreenMix", "decoder restart", e);
                    fails++;
                    release();
                    if (sps != null) try { open(out); } catch (Exception x) { release(); Thread.sleep(500); }
                    waitKey = true;
                }
            }
        } catch (InterruptedException ignored) {
        } finally { release(); }
    }
    private void open(Surface out) throws java.io.IOException {
        release();
        int[] s = H264.size(sps);
        MediaFormat f = MediaFormat.createVideoFormat("video/avc", s[0], s[1]);
        f.setByteBuffer("csd-0", ByteBuffer.wrap(H264.withStartCode(sps)));
        f.setByteBuffer("csd-1", ByteBuffer.wrap(H264.withStartCode(pps)));
        // апаратних декодерів може не вистачити на всіх, тоді решту показує програмний
        MediaCodec c = null;
        if (fails < 2) try { c = start(MediaCodec.createDecoderByType("video/avc"), f, out); } catch (RuntimeException | java.io.IOException e) { Log.w("ScreenMix", "default decoder", e); }
        if (c == null) {
            String soft = software();
            if (soft == null) throw new IllegalStateException("no decoder");
            c = start(MediaCodec.createByCodecName(soft), f, out);
        }
        codec = c;
        onSize.size(s[0], s[1]);
    }
    private static MediaCodec start(MediaCodec c, MediaFormat f, Surface out) {
        try {
            if (Build.VERSION.SDK_INT >= 30) { // декодер без підтримки цього режиму взагалі відмовляється працювати
                boolean low = c.getCodecInfo().getCapabilitiesForType("video/avc").isFeatureSupported(MediaCodecInfo.CodecCapabilities.FEATURE_LowLatency);
                if (low) f.setInteger(MediaFormat.KEY_LOW_LATENCY, 1); else f.removeKey(MediaFormat.KEY_LOW_LATENCY);
            }
            c.configure(f, out, null, 0);
            c.start();
            return c;
        } catch (RuntimeException e) { c.release(); throw e; }
    }
    private static String software() {
        for (MediaCodecInfo i : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
            String n = i.getName().toLowerCase(java.util.Locale.ROOT);
            if (!i.isEncoder() && (n.startsWith("omx.google.") || n.startsWith("c2.android.")) && Arrays.asList(i.getSupportedTypes()).contains("video/avc")) return i.getName();
        }
        return null;
    }
    private void input(byte[] f, boolean key) throws InterruptedException {
        int i;
        while ((i = codec.dequeueInputBuffer(10_000)) < 0) { drain(); if (!running) return; }
        ByteBuffer b = codec.getInputBuffer(i);
        if (b.capacity() < f.length) { codec.queueInputBuffer(i, 0, 0, 0, 0); return; }
        b.clear();
        b.put(f);
        codec.queueInputBuffer(i, 0, f.length, System.nanoTime() / 1000, key ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0);
    }
    private void drain() {
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        int last = -1, i;
        while ((i = codec.dequeueOutputBuffer(info, 0)) != MediaCodec.INFO_TRY_AGAIN_LATER) {
            if (i < 0) continue;
            if (last >= 0) codec.releaseOutputBuffer(last, false); // показуємо лише найсвіжіше
            last = i;
        }
        if (last >= 0) codec.releaseOutputBuffer(last, true);
    }
    private void release() {
        if (codec == null) return;
        try { codec.stop(); } catch (IllegalStateException ignored) {}
        codec.release();
        codec = null;
    }
    private static final class CompletableSurface {
        private final BlockingQueue<Surface> q = new ArrayBlockingQueue<>(1);
        void set(Surface s) { q.offer(s); }
        Surface get() throws InterruptedException { return q.take(); }
    }
}
