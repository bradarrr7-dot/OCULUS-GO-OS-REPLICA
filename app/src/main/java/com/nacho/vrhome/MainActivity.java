package com.nacho.vrhome;

import android.app.Activity;
import android.content.Intent;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.content.SharedPreferences;
import android.webkit.RenderProcessGoneDetail;
import android.widget.Toast;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * VR Home: muestra la pagina del visor dentro de un WebView y le pasa lo que el navegador no puede leer:
 * el giroscopio del control (3DoF) y los botones y joysticks.
 */
public class MainActivity extends Activity implements SensorEventListener {

    private WebView web;
    private boolean pageReady = false;

    private SensorManager padSensors = null;
    private Sensor padGyro = null;
    private String padName = "";
    private long lastNs = 0;
    private float accX = 0f, accY = 0f, accZ = 0f, accT = 0f;
    private long lastPushMs = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Si la app se cae, guarda el error y lo muestra al abrirla de nuevo
        final SharedPreferences sp = getSharedPreferences("crash", MODE_PRIVATE);
        final Thread.UncaughtExceptionHandler old = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, ex) -> {
            try {
                StackTraceElement[] st = ex.getStackTrace();
                String where = st.length > 0 ? st[0].toString() : "";
                sp.edit().putString("last", ex.getClass().getSimpleName() + ": " + ex.getMessage() + " @ " + where).commit();
            } catch (Throwable ignored) { }
            if (old != null) old.uncaughtException(t, ex);
        });
        String last = sp.getString("last", null);
        if (last != null) {
            Toast.makeText(this, "Error anterior: " + last, Toast.LENGTH_LONG).show();
            sp.edit().remove("last").apply();
        }

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setAllowFileAccess(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                findPad();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // El motor web se cayó (suele ser falta de memoria): no cerrar la app, recargar
                Toast.makeText(MainActivity.this, detail.didCrash() ? "El visor se cayó, recargando..." : "Poca memoria, recargando el visor...", Toast.LENGTH_LONG).show();
                pageReady = false;
                try { ((android.view.ViewGroup) view.getParent()).removeView(view); view.destroy(); } catch (Throwable ignored) { }
                recreate();
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                String u = request.getUrl().toString();
                if (u.startsWith("file:")) return false;
                openExternal(u);
                return true;
            }
        });

        // Los enlaces externos (por ejemplo el buscador) se abren en el navegador del celular
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView tmp = new WebView(MainActivity.this);
                tmp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, android.webkit.WebResourceRequest request) {
                        openExternal(request.getUrl().toString());
                        return true;
                    }
                });
                WebView.WebViewTransport t = (WebView.WebViewTransport) resultMsg.obj;
                t.setWebView(tmp);
                resultMsg.sendToTarget();
                return true;
            }
        });

        web.loadUrl("file:///android_asset/index.html");
    }

    private void openExternal(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) {
            // sin navegador
        }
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
        web.onResume();
        if (pageReady) findPad();
    }

    @Override
    protected void onPause() {
        super.onPause();
        stopPad();
        web.onPause();
    }

    // ---------- giroscopio del control ----------

    private void stopPad() {
        if (padSensors != null) {
            padSensors.unregisterListener(this);
        }
        padSensors = null;
        padGyro = null;
        lastNs = 0;
    }

    private void js(String code) {
        try {
            if (web != null && pageReady) web.evaluateJavascript(code, null);
        } catch (Throwable ignored) { }
    }

    private static String q(String s) {
        return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    /** Busca un control con giroscopio y empieza a leerlo. */
    private void findPad() {
        try { findPadInner(); } catch (Throwable t) { js("window.__nativeStatus && __nativeStatus(" + q("Error buscando el control: " + t) + ", false)"); }
    }

    private void findPadInner() {
        stopPad();
        String found = "";
        boolean padSeen = false;
        int[] ids = InputDevice.getDeviceIds();
        for (int id : ids) {
            InputDevice d = InputDevice.getDevice(id);
            if (d == null) continue;
            int src = d.getSources();
            boolean isPad = (src & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
                    || (src & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
            if (!isPad) continue;
            padSeen = true;
            found = d.getName();
            SensorManager sm = d.getSensorManager();
            Sensor g = (sm == null) ? null : sm.getDefaultSensor(Sensor.TYPE_GYROSCOPE);
            if (g != null) {
                padSensors = sm;
                padGyro = g;
                padName = d.getName();
                break;
            }
        }
        if (padGyro != null) {
            padSensors.registerListener(this, padGyro, SensorManager.SENSOR_DELAY_GAME);
            js("window.__nativeStatus && __nativeStatus(" + q(padName) + ", true)");
        } else if (padSeen) {
            js("window.__nativeStatus && __nativeStatus(" + q("Control '" + found + "' sin giroscopio visible para Android") + ", false)");
        } else {
            js("window.__nativeStatus && __nativeStatus(" + q("No hay control conectado todavia") + ", false)");
        }
        if (padSeen) {
            js("window.__nativePad && __nativePad(0,0,0,0,0,0,0,0)");
        }
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        if (e.sensor != padGyro) return;
        if (lastNs != 0) {
            float dt = (e.timestamp - lastNs) / 1.0e9f;
            if (dt > 0f && dt < 0.1f) {
                accX += e.values[0] * dt;
                accY += e.values[1] * dt;
                accZ += e.values[2] * dt;
                accT += dt;
            }
        }
        lastNs = e.timestamp;
        long now = System.currentTimeMillis();
        if (now - lastPushMs >= 12 && accT > 0f) {
            lastPushMs = now;
            js("window.__nativeGyro && __nativeGyro(" + accX + "," + accY + "," + accZ + "," + accT + ")");
            accX = 0f; accY = 0f; accZ = 0f; accT = 0f;
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
    }

    // ---------- botones y joysticks ----------

    private static float axis(MotionEvent e, int a) {
        return e.getAxisValue(a);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent e) {
        boolean joy = (e.getSource() & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
        if (joy && e.getAction() == MotionEvent.ACTION_MOVE) {
            float lt = Math.max(axis(e, MotionEvent.AXIS_LTRIGGER), axis(e, MotionEvent.AXIS_BRAKE));
            float rt = Math.max(axis(e, MotionEvent.AXIS_RTRIGGER), axis(e, MotionEvent.AXIS_GAS));
            js("window.__nativePad && __nativePad("
                    + axis(e, MotionEvent.AXIS_X) + "," + axis(e, MotionEvent.AXIS_Y) + ","
                    + axis(e, MotionEvent.AXIS_Z) + "," + axis(e, MotionEvent.AXIS_RZ) + ","
                    + lt + "," + rt + ","
                    + axis(e, MotionEvent.AXIS_HAT_X) + "," + axis(e, MotionEvent.AXIS_HAT_Y) + ")");
            return true;
        }
        return super.dispatchGenericMotionEvent(e);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        boolean fromPad = (e.getSource() & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
                || (e.getSource() & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
        int code = e.getKeyCode();
        if (code == KeyEvent.KEYCODE_BACK) {
            // El boton "atras" (o el B/Select de algunos controles) vuelve atras en el menu, no cierra la app
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() > 0) return true;
            js("window.__nativeKey && __nativeKey(97," + (e.getAction() == KeyEvent.ACTION_DOWN ? "true" : "false") + ")");
            return true;
        }
        if (fromPad && (KeyEvent.isGamepadButton(code)
                || (code >= KeyEvent.KEYCODE_DPAD_UP && code <= KeyEvent.KEYCODE_DPAD_RIGHT))) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() > 0) return true;
            boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
            js("window.__nativeKey && __nativeKey(" + code + "," + (down ? "true" : "false") + ")");
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    public void onBackPressed() {
        js("window.__vr && __vr.ui.back()");
    }
}
