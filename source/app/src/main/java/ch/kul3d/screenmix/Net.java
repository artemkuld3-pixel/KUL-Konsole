package ch.kul3d.screenmix;

import java.net.*;
import java.util.*;

/** Спільні для проектора й телефона мережеві речі. */
final class Net {
    static final int WEB_PORT = 8765, STREAM_PORT = 8766, FIND_PORT = 8767;
    static final int MAGIC = 0x534D5831; // SMX1
    static final int OK = 0, WRONG_CODE = 1, FULL = 2;

    static String localIp() {
        String best = null;
        int bestScore = -1;
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                String n = ni.getName();
                int score = n.startsWith("eth") ? 3 : n.startsWith("wlan") ? 2 : n.startsWith("ap") || n.startsWith("swlan") ? 1 : 0;
                if (n.startsWith("tun") || n.startsWith("rmnet") || n.startsWith("dummy")) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses()))
                    if (a instanceof Inet4Address && !a.isLinkLocalAddress() && score > bestScore) { best = a.getHostAddress(); bestScore = score; }
            }
        } catch (Exception ignored) {}
        return best;
    }

    /** Шукає проектор за кодом. Повертає його адресу або null. Не викликати з головного потоку. */
    static String find(String code, int port) {
        try (DatagramSocket s = new DatagramSocket()) {
            s.setBroadcast(true);
            s.setSoTimeout(500);
            byte[] q = ("SMX?" + code).getBytes("UTF-8");
            Set<InetAddress> to = new LinkedHashSet<>();
            to.add(InetAddress.getByName("255.255.255.255"));
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces()))
                if (ni.isUp()) for (InterfaceAddress a : ni.getInterfaceAddresses()) if (a.getBroadcast() != null) to.add(a.getBroadcast());
            for (int i = 0; i < 6; i++) {
                for (InetAddress a : to) try { s.send(new DatagramPacket(q, q.length, a, port)); } catch (Exception ignored) {}
                String me = i >= 2 ? localIp() : null; // деякі роутери не пропускають розсилку, тоді питаємо кожну адресу окремо
                if (me != null) for (int k = 1; k < 255; k++)
                    try { s.send(new DatagramPacket(q, q.length, InetAddress.getByName(me.substring(0, me.lastIndexOf('.') + 1) + k), port)); } catch (Exception ignored) {}
                try {
                    DatagramPacket r = new DatagramPacket(new byte[16], 16);
                    s.receive(r);
                    if (new String(r.getData(), 0, r.getLength(), "UTF-8").equals("SMX!")) return r.getAddress().getHostAddress();
                } catch (SocketTimeoutException ignored) {}
            }
        } catch (Exception ignored) {}
        return null;
    }
}
