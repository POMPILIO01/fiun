package com.fiun.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Guarda el destino de la última notificación pulsada (chat/remitente) para
 * que la WebView pueda abrir la conversación desde el primer frame, incluso
 * cuando Fiun arranca en frío o estaba en segundo plano.
 *
 * También guarda una cola ligera de eventos recibidos por FCM mientras Fiun no
 * está visible, para registrarlos en la conversación y en la caché local en
 * cuanto la app vuelve, sin esperar a una sincronización pesada.
 */
final class FiunNotificationRouter {

    static final String PREFS = "fiun_native";
    static final String EXTRA_OPEN_CHAT = "fiun_open_chat";
    static final String EXTRA_CONVERSATION_ID = "fiun_conversation_id";
    static final String EXTRA_SENDER_ID = "fiun_sender_id";
    static final String EXTRA_SENDER_NAME = "fiun_sender_name";
    static final String EXTRA_MESSAGE_ID = "fiun_message_id";
    static final String EXTRA_BODY = "fiun_body";
    static final String EXTRA_TYPE = "fiun_notification_type";
    static final String EXTRA_KIND = "fiun_message_kind";
    static final String EXTRA_ATTACHMENT_URL = "fiun_attachment_url";
    static final String EXTRA_AUDIO_DURATION = "fiun_audio_duration_ms";
    static final String EXTRA_STATUS_META = "fiun_status_meta";
    static final String EXTRA_REPLY_TO = "fiun_reply_to_id";
    static final String EXTRA_SENT_AT = "fiun_sent_at";

    private static final String KEY_CONVERSATION = "pendingNotificationConversationId";
    private static final String KEY_SENDER = "pendingNotificationSenderId";
    private static final String KEY_SENDER_NAME = "pendingNotificationSenderName";
    private static final String KEY_MESSAGE = "pendingNotificationMessageId";
    private static final String KEY_BODY = "pendingNotificationBody";
    private static final String KEY_TYPE = "pendingNotificationType";
    private static final String KEY_KIND = "pendingNotificationKind";
    private static final String KEY_ATTACHMENT = "pendingNotificationAttachmentUrl";
    private static final String KEY_AUDIO_DURATION = "pendingNotificationAudioDuration";
    private static final String KEY_STATUS_META = "pendingNotificationStatusMeta";
    private static final String KEY_REPLY_TO = "pendingNotificationReplyTo";
    private static final String KEY_SENT_AT = "pendingNotificationSentAt";
    private static final String KEY_AT = "pendingNotificationAt";
    private static final String KEY_EVENTS = "pendingChatEvents";
    private static final int MAX_PENDING_EVENTS = 30;

    private FiunNotificationRouter() {}

