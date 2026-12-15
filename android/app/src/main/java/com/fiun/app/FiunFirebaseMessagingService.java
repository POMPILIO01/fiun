package com.fiun.app;

import android.content.Context;
import android.os.PowerManager;
import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;
import org.json.JSONObject;

/**
 * Recibe los mensajes de datos que envía la Edge Function send-push-notification
 * con FCM priority HIGH. Se ejecuta aunque Fiun esté cerrada o el teléfono
 * bloqueado y reutiliza los avisos nativos de siempre: sonido propio, vibración,
 * encendido breve de pantalla y notificación superior sin abrir la app.
 *
 * Con la app abierta entrega el evento directamente a la WebView (y Supabase
 * Realtime lo deduplica por id). Con la app en segundo plano lo guarda en una
 * cola local para que la conversación y la caché lo reflejen al instante al
 * volver, sin esperar a una sincronización tardía.
 */
public class FiunFirebaseMessagingService extends FirebaseMessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        if (data == null || data.isEmpty()) return;

        String type = value(data, "type");
        String senderName = value(data, "sender_name");
        String body = value(data, "body");
        String senderId = firstValue(data, "sender_id", "senderId");
        String conversationId = firstValue(
            data,
            "chat_id",
            "chatId",
            "conversation_id",
            "conversationId"
        );

        if (
            "status_activity".equals(type) ||
            "follow_request".equals(type)
        ) {
            // Reacciones, respuestas a un estado y solicitudes de seguimiento:
            // con Fiun visible Realtime ya muestra el aviso dentro de la app.
            if (isUiActive()) return;

            String activityId = value(data, "activity_id");
            if (activityId.isEmpty()) activityId = value(data, "message_id");

            FiunMessageNotifier.show(
                this,
                senderName,
                body,
                activityId,
                conversationId,
                senderId,
                type,
                false
            );
            return;
        }

        JSONObject event = buildChatEvent(data, type);

        // Siempre se guarda en la cola local: si la WebView está bloqueada, en
        // el login o aún cargando, el evento no se pierde y se aplica en cuanto
        // haya listener o la app vuelva a primer plano.
        if (event != null) {
            FiunNotificationRouter.enqueuePendingEvent(this, event);
        }

        if (isUiActive()) {
            // La WebView está visible: el evento se aplica al instante en el
            // chat y en la caché aunque Realtime tarde o esté reconectando.
            if (event != null) {
                FiunAlertsPlugin.notifyChatEvent(event);
            }
            return;
        }

        // App en segundo plano o pantalla apagada: se muestra el aviso nativo
        // y el evento queda listo para pintarse al abrir/volver.

        if ("nudge".equals(type)) {
            String nudgeId = value(data, "nudge_id");
            if (nudgeId.isEmpty()) nudgeId = value(data, "message_id");
            String sentAt = firstValue(data, "sent_at", "created_at");

            FiunNudgePlayer.show(
                this,
                senderName,
                nudgeId,
                conversationId,
                senderId,
                sentAt
            );
            return;
        }

        String messageId = value(data, "message_id");
        String dedupeId = firstValue(data, "dedupe_id", "message_id");
        FiunMessageNotifier.show(
            this,
            senderName,
            body,
            messageId,
            conversationId,
            senderId,
            "message",
            true,
            data,
            dedupeId
        );
    }

    private static JSONObject buildChatEvent(
        Map<String, String> data,
        String type
    ) {
        try {
            String kind = firstValue(data, "message_kind", "kind");
            if (kind.isEmpty() && "nudge".equals(type)) kind = "nudge";
            if (kind.isEmpty()) kind = "text";

            JSONObject event = new JSONObject();
            event.put(
                "conversationId",
                firstValue(
                    data,
                    "conversation_id",
                    "chat_id",
                    "chatId",
                    "conversationId"
                )
            );
            event.put("senderId", firstValue(data, "sender_id", "senderId"));
            event.put("senderName", value(data, "sender_name"));
            event.put("messageId", value(data, "message_id"));
            event.put(
                "dedupeId",
                firstValue(data, "dedupe_id", "message_id")
            );
            event.put("body", value(data, "body"));
            event.put("kind", kind);
            event.put("type", type.isEmpty() ? "message" : type);
            event.put("attachmentUrl", value(data, "attachment_url"));
            event.put(
                "audioDurationMs",
                value(data, "attachment_duration_ms")
            );
            event.put("replyToId", value(data, "reply_to_id"));
            event.put("statusMeta", value(data, "status_meta"));
            event.put(
                "sentAt",
                firstValue(data, "sent_at", "created_at")
            );
            event.put("at", System.currentTimeMillis());
            return event;
        } catch (Exception ignored) {
            return null;
        }
    }

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);

        // Mantiene actualizado el token del cliente cuando Firebase lo rota
        // mientras la app está abierta; el JS lo vuelve a guardar en Supabase.
        PushNotificationsPlugin.onNewToken(token);
    }

    private static String value(Map<String, String> data, String key) {
        String value = data.get(key);
        return value == null ? "" : value.trim();
    }

    private static String firstValue(
        Map<String, String> data,
        String... keys
    ) {
        for (String key : keys) {
            String candidate = value(data, key);
            if (!candidate.isEmpty()) return candidate;
        }
        return "";
    }

    private boolean isUiActive() {
        if (!FiunAppState.isForeground()) return false;

        try {
            PowerManager power = (PowerManager) getSystemService(
                Context.POWER_SERVICE
            );
            return power == null || power.isInteractive();
        } catch (Exception ignored) {
            return true;
        }
    }
}
