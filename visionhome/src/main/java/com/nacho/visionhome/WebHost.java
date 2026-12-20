package com.nacho.visionhome;

import android.app.Activity;
import android.app.Presentation;
import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.ColorDrawable;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.view.Display;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.Map;

/**
 * Corre un WebView (Chromium) en una pantalla virtual propia de la app, sin permisos especiales.
 * Cada cuadro de esa pantalla se copia a memoria y la pagina del menu lo pide ("/webframe") para
 * mostrarlo como una ventana dentro de la escena 3D. Los toques llegan desde las manos.
 */
final class WebHost {

    static final int W = 960, H = 540, DPI = 280;
    private static final int RING = 4;

    private final Activity act;
    private final Object lock = new Object();
    private final byte[][] bufs = new byte[RING][];
    private int bufIdx = -1;
    private int seq = 0;

    private VirtualDisplay vd;
    private ImageReader reader;
    private Presentation pres;
    private WebView web;
    private FrameLayout layout;
    private HandlerThread ht;
    private Handler bg;
    private long downTime = 0;
    private View customView;
    private WebChromeClient.CustomViewCallback customCb;
    private volatile String error = "";

    WebHost(Activity a) { act = a; }

    String error() { return error; }

    /** Abre la pantalla virtual (si no existe) y carga la direccion. */
    void start(final String url) {
        act.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    if (web == null) create();
                    web.loadUrl(url);
                    error = "";
                } catch (Throwable t) {
                    error = t.toString();
                    stopOnUi();
                }
            }
        });
    }

    void stop() {
        act.runOnUiThread(new Runnable() { @Override public void run() { stopOnUi(); } });
    }

    void command(final String cmd) {
        act.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (web == null) return;
                if ("back".equals(cmd)) { if (customView != null) hideCustom(); else if (web.canGoBack()) web.goBack(); }
                else if ("reload".equals(cmd)) web.reload();
            }
        });
    }

    /** action: 0 = apoyar, 1 = mover, 2 = soltar; nx y ny van de 0 a 1 dentro de la pagina. */
    void touch(final int action, final float nx, final float ny) {
        act.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (web == null) return;
                long now = SystemClock.uptimeMillis();
                if (action == 0) downTime = now;
                int type = action == 0 ? MotionEvent.ACTION_DOWN : action == 2 ? MotionEvent.ACTION_UP : action == 3 ? MotionEvent.ACTION_CANCEL : MotionEvent.ACTION_MOVE;
                float x = Math.max(0f, Math.min(1f, nx)) * (W - 1), y = Math.max(0f, Math.min(1f, ny)) * (H - 1);
                MotionEvent ev = MotionEvent.obtain(downTime, now, type, x, y, 0);
                ev.setSource(InputDevice.SOURCE_TOUCHSCREEN);
                View target = customView != null ? customView : web;
                target.dispatchTouchEvent(ev);
                ev.recycle();
            }
        });
    }

    // ------------------------------------------------------------------ cuadros

    /** Respuesta a /webframe?after=N: espera un cuadro mas nuevo que N (hasta 300 ms). */
    WebResourceResponse frame(int after) {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        byte[] data = null;
        int s;
        synchronized (lock) {
            long end = SystemClock.uptimeMillis() + 300;
            while ((seq <= after || bufIdx < 0) && SystemClock.uptimeMillis() < end) {
                try { lock.wait(60); } catch (InterruptedException e) { break; }
            }
            s = seq;
            if (seq > after && bufIdx >= 0) data = bufs[bufIdx];
        }
        if (data == null) {
            return new WebResourceResponse("application/octet-stream", null, 204, "No Content", h, new ByteArrayInputStream(new byte[0]));
        }
        h.put("X-Seq", String.valueOf(s));
        h.put("X-W", String.valueOf(W));
        h.put("X-H", String.valueOf(H));
        return new WebResourceResponse("application/octet-stream", null, 200, "OK", h, new ByteArrayInputStream(data));
    }

    private void onImage(ImageReader r) {
        Image img = null;
        try {
            img = r.acquireLatestImage();
            if (img == null) return;
            Image.Plane p = img.getPlanes()[0];
            ByteBuffer b = p.getBuffer();
            int rs = p.getRowStride();
            int next;
            synchronized (lock) { next = (bufIdx + 1) % RING; }
            if (bufs[next] == null) bufs[next] = new byte[W * H * 4];
            byte[] dst = bufs[next];
            if (rs == W * 4) {
                b.position(0);
                b.get(dst, 0, W * H * 4);
            } else {
                for (int y = 0; y < H; y++) {
                    b.position(y * rs);
                    b.get(dst, y * W * 4, W * 4);
                }
            }
            synchronized (lock) { bufIdx = next; seq++; lock.notifyAll(); }
        } catch (Throwable t) {
            error = "cuadro: " + t;
        } finally {
            if (img != null) img.close();
        }
    }

    // ------------------------------------------------------------------ creacion

    private final class Pres extends Presentation {
        Pres(Context c, Display d) { super(c, d); }

        @Override
        protected void onCreate(Bundle b) {
            super.onCreate(b);
            if (getWindow() != null) getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));
            layout = new FrameLayout(getContext());
            web = new WebView(getContext());
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false);
            s.setLoadWithOverviewMode(false);
            s.setUseWideViewPort(false);
            CookieManager.getInstance().setAcceptCookie(true);
            CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
            web.setBackgroundColor(Color.BLACK);
            web.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    Uri u = r.getUrl();
                    String sc = u == null ? "" : String.valueOf(u.getScheme());
                    // las direcciones que abririan otra app (intent:, market:, etc.) se ignoran para no salir del visor
                    return !(sc.equals("http") || sc.equals("https") || sc.equals("about") || sc.equals("data") || sc.equals("blob"));
                }
            });
            web.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onShowCustomView(View view, CustomViewCallback cb) {
                    if (customView != null) { cb.onCustomViewHidden(); return; }
                    customView = view; customCb = cb;
                    layout.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                    web.setVisibility(View.INVISIBLE);
                }

                @Override
                public void onHideCustomView() { hideCustom(); }

                @Override
                public void onPermissionRequest(PermissionRequest request) {
                    // video protegido (Netflix y similares) si el sistema lo ofrece; camara y microfono no
                    java.util.ArrayList<String> ok = new java.util.ArrayList<>();
                    for (String res : request.getResources()) {
                        if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(res)) ok.add(res);
                    }
                    if (ok.isEmpty()) request.deny(); else request.grant(ok.toArray(new String[0]));
                }
            });
            layout.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            setContentView(layout, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
    }

    private void hideCustom() {
        if (customView == null) return;
        layout.removeView(customView);
        customView = null;
        if (customCb != null) { try { customCb.onCustomViewHidden(); } catch (Throwable ignored) { } customCb = null; }
        if (web != null) web.setVisibility(View.VISIBLE);
    }

    private void create() {
        synchronized (lock) { seq = 0; bufIdx = -1; }
        ht = new HandlerThread("webcap");
        ht.start();
        bg = new Handler(ht.getLooper());
        reader = ImageReader.newInstance(W, H, PixelFormat.RGBA_8888, 3);
        reader.setOnImageAvailableListener(new ImageReader.OnImageAvailableListener() {
            @Override public void onImageAvailable(ImageReader r) { onImage(r); }
        }, bg);
        DisplayManager dm = (DisplayManager) act.getSystemService(Context.DISPLAY_SERVICE);
        int flags = DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION | DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY;
        vd = dm.createVirtualDisplay("spatialweb", W, H, DPI, reader.getSurface(), flags);
        if (vd == null) throw new IllegalStateException("no se pudo crear la pantalla virtual");
        pres = new Pres(act, vd.getDisplay());
        pres.show();
    }

    private void stopOnUi() {
        try { hideCustom(); } catch (Throwable ignored) { }
        try { if (web != null) { web.loadUrl("about:blank"); web.onPause(); } } catch (Throwable ignored) { }
        try { if (pres != null) pres.dismiss(); } catch (Throwable ignored) { }
        try { if (web != null) web.destroy(); } catch (Throwable ignored) { }
        try { if (vd != null) vd.release(); } catch (Throwable ignored) { }
        try { if (reader != null) reader.close(); } catch (Throwable ignored) { }
        try { if (ht != null) ht.quitSafely(); } catch (Throwable ignored) { }
        web = null; pres = null; vd = null; reader = null; ht = null; bg = null; layout = null;
        synchronized (lock) { seq = 0; bufIdx = -1; lock.notifyAll(); }
    }
}
