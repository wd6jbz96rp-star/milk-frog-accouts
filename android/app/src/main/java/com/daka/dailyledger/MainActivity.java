package com.daka.dailyledger;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends Activity {

    private static final String APP_HOST = "app.local";
    private static final String START_URL = "https://app.local/index.html";
    private static final int REQ_FILE = 1001;
    private static final int REQ_NOTIFICATIONS = 1002;
    private static final String UI_PREFS = "dka_ui";
    private static final String KEY_NOTIFICATION_PERMISSION_ASKED = "notification_permission_asked";

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // 资源来自 APK assets；升级后必须拿到新 JS，不能被 WebView 缓存住旧版本
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        webView.clearCache(true);

        WebView.setWebContentsDebuggingEnabled(false);
        webView.addJavascriptInterface(new NativeBridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return serveAsset(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return uri == null || !APP_HOST.equals(uri.getHost());
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;
                try {
                    // 备份文件扩展名（.json/.csv）在不同文件管理器里的 MIME 类型不统一，
                    // 这里统一显示所有文件，具体格式由应用自身校验。
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    startActivityForResult(Intent.createChooser(intent, "选择备份文件"), REQ_FILE);
                    return true;
                } catch (Exception err) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
            }
        });

        applySystemBars(false);
        webView.loadUrl(START_URL);
    }

    @Override
    protected void onResume() {
        super.onResume();
        ListenerBindingHelper.ensureAndRebind(this);
        if (NotificationCaptureStore.isEnabled(this)
                && ListenerBindingHelper.hasNotificationAccess(this)) {
            KeepAliveService.start(this);
            requestNotificationPermissionIfNeeded();
        }
        final WebView view = webView;
        if (view != null) {
            view.post(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) {
                        webView.evaluateJavascript("window.dispatchEvent(new Event('dka:resume'))", null);
                    }
                }
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIFICATIONS && grantResults != null && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED
                && NotificationCaptureStore.isEnabled(this)) {
            KeepAliveService.start(this);
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        SharedPreferences prefs = getSharedPreferences(UI_PREFS, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_NOTIFICATION_PERMISSION_ASKED, false)) return;
        prefs.edit().putBoolean(KEY_NOTIFICATION_PERMISSION_ASKED, true).apply();
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (isFinishing() || isDestroyed()) return;
                requestPermissions(
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_NOTIFICATIONS);
            }
        });
    }

    private WebResourceResponse serveAsset(Uri uri) {
        if (uri == null || !APP_HOST.equals(uri.getHost())) {
            return null;
        }
        String path = uri.getPath();
        if (path == null || path.isEmpty() || "/".equals(path)) {
            path = "/index.html";
        }
        if (path.startsWith("/")) {
            path = path.substring(1);
        }
        if (path.isEmpty() || path.contains("..") || path.startsWith("/")) {
            return notFound();
        }
        try {
            InputStream stream = getAssets().open("www/" + path);
            String mime = mimeTypeOf(path);
            String encoding = isTextMime(mime) ? "UTF-8" : null;
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store, no-cache, must-revalidate");
            headers.put("Pragma", "no-cache");
            return new WebResourceResponse(mime, encoding, 200, "OK", headers, stream);
        } catch (IOException err) {
            return notFound();
        }
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse(
                "text/plain",
                "UTF-8",
                404,
                "Not Found",
                null,
                new ByteArrayInputStream("Not Found".getBytes(StandardCharsets.UTF_8)));
    }

    private static boolean isTextMime(String mime) {
        return mime.startsWith("text/")
                || mime.contains("json")
                || mime.contains("javascript")
                || mime.contains("xml");
    }

    private static String mimeTypeOf(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".js")) return "text/javascript";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".webmanifest")) return "application/manifest+json";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".ico")) return "image/x-icon";
        String ext = MimeTypeMap.getFileExtensionFromUrl(path);
        String mime = ext == null ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mime == null ? "application/octet-stream" : mime;
    }

    private void applySystemBars(boolean dark) {
        int color = Color.parseColor(dark ? "#211C18" : "#FBF6EE");
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (dark) {
            flags &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        } else {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        decor.setSystemUiVisibility(flags);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQ_FILE) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        Uri[] results = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                results = new Uri[count];
                for (int i = 0; i < count; i += 1) {
                    results[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }
        if (fileCallback != null) {
            fileCallback.onReceiveValue(results);
            fileCallback = null;
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidBridge");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private class NativeBridge {

        @JavascriptInterface
        public boolean saveTextFile(String fileName, String mimeType, String content) {
            if (fileName == null || content == null) {
                return false;
            }
            String safeName = fileName.replace('/', '_').replace('\\', '_').trim();
            if (safeName.isEmpty()) {
                safeName = "每日记账导出.txt";
            }
            String cleanMime = mimeType == null ? "text/plain" : mimeType.split(";")[0].trim();
            if (cleanMime.isEmpty()) {
                cleanMime = "text/plain";
            }
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
            values.put(MediaStore.Downloads.MIME_TYPE, cleanMime);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = null;
            try {
                uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    return false;
                }
                try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                    if (out == null) {
                        return false;
                    }
                    out.write(content.getBytes(StandardCharsets.UTF_8));
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                getContentResolver().update(uri, values, null, null);
                return true;
            } catch (Exception err) {
                if (uri != null) {
                    try {
                        getContentResolver().delete(uri, null, null);
                    } catch (Exception ignored) {
                        // ignore
                    }
                }
                return false;
            }
        }

        @JavascriptInterface
        public void setDarkMode(final boolean dark) {
            runOnUiThread(() -> applySystemBars(dark));
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }

        @JavascriptInterface
        public boolean notificationAccessEnabled() {
            try {
                String flat = Settings.Secure.getString(
                        getContentResolver(),
                        "enabled_notification_listeners");
                return flat != null && flat.contains(getPackageName());
            } catch (Exception err) {
                return false;
            }
        }

        @JavascriptInterface
        public void openNotificationAccessSettings() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception err) {
                        try {
                            startActivity(new Intent(Settings.ACTION_SETTINGS));
                        } catch (Exception ignored) {
                            /* 系统设置不可用时忽略 */
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void setCaptureEnabled(boolean enabled) {
            NotificationCaptureStore.setEnabled(MainActivity.this, enabled);
            if (enabled) {
                ListenerBindingHelper.ensureAndRebind(MainActivity.this);
                KeepAliveService.start(MainActivity.this);
                requestNotificationPermissionIfNeeded();
            } else {
                KeepAliveService.stop(MainActivity.this);
            }
        }

        @JavascriptInterface
        public void setCaptureAllApps(boolean enabled) {
            NotificationCaptureStore.setExtended(MainActivity.this, enabled);
        }

        @JavascriptInterface
        public String captureStatus() {
            try {
                JSONObject out = new JSONObject(NotificationCaptureStore.status(MainActivity.this));
                out.put("permissionGranted", notificationAccessEnabled());
                out.put("connected", LedgerNotificationListener.isConnected());
                out.put("componentEnabled", ListenerBindingHelper.isComponentEnabled(MainActivity.this));
                out.put("lastRebindAt", ListenerBindingHelper.lastRebindAt(MainActivity.this));
                out.put("lastCheckAt", ListenerBindingHelper.lastCheckAt(MainActivity.this));
                out.put("lastRebindError", ListenerBindingHelper.lastRebindError(MainActivity.this));
                out.put("keepAliveRunning", KeepAliveService.isRunning());
                out.put("notificationPermission", Build.VERSION.SDK_INT < 33
                        || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        == PackageManager.PERMISSION_GRANTED);
                out.put("manufacturer", Build.MANUFACTURER);
                out.put("model", Build.MODEL);
                out.put("sdkInt", Build.VERSION.SDK_INT);
                return out.toString();
            } catch (Exception err) {
                return NotificationCaptureStore.status(MainActivity.this);
            }
        }

        @JavascriptInterface
        public void repairListener() {
            ListenerBindingHelper.ensureAndRebind(MainActivity.this);
            KeepAliveService.start(MainActivity.this);
        }

        @JavascriptInterface
        public void forceRebind() {
            ListenerBindingHelper.forceRebind(MainActivity.this);
            KeepAliveService.start(MainActivity.this);
        }

        @JavascriptInterface
        public void startKeepAlive() {
            KeepAliveService.start(MainActivity.this);
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(
                                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.parse("package:" + getPackageName()));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception ignored) {
                        /* ignore */
                    }
                }
            });
        }

        @JavascriptInterface
        public void openBatterySettings() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                    } catch (Exception err) {
                        try {
                            startActivity(new Intent(
                                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                    Uri.parse("package:" + getPackageName())));
                        } catch (Exception ignored) {
                            /* ignore */
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public String pullCaptures() {
            return NotificationCaptureStore.pull(MainActivity.this);
        }

        @JavascriptInterface
        public boolean ackCaptures(String idsJson) {
            try {
                JSONArray array = new JSONArray(idsJson == null ? "[]" : idsJson);
                Set<String> ids = new HashSet<>();
                for (int i = 0; i < array.length(); i += 1) {
                    String id = array.optString(i, "");
                    if (!id.isEmpty()) ids.add(id);
                }
                NotificationCaptureStore.ack(MainActivity.this, ids);
                return true;
            } catch (Exception err) {
                return false;
            }
        }

        @JavascriptInterface
        public void clearCaptures() {
            NotificationCaptureStore.clear(MainActivity.this);
        }

        @JavascriptInterface
        public String pullNotificationLog() {
            return NotificationCaptureStore.pullLog(MainActivity.this);
        }

        @JavascriptInterface
        public void clearNotificationLog() {
            NotificationCaptureStore.clearLog(MainActivity.this);
        }

        @JavascriptInterface
        public void resetDiagnostics() {
            NotificationCaptureStore.resetDiagnostics(MainActivity.this);
        }

        @JavascriptInterface
        public boolean injectTestCapture() {
            try {
                if (!NotificationCaptureStore.isEnabled(MainActivity.this)) return false;
                JSONObject item = new JSONObject();
                long now = System.currentTimeMillis();
                String key = "dka-test-" + now;
                item.put("id", key);
                item.put("packageName", "com.tencent.mm");
                item.put("appName", "微信");
                item.put("title", "微信支付");
                item.put("text", "微信支付凭证：向“美团”付款 25.80元，支付成功");
                item.put("postedAt", now);
                item.put("key", key);
                item.put("channelId", "dka-test");
                item.put("groupSummary", false);
                return NotificationCaptureStore.enqueue(MainActivity.this, item);
            } catch (Exception err) {
                return false;
            }
        }

        @JavascriptInterface
        public void requestRebind() {
            ListenerBindingHelper.ensureAndRebind(MainActivity.this);
            KeepAliveService.start(MainActivity.this);
        }
    }
}
