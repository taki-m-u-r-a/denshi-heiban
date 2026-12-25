package jp.heiban.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * GitHub の公開リポジトリにある dist/latest.json を見て、新しい版があれば入れる。
 * 署名の違うAPKでの上書きは Android 自体が拒否する。
 */
final class Updater {
    interface Listener {
        /** state: latest / available / downloading / confirm / error */
        void onUpdate(String state, String text, String notes);
    }

    static final String BASE = "https://raw.githubusercontent.com/taki-m-u-r-a/denshi-heiban/main/dist/";
    static final String ACTION = "jp.heiban.app.INSTALL_STATUS";
    private static final int MAX_BYTES = 50 * 1024 * 1024;
    private static final int FLAG_MUTABLE = 1 << 25; // PendingIntent.FLAG_MUTABLE（API 31）

    private final Activity activity;
    private final Listener listener;
    private JSONObject found;
    private boolean busy;

    Updater(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
    }

    PackageInfo current() {
        try {
            return activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    private synchronized boolean begin() {
        if (busy) return false;
        busy = true;
        return true;
    }

    private synchronized void end() {
        busy = false;
    }

    /** quiet なら、通信できないときに何も知らせない（起動時の自動確認用） */
    void check(final boolean quiet) {
        if (!begin()) return;
        new Thread("update-check") {
            @Override
            public void run() {
                try {
                    JSONObject j = new JSONObject(new String(get(BASE + "latest.json", 65536), StandardCharsets.UTF_8));
                    if (!j.getString("file").matches("[A-Za-z0-9._-]+\\.apk")) throw new IOException("更新情報の内容が不正です");
                    if (j.getInt("versionCode") > current().versionCode) {
                        found = j;
                        listener.onUpdate("available", j.getString("versionName"), j.optString("notes"));
                    } else if (!quiet) {
                        listener.onUpdate("latest", current().versionName, "");
                    }
                } catch (IOException | JSONException e) {
                    if (!quiet) listener.onUpdate("error", "更新を確認できませんでした: " + e.getMessage(), "");
                } finally {
                    end();
                }
            }
        }.start();
    }

    void install() {
        final JSONObject j = found;
        if (j == null || !begin()) return;
        new Thread("update-install") {
            @Override
            public void run() {
                File apk = new File(activity.getCacheDir(), "update.apk");
                try {
                    listener.onUpdate("downloading", j.getString("versionName"), "");
                    byte[] data = get(BASE + j.getString("file"), MAX_BYTES);
                    if (!RxLog.hex(MessageDigest.getInstance("SHA-256").digest(data)).replace(" ", "").equalsIgnoreCase(j.getString("sha256")))
                        throw new IOException("ダウンロードした内容が更新情報と一致しません。数分おいてやり直してください");
                    try (FileOutputStream o = new FileOutputStream(apk)) {
                        o.write(data);
                    }
                    PackageInfo p = activity.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
                    if (p == null || !activity.getPackageName().equals(p.packageName) || p.versionCode <= current().versionCode)
                        throw new IOException("このアプリの新しい版ではありません");
                    commit(data);
                } catch (IOException | JSONException | NoSuchAlgorithmException | RuntimeException e) {
                    listener.onUpdate("error", "更新できませんでした: " + e.getMessage(), "");
                } finally {
                    apk.delete();
                    end();
                }
            }
        }.start();
    }

    private void commit(byte[] data) throws IOException {
        PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(activity.getPackageName());
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (OutputStream o = session.openWrite("app", 0, data.length)) {
                o.write(data);
                session.fsync(o);
            }
            Intent back = new Intent(activity, MainActivity.class).setAction(ACTION);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? FLAG_MUTABLE : 0);
            session.commit(PendingIntent.getActivity(activity, id, back, flags).getIntentSender());
        }
    }

    /** インストーラーからの知らせ。確認画面が必要なら開く */
    void onStatus(Intent intent) {
        Bundle b = intent.getExtras();
        if (b == null) return;
        int status = b.getInt(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = (Intent) b.get(Intent.EXTRA_INTENT);
            if (confirm == null) return;
            listener.onUpdate("confirm", "", "");
            activity.startActivity(confirm);
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            String m = b.getString(PackageInstaller.EXTRA_STATUS_MESSAGE);
            listener.onUpdate("error", status == PackageInstaller.STATUS_FAILURE_ABORTED ? "更新を取りやめました" : "更新できませんでした: " + m, "");
        }
    }

    /** うまく入らないときの逃げ道。ブラウザでAPKをダウンロードする */
    void openInBrowser() {
        String file = found == null ? "" : found.optString("file");
        activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(BASE + file)));
    }

    private static byte[] get(String url, int max) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(20000);
        c.setUseCaches(false);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            try (InputStream in = c.getInputStream()) {
                while ((n = in.read(buf)) > 0) {
                    b.write(buf, 0, n);
                    if (b.size() > max) throw new IOException("ファイルが大きすぎます");
                }
            }
            return b.toByteArray();
        } finally {
            c.disconnect();
        }
    }
}
