package com.nacho.visionhome;

import android.app.Activity;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.Image;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLSurface;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.os.SystemClock;
import android.view.Surface;
import android.webkit.WebResourceResponse;

import com.google.ar.core.ArCoreApk;
import com.google.ar.core.Camera;
import com.google.ar.core.Config;
import com.google.ar.core.Frame;
import com.google.ar.core.Plane;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.TrackingState;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.Map;

/**
 * Seguimiento de posicion (6DoF) con ARCore, sin pantalla: ARCore usa la camara trasera, y cada imagen
 * (comprimida en JPEG) junto con la pose de la camara se entrega a la pagina por "/arframe".
 */
final class ArHost {

    private final Activity act;
    private final Object lock = new Object();
    private volatile boolean running = false;
    private Thread thread;
    private byte[] jpeg;
    private int seq = 0;
    private String pose = "";
    private volatile String state = "apagado";
    private int rot = 0;
    private volatile boolean wantPlanes = false;
    private volatile boolean planesChanged = false;
    void setPlanes(boolean on) { if (on != wantPlanes) { wantPlanes = on; planesChanged = true; } }
    private String planes = "";

    ArHost(Activity a) { act = a; }

    String state() { return state; }

    /** Devuelve "ok" si arranco, o un codigo: sin_soporte, instalar, error:... */
    String start(boolean withPlanes) {
        wantPlanes = withPlanes;
        if (running) return "ok";
        try {
            ArCoreApk.Availability av = ArCoreApk.getInstance().checkAvailability(act);
            for (int i = 0; i < 8 && av.isTransient(); i++) {
                Thread.sleep(200);
                av = ArCoreApk.getInstance().checkAvailability(act);
            }
            if (av.isUnsupported()) return "sin_soporte";
            if (av != ArCoreApk.Availability.SUPPORTED_INSTALLED) {
                if (av == ArCoreApk.Availability.SUPPORTED_NOT_INSTALLED || av == ArCoreApk.Availability.SUPPORTED_APK_TOO_OLD) {
                    act.runOnUiThread(new Runnable() {
                        @Override public void run() {
                            try { ArCoreApk.getInstance().requestInstall(act, true); } catch (Throwable ignored) { }
                        }
                    });
                    return "instalar";
                }
                return "error:no disponible (" + av + ")";
            }
        } catch (Throwable t) {
            return "error:" + t;
        }
        synchronized (lock) { jpeg = null; seq = 0; pose = ""; planes = ""; }
        state = "iniciando";
        running = true;
        thread = new Thread(new Runnable() { @Override public void run() { loop(); } }, "arcore");
        thread.start();
        return "ok";
    }

    void stop() {
        running = false;
        Thread t = thread;
        if (t != null) { try { t.join(1500); } catch (InterruptedException ignored) { } }
        thread = null;
        if (!state.startsWith("error")) state = "apagado";
        synchronized (lock) { lock.notifyAll(); }
    }

    /** Respuesta a /arframe?after=N */
    WebResourceResponse frame(int after) {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        h.put("X-State", state);
        byte[] data = null; int s; String p, pl; int r;
        synchronized (lock) {
            long end = SystemClock.uptimeMillis() + 300;
            while ((seq <= after || jpeg == null) && SystemClock.uptimeMillis() < end && running) {
                try { lock.wait(60); } catch (InterruptedException e) { break; }
            }
            s = seq; p = pose; r = rot; pl = planes;
            if (seq > after && jpeg != null) data = jpeg;
        }
        h.put("X-State", state);
        if (data == null) return new WebResourceResponse("image/jpeg", null, 204, "No Content", h, new ByteArrayInputStream(new byte[0]));
        h.put("X-Seq", String.valueOf(s)); h.put("X-Pose", p); h.put("X-Planes", pl); h.put("X-Rot", String.valueOf(r));
        return new WebResourceResponse("image/jpeg", null, 200, "OK", h, new ByteArrayInputStream(data));
    }

    // ------------------------------------------------------------------ hilo de ARCore

    private void loop() {
        EGLDisplay dpy = EGL14.EGL_NO_DISPLAY; EGLContext ctx = EGL14.EGL_NO_CONTEXT; EGLSurface surf = EGL14.EGL_NO_SURFACE;
        Session session = null;
        try {
            dpy = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
            int[] ver = new int[2];
            if (!EGL14.eglInitialize(dpy, ver, 0, ver, 1)) throw new IllegalStateException("EGL");
            int[] attr = { EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT,
                    EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_NONE };
            EGLConfig[] cfgs = new EGLConfig[1]; int[] n = new int[1];
            if (!EGL14.eglChooseConfig(dpy, attr, 0, cfgs, 0, 1, n, 0) || n[0] < 1) throw new IllegalStateException("EGL config");
            ctx = EGL14.eglCreateContext(dpy, cfgs[0], EGL14.EGL_NO_CONTEXT, new int[] { EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE }, 0);
            surf = EGL14.eglCreatePbufferSurface(dpy, cfgs[0], new int[] { EGL14.EGL_WIDTH, 16, EGL14.EGL_HEIGHT, 16, EGL14.EGL_NONE }, 0);
            if (!EGL14.eglMakeCurrent(dpy, surf, surf, ctx)) throw new IllegalStateException("EGL actual");
            int[] tex = new int[1];
            GLES20.glGenTextures(1, tex, 0);
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, tex[0]);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);

