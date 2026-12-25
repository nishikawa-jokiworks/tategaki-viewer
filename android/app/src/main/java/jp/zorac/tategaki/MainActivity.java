package jp.zorac.tategaki;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * 縦書きビューアー本体。
 * 本文表示は assets/www のHTML/CSS/JSをWebViewで表示する。
 * https://tategaki.local/ を横取りしてアセットを返すことで、
 * localStorage / IndexedDB（しおりと最後の本）がアプリ内に保存される。
 */
public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final String HOST = "tategaki.local";
    private static final int MAX_FILE_BYTES = 40 * 1024 * 1024;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private volatile String pendingFileJson;
    private volatile boolean pageLoaded;

    public class Bridge {
        @JavascriptInterface
        public String consumePendingFile() {
            String json = pendingFileJson;
            pendingFileJson = null;
            return json;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
        getWindow().setStatusBarColor(Color.parseColor("#F7F1E1"));
        getWindow().setNavigationBarColor(Color.parseColor("#F7F1E1"));
        getWindow().setBackgroundDrawable(
                new android.graphics.drawable.ColorDrawable(Color.parseColor("#F7F1E1")));
        try {
            // Android 11以降: 画面端までコンテンツを広げる（古い端末では何もしない）
            getWindow().getClass()
                    .getMethod("setDecorFitsSystemWindows", boolean.class)
                    .invoke(getWindow(), false);
        } catch (Exception ignored) {
        }
        try {
            // 切り欠き（ノッチ）領域まで広げる。1 = SHORT_EDGES
            WindowManager.LayoutParams attrs = getWindow().getAttributes();
            attrs.getClass().getField("layoutInDisplayCutoutMode").setInt(attrs, 1);
            getWindow().setAttributes(attrs);
        } catch (Exception ignored) {
        }
        hideNavigationBar();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#F7F1E1"));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setTextZoom(100);

        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!HOST.equals(uri.getHost())) {
                    return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
                            null, new ByteArrayInputStream(new byte[0]));
                }
                String path = uri.getPath();
                if (path == null || path.equals("/")) path = "/index.html";
                String assetPath = "www" + path;
                try {
                    InputStream stream = getAssets().open(assetPath);
                    return new WebResourceResponse(mimeType(path), "utf-8", stream);
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            null, new ByteArrayInputStream("not found".getBytes(StandardCharsets.UTF_8)));
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (HOST.equals(uri.getHost())) return false;
                // 提供元サイトなどの外部リンクはブラウザで開く
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageLoaded = true;
                if (pendingFileJson != null) notifyPendingFile();
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                Intent intent = params.createIntent();
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES,
                        new String[]{"text/plain", "application/zip", "application/x-zip-compressed"});
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        setContentView(webView);
        handleIntent(getIntent());
        webView.loadUrl("https://" + HOST + "/index.html");
    }

    /**
     * 上のステータスバーと下のナビゲーションバーを消す。
     * 端からスワイプすると一時的に出る。時刻は画面左上の時計表示で代用する。
     * Android 11以降のWindowInsetsControllerは使わない。参照するだけで
     * Android 10以前（Teclast P20HDなど）で起動時に落ちるため、
     * 全バージョンで動く旧方式のフラグだけを使う。
     */
    private void hideNavigationBar() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideNavigationBar();
    }

    private String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    /** 他のアプリからtxt/zipを開く・共有された場合に受け取る。 */
    private void handleIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (uri == null) return;
        final Uri target = uri;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    String name = displayName(target);
                    byte[] bytes = readAll(target);
                    JSONObject json = new JSONObject();
                    json.put("name", name);
                    json.put("size", bytes.length);
                    json.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                    pendingFileJson = json.toString();
                    if (pageLoaded) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                notifyPendingFile();
                            }
                        });
                    }
                } catch (Exception ignored) {
                    // 読めないファイルは無視して通常起動する
                }
            }
        }).start();
    }

    private void notifyPendingFile() {
        webView.evaluateJavascript(
                "window.__tategakiOpenPending && window.__tategakiOpenPending()", null);
    }

    private String displayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.isEmpty()) return name;
                }
            }
        } catch (Exception ignored) {
        }
        String segment = uri.getLastPathSegment();
        return segment != null ? segment : "book.txt";
    }

    private byte[] readAll(Uri uri) throws IOException {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("open failed");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_FILE_BYTES) throw new IOException("too large");
            }
            return out.toByteArray();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER_REQUEST || filePathCallback == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                result = new Uri[]{data.getClipData().getItemAt(0).getUri()};
            } else if (data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
        }
        filePathCallback.onReceiveValue(result);
        filePathCallback = null;
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        // 音量キーでページ送り（下=次へ、上=前へ）
        if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
            dispatchKey("ArrowLeft");
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
            dispatchKey("ArrowRight");
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    private void dispatchKey(String key) {
        webView.evaluateJavascript(
                "document.dispatchEvent(new KeyboardEvent('keydown',{key:'" + key + "'}))", null);
    }

    @Override
    public void onBackPressed() {
        webView.evaluateJavascript(
                "window.__tategakiBack ? window.__tategakiBack() : false",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if (!"true".equals(value)) finish();
                    }
                });
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
