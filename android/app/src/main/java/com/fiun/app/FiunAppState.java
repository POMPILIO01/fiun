package com.fiun.app;

/**
 * Estado compartido entre la Activity y el servicio de mensajes push.
 * Nos permite no mostrar una notificación nativa cuando la WebView ya está
 * reproduciendo el sonido y actualizando la interfaz en primer plano.
 */
final class FiunAppState {

    private static volatile boolean foreground = false;

    private FiunAppState() {}

    static void setForeground(boolean value) {
        foreground = value;
    }

    static boolean isForeground() {
        return foreground;
    }
}
