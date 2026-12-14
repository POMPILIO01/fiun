package com.fiun.app;

import android.content.Context;
import android.os.PowerManager;
import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Recibe los mensajes de datos que envía la Edge Function send-push-notification
 * con FCM priority HIGH. Se ejecuta aunque Fiun esté cerrada o el teléfono
 * bloqueado y reutiliza los avisos nativos de siempre: sonido propio, vibración,
 * encendido breve de pantalla y notificación superior sin abrir la app.
 *
 * Con la app cerrada o el teléfono bloqueado, este servicio es el único
 * encargado de mostrar el aviso: Fiun ya no mantiene un servicio en primer
 * plano, así que no deja ninguna notificación fija en la barra de estado.
 */
public class FiunFirebaseMessagingService extends FirebaseMessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        if (data == null || data.isEmpty()) return;

        // Con Fiun visible y la pantalla encendida, Supabase Realtime ya muestra
        // el mensaje y reproduce el aviso. No duplicamos la notificación.
        if (isUiActive()) return;

        String type = value(data, "type");
        String senderName = value(data, "sender_name");
        String body = value(data, "body");

        if ("nudge".equals(type)) {
            String nudgeId = value(data, "nudge_id");
            if (nudgeId.isEmpty()) nudgeId = value(data, "message_id");

            FiunNudgePlayer.show(this, senderName, nudgeId);
            return;
        }

        if (
            "status_activity".equals(type) ||
            "follow_request".equals(type)
        ) {
            // Reacciones, respuestas a un estado y solicitudes de seguimiento:
            // mismo aviso nativo que un mensaje nuevo, identificado por la
            // actividad para no duplicarlo.
            String activityId = value(data, "activity_id");
            if (activityId.isEmpty()) activityId = value(data, "message_id");

            FiunMessageNotifier.show(this, senderName, body, activityId);
            return;
        }

        String messageId = value(data, "message_id");
        FiunMessageNotifier.show(this, senderName, body, messageId);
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
