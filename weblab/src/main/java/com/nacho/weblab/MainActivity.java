package com.nacho.weblab;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoView;

/**
 * Web Lab: prueba comparativa de motores web. Muestra el mismo sitio con GeckoView (motor de Firefox)
 * o con el WebView de Android (Chromium) y mide cuanto tarda en cargar.
 */
public class MainActivity extends Activity {

    private static final String[][] SITES = {
            {"YouTube", "https://m.youtube.com"},
            {"TikTok", "https://www.tiktok.com"},
            {"Netflix", "https://www.netflix.com"},
            {"Google", "https://www.google.com"},
    };

    private FrameLayout holder;
    private TextView info;
    private Button engineBtn;

    private GeckoRuntime runtime;
    private GeckoSession gecko;
    private GeckoView geckoView;
    private WebView web;

    private boolean useGecko = true;
    private String currentUrl = SITES[0][1];
    private long startMs = 0;
    private String lastResult = "";

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.BLACK);

        HorizontalScrollView bar = new HorizontalScrollView(this);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        bar.addView(row);
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        engineBtn = addButton(row, "", new View.OnClickListener() {
            @Override public void onClick(View v) { switchEngine(); }
        });
        for (final String[] s : SITES) {
            addButton(row, s[0], new View.OnClickListener() {
                @Override public void onClick(View v) { load(s[1]); }
            });
        }
        addButton(row, "Atrás", new View.OnClickListener() {
            @Override public void onClick(View v) {
                if (useGecko) { if (gecko != null) gecko.goBack(); } else if (web != null && web.canGoBack()) web.goBack();
            }
        });
        addButton(row, "Recargar", new View.OnClickListener() {
            @Override public void onClick(View v) { load(currentUrl); }
        });

        info = new TextView(this);
        info.setTextColor(Color.WHITE);
        info.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        info.setPadding(24, 8, 24, 8);
        root.addView(info, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        holder = new FrameLayout(this);
        root.addView(holder, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        showEngine();
        load(currentUrl);
    }

    private Button addButton(LinearLayout row, String text, View.OnClickListener l) {
        Button bt = new Button(this);
        bt.setText(text);
        bt.setAllCaps(false);
        bt.setOnClickListener(l);
        row.addView(bt, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return bt;
    }

    private void switchEngine() {
        useGecko = !useGecko;
        showEngine();
        load(currentUrl);
    }

    private void showEngine() {
        holder.removeAllViews();
        engineBtn.setText("Motor: " + (useGecko ? "Gecko (Firefox)" : "WebView (Chromium)"));
        if (useGecko) {
            if (runtime == null) runtime = GeckoRuntime.create(this);
            if (gecko == null) {
                gecko = new GeckoSession();
                gecko.setProgressDelegate(new GeckoSession.ProgressDelegate() {
                    @Override public void onPageStart(GeckoSession s, String url) { started(url); }
                    @Override public void onPageStop(GeckoSession s, boolean success) { finished(success); }
                });
                gecko.open(runtime);
            }
            if (geckoView == null) geckoView = new GeckoView(this);
            geckoView.setSession(gecko);
            holder.addView(geckoView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        } else {
            if (web == null) {
                web = new WebView(this);
                WebSettings st = web.getSettings();
                st.setJavaScriptEnabled(true);
                st.setDomStorageEnabled(true);
                st.setMediaPlaybackRequiresUserGesture(false);
                web.setWebChromeClient(new WebChromeClient());
                web.setWebViewClient(new WebViewClient() {
                    @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap f) { started(url); }
                    @Override public void onPageFinished(WebView v, String url) { finished(true); }
                });
            }
            holder.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        refreshInfo();
    }

    private void load(String url) {
        currentUrl = url;
        lastResult = "cargando...";
        startMs = SystemClock.elapsedRealtime();
        if (useGecko) gecko.loadUri(url); else web.loadUrl(url);
        refreshInfo();
    }

    private void started(String url) {
        startMs = SystemClock.elapsedRealtime();
        lastResult = "cargando...";
        refreshInfo();
    }

    private void finished(boolean ok) {
        long ms = SystemClock.elapsedRealtime() - startMs;
        lastResult = (ok ? "cargó en " : "falló tras ") + ms + " ms";
        refreshInfo();
    }

    private void refreshInfo() {
        info.setText((useGecko ? "Gecko" : "WebView") + "  |  " + currentUrl + "  |  " + lastResult);
    }

    @Override
    public void onBackPressed() {
        if (useGecko && gecko != null) gecko.goBack();
        else if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
