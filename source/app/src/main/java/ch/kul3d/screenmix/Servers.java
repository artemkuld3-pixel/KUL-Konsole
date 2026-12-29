package ch.kul3d.screenmix;

import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;

/** Усе, що слухає мережу на проекторі, крім AirPlay: відеопотоки Android, пошук за кодом, сторінка з QR. */
final class Servers implements Closeable {
    interface Listener {
        /** @return приймач кадрів або null, якщо місць немає */
        Feed open(String name, Reply reply);
    }
    interface Feed { void frame(byte[] annexB); void event(int e); void close(); }
    /** Надсилає телефону один байт, не блокуючи того, хто викликає. */
    interface Reply { void send(int b); }

    final int webPort, streamPort, findPort;
    private final String code;
    private final Listener listener;
    private final File apk;
    private final String page;
    private final ServerSocket web, stream;
    private final DatagramSocket find;
    private final Set<Socket> open = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private volatile boolean closed;

    Servers(String code, File apk, String page, int webPort, int streamPort, int findPort, Listener l) throws IOException {
        this.code = code; this.apk = apk; this.page = page; listener = l;
        ServerSocket w = null, s = null;
        try {
            w = bind(webPort); s = bind(streamPort);
            find = new DatagramSocket(null);
            find.setReuseAddress(true);
            find.bind(new InetSocketAddress(findPort));
        } catch (IOException e) {
            if (w != null) w.close();
            if (s != null) s.close();
            throw e;
        }
        web = w; stream = s;
        this.webPort = web.getLocalPort(); this.streamPort = stream.getLocalPort(); this.findPort = find.getLocalPort();
        accept(web, this::serveWeb);
        accept(stream, this::serveStream);
        pool.execute(this::serveFind);
    }
    private static ServerSocket bind(int port) throws IOException {
        ServerSocket s = new ServerSocket();
        s.setReuseAddress(true);
        s.bind(new InetSocketAddress(port));
        return s;
    }
    private interface Handler { void run(Socket s) throws IOException; }

    private void accept(ServerSocket ss, Handler h) {
        pool.execute(() -> {
            while (!closed) {
                Socket s;
                try { s = ss.accept(); } catch (IOException e) { if (!closed) pause(200); continue; }
                open.add(s);
                try {
                    pool.execute(() -> {
                        try { h.run(s); } catch (IOException | RuntimeException ignored) {}
                        finally { open.remove(s); quiet(s); }
                    });
                } catch (RejectedExecutionException e) { quiet(s); }
            }
        });
    }

    private void serveStream(Socket s) throws IOException {
        s.setTcpNoDelay(true);
        s.setSoTimeout(8000); // телефон озивається щонайменше кожні 2 секунди
        DataInputStream in = new DataInputStream(new BufferedInputStream(s.getInputStream(), 1 << 16));
        OutputStream out = s.getOutputStream();
        if (in.readInt() != Net.MAGIC) return;
        String c = in.readUTF(), name = in.readUTF();
        if (!c.equals(code)) { pause(1000); out.write(Net.WRONG_CODE); return; }
        Feed feed = listener.open(name.length() > 40 ? name.substring(0, 40) : name, b -> {
            try { pool.execute(() -> { try { synchronized (out) { out.write(b); } } catch (IOException ignored) {} }); } catch (RejectedExecutionException ignored) {}
        });
        if (feed == null) { out.write(Net.FULL); return; }
        try {
            synchronized (out) { out.write(new byte[]{Net.OK, Duo.HELLO, Duo.HELLO2}); } // старі версії другий байт просто не читають
            while (!closed) {
                int n = in.readInt();
                if (n == 0) continue;
                if (n == -1) { feed.event(in.readByte()); continue; }
                if (n < 0 || n > 8_000_000) return;
                byte[] b = new byte[n];
                in.readFully(b);
                feed.frame(b);
            }
        } finally { feed.close(); }
    }

    private void serveFind() {
        byte[] buf = new byte[64];
        while (!closed) try {
            DatagramPacket p = new DatagramPacket(buf, buf.length);
            find.receive(p);
            if (!new String(p.getData(), 0, p.getLength(), "UTF-8").equals("SMX?" + code)) continue;
            byte[] r = "SMX!".getBytes("UTF-8");
            find.send(new DatagramPacket(r, r.length, p.getSocketAddress()));
        } catch (IOException e) { if (!closed) pause(200); }
    }

    private void serveWeb(Socket s) throws IOException {
        s.setSoTimeout(10000);
        BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), "ISO-8859-1"));
        String line = in.readLine(), h;
        if (line == null) return;
        int guard = 0;
        while ((h = in.readLine()) != null && !h.isEmpty() && guard++ < 100) {}
        String[] parts = line.split(" ");
        String path = parts.length > 1 ? parts[1].split("\\?")[0] : "";
        boolean head = parts[0].equals("HEAD");
        OutputStream out = new BufferedOutputStream(s.getOutputStream(), 1 << 16);
        if (path.equals("/ScreenMix.apk") && apk != null) {
            header(out, "200 OK", "application/vnd.android.package-archive", apk.length(), "Content-Disposition: attachment; filename=\"ScreenMix.apk\"\r\n");
            if (!head) try (InputStream f = new FileInputStream(apk)) {
                byte[] b = new byte[1 << 16];
                for (int n; (n = f.read(b)) > 0; ) out.write(b, 0, n);
            }
        } else if (path.equals("/")) {
            byte[] b = page.getBytes("UTF-8");
            header(out, "200 OK", "text/html; charset=utf-8", b.length, "");
            if (!head) out.write(b);
        } else header(out, "404 Not Found", "text/plain", 0, "");
        out.flush();
    }
    private static void header(OutputStream o, String st, String type, long len, String extra) throws IOException {
        o.write(("HTTP/1.1 " + st + "\r\nContent-Type: " + type + "\r\nContent-Length: " + len
                + "\r\nCache-Control: no-store\r\nConnection: close\r\n" + extra + "\r\n").getBytes("ISO-8859-1"));
    }

    static void pause(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
    private static void quiet(Closeable c) { try { c.close(); } catch (IOException ignored) {} }

    @Override public void close() {
        closed = true;
        quiet(web); quiet(stream); find.close();
        for (Socket s : open) quiet(s);
        pool.shutdownNow();
    }
}
