package com.fiun.app;

/**
 * Estado compartido entre la Activity y el servicio de mensajes push.
 * Nos permite no mostrar una notificación nativa cuando la WebView ya está
 * reproduciendo el sonido y actualizando la interfaz en primer plano.
 */
final class FiunAppState {

    private static volatile boolean foreground = false;
    private static volatile String activeConversationId = "";
    private static volatile String activeSenderId = "";

    private FiunAppState() {}

    static void setForeground(boolean value) {
        foreground = value;
    }

    static boolean isForeground() {
        return foreground;
    }

    /** Chat que la WebView está mostrando ahora mismo (vacío si ninguno). */
    static void setActiveChat(String conversationId, String senderId) {
        activeConversationId = clean(conversationId);
        activeSenderId = clean(senderId);
    }

    static String getActiveConversationId() {
        return activeConversationId;
    }

    static String getActiveSenderId() {
        return activeSenderId;
    }

    /** Indica si la notificación pertenece al chat que el usuario ya ve. */
    static boolean matchesActiveChat(String conversationId, String senderId) {
        String conversation = clean(conversationId);
        String sender = clean(senderId);
        if (conversation.isEmpty() && sender.isEmpty()) return false;

        boolean conversationMatch =
            !conversation.isEmpty() &&
            !activeConversationId.isEmpty() &&
            conversation.equals(activeConversationId);
        boolean senderMatch =
            !sender.isEmpty() &&
            !activeSenderId.isEmpty() &&
            sender.equals(activeSenderId);

        return conversationMatch || senderMatch;
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }
}
