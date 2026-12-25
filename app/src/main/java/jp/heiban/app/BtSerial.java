package jp.heiban.app;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothSocket;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.UUID;

/** Bluetooth SPP（シリアル）受信。切れたら close() されるまで自動で再接続する。 */
final class BtSerial {
    interface Listener {
        void onState(String state, String text);
        void onData(byte[] data);
    }

    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final long RETRY_MS = 5000;

    private final BluetoothAdapter adapter;
    private final Listener listener;
    private Worker worker;

    BtSerial(BluetoothAdapter adapter, Listener listener) {
        this.adapter = adapter;
        this.listener = listener;
    }

    synchronized void open(String address) {
        close();
        worker = new Worker(address);
        worker.start();
    }

    synchronized void close() {
        if (worker != null) worker.shutdown();
        worker = null;
    }

    private final class Worker extends Thread {
        private final String address;
        private volatile boolean stop;
        private volatile BluetoothSocket socket;

        Worker(String address) {
            super("bt-serial");
            this.address = address;
        }

        void shutdown() {
            stop = true;
            closeSocket();
            interrupt();
        }

        private void closeSocket() {
            BluetoothSocket s = socket;
            if (s == null) return;
            try {
                s.close();
            } catch (IOException ignored) {
                // 閉じる途中の失敗は無視してよい
            }
        }

        private void state(String state, String text) {
            if (!stop) listener.onState(state, text);
        }

        @Override
        public void run() {
            boolean secure = true;
            while (!stop) {
                boolean connected = false;
                String reason = "";
                try {
                    state("connecting", "");
                    android.bluetooth.BluetoothDevice device = adapter.getRemoteDevice(address);
                    socket = secure ? device.createRfcommSocketToServiceRecord(SPP)
                            : device.createInsecureRfcommSocketToServiceRecord(SPP);
                    if (stop) return;
                    socket.connect();
                    connected = true;
                    String name = device.getName();
                    state("connected", name == null ? address : name);
                    InputStream in = socket.getInputStream();
                    byte[] buf = new byte[2048];
                    int n;
                    while (!stop && (n = in.read(buf)) >= 0) {
                        if (n > 0) listener.onData(Arrays.copyOf(buf, n));
                    }
                } catch (IOException e) {
                    reason = String.valueOf(e.getMessage()); // 下で再接続する
                } catch (RuntimeException e) { // 権限の取り消し・不正なアドレスは再試行しても直らない
                    state("error", String.valueOf(e.getMessage()));
                    return;
                } finally {
                    closeSocket();
                }
                if (stop) return;
                state("error", reason);
                if (!connected) secure = !secure; // 機器によって片方でしかつながらない
                try {
                    Thread.sleep(RETRY_MS);
                } catch (InterruptedException e) {
                    return;
                }
            }
        }
    }
}
