package com.fiun.app;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        final boolean[] contentReady = { false };
        splashScreen.setKeepOnScreenCondition(() -> !contentReady[0]);

        registerPlugin(FiunAlertsPlugin.class);
        registerPlugin(FiunUpdaterPlugin.class);
        registerPlugin(FiunSharePlugin.class);

        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Mantiene el splash del sistema hasta que el WebView pinta su primer
        // contenido (la splash HTML o la interfaz), evitando cualquier hueco
        // azul vacío entre el splash nativo y React. Si el WebView tarda o
        // falla, se libera igualmente pasado un margen corto de seguridad.
        if (bridge != null) {
            bridge.addWebViewListener(new WebViewListener() {
                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    contentReady[0] = true;
                }

                @Override
                public void onPageLoaded(WebView webView) {
                    contentReady[0] = true;
                }

                @Override
                public void onReceivedError(WebView webView) {
                    contentReady[0] = true;
                }
            });
        }

        getWindow().getDecorView().postDelayed(() -> contentReady[0] = true, 1200);

        // Si Fiun se abrió desde el menú "Compartir" de Android, guardamos el
        // intent para que la capa web lo recoja cuando esté lista. Se captura
        // también si Android recreó la actividad tras liberar memoria, para no
        // perder un contenido compartido que aún no se había mostrado.
        FiunSharePlugin.captureIntent(getIntent());

        // Al actualizar desde una versión con servicio en primer plano, quita el
        // aviso fijo "Fiun está activo" que algunos teléfonos no dejan cerrar.
        clearLegacyForegroundNotification();

        // Fiun nunca debe aparecer encima del bloqueo ni encenderse solo.
        // Los avisos se quedan en la notificación superior.
        disableLockScreenPresentation();

        // Android back button / edge-swipe gesture:
        // first let the web app close overlays (for example the photo viewer),
        // then navigate through the app's internal history before leaving.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = bridge != null ? bridge.getWebView() : null;

                if (webView == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    return;
                }

                webView.evaluateJavascript(
                    "(function(){try{var event=new CustomEvent('fiun:back',{cancelable:true,bubbles:true});return window.dispatchEvent(event)?'0':'1';}catch(e){return '0';}})()",
                    result -> {
                        // El visor de fotos llamó a preventDefault(): ya cerró.
                        if ("\"1\"".equals(result)) return;

                        if (webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }

                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                    }
                );
            }
        });
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);

        // Con Fiun ya abierta (launchMode singleTask), Android entrega aquí el
        // nuevo contenido compartido. El plugin avisa a JavaScript al momento.
        FiunSharePlugin.captureIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        disableLockScreenPresentation();
        FiunAppState.setForeground(true);
    }

    @Override
    public void onPause() {
        FiunAppState.setForeground(false);
        super.onPause();
    }

    /**
     * Las versiones anteriores mantenían un servicio en primer plano con una
     * notificación fija (id 4101). Al actualizar, Android puede conservarla en
     * la barra de estado porque era NO_CLEAR. La cancelamos y borramos su canal.
     */
    private void clearLegacyForegroundNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(
            Context.NOTIFICATION_SERVICE
        );
        if (manager == null) return;

        try {
            manager.cancel(4101);
        } catch (Exception ignored) {
            // Sin notificación pendiente.
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                manager.deleteNotificationChannel("fiun_priority_v1");
            } catch (Exception ignored) {
                // El canal ya no existía.
            }
        }
    }

    private void disableLockScreenPresentation() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(false);
            setTurnScreenOn(false);
        }
    }
}
