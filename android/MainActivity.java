package com.freebuff.fingerwindow;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;

/**
 * Thin Android shell around the web app in assets/.
 * A tiny local HTTP server on 127.0.0.1 serves the assets, so the page runs as
 * a secure origin and the WebView allows camera access (getUserMedia).
 */
public class MainActivity extends Activity {
    private static final int REQ_CAM = 42;
    private WebView web;
    private AssetServer server;
    private PermissionRequest pendingPermission;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.BLACK);

        if (checkSelfPermission(android.Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.CAMERA}, REQ_CAM);
        }

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return false;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                            request.grant(request.getResources());
                        } else {
                            pendingPermission = request;
                            requestPermissions(new String[]{android.Manifest.permission.CAMERA}, REQ_CAM);
                        }
                    }
                });
            }
        });

        setContentView(web);
        try {
            server = new AssetServer(getAssets());
            server.start();
            web.loadUrl("http://127.0.0.1:" + server.getPort() + "/index.html");
        } catch (IOException e) {
            web.loadData("<body style='background:#111;color:#fff;font-family:sans-serif'><h2>Startfehler</h2><p>" + e + "</p></body>", "text/html", "utf-8");
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != REQ_CAM) return;
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (pendingPermission != null) {
            if (granted) pendingPermission.grant(pendingPermission.getResources());
            else pendingPermission.deny();
            pendingPermission = null;
        } else if (granted && web != null) {
            web.reload();
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        if (server != null) server.close();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        moveTaskToBack(true);
    }
}

/** Minimal static file server for /android_asset on 127.0.0.1. */
class AssetServer extends Thread {
    private final AssetManager assets;
    private final ServerSocket socket;

    AssetServer(AssetManager assets) throws IOException {
        this.assets = assets;
        this.socket = new ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"));
        setDaemon(true);
    }

    int getPort() {
        return socket.getLocalPort();
    }

    void close() {
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    @Override
    public void run() {
        while (!socket.isClosed()) {
            try {
                Socket client = socket.accept();
                try {
                    handle(client);
                } finally {
                    try {
                        client.close();
                    } catch (IOException ignored) {
                    }
                }
            } catch (IOException e) {
                // server closed or one bad request: keep serving
            }
        }
    }

    private void handle(Socket client) throws IOException {
        InputStream in = client.getInputStream();
        OutputStream out = client.getOutputStream();
        StringBuilder line = new StringBuilder();
        int c;
        // request line: "GET /path?query HTTP/1.1"
        while ((c = in.read()) != -1 && c != '\n') {
            if (c != '\r') line.append((char) c);
            if (line.length() > 4096) break;
        }
        // drain the headers
        int state = 0;
        while (state < 4 && (c = in.read()) != -1) {
            if ((state == 0 || state == 2) && c == '\r') state++;
            else if ((state == 1 || state == 3) && c == '\n') state++;
            else state = (c == '\r') ? 1 : 0;
        }
        String path = "index.html";
        String req = line.toString();
        if (req.startsWith("GET ")) {
            String p = req.substring(4).trim();
            int sp = p.indexOf(' ');
            if (sp >= 0) p = p.substring(0, sp);
            int q = p.indexOf('?');
            if (q >= 0) p = p.substring(0, q);
            if (p.endsWith("/") || p.isEmpty()) p = p + "index.html";
            if (p.startsWith("/")) p = p.substring(1);
            path = p;
        }
        byte[] body = null;
        InputStream fis = null;
        try {
            fis = assets.open(path);
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[32768];
            int n;
            while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
            body = bos.toByteArray();
        } catch (IOException notFound) {
            body = null;
        } finally {
            if (fis != null) try {
                fis.close();
            } catch (IOException ignored) {
            }
        }
        if (body == null) {
            String msg = "not found";
            out.write(("HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: " + msg.length() + "\r\nConnection: close\r\n\r\n" + msg).getBytes("UTF-8"));
        } else {
            out.write(("HTTP/1.1 200 OK\r\nContent-Type: " + mimeOf(path) + "\r\nContent-Length: " + body.length + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
            out.write(body);
        }
        out.flush();
    }

    private static String mimeOf(String p) {
        String s = p.toLowerCase();
        if (s.endsWith(".html")) return "text/html; charset=utf-8";
        if (s.endsWith(".js") || s.endsWith(".mjs")) return "text/javascript; charset=utf-8";
        if (s.endsWith(".css")) return "text/css; charset=utf-8";
        if (s.endsWith(".wasm")) return "application/wasm";
        if (s.endsWith(".png")) return "image/png";
        if (s.endsWith(".svg")) return "image/svg+xml";
        if (s.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }
}
