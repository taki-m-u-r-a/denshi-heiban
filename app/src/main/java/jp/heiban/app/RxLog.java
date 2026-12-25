package jp.heiban.app;

import android.os.Build;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** 通信の記録。1件ごとにファイルへ書いて閉じるので、途中でアプリが落ちても残る。 */
final class RxLog {
    private static final long MAX_BYTES = 1024 * 1024;
    private final File file;

    RxLog(File file) {
        this.file = file;
    }

    static String hex(byte[] data) {
        StringBuilder b = new StringBuilder(data.length * 3);
        for (byte v : data) b.append(String.format(Locale.US, "%02x ", v & 0xff));
        return b.toString().trim();
    }

    synchronized void add(String line) {
        if (file.length() > MAX_BYTES) return; // 受信型のまま長時間つないでも、端末の容量を使い切らない
        String time = new SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US).format(new Date());
        try (FileOutputStream o = new FileOutputStream(file, true)) {
            o.write((time + "  " + line + "\n").getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // 記録できなくても受信は続ける
        }
    }

    synchronized String read() {
        byte[] b = new byte[(int) file.length()];
        int n = 0;
        try (FileInputStream in = new FileInputStream(file)) {
            int r;
            while (n < b.length && (r = in.read(b, n, b.length - n)) > 0) n += r;
        } catch (IOException e) {
            return "";
        }
        return new String(b, 0, n, StandardCharsets.UTF_8);
    }

    synchronized void clear() {
        file.delete();
    }

    /** 想定外の例外で落ちるときも、原因を残してから通常の処理に渡す */
    void catchCrashes() {
        final Thread.UncaughtExceptionHandler next = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override
            public void uncaughtException(Thread t, Throwable e) {
                StringWriter w = new StringWriter();
                e.printStackTrace(new PrintWriter(w, true));
                add("異常終了 Android " + Build.VERSION.RELEASE + " " + Build.MODEL + "\n" + w);
                if (next != null) next.uncaughtException(t, e);
            }
        });
    }
}
