package com.nacho.visionhome;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Bundle;
import android.view.Surface;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Spatial Home: muestra la pagina del menu dentro de un WebView a pantalla completa.
 * La camara trasera y el seguimiento de manos corren en la pagina; aqui solo se sirven los archivos
 * de la app y se entrega la orientacion de la cabeza (giroscopio del celular).
 */
public class MainActivity extends Activity implements SensorEventListener {

    private static final String HOST = "appassets.androidplatform.net";

    private WebView web;
    private SensorManager sm;
    private Sensor rotSensor;
    private final float[] rot = new float[]{1, 0, 0, 0, 1, 0, 0, 0, 1};
    private final float[] tmp = new float[9];
    private final float[] vec4 = new float[4];
    private final Object lock = new Object();
    private volatile boolean hasPose = false;
    private PermissionRequest pendingCam;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        sm = (SensorManager) getSystemService(SENSOR_SERVICE);
        rotSensor = sm.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR);
        if (rotSensor == null) rotSensor = sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request.getUrl() == null || !HOST.equals(request.getUrl().getHost())) {
                    return super.shouldInterceptRequest(view, request);
                }
                return serveAsset(request.getUrl().getPath());
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        boolean cam = false;
                        for (String r : request.getResources()) {
                            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) cam = true;
                        }
                        if (!cam) { request.deny(); return; }
                        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                        } else {
                            if (pendingCam != null) pendingCam.deny();
                            pendingCam = request;
                            requestPermissions(new String[]{Manifest.permission.CAMERA}, 77);
                        }
                    }
                });
            }
        });

        web.addJavascriptInterface(new Object() {
            /** Orientacion de la camara virtual: 9 numeros (ejes X, Y y Z de la vista, en coordenadas de la escena 3D). */
            @JavascriptInterface
            public String pose() {
                return currentPose();
            }
        }, "VH");

        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, 77);
        }

        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code == 77 && pendingCam != null) {
            if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) {
                pendingCam.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else {
                pendingCam.deny();
            }
            pendingCam = null;
        }
    }

    private WebResourceResponse serveAsset(String path) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-store");
        if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
        if (path.startsWith("/")) path = path.substring(1);
        if (path.contains("..")) {
            return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", headers, new ByteArrayInputStream(new byte[0]));
        }
        try {
            InputStream in = getAssets().open(path);
            return new WebResourceResponse(mimeOf(path), null, 200, "OK", headers, in);
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers, new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String mimeOf(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    // ---- orientacion de la cabeza ----

    @Override
    public void onSensorChanged(SensorEvent e) {
        float[] v = e.values;
        if (v.length > 4) {
            System.arraycopy(v, 0, vec4, 0, 4);
            v = vec4;
        }
        synchronized (lock) {
            SensorManager.getRotationMatrixFromVector(tmp, v);
            System.arraycopy(tmp, 0, rot, 0, 9);
        }
        hasPose = true;
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) { }

    private String currentPose() {
        if (!hasPose) return "";
        float[] r = new float[9];
        synchronized (lock) { System.arraycopy(rot, 0, r, 0, 9); }

        // Ejes de la pantalla (derecha, arriba, hacia el usuario) expresados en el sistema del celular
        float[][] ax;
        int rotation = getWindowManager().getDefaultDisplay().getRotation();
        if (rotation == Surface.ROTATION_90) {
            // celular girado a la izquierda (arriba del celular a la izquierda)
            ax = new float[][]{{0, -1, 0}, {1, 0, 0}, {0, 0, 1}};
        } else {
            // celular girado a la derecha (arriba del celular a la derecha)
            ax = new float[][]{{0, 1, 0}, {-1, 0, 0}, {0, 0, 1}};
        }

        StringBuilder sb = new StringBuilder();
        for (int k = 0; k < 3; k++) {
            float a = ax[k][0], b = ax[k][1], c = ax[k][2];
            // al mundo (x este, y norte, z arriba)
            float wx = r[0] * a + r[1] * b + r[2] * c;
            float wy = r[3] * a + r[4] * b + r[5] * c;
            float wz = r[6] * a + r[7] * b + r[8] * c;
            // a la escena 3D (x derecha, y arriba, z hacia atras)
            if (k > 0) sb.append(',');
            sb.append(wx).append(',').append(wz).append(',').append(-wy);
        }
        return sb.toString();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (rotSensor != null) sm.registerListener(this, rotSensor, SensorManager.SENSOR_DELAY_GAME);
        web.onResume();
    }

    @Override
    protected void onPause() {
        super.onPause();
        sm.unregisterListener(this);
        web.onPause();
    }
}
