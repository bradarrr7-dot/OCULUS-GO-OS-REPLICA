package com.nacho.visionhome;

import android.Manifest;
import android.app.Activity;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Size;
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
import java.io.ByteArrayOutputStream;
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
    private WebHost webHost;
    private ArHost arHost;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        sm = (SensorManager) getSystemService(SENSOR_SERVICE);
        rotSensor = sm.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR);
        if (rotSensor == null) rotSensor = sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);

        web = new WebView(this);
        setContentView(web);
        webHost = new WebHost(this);
        arHost = new ArHost(this);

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
                String path = request.getUrl().getPath();
                if (path != null && path.equals("/arframe")) {
                    int after = 0;
                    try { after = Integer.parseInt(request.getUrl().getQueryParameter("after")); } catch (Throwable ignored) { }
                    return arHost.frame(after);
                }
                if (path != null && path.equals("/webframe")) {
                    int after = 0;
                    try { after = Integer.parseInt(request.getUrl().getQueryParameter("after")); } catch (Throwable ignored) { }
                    return webHost.frame(after);
                }
                if (path != null && path.startsWith("/photo/")) {
                    return servePhoto(path.substring(7), request.getUrl().getQueryParameter("s"));
                }
                return serveAsset(path);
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

            /** Ventana web: abre una direccion en el navegador interno (pantalla virtual) */
            @JavascriptInterface
            public void webStart(String url) { if (url != null && url.startsWith("https://")) webHost.start(url); }

            /** 6DoF con ARCore: "ok", "sin_soporte", "instalar" o "error:..." */
            @JavascriptInterface
            public String arStart(boolean planes) { return arHost.start(planes); }
            @JavascriptInterface
            public void arPlanes(boolean on) { arHost.setPlanes(on); }

            @JavascriptInterface
            public void arStop() { arHost.stop(); }

            @JavascriptInterface
            public String arState() { return arHost.state(); }

            @JavascriptInterface
            public void webStop() { webHost.stop(); }

            /** action 0 apoyar, 1 mover, 2 soltar; x e y de 0 a 1 */
            @JavascriptInterface
            public void webTouch(int action, float x, float y) { webHost.touch(action, x, y); }

            @JavascriptInterface
            public void webCmd(String cmd) { webHost.command(cmd); }

            @JavascriptInterface
            public String webError() { return webHost.error(); }

            private ByteArrayOutputStream shotBuf;

            /** guardado de fotos de la camara: llegan en pedazos en base64 */
            @JavascriptInterface
            public void shotBegin() { shotBuf = new ByteArrayOutputStream(); }

            @JavascriptInterface
            public void shotChunk(String b64) {
                try { if (shotBuf != null) shotBuf.write(android.util.Base64.decode(b64, android.util.Base64.DEFAULT)); } catch (Throwable ignored) { }
            }

            @JavascriptInterface
            public String shotEnd() {
                try {
                    byte[] data = shotBuf == null ? new byte[0] : shotBuf.toByteArray();
                    shotBuf = null;
                    if (data.length < 1000) return "vacia";
                    String name = "SpatialHome_" + new java.text.SimpleDateFormat("yyyyMMdd_HHmmss", java.util.Locale.US).format(new java.util.Date()) + ".jpg";
                    android.content.ContentValues cv = new android.content.ContentValues();
                    cv.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                    cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    java.io.OutputStream os;
                    Uri uri = null;
                    if (Build.VERSION.SDK_INT >= 29) {
                        cv.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Spatial Home");
                        cv.put(MediaStore.Images.Media.IS_PENDING, 1);
                        uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                        if (uri == null) return "sin_uri";
                        os = getContentResolver().openOutputStream(uri);
                    } else {
                        java.io.File dir = new java.io.File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_PICTURES), "Spatial Home");
                        if (!dir.exists() && !dir.mkdirs()) return "sin_carpeta";
                        java.io.File f = new java.io.File(dir, name);
                        os = new java.io.FileOutputStream(f);
                        cv.put(MediaStore.Images.Media.DATA, f.getAbsolutePath());
                        uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                    }
                    if (os == null) return "sin_salida";
                    os.write(data); os.close();
                    if (Build.VERSION.SDK_INT >= 29 && uri != null) {
                        android.content.ContentValues done = new android.content.ContentValues();
                        done.put(MediaStore.Images.Media.IS_PENDING, 0);
                        getContentResolver().update(uri, done, null, null);
                    }
                    return "ok";
                } catch (Throwable t) { return String.valueOf(t); }
            }

            /** true si la app puede leer fotos (permiso completo o parcial) */
            @JavascriptInterface
            public boolean photoAccess() {
                return hasPhotoAccess();
            }

            @JavascriptInterface
            public int photoCount() {
                return queryPhotoCount();
            }

            /** ids de fotos (las mas nuevas primero), separados por coma */
            @JavascriptInterface
            public String photoIds(int offset, int n) {
                return queryPhotoIds(offset, n);
            }
        }, "VH");

        java.util.ArrayList<String> need = new java.util.ArrayList<>();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.CAMERA);
        for (String p : mediaPerms()) {
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) need.add(p);
        }
        if (!need.isEmpty()) requestPermissions(need.toArray(new String[0]), 77);

        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code == 77) {
            if (pendingCam != null) {
                boolean camOk = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
                if (camOk) pendingCam.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else pendingCam.deny();
                pendingCam = null;
            }
            web.post(new Runnable() {
                @Override public void run() { web.evaluateJavascript("window.__photosChanged && window.__photosChanged()", null); }
            });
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
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    // ---- fotos de la galeria ----

    private String[] mediaPerms() {
        if (Build.VERSION.SDK_INT >= 34) {
            return new String[]{"android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"};
        } else if (Build.VERSION.SDK_INT >= 33) {
            return new String[]{"android.permission.READ_MEDIA_IMAGES"};
        }
        return new String[]{Manifest.permission.READ_EXTERNAL_STORAGE};
    }

    private boolean hasPhotoAccess() {
        for (String p : mediaPerms()) {
            if (checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED) return true;
        }
        return false;
    }

    private Cursor openPhotoCursor(int offset, int limit) {
        Uri uri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
        android.os.Bundle q = new android.os.Bundle();
        q.putStringArray(android.content.ContentResolver.QUERY_ARG_SORT_COLUMNS, new String[]{MediaStore.Images.Media.DATE_ADDED});
        q.putInt(android.content.ContentResolver.QUERY_ARG_SORT_DIRECTION, android.content.ContentResolver.QUERY_SORT_DIRECTION_DESCENDING);
        if (limit > 0) {
            q.putInt(android.content.ContentResolver.QUERY_ARG_LIMIT, limit);
            q.putInt(android.content.ContentResolver.QUERY_ARG_OFFSET, offset);
        }
        return getContentResolver().query(uri, new String[]{MediaStore.Images.Media._ID}, q, null);
    }

    private int queryPhotoCount() {
        if (!hasPhotoAccess()) return 0;
        Cursor c = null;
        try {
            c = openPhotoCursor(0, 0);
            return c == null ? 0 : c.getCount();
        } catch (Throwable t) {
            return 0;
        } finally {
            if (c != null) c.close();
        }
    }

    private String queryPhotoIds(int offset, int n) {
        StringBuilder sb = new StringBuilder();
        if (!hasPhotoAccess()) return "";
        Cursor c = null;
        try {
            c = openPhotoCursor(offset, n);
            if (c != null) {
                while (c.moveToNext()) {
                    if (sb.length() > 0) sb.append(',');
                    sb.append(c.getLong(0));
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (c != null) c.close();
        }
        return sb.toString();
    }

    private WebResourceResponse servePhoto(String idStr, String sizeStr) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "max-age=600");
        try {
            long id = Long.parseLong(idStr);
            int size = 256;
            try { size = Math.max(64, Math.min(1600, Integer.parseInt(sizeStr))); } catch (Throwable ignored) { }
            Uri uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
            Bitmap bm;
            if (Build.VERSION.SDK_INT >= 29) {
                bm = getContentResolver().loadThumbnail(uri, new Size(size, size), null);
            } else {
                bm = decodeOld(uri, size);
            }
            if (bm == null) throw new IOException("sin imagen");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bm.compress(Bitmap.CompressFormat.JPEG, size > 600 ? 88 : 82, out);
            return new WebResourceResponse("image/jpeg", null, 200, "OK", headers, new ByteArrayInputStream(out.toByteArray()));
        } catch (Throwable t) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers, new ByteArrayInputStream(new byte[0]));
        }
    }

    /** Android 8 a 9: se reduce la foto al decodificarla y se corrige la rotacion. */
    private Bitmap decodeOld(Uri uri, int size) throws IOException {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        InputStream in = getContentResolver().openInputStream(uri);
        BitmapFactory.decodeStream(in, null, o);
        if (in != null) in.close();
        int sample = 1;
        while (o.outWidth / (sample * 2) >= size && o.outHeight / (sample * 2) >= size) sample *= 2;
        o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        in = getContentResolver().openInputStream(uri);
        Bitmap bm = BitmapFactory.decodeStream(in, null, o);
        if (in != null) in.close();
        if (bm == null) return null;
        int rotate = 0;
        in = getContentResolver().openInputStream(uri);
        try {
            int ori = new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
            if (ori == ExifInterface.ORIENTATION_ROTATE_90) rotate = 90;
            else if (ori == ExifInterface.ORIENTATION_ROTATE_180) rotate = 180;
            else if (ori == ExifInterface.ORIENTATION_ROTATE_270) rotate = 270;
        } finally {
            if (in != null) in.close();
        }
        if (rotate != 0) {
            Matrix m = new Matrix();
            m.postRotate(rotate);
            bm = Bitmap.createBitmap(bm, 0, 0, bm.getWidth(), bm.getHeight(), m, true);
        }
        return bm;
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
    protected void onDestroy() {
        super.onDestroy();
        if (webHost != null) webHost.stop();
        if (arHost != null) arHost.stop();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (arHost != null) arHost.stop();
        sm.unregisterListener(this);
        web.onPause();
    }
}
