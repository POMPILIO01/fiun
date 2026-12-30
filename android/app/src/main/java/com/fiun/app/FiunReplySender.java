package com.fiun.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Envía las respuestas rápidas y las acciones "Marcar como leído" de la
 * notificación a Supabase reutilizando la sesión que la WebView ya guarda para
 * el vigilante nativo. Si no hay red o el token caducó, la operación queda en
 * una cola nativa que se reintenta cuando la WebView renueva la sesión o llega
 * un nuevo push.
 */
final class FiunReplySender {

    private static final String TAG = "FiunReply";
    private static final String PREFS = "fiun_native";
    private static final String KEY_PENDING = "pendingReplies";
    private static final String KEY_FCM_TOKEN = "fcmToken";
    private static final int MAX_PENDING = 20;
    private static final int CONNECT_TIMEOUT_MS = 6_000;
    private static final int READ_TIMEOUT_MS = 6_000;
    private static final long TOKEN_WAIT_SECONDS = 4L;

    private static final ExecutorService EXECUTOR =
        Executors.newSingleThreadExecutor();
    // La cola de pendientes y marcas de recibido vive en un hilo aparte para
    // que un reintento lento nunca bloquee Respuestas/Leído de notificaciones.
    private static final ExecutorService FLUSH_EXECUTOR =
        Executors.newSingleThreadExecutor();

    private FiunReplySender() {}

    static final class SendResult {

        final boolean success;
        final boolean retryable;
        final int status;

        SendResult(boolean success, boolean retryable, int status) {
            this.success = success;
            this.retryable = retryable;
            this.status = status;
        }
    }

    static boolean runAsync(Context context, Runnable task) {
        return executeSafely(EXECUTOR, context, task);
    }

    private static boolean runOnFlush(Context context, Runnable task) {
        return executeSafely(FLUSH_EXECUTOR, context, task);
    }

    private static boolean executeSafely(
        ExecutorService executor,
        Context context,
        Runnable task
    ) {
        if (task == null) return false;

        final Context appContext = context == null
            ? null
            : context.getApplicationContext();

        try {
            executor.execute(() -> {
                try {
                    task.run();
                } catch (Throwable error) {
                    // Un Error en un hilo de fondo también tumba el proceso si
                    // no se captura; se registra y se envía al administrador.
                    Log.e(
                        TAG,
                        "Error en tarea en segundo plano: " + error,
                        error
                    );
                    FiunErrorReporter.reportNonFatal(
                        appContext,
                        "native_background",
                        buildErrorMessage(error),
                        Log.getStackTraceString(error),
                        "FiunReplySender"
                    );
                }
            });
            return true;
        } catch (RejectedExecutionException error) {
            return false;
        } catch (Throwable error) {
            Log.e(TAG, "No se pudo iniciar la tarea en segundo plano: " + error);
            return false;
        }
    }

    private static String buildErrorMessage(Throwable error) {
        if (error == null) return "Error desconocido";
        String message = error.getMessage();
        String base = error.getClass().getName();
        return message == null || message.trim().isEmpty()
            ? base
            : base + ": " + message.trim();
    }

    static void cacheDeviceToken(Context context, String token) {
        if (context == null) return;
        String value = clean(token);
        if (value.isEmpty()) return;
        prefs(context)
            .edit()
            .putString(KEY_FCM_TOKEN, value)
            .apply();
    }

    private static String cachedDeviceToken(Context context) {
        if (context == null) return "";
        return clean(
            prefs(context).getString(KEY_FCM_TOKEN, "")
        );
    }

    static void sendReplyFromNotification(
        Context context,
        int notificationId,
        String channelId,
        String conversationId,
        String senderId,
        String senderName,
        String messageId,
        String type,
        String body
    ) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        String conversation = clean(conversationId);
        String text = clean(body);
        if (conversation.isEmpty() || text.isEmpty()) return;

        // Feedback inmediato en la propia notificación, sin volver a sonar.
        FiunMessageNotifier.updateReplyState(
            appContext,
            notificationId,
            channelId,
            senderName,
            "Tú: " + text,
            conversation,
            senderId,
            messageId,
            type,
            false
        );

        SendResult result = sendNow(appContext, conversation, text);

        if (result.success) {
            Log.i(
                TAG,
                "Respuesta enviada desde la notificación. conversación=" +
                    conversation
            );
            FiunMessageNotifier.dismissReplyNotification(
                appContext,
                notificationId,
                conversation,
                senderId
            );
            return;
        }