    static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(
            PREFS,
            Context.MODE_PRIVATE
        );
    }

    static String clean(String value) {
        return value == null ? "" : value.trim();
    }

    private static String firstExtra(Intent intent, String... keys) {
        if (intent == null) return "";
        for (String key : keys) {
            String value = clean(intent.getStringExtra(key));
            if (!value.isEmpty()) return value;
        }
        return "";
    }

    /**
     * Lee el Intent de la notificación y guarda el destino pendiente. Devuelve
     * true si el Intent traía un chat/remitente que abrir.
     */
    static synchronized boolean captureIntent(Context context, Intent intent) {
        if (context == null || intent == null) return false;

        String conversationId = firstExtra(
            intent,
            EXTRA_CONVERSATION_ID,
            "chat_id",
            "chatId",
            "conversation_id"
        );
        String senderId = firstExtra(
            intent,
            EXTRA_SENDER_ID,
            "sender_id",
            "senderId"
        );

        boolean openRequested = intent.getBooleanExtra(EXTRA_OPEN_CHAT, false);
        String senderName = firstExtra(
            intent,
            EXTRA_SENDER_NAME,
            "sender_name"
        );
        String messageId = firstExtra(
            intent,
            EXTRA_MESSAGE_ID,
            "message_id"
        );
        String body = clean(intent.getStringExtra(EXTRA_BODY));
        String type = firstExtra(intent, EXTRA_TYPE, "type");
        if (type.isEmpty()) type = "message";
        String kind = firstExtra(intent, EXTRA_KIND, "message_kind", "kind");
        String attachmentUrl = firstExtra(
            intent,
            EXTRA_ATTACHMENT_URL,
            "attachment_url"
        );
        String audioDuration = firstExtra(
            intent,
            EXTRA_AUDIO_DURATION,
            "attachment_duration_ms"
        );
        String statusMeta = firstExtra(intent, EXTRA_STATUS_META, "status_meta");
        String replyTo = firstExtra(intent, EXTRA_REPLY_TO, "reply_to_id");
        String sentAt = firstExtra(
            intent,
            EXTRA_SENT_AT,
            "sent_at",
            "created_at"
        );

        if (
            !openRequested &&
            conversationId.isEmpty() &&
            senderId.isEmpty()
        ) {
            return false;
        }

        if (conversationId.isEmpty() && senderId.isEmpty()) return false;

        long at = System.currentTimeMillis();

        prefs(context)
            .edit()
            .putString(KEY_CONVERSATION, conversationId)
            .putString(KEY_SENDER, senderId)
            .putString(KEY_SENDER_NAME, senderName)
            .putString(KEY_MESSAGE, messageId)
            .putString(KEY_BODY, body)
            .putString(KEY_TYPE, type)
            .putString(KEY_KIND, kind)
            .putString(KEY_ATTACHMENT, attachmentUrl)
            .putString(KEY_AUDIO_DURATION, audioDuration)
            .putString(KEY_STATUS_META, statusMeta)
            .putString(KEY_REPLY_TO, replyTo)
            .putString(KEY_SENT_AT, sentAt)
            .putLong(KEY_AT, at)
            .apply();

        // Evita volver a capturar el mismo Intent si Android recrea la Activity.
        intent.removeExtra(EXTRA_OPEN_CHAT);
        intent.removeExtra(EXTRA_CONVERSATION_ID);
        intent.removeExtra(EXTRA_SENDER_ID);
        intent.removeExtra(EXTRA_SENDER_NAME);
        intent.removeExtra(EXTRA_MESSAGE_ID);
        intent.removeExtra(EXTRA_BODY);
        intent.removeExtra(EXTRA_TYPE);
        intent.removeExtra(EXTRA_KIND);
        intent.removeExtra(EXTRA_ATTACHMENT_URL);
        intent.removeExtra(EXTRA_AUDIO_DURATION);
        intent.removeExtra(EXTRA_STATUS_META);
        intent.removeExtra(EXTRA_REPLY_TO);
        intent.removeExtra(EXTRA_SENT_AT);
        intent.removeExtra("chat_id");
        intent.removeExtra("chatId");
        intent.removeExtra("conversation_id");
        intent.removeExtra("sender_id");
        intent.removeExtra("senderId");
        intent.removeExtra("sender_name");
        intent.removeExtra("message_id");
        intent.removeExtra("kind");
        intent.removeExtra("message_kind");
        intent.removeExtra("attachment_url");
        intent.removeExtra("attachment_duration_ms");
        intent.removeExtra("status_meta");
        intent.removeExtra("reply_to_id");
        intent.removeExtra("sent_at");
        intent.removeExtra("created_at");

        return true;
    }

    private static void putPendingFields(JSONObject json, Context context)
        throws Exception {
        SharedPreferences preferences = prefs(context);
        String audioRaw = preferences.getString(KEY_AUDIO_DURATION, "");
        long audioDuration = 0;
        try {
            audioDuration = Long.parseLong(clean(audioRaw));
        } catch (Exception ignored) {
            audioDuration = 0;
        }

        json.put(
            "conversationId",
            preferences.getString(KEY_CONVERSATION, "")
        );
        json.put("senderId", preferences.getString(KEY_SENDER, ""));
        json.put(
            "senderName",
            preferences.getString(KEY_SENDER_NAME, "")
        );
        json.put("messageId", preferences.getString(KEY_MESSAGE, ""));
        json.put("body", preferences.getString(KEY_BODY, ""));
        json.put("type", preferences.getString(KEY_TYPE, "message"));
        json.put("kind", preferences.getString(KEY_KIND, ""));
        json.put(
            "attachmentUrl",
            preferences.getString(KEY_ATTACHMENT, "")
        );
        json.put("audioDurationMs", Math.max(0, audioDuration));
        json.put("statusMeta", preferences.getString(KEY_STATUS_META, ""));
        json.put("replyToId", preferences.getString(KEY_REPLY_TO, ""));
        json.put("sentAt", preferences.getString(KEY_SENT_AT, ""));
        json.put("at", preferences.getLong(KEY_AT, 0));
    }

    /** Devuelve el destino pendiente como JSON sin borrarlo. */
    static synchronized String readPendingJson(Context context) {
        if (context == null) return "";

        SharedPreferences preferences = prefs(context);
        String conversationId = preferences.getString(KEY_CONVERSATION, "");
        String senderId = preferences.getString(KEY_SENDER, "");

        if (conversationId.isEmpty() && senderId.isEmpty()) return "";

        try {
            JSONObject json = new JSONObject();
            putPendingFields(json, context);
            return json.toString();
        } catch (Exception ignored) {
            return "";
        }
    }

    /** Devuelve y borra el destino pendiente (se consume una sola vez). */
    static synchronized JSONObject consumePending(Context context) {
        if (context == null) return null;

        SharedPreferences preferences = prefs(context);
        String conversationId = preferences.getString(KEY_CONVERSATION, "");
        String senderId = preferences.getString(KEY_SENDER, "");

        if (conversationId.isEmpty() && senderId.isEmpty()) return null;

        JSONObject json = new JSONObject();
        try {
            putPendingFields(json, context);
        } catch (Exception ignored) {
            // Los campos que falten quedan vacíos en JavaScript.
        }

        clearPending(context);
        return json;
    }

    static synchronized void clearPending(Context context) {
        if (context == null) return;

        prefs(context)
            .edit()
            .remove(KEY_CONVERSATION)
            .remove(KEY_SENDER)
            .remove(KEY_SENDER_NAME)
            .remove(KEY_MESSAGE)
            .remove(KEY_BODY)
            .remove(KEY_TYPE)
            .remove(KEY_KIND)
            .remove(KEY_ATTACHMENT)
            .remove(KEY_AUDIO_DURATION)
            .remove(KEY_STATUS_META)
            .remove(KEY_REPLY_TO)
            .remove(KEY_SENT_AT)
            .remove(KEY_AT)
            .apply();
    }

    /**
     * Añade un evento de chat/zumbido recibido por FCM a la cola local. Se
     * limita el tamaño para no ocupar almacenamiento en teléfonos de gama baja.
     */
    static synchronized void enqueuePendingEvent(
        Context context,
        JSONObject event
    ) {
        if (context == null || event == null) return;

        SharedPreferences preferences = prefs(context);
        JSONArray array = new JSONArray();

        try {
            String raw = preferences.getString(KEY_EVENTS, "");
            if (!raw.isEmpty()) array = new JSONArray(raw);
        } catch (Exception ignored) {
            array = new JSONArray();
        }

        array.put(event);

        JSONArray trimmed = new JSONArray();
        int start = Math.max(0, array.length() - MAX_PENDING_EVENTS);
        for (int index = start; index < array.length(); index += 1) {
            trimmed.put(array.opt(index));
        }

        preferences
            .edit()
            .putString(KEY_EVENTS, trimmed.toString())
            .apply();
    }

    /** Devuelve y vacía la cola de eventos recibidos en segundo plano. */
    static synchronized JSONArray consumePendingEvents(Context context) {
        JSONArray empty = new JSONArray();
        if (context == null) return empty;

        SharedPreferences preferences = prefs(context);
        String raw = preferences.getString(KEY_EVENTS, "");
        JSONArray array = new JSONArray();

        if (!raw.isEmpty()) {
            try {
                array = new JSONArray(raw);
            } catch (Exception ignored) {
                array = new JSONArray();
            }
        }

        if (!raw.isEmpty()) {
            preferences.edit().remove(KEY_EVENTS).apply();
        }

        return array;
    }

    static synchronized void clearPendingEvents(Context context) {
        if (context == null) return;
        prefs(context).edit().remove(KEY_EVENTS).apply();
    }
}
