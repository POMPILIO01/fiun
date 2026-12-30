package com.fiun.app;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    /** Lo activa FiunAlerts.appReady() cuando React pinta la primera pantalla útil. */
    static volatile boolean webReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        webReady = false;

        // Instala el capturador de crashes antes de cualquier otra inicialización
        // y envía los reportes que hayan quedado pendientes de sesiones previas.
        FiunErrorReporter.install(this);
        FiunErrorReporter.flushPendingAsync(this);

        // Si Fiun se abrió al pulsar una notificación, guardamos el chat de
        // destino antes de cargar la WebView para pintarlo desde la caché.
        FiunNotificationRouter.captureIntent(this, getIntent());

        SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        splashScreen.setKeepOnScreenCondition(() -> !webReady);

        registerPlugin(FiunAlertsPlugin.class);
        registerPlugin(FiunUpdaterPlugin.class);
        registerPlugin(FiunSharePlugin.class);
        registerPlugin(FiunGalleryPlugin.class);
        registerPlugin(FiunStickerFolderPlugin.class);

        super.onCreate(savedInstanceState);

        // Permite a React consultar el destino pendiente de forma síncrona en
        // el primer render, sin esperar al puente asíncrono de Capacitor.
        if (bridge != null && bridge.getWebView() != null) {
            bridge
                .getWebView()
                .addJavascriptInterface(
                    new FiunBootBridge(this),
                    "FiunNativeBoot"
                );
        }

        EdgeToEdge.enable(this);

        // El WebView hereda de fábrica un fondo blanco hasta que el documento
        // pinta su primer frame. Lo igualamos al color del splash (claro u
        // oscuro según el sistema) para que al abrir desde cero nunca aparezca
        // un destello blanco entre el splash y la interfaz.
        int bootBackground = ContextCompat.getColor(this, R.color.fiun_splash_mid);
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().setBackgroundColor(bootBackground);
        }
        getWindow().getDecorView().setBackgroundColor(bootBackground);

        // El splash del sistema (ya sin logo, con el mismo fondo que la app) se
        // mantiene hasta que React avisa de que el bloqueo o los chats están
        // pintados: así se pasa directo a la interfaz, sin pantallas intermedias.
        // Si el WebView falla o tarda demasiado, se libera con un margen corto.
        if (bridge != null) {
            bridge.addWebViewListener(new WebViewListener() {
                @Override
                public void onReceivedError(WebView webView) {
                    webReady = true;
                }
            });
        }

        getWindow().getDecorView().postDelayed(() -> webReady = true, 2600);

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
        // nuevo contenido compartido o la notificación pulsada. Los plugins
        // avisan a JavaScript al momento.
        FiunSharePlugin.captureIntent(intent);

        if (FiunNotificationRouter.captureIntent(this, intent)) {
            FiunAlertsPlugin.notifyNotificationOpened();
        }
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
