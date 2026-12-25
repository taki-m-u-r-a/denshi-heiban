package jp.heiban.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.AtomicFile;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** 画面は assets/index.html。ここは Bluetooth・保存・ファイル選択だけを受け持つ。 */
public class MainActivity extends Activity implements BtSerial.Listener, Updater.Listener {
    private static final int REQ_SAVE = 1, REQ_OPEN = 2, REQ_BT = 3;
    private static final int MAX_IMPORT = 32 * 1024 * 1024;
    private static final String BT_CONNECT = "android.permission.BLUETOOTH_CONNECT";
    private static final String HOME = "file:///android_asset/index.html";

    private WebView web;
    private BtSerial serial;
    private byte[] pendingSave;
    private RxLog rxLog;
    private Updater updater;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        rxLog = new RxLog(new File(getFilesDir(), "rx-log.txt"));
        rxLog.catchCrashes();
        updater = new Updater(this, this);
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        if (adapter != null) serial = new BtSerial(adapter, this);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setTextZoom(100);
        web.getSettings().setBlockNetworkLoads(true); // 画面は同梱のファイルだけで動く
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return true; // 同梱の画面以外は開かない
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);
        web.loadUrl(HOME);
    }

    @Override
    protected void onDestroy() {
        if (serial != null) serial.close();
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.onBack ? onBack() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) moveTaskToBack(true);
            }
        });
    }

    private void emit(String type, JSONObject data) {
        // U+2028/2029 は古いWebViewの文字列リテラルで改行扱いになる
        final String js = "onNative('" + type + "'," + data.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")";
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (!isDestroyed()) web.evaluateJavascript(js, null);
            }
        });
    }

    private void emit(String type, Object... kv) {
        JSONObject o = new JSONObject();
        try {
            for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        emit(type, o);
    }

    // ---- 更新 ----
    @Override
    public void onUpdate(String state, String text, String notes) {
        emit("update", "state", state, "text", text, "notes", notes);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (Updater.ACTION.equals(intent.getAction())) updater.onStatus(intent);
    }

    // ---- Bluetooth ----
    @Override
    public void onState(String s, String text) {
        rxLog.add("状態 " + s + " " + text);
        emit("btState", "state", s, "text", text);
    }

    @Override
    public void onData(byte[] data) {
        rxLog.add("受信 " + RxLog.hex(data)); // 画面へ渡す前に必ず残す
        emit("btData", "b64", Base64.encodeToString(data, Base64.NO_WRAP));
    }

    private void sendDevices() {
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (a == null) {
            emit("btDevices", "error", "この端末にはBluetoothがありません");
            return;
        }
        if (Build.VERSION.SDK_INT >= 31 && checkSelfPermission(BT_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{BT_CONNECT}, REQ_BT);
            return;
        }
        if (!a.isEnabled()) {
            emit("btDevices", "error", "Bluetoothがオフです。Androidの設定でオンにしてください");
            return;
        }
        JSONArray list = new JSONArray();
        try {
            for (BluetoothDevice d : a.getBondedDevices()) {
                String name = d.getName();
                list.put(new JSONObject().put("address", d.getAddress()).put("name", name == null ? "" : name));
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        emit("btDevices", "list", list);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code != REQ_BT) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) sendDevices();
        else emit("btDevices", "error", "Bluetoothの使用が許可されていません。Androidの設定でこのアプリに「付近のデバイス」を許可してください");
    }

    // ---- ファイル ----
    @Override
    protected void onActivityResult(int code, int result, Intent intent) {
        final Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
        final byte[] out = pendingSave;
        if (code == REQ_SAVE) pendingSave = null;
        if (uri == null) return;
        if (code == REQ_SAVE && out == null) {
            emit("saved", "ok", false, "error", "保存できませんでした。もう一度書き出してください");
            return;
        }
        final boolean saving = code == REQ_SAVE;
        new Thread("file-io") {
            @Override
            public void run() {
                if (saving) writeTo(uri, out);
                else readFrom(uri);
            }
        }.start();
    }

    private void writeTo(Uri uri, byte[] data) {
        try (OutputStream o = getContentResolver().openOutputStream(uri, "wt")) {
            if (o == null) throw new IOException("保存先を開けません");
            o.write(data);
        } catch (IOException | RuntimeException e) {
            emit("saved", "ok", false, "error", "保存できませんでした: " + e.getMessage());
            return;
        }
        emit("saved", "ok", true);
    }

    private void readFrom(Uri uri) {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("ファイルを開けません");
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) {
                b.write(buf, 0, n);
                if (b.size() > MAX_IMPORT) throw new IOException("ファイルが大きすぎます");
            }
        } catch (IOException | RuntimeException e) {
            emit("file", "error", "読み込めませんでした: " + e.getMessage());
            return;
        }
        emit("file", "name", nameOf(uri), "b64", Base64.encodeToString(b.toByteArray(), Base64.NO_WRAP));
    }

    private String nameOf(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (RuntimeException ignored) {
            // 名前が取れなくても読み込みは続ける
        }
        return "";
    }

    private void launch(final Intent intent, final int code) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivityForResult(intent, code);
                } catch (android.content.ActivityNotFoundException e) {
                    emit("saved", "ok", false, "error", "この端末ではファイル選択を開けません");
                }
            }
        });
    }

    /** JavaScript から呼ぶ。UIスレッドとは別のスレッドで動く。 */
    private final class Bridge {
        private AtomicFile file(String key) {
            if (!key.matches("[A-Za-z0-9-]{1,64}")) throw new IllegalArgumentException("key");
            return new AtomicFile(new File(getFilesDir(), key + ".json"));
        }

        @JavascriptInterface
        public String read(String key) {
            try {
                return new String(file(key).readFully(), StandardCharsets.UTF_8);
            } catch (IOException e) {
                return "";
            }
        }

        /** 途中で電源が落ちても前回の内容が残るように置き換える */
        @JavascriptInterface
        public boolean write(String key, String value) {
            AtomicFile f = file(key);
            FileOutputStream o = null;
            try {
                o = f.startWrite();
                o.write(value.getBytes(StandardCharsets.UTF_8));
                f.finishWrite(o);
                return true;
            } catch (IOException e) {
                if (o != null) f.failWrite(o);
                return false;
            }
        }

        @JavascriptInterface
        public void remove(String key) {
            file(key).delete();
        }

        @JavascriptInterface
        public String list() {
            JSONArray a = new JSONArray();
            String[] names = getFilesDir().list();
            if (names != null) {
                java.util.Arrays.sort(names);
                for (String n : names) if (n.startsWith("job-") && n.endsWith(".json")) a.put(n.substring(0, n.length() - 5));
            }
            return a.toString();
        }

        @JavascriptInterface
        public void saveFile(String name, String mime, String b64) {
            pendingSave = Base64.decode(b64, Base64.DEFAULT);
            launch(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name), REQ_SAVE);
        }

        @JavascriptInterface
        public void openFile() {
            launch(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), REQ_OPEN);
        }

        @JavascriptInterface
        public String version() {
            return updater.current().versionName;
        }

        @JavascriptInterface
        public void checkUpdate(boolean quiet) {
            updater.check(quiet);
        }

        @JavascriptInterface
        public void installUpdate() {
            updater.install();
        }

        @JavascriptInterface
        public void openUpdatePage() {
            updater.openInBrowser();
        }

        @JavascriptInterface
        public String readLog() {
            return rxLog.read();
        }

        @JavascriptInterface
        public void clearLog() {
            rxLog.clear();
        }

        @JavascriptInterface
        public void addLog(String line) {
            rxLog.add(line);
        }

        @JavascriptInterface
        public void share(String title, String text) {
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text);
            startActivity(Intent.createChooser(send, title));
        }

        @JavascriptInterface
        public void btDevices() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    sendDevices();
                }
            });
        }

        @JavascriptInterface
        public void btOpen(String address) {
            if (serial != null) serial.open(address);
        }

        @JavascriptInterface
        public void btClose() {
            if (serial != null) serial.close();
        }
    }
}
