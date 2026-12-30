package com.fiun.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.PowerManager;
import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.time.Instant;
import java.time.OffsetDateTime;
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
    public void onCreate() {
        super.onCreate();
        // El proceso puede arrancar solo por un push con la app cerrada:
        // instala aquí el capturador para no perder crashes de este proceso.
        FiunErrorReporter.install(this);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        // Aprovecha cada push para reintentar respuestas pendientes si la
        // sesión guardada sigue siendo válida.
        FiunReplySender.flushPendingAsync(this);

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
        String kind = firstValue(data, "message_kind", "kind");
        boolean isActivity =
            "status_activity".equals(type) ||
            "follow_request".equals(type);
        boolean isNudge = !isActivity && "nudge".equals(type);
        boolean isStatusReaction =
            !isActivity && "status_reaction".equals(kind);
        String sentAt = firstValue(data, "sent_at", "created_at");
        String eventId = firstValue(
            data,
            "message_id",
            "record_id",
            "nudge_id",
            "activity_id"
        );

        if (eventId.isEmpty()) return;

        // Aviso de error de la app para el administrador: se muestra siempre,
        // sin pasar por los filtros de mensajes de chat.
        if ("app_error".equals(type)) {
            FiunMessageNotifier.show(
                this,
                "Error en Fiun",
                body,
                eventId,
                conversationId,
                senderId,
                "app_error",
                false
            );
            return;
        }

        // Un aviso solo es válido si pertenece a otra persona y el servidor lo
        // generó hace muy poco. Los FCM viejos en cola al reconectar se
        // ignoran: la sincronización normal actualizará el historial.
        SharedPreferences prefs = getSharedPreferences(
            FiunNotificationRouter.PREFS,
            Context.MODE_PRIVATE
        );
        String ownId = value(prefs.getString("watcherUserId", ""), "");
        if (!isActivity) {
            if (senderId.isEmpty() || senderId.equals(ownId)) return;
        } else if (!senderId.isEmpty() && senderId.equals(ownId)) {
            return;
        }

        long clockOffsetMs = prefs.getLong("clockOffsetMs", 0L);
        if (!isStatusReaction && !isFreshEvent(sentAt, clockOffsetMs)) return;

        if (isActivity) {
            // Reacciones, respuestas a un estado y solicitudes de seguimiento:
            // con Fiun visible Realtime ya muestra el aviso dentro de la app.
            if (isUiActive()) return;

            String activityId = value(data, "activity_id");
            if (activityId.isEmpty()) activityId = eventId;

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

        // El aviso ya entró al dispositivo: se marca como recibido aunque la
        // WebView esté cerrada o en segundo plano.
        if (!conversationId.isEmpty()) {
            FiunReplySender.markDeliveredFromPush(this, conversationId);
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

        if (isNudge) {
            String nudgeId = value(data, "nudge_id");
            if (nudgeId.isEmpty()) nudgeId = eventId;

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

        // Guarda el token también en preferencias nativas para marcar
        // "Recibido" sin volver a pedirlo en cada push.
        FiunReplySender.cacheDeviceToken(this, token);

        // Mantiene actualizado el token del cliente cuando Firebase lo rota
        // mientras la app está abierta; el JS lo vuelve a guardar en Supabase.
        PushNotificationsPlugin.onNewToken(token);
    }

    private static String value(Map<String, String> data, String key) {
        String value = data.get(key);
        return value == null ? "" : value.trim();
    }

    private static String value(String raw, String fallback) {
        return raw == null ? fallback : raw.trim();
    }

    private static boolean isFreshEvent(String sentAt, long clockOffsetMs) {
        if (sentAt == null || sentAt.isEmpty()) return false;

        long sentAtMs;
        try {
            sentAtMs = OffsetDateTime.parse(sentAt)
                .toInstant()
                .toEpochMilli();
        } catch (Exception ignored) {
            try {
                sentAtMs = Instant.parse(sentAt).toEpochMilli();
            } catch (Exception invalid) {
                return false;
            }
        }

        long serverNow = System.currentTimeMillis() + clockOffsetMs;
        long age = serverNow - sentAtMs;
        return age <= 60_000L && age >= -300_000L;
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