        Log.w(
            TAG,
            "No se pudo enviar la respuesta desde la notificación. status=" +
                result.status +
                " retryable=" +
                result.retryable
        );

        if (result.retryable) {
            enqueuePending(
                appContext,
                conversation,
                text,
                notificationId,
                channelId,
                senderId,
                senderName,
                messageId,
                type
            );
            FiunMessageNotifier.updateReplyState(
                appContext,
                notificationId,
                channelId,
                senderName,
                "Sin conexión. Se enviará al reconectar: " + text,
                conversation,
                senderId,
                messageId,
                type,
                true
            );
        } else {
            FiunMessageNotifier.updateReplyState(
                appContext,
                notificationId,
                channelId,
                senderName,
                "No se pudo enviar la respuesta.",
                conversation,
                senderId,
                messageId,
                type,
                true
            );
        }
    }

    /**
     * Marca la conversación como leída en Supabase usando la sesión nativa.
     * La notificación ya se canceló al pulsar la acción; si falla por red o
     * token caducado, la operación se encola para reintentarla después.
     */
    static void markReadFromNotification(
        Context context,
        int notificationId,
        String conversationId,
        String senderId,
        String senderName,
        String messageId,
        String type
    ) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        String conversation = clean(conversationId);
        if (conversation.isEmpty()) return;

        SendResult result = markReadNow(appContext, conversation);

        if (result.success) {
            Log.i(
                TAG,
                "Conversación marcada como leída desde la notificación. conversación=" +
                    conversation
            );
            FiunMessageNotifier.dismissReplyNotification(
                appContext,
                notificationId,
                conversation,
                senderId
            );
            return;
        }

        Log.w(
            TAG,
            "No se pudo marcar como leída desde la notificación. status=" +
                result.status +
                " retryable=" +
                result.retryable
        );

        if (result.retryable) {
            enqueueMarkReadPending(
                appContext,
                conversation,
                notificationId,
                senderId,
                senderName,
                messageId,
                type
            );
            Log.i(
                TAG,
                "Marcar como leído encolado para reintento. conversación=" +
                    conversation
            );
        }
    }

    /**
     * Marca la conversación como recibida en cuanto el aviso llega al
     * dispositivo por FCM, aunque Fiun esté cerrada. Usa el token FCM del
     * teléfono en vez del JWT de la sesión para que el recibo no caduque
     * mientras la app permanece cerrada.
     */
    static void markDeliveredFromPush(Context context, String conversationId) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        String conversation = clean(conversationId);
        if (conversation.isEmpty()) return;

        boolean scheduled = runOnFlush(
            appContext,
            () -> deliverFromPush(appContext, conversation)
        );

        if (!scheduled) {
            enqueueMarkDeliveredPending(appContext, conversation);
        }
    }

    /**
     * Usa el token FCM cacheado (sin bloquear) o lo pide de forma asíncrona.
     * El listener se ejecuta en FLUSH_EXECUTOR, nunca en el hilo principal.
     */
    private static void deliverFromPush(
        Context context,
        String conversation
    ) {
        String cached = cachedDeviceToken(context);
        if (!cached.isEmpty()) {
            completeMarkDelivered(context, conversation, cached);
            return;
        }

        try {
            FirebaseMessaging.getInstance()
                .getToken()
                .addOnSuccessListener(FLUSH_EXECUTOR, token -> {
                    String value = clean(token);
                    if (value.isEmpty()) {
                        Log.w(
                            TAG,
                            "Firebase no devolvió token para marcar recibido."
                        );
                        enqueueMarkDeliveredPending(context, conversation);
                        return;
                    }
                    cacheDeviceToken(context, value);
                    completeMarkDelivered(context, conversation, value);
                })
                .addOnFailureListener(FLUSH_EXECUTOR, error -> {
                    Log.w(
                        TAG,
                        "No se pudo obtener el token FCM: " + error
                    );
                    enqueueMarkDeliveredPending(context, conversation);
                });
        } catch (Throwable error) {
            Log.w(
                TAG,
                "No se pudo iniciar la marca de recibido: " + error
            );
            enqueueMarkDeliveredPending(context, conversation);
        }
    }

    private static void completeMarkDelivered(
        Context context,
        String conversation,
        String deviceToken
    ) {
        SendResult result = postMarkDeliveredWithToken(
            context,
            conversation,
            deviceToken
        );

        if (result.success) {
            Log.i(
                TAG,
                "Mensaje marcado como recibido desde la notificación. conversación=" +
                    conversation
            );
            return;
        }

        Log.w(
            TAG,
            "No se pudo marcar como recibido desde la notificación. status=" +
                result.status +
                " retryable=" +
                result.retryable
        );

        if (result.retryable) {
            enqueueMarkDeliveredPending(context, conversation);
        }
    }

    /** Encola una acción de lectura si el receiver no pudo lanzar el hilo. */
    static void queueMarkReadFromNotification(
        Context context,
        int notificationId,
        String conversationId,
        String senderId,
        String senderName,
        String messageId,
        String type
    ) {
        if (context == null) return;
        context = context.getApplicationContext();
        String conversation = clean(conversationId);
        if (conversation.isEmpty()) return;
        enqueueMarkReadPending(
            context,
            conversation,
            notificationId,
            senderId,
            senderName,
            messageId,
            type
        );
    }

    /** Lanza en segundo plano el envío de operaciones pendientes. */
    static void flushPendingAsync(Context context) {
        if (context == null) return;
        final Context appContext = context.getApplicationContext();
        runOnFlush(appContext, () -> flushPending(appContext));
    }

    static synchronized void clearPending(Context context) {
        if (context == null) return;
        prefs(context).edit().remove(KEY_PENDING).apply();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(
            PREFS,
            Context.MODE_PRIVATE
        );
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }

    private static JSONArray readPending(Context context) {
        String raw = prefs(context).getString(KEY_PENDING, "");
        if (raw == null || raw.isEmpty()) return new JSONArray();
        try {
            return new JSONArray(raw);
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    private static void writePending(Context context, JSONArray array) {
        SharedPreferences.Editor editor = prefs(context).edit();
        if (array == null || array.length() == 0) {
            editor.remove(KEY_PENDING);
        } else {
            editor.putString(KEY_PENDING, array.toString());
        }
        editor.apply();
    }

    private static synchronized void enqueueItem(
        Context context,
        JSONObject item
    ) {
        if (item == null) return;

        JSONArray current = readPending(context);
        JSONArray next = new JSONArray();
        int start = Math.max(0, current.length() - (MAX_PENDING - 1));
        for (int index = start; index < current.length(); index += 1) {
            JSONObject existing = current.optJSONObject(index);
            if (existing != null) next.put(existing);
        }

        next.put(item);
        writePending(context, next);
    }

    private static void enqueuePending(
        Context context,
        String conversationId,
        String body,
        int notificationId,
        String channelId,
        String senderId,
        String senderName,
        String messageId,
        String type
    ) {
        try {
            JSONObject item = new JSONObject();
            item.put("action", "reply");
            item.put("conversationId", clean(conversationId));
            item.put("body", clean(body));
            item.put("notificationId", notificationId);
            item.put("channelId", clean(channelId));
            item.put("senderId", clean(senderId));
            item.put("senderName", clean(senderName));
            item.put("messageId", clean(messageId));
            item.put("type", clean(type));
            item.put("createdAt", System.currentTimeMillis());
            enqueueItem(context, item);
        } catch (Exception ignored) {
            // Si no se pudo serializar, no se encola nada.
        }
    }

    private static void enqueueMarkReadPending(
        Context context,
        String conversationId,
        int notificationId,
        String senderId,
        String senderName,
        String messageId,
        String type
    ) {
        try {
            JSONObject item = new JSONObject();
            item.put("action", "mark_read");
            item.put("conversationId", clean(conversationId));
            item.put("notificationId", notificationId);
            item.put("senderId", clean(senderId));
            item.put("senderName", clean(senderName));
            item.put("messageId", clean(messageId));
            item.put("type", clean(type));
            item.put("createdAt", System.currentTimeMillis());
            enqueueItem(context, item);
        } catch (Exception ignored) {
            // Si no se pudo serializar, no se encola nada.
        }
    }

    private static synchronized void enqueueMarkDeliveredPending(
        Context context,
        String conversationId
    ) {
        try {
            String conversation = clean(conversationId);
            if (conversation.isEmpty()) return;

            JSONArray current = readPending(context);
            for (int index = 0; index < current.length(); index += 1) {
                JSONObject existing = current.optJSONObject(index);
                if (
                    existing != null &&
                    "mark_delivered".equals(
                        clean(existing.optString("action", ""))
                    ) &&
                    conversation.equals(
                        clean(existing.optString("conversationId", ""))
                    )
                ) {
                    return;
                }
            }

            JSONObject item = new JSONObject();
            item.put("action", "mark_delivered");
            item.put("conversationId", conversation);
            item.put("createdAt", System.currentTimeMillis());
            enqueueItem(context, item);
        } catch (Exception ignored) {
            // Si no se pudo serializar, no se encola nada.
        }
    }

    private static void flushPending(Context context) {
        JSONArray pending = readPending(context);
        if (pending.length() == 0) return;

        JSONArray remaining = new JSONArray();
        boolean changed = false;

        for (int index = 0; index < pending.length(); index += 1) {
            JSONObject item = pending.optJSONObject(index);
            if (item == null) {
                changed = true;
                continue;
            }

            String action = clean(item.optString("action", "reply"));
            boolean markRead = "mark_read".equals(action);
            boolean markDelivered = "mark_delivered".equals(action);
            String conversation = clean(item.optString("conversationId", ""));
            String body = clean(item.optString("body", ""));
            if (
                conversation.isEmpty() ||
                (!markRead && !markDelivered && body.isEmpty())
            ) {
                changed = true;
                continue;
            }

            SendResult result = markDelivered
                ? markDeliveredNow(context, conversation)
                : markRead
                    ? markReadNow(context, conversation)
                    : sendNow(context, conversation, body);

            if (result.success) {
                changed = true;
                Log.i(
                    TAG,
                    markDelivered
                        ? "Marcar como recibido pendiente aplicado. conversación=" +
                            conversation
                        : markRead
                            ? "Marcar como leído pendiente aplicado. conversación=" +
                                conversation
                            : "Respuesta pendiente enviada. conversación=" +
                                conversation
                );
                if (!markDelivered) {
                    FiunMessageNotifier.dismissReplyNotification(
                        context,
                        item.optInt("notificationId", 0),
                        conversation,
                        item.optString("senderId", "")
                    );
                }
                continue;
            }

            if (result.retryable) {
                // Se conserva este y el resto para el próximo intento.
                for (int rest = index; rest < pending.length(); rest += 1) {
                    JSONObject pendingItem = pending.optJSONObject(rest);
                    if (pendingItem != null) remaining.put(pendingItem);
                }
                break;
            }

            changed = true;
            if (markDelivered) {
                Log.w(
                    TAG,
                    "No se pudo marcar como recibida una conversación pendiente. status=" +
                        result.status
                );
                continue;
            }

            if (markRead) {
                Log.w(
                    TAG,
                    "No se pudo marcar como leída una conversación pendiente. status=" +
                        result.status
                );
                continue;
            }

            int notificationId = item.optInt("notificationId", 0);
            if (notificationId != 0) {
                FiunMessageNotifier.updateReplyState(
                    context,
                    notificationId,
                    item.optString("channelId", ""),
                    item.optString("senderName", ""),
                    "No se pudo enviar la respuesta.",
                    conversation,
                    item.optString("senderId", ""),
                    item.optString("messageId", ""),
                    item.optString("type", "message"),
                    true
                );
            }
        }

        if (changed || remaining.length() == 0) {
            writePending(context, remaining);
        }
    }

    private static SendResult sendNow(
        Context context,
        String conversationId,
        String body
    ) {
        try {
            String userId = clean(
                prefs(context).getString("watcherUserId", "")
            );
            if (userId.isEmpty()) {
                return new SendResult(false, true, 0);
            }

            JSONObject payload = new JSONObject();
            payload.put("conversation_id", conversationId);
            payload.put("sender_id", userId);
            payload.put("body", body);
            payload.put("kind", "text");

            return postJson(context, "/rest/v1/messages", payload);
        } catch (Throwable error) {
            return new SendResult(false, true, 0);
        }
    }

    private static SendResult markDeliveredNow(
        Context context,
        String conversationId
    ) {
        try {
            String deviceToken = cachedDeviceToken(context);
            if (deviceToken.isEmpty()) {
                deviceToken = clean(
                    Tasks.await(
                        FirebaseMessaging.getInstance().getToken(),
                        TOKEN_WAIT_SECONDS,
                        TimeUnit.SECONDS
                    )
                );
                if (!deviceToken.isEmpty()) {
                    cacheDeviceToken(context, deviceToken);
                }
            }
            return postMarkDeliveredWithToken(
                context,
                conversationId,
                deviceToken
            );
        } catch (Throwable error) {
            Log.w(
                TAG,
                "No se pudo preparar la marca de recibido: " +
                    (error.getMessage() == null
                        ? error.getClass().getSimpleName()
                        : error.getMessage())
            );
            return new SendResult(false, true, 0);
        }
    }

    private static SendResult postMarkDeliveredWithToken(
        Context context,
        String conversationId,
        String deviceToken
    ) {
        try {
            String token = clean(deviceToken);
            if (token.isEmpty()) {
                return new SendResult(false, true, 0);
            }

            JSONObject payload = new JSONObject();
            payload.put("p_token", token);
            payload.put("p_conversation", conversationId);
            return postJsonAsDevice(
                context,
                "/rest/v1/rpc/fiun_mark_delivered_from_device",
                payload
            );
        } catch (Throwable error) {
            Log.w(
                TAG,
                "No se pudo preparar la marca de recibido: " +
                    (error.getMessage() == null
                        ? error.getClass().getSimpleName()
                        : error.getMessage())
            );
            return new SendResult(false, true, 0);
        }
    }

    private static SendResult markReadNow(
        Context context,
        String conversationId
    ) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("target", conversationId);
            return postJson(
                context,
                "/rest/v1/rpc/mark_conversation_read",
                payload
            );
        } catch (Throwable error) {
            Log.w(
                TAG,
                "No se pudo preparar la petición de lectura: " +
                    (error.getMessage() == null
                        ? error.getClass().getSimpleName()
                        : error.getMessage())
            );
            return new SendResult(false, true, 0);
        }
    }

    private static SendResult postJson(
        Context context,
        String path,
        JSONObject payload
    ) {
        SharedPreferences preferences = prefs(context);
        String supabaseUrl = clean(
            preferences.getString("watcherSupabaseUrl", "")
        );
        String anonKey = clean(preferences.getString("watcherAnonKey", ""));
        String accessToken = clean(
            preferences.getString("watcherAccessToken", "")
        );
        String userId = clean(preferences.getString("watcherUserId", ""));

        if (
            supabaseUrl.isEmpty() ||
            anonKey.isEmpty() ||
            accessToken.isEmpty() ||
            userId.isEmpty()
        ) {
            return new SendResult(false, true, 0);
        }

        return postJsonWithAuth(
            supabaseUrl,
            anonKey,
            accessToken,
            path,
            payload
        );
    }

    /**
     * Llamada con la clave anónima y el token FCM del dispositivo. El servidor
     * valida el token contra user_push_tokens y la pertenencia a la conversación.
     */
    private static SendResult postJsonAsDevice(
        Context context,
        String path,
        JSONObject payload
    ) {
        SharedPreferences preferences = prefs(context);
        String supabaseUrl = clean(
            preferences.getString("watcherSupabaseUrl", "")
        );
        if (supabaseUrl.isEmpty()) {
            supabaseUrl = clean(preferences.getString("errorReportUrl", ""));
        }
        String anonKey = clean(preferences.getString("watcherAnonKey", ""));
        if (anonKey.isEmpty()) {
            anonKey = clean(preferences.getString("errorReportAnonKey", ""));
        }

        if (supabaseUrl.isEmpty() || anonKey.isEmpty()) {
            return new SendResult(false, true, 0);
        }

        return postJsonWithAuth(supabaseUrl, anonKey, anonKey, path, payload);
    }

    private static SendResult postJsonWithAuth(
        String supabaseUrl,
        String anonKey,
        String accessToken,
        String path,
        JSONObject payload
    ) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(supabaseUrl.replaceAll("/+$", "") + path);
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setDoOutput(true);
            connection.setUseCaches(false);
            connection.setRequestProperty("apikey", anonKey);
            connection.setRequestProperty(
                "Authorization",
                "Bearer " + accessToken
            );
            connection.setRequestProperty(
                "Content-Type",
                "application/json; charset=utf-8"
            );
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Prefer", "return=minimal");

            byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(bytes);
                output.flush();
            }

            int status = connection.getResponseCode();
            InputStream stream = status >= 400
                ? connection.getErrorStream()
                : connection.getInputStream();
            if (stream != null) {
                try (
                    BufferedReader reader = new BufferedReader(
                        new InputStreamReader(
                            stream,
                            StandardCharsets.UTF_8
                        )
                    )
                ) {
                    String line;
                    int lines = 0;
                    while ((line = reader.readLine()) != null && lines < 4) {
                        lines += 1;
                    }
                }
            }

            boolean success = status >= 200 && status < 300;
            boolean retryable =
                !success &&
                (status == 401 ||
                    status == 408 ||
                    status == 425 ||
                    status == 429 ||
                    status >= 500);
            return new SendResult(success, retryable, status);
        } catch (Throwable error) {
            Log.w(
                TAG,
                "Fallo de red al contactar con Supabase: " +
                    (error.getMessage() == null
                        ? error.getClass().getSimpleName()
                        : error.getMessage())
            );
            return new SendResult(false, true, 0);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
