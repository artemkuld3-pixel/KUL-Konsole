package ch.kul3d.screenmix;

import static org.junit.Assert.*;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.Test;

public class CoreTest {
    @Test public void readsSizeFromRealStreams() throws Exception {
        for (String s : new String[]{"1280x720", "592x1280", "1920x1080", "1170x540"}) {
            byte[] d = getClass().getResourceAsStream("/" + s + ".h264").readAllBytes();
            H264 h = H264.scan(d);
            assertNotNull(h.sps); assertNotNull(h.pps); assertTrue(h.key);
            int[] z = H264.size(h.sps);
            assertEquals(s, z[0] + "x" + z[1]);
        }
    }
    @Test public void layoutsStayInsideAndDoNotOverlap() {
        Random r = new Random(1);
        for (int run = 0; run < 3000; run++) {
            int n = 1 + r.nextInt(8);
            float[] a = new float[n];
            for (int i = 0; i < n; i++) a[i] = r.nextBoolean() ? 1.78f : .46f;
            for (int m = 0; m < 2; m++) {
                int main = r.nextInt(n);
                List<float[]> l = Layout.arrange(m, a, main, 1920, 1080, 12);
                assertEquals(n, l.size());
                for (int i = 0; i < n; i++) {
                    float[] p = l.get(i);
                    assertTrue(p[2] > 0 && p[0] > -1 && p[1] > -1 && p[0] + p[2] < 1921 && p[1] + p[3] < 1081);
                    assertEquals(a[i], p[2] / p[3], .01);
                    for (int j = 0; j < i; j++) {
                        float[] q = l.get(j);
                        assertTrue("overlap", p[0] + p[2] <= q[0] + 1 || q[0] + q[2] <= p[0] + 1 || p[1] + p[3] <= q[1] + 1 || q[1] + q[3] <= p[1] + 1);
                    }
                }
            }
        }
    }
    private static int[] screen(int color, int x0, int x1) {
        int[] p = new int[900];
        for (int y = 0; y < 30; y++) for (int x = x0; x < x1; x++) p[y * 30 + x] = color;
        return p;
    }
    @Test public void duolingoReminder() {
        IdleWatch w = new IdleWatch();
        w.look(screen(0, 0, 30), 0);
        assertFalse("інша програма", w.alert(60_000));
        w.open(true, 100_000);
        for (int t = 0; t < 9500; t += 500) { w.look(screen(0, 0, 30), 100_000 + t); assertFalse(w.alert(100_000 + t)); }
        assertTrue(w.alert(110_000));
        w.look(screen(0xFF0000, 0, 2), 110_500);           // червона рамка збоку сама себе не вимикає
        assertTrue(w.alert(110_500));
        w.look(screen(0xFFFFFF, 0, 15), 111_000);          // нова вправа
        assertFalse(w.alert(111_000));
        assertTrue(w.alert(121_000));
        w.touch(121_500);
        assertFalse(w.alert(122_000));
        w.open(false, 125_000);
        assertFalse(w.alert(999_000));
    }
    @Test public void manyPhonesAtOnce() throws Exception {
        Map<String, List<byte[]>> got = new ConcurrentHashMap<>();
        List<Integer> events = Collections.synchronizedList(new ArrayList<>());
        Set<String> closed = ConcurrentHashMap.newKeySet();
        Semaphore places = new Semaphore(5);
        File apk = File.createTempFile("apk", ".apk");
        try (FileOutputStream f = new FileOutputStream(apk)) { f.write(new byte[200_000]); }
        try (Servers s = new Servers("4821", apk, "<h1>привіт</h1>", 0, 0, 0, (name, reply) -> {
            if (!places.tryAcquire()) return null;
            got.put(name, Collections.synchronizedList(new ArrayList<>()));
            return new Servers.Feed() {
                public void frame(byte[] b) { got.get(name).add(b); }
                public void event(int e) { events.add(e); reply.send(Duo.ALERT); }
                public void close() { closed.add(name); places.release(); }
            };
        })) {
            List<Socket> open = new ArrayList<>();
            for (int i = 0; i < 5; i++) {
                Socket c = new Socket("127.0.0.1", s.streamPort);
                DataOutputStream o = new DataOutputStream(c.getOutputStream());
                o.writeInt(Net.MAGIC); o.writeUTF("4821"); o.writeUTF("Телефон " + i);
                assertEquals(Net.OK, c.getInputStream().read());
                open.add(c);
            }
            assertEquals(Net.FULL, hello(s, "4821"));
            assertEquals(Net.WRONG_CODE, hello(s, "1111"));
            for (int k = 0; k < 50; k++) for (int i = 0; i < 5; i++) {
                DataOutputStream o = new DataOutputStream(open.get(i).getOutputStream());
                byte[] b = new byte[1000 + k]; Arrays.fill(b, (byte) i);
                o.writeInt(0); o.writeInt(b.length); o.write(b);
            }
            Thread.sleep(500);
            for (int i = 0; i < 5; i++) {
                List<byte[]> f = got.get("Телефон " + i);
                assertEquals(50, f.size());
                assertEquals(1049, f.get(49).length); assertEquals(i, f.get(49)[1048]);
            }
            DataOutputStream e = new DataOutputStream(open.get(0).getOutputStream());
            e.writeInt(-1); e.writeByte(Duo.OPEN);
            open.get(0).setSoTimeout(3000);
            assertEquals(Duo.HELLO, open.get(0).getInputStream().read());
            assertEquals(Duo.HELLO2, open.get(0).getInputStream().read());
            assertEquals(Duo.ALERT, open.get(0).getInputStream().read());
            assertEquals(Collections.singletonList(Duo.OPEN), events);
            open.get(2).close();
            Thread.sleep(300);
            assertEquals(Collections.singleton("Телефон 2"), closed);
            assertEquals(Net.OK, hello(s, "4821"));

            assertNotNull(Net.find("4821", s.findPort));
            assertNull(Net.find("9999", s.findPort));
            HttpURLConnection h = (HttpURLConnection) new URL("http://127.0.0.1:" + s.webPort + "/ScreenMix.apk").openConnection(Proxy.NO_PROXY);
            assertEquals(200_000, h.getInputStream().readAllBytes().length);
            h = (HttpURLConnection) new URL("http://127.0.0.1:" + s.webPort + "/?c=4821").openConnection(Proxy.NO_PROXY);
            assertEquals("<h1>привіт</h1>", new String(h.getInputStream().readAllBytes(), "UTF-8"));
        }
    }
    private static int hello(Servers s, String code) throws IOException {
        try (Socket c = new Socket("127.0.0.1", s.streamPort)) {
            DataOutputStream o = new DataOutputStream(c.getOutputStream());
            o.writeInt(Net.MAGIC); o.writeUTF(code); o.writeUTF("x");
            return c.getInputStream().read();
        }
    }
}
