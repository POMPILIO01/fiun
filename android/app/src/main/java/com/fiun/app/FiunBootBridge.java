package com.fiun.app;

import android.content.Context;
import android.webkit.JavascriptInterface;

/**
 * Puente síncrono mínimo para que React lea el destino de la notificación
 * antes del primer render (sin esperar al canal asíncrono de Capacitor).
 */
final class FiunBootBridge {

    private final Context context;

    FiunBootBridge(Context context) {
        this.context = context.getApplicationContext();
    }

    @JavascriptInterface
    public String getPendingNotification() {
        return FiunNotificationRouter.readPendingJson(context);
    }

    @JavascriptInterface
    public void clearPendingNotification() {
        FiunNotificationRouter.clearPending(context);
    }
}