            session = new Session(act);
            Config cfg = new Config(session);
            cfg.setUpdateMode(Config.UpdateMode.BLOCKING);
            cfg.setFocusMode(Config.FocusMode.AUTO);
            cfg.setPlaneFindingMode(wantPlanes ? Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL : Config.PlaneFindingMode.DISABLED);
            cfg.setLightEstimationMode(Config.LightEstimationMode.DISABLED);
            session.configure(cfg);
            session.setCameraTextureName(tex[0]);
            int dr = act.getWindowManager().getDefaultDisplay().getRotation();
            session.setDisplayGeometry(dr, 640, 480);
            int deg = dr == Surface.ROTATION_90 ? 90 : dr == Surface.ROTATION_180 ? 180 : dr == Surface.ROTATION_270 ? 270 : 0;
            int so = 90;
            try {
                CameraManager cm = (CameraManager) act.getSystemService(Activity.CAMERA_SERVICE);
                Integer v = cm.getCameraCharacteristics(session.getCameraConfig().getCameraId()).get(CameraCharacteristics.SENSOR_ORIENTATION);
                if (v != null) so = v;
            } catch (Throwable ignored) { }
            int r = ((so - deg) % 360 + 360) % 360;
            synchronized (lock) { rot = r; }
            session.resume();
            state = "buscando";
            while (running) {
                if (planesChanged) {
                    planesChanged = false;
                    try {
                        Config c2 = session.getConfig();
                        c2.setPlaneFindingMode(wantPlanes ? Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL : Config.PlaneFindingMode.DISABLED);
                        session.configure(c2);
                    } catch (Throwable ignored) { }
                }
                Frame f = session.update();
                Camera cam = f.getCamera();
                boolean tracking = cam.getTrackingState() == TrackingState.TRACKING;
                String ps = "";
                if (tracking) {
                    Pose p = cam.getDisplayOrientedPose();
                    ps = p.tx() + "," + p.ty() + "," + p.tz() + "," + p.qx() + "," + p.qy() + "," + p.qz() + "," + p.qw();
                }
                String pls = "";
                if (wantPlanes && tracking) {
                    StringBuilder sb = new StringBuilder();
                    int cnt = 0;
                    for (Plane pl : session.getAllTrackables(Plane.class)) {
                        if (pl.getTrackingState() != TrackingState.TRACKING || pl.getSubsumedBy() != null) continue;
                        Pose c = pl.getCenterPose();
                        int ty = pl.getType() == Plane.Type.VERTICAL ? 1 : pl.getType() == Plane.Type.HORIZONTAL_DOWNWARD_FACING ? 2 : 0;
                        sb.append(ty).append(',').append(c.tx()).append(',').append(c.ty()).append(',').append(c.tz()).append(',')
                          .append(c.qx()).append(',').append(c.qy()).append(',').append(c.qz()).append(',').append(c.qw()).append(',')
                          .append(pl.getExtentX()).append(',').append(pl.getExtentZ()).append(';');
                        if (++cnt >= 12) break;
                    }
                    pls = sb.toString();
                }
                byte[] jp = null;
                try {
                    Image img = f.acquireCameraImage();
                    try { jp = toJpeg(img); } finally { img.close(); }
                } catch (Throwable ignored) { }
                state = tracking ? "tracking" : "lost";
                if (jp != null) {
                    synchronized (lock) { jpeg = jp; pose = ps; planes = pls; seq++; lock.notifyAll(); }
                }
            }
        } catch (Throwable t) {
            state = "error:" + t.getClass().getSimpleName() + " " + String.valueOf(t.getMessage());
        } finally {
            try { if (session != null) { session.pause(); session.close(); } } catch (Throwable ignored) { }
            try {
                if (dpy != EGL14.EGL_NO_DISPLAY) {
                    EGL14.eglMakeCurrent(dpy, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
                    if (surf != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(dpy, surf);
                    if (ctx != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(dpy, ctx);
                    EGL14.eglTerminate(dpy);
                }
            } catch (Throwable ignored) { }
            running = false;
            synchronized (lock) { lock.notifyAll(); }
        }
    }

    private static byte[] toJpeg(Image img) {
        int w = img.getWidth(), h = img.getHeight();
        Image.Plane yP = img.getPlanes()[0], uP = img.getPlanes()[1], vP = img.getPlanes()[2];
        byte[] nv = new byte[w * h * 3 / 2];
        ByteBuffer yb = yP.getBuffer(); int yrs = yP.getRowStride(), pos = 0;
        for (int r = 0; r < h; r++) { yb.position(r * yrs); yb.get(nv, pos, w); pos += w; }
        ByteBuffer ub = uP.getBuffer(), vb = vP.getBuffer();
        int ur = uP.getRowStride(), up = uP.getPixelStride(), vr = vP.getRowStride(), vp = vP.getPixelStride();
        for (int r = 0; r < h / 2; r++) {
            for (int c = 0; c < w / 2; c++) { nv[pos++] = vb.get(r * vr + c * vp); nv[pos++] = ub.get(r * ur + c * up); }
        }
        android.graphics.YuvImage yuv = new android.graphics.YuvImage(nv, ImageFormat.NV21, w, h, null);
        ByteArrayOutputStream bo = new ByteArrayOutputStream(w * h / 6);
        yuv.compressToJpeg(new Rect(0, 0, w, h), 60, bo);
        return bo.toByteArray();
    }
}
