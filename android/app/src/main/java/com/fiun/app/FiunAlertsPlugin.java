package com.fiun.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import org.json.JSONObject;

/**
 * Zumbidos nativos, permisos de prioridad y configuración del vigilante que
 * recibe zumbidos con la app cerrada o el teléfono bloqueado.
 */
@CapacitorPlugin(name = "FiunAlerts")
public class FiunAlertsPlugin extends Plugin {

    private static final String PREFS = "fiun_native";
    private static final int PERMISSION_REQUEST = 7301;
    private static WeakReference<FiunAlertsPlugin> instanceRef =
        new WeakReference<>(null);

    @Override
    public void load() {
        instanceRef = new WeakReference<>(this);
    }

    /** Avisa a JavaScript de que se pulsó una notificación (app abierta). */
    static void notifyNotificationOpened() {
        FiunAlertsPlugin plugin = instanceRef.get();
        if (plugin == null) return;

        try {
            plugin.notifyListeners("notificationOpened", new JSObject());
        } catch (Exception ignored) {
            // La WebView aún no está lista; consumePendingNotification la recoge.
        }
    }

    /** Entrega al WebView un mensaje/zumbido recibido por FCM al instante. */
    static boolean notifyChatEvent(JSONObject event) {
        FiunAlertsPlugin plugin = instanceRef.get();
        if (plugin == null || event == null) return false;

        try {
            plugin.notifyListeners(
                "chatEvent",
                JSObject.fromJSONObject(event)
            );
            return true;
        } catch (Exception ignored) {
            // La WebView aún no está lista; se conserva en la cola pendiente.
            return false;
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /**
     * La interfaz web ya pintó su primera pantalla útil (bloqueo, acceso o
     * chats con caché). Libera el splash del sistema sin pantallas intermedias.
     */
    @PluginMethod
    public void appReady(PluginCall call) {
        MainActivity.webReady = true;
        FiunNudgePlayer.preload(getContext());
        FiunReplySender.flushPendingAsync(getContext());
        FiunErrorReporter.flushPendingAsync(getContext());
        call.resolve();
    }

    /** Configura el envío automático de errores a Supabase. */
    @PluginMethod
    public void configureErrorReporting(PluginCall call) {
        FiunErrorReporter.configure(
            getContext(),
            call.getString("supabaseUrl", ""),
            call.getString("anonKey", ""),
            call.getString("appVersion", ""),
            call.getString("userId", "")
        );
        call.resolve();
    }

    /** Guarda el token FCM actual para reutilizarlo sin bloquear. */
    @PluginMethod
    public void setPushToken(PluginCall call) {
        FiunReplySender.cacheDeviceToken(
            getContext(),
            call.getString("token", "")
        );
        call.resolve();
    }

    /** Devuelve modelo y versión de Android para los reportes de error. */
    @PluginMethod
    public void getDeviceInfo(PluginCall call) {
        String manufacturer = Build.MANUFACTURER == null
            ? ""
            : Build.MANUFACTURER.trim();
        String model = Build.MODEL == null ? "" : Build.MODEL.trim();
        String brand = manufacturer.isEmpty() ? "" : manufacturer + " ";
        String label = (
            brand +
            model +
            " · Android " +
            Build.VERSION.RELEASE +
            " (API " +
            Build.VERSION.SDK_INT +
            ")"
        ).trim();

        JSObject result = new JSObject();
        result.put("label", label);
        result.put("manufacturer", manufacturer);
        result.put("model", model);
        result.put("androidVersion", Build.VERSION.RELEASE);
        result.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(result);
    }

    /** Permite a la WebView reportar un error controlado por el puente nativo. */
    @PluginMethod
    public void reportNativeError(PluginCall call) {
        FiunErrorReporter.reportNonFatal(
            getContext(),
            call.getString("source", "native"),
            call.getString("message", ""),
            call.getString("stack", ""),
            call.getString("context", "")
        );
        call.resolve();
    }

    /**
     * Muestra el aviso nativo de un mensaje recibido cuando la WebView está en
     * segundo plano. Comparte el deduplicado con FCM para no repetir avisos.
     */
    @PluginMethod
    public void notifyMessage(PluginCall call) {
        String senderName = String.valueOf(
            call.getString("senderName", "Alguien")
        ).trim();
        String body = String.valueOf(call.getString("body", ""));
        String messageId = String.valueOf(
            call.getString("messageId", "")
        ).trim();
        String conversationId = String.valueOf(
            call.getString("conversationId", "")
        ).trim();
        String senderId = String.valueOf(
            call.getString("senderId", "")
        ).trim();
        String dedupeId = String.valueOf(
            call.getString("dedupeId", "")
        ).trim();

        if (messageId.isEmpty() || conversationId.isEmpty()) {
            call.resolve();
            return;
        }

        Map<String, String> data = new HashMap<>();
        try {
            JSONObject extra = call.getData();
            if (extra != null) {
                Iterator<String> keys = extra.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    String value = extra.optString(key, "");
                    if (value != null && !value.isEmpty()) {
                        data.put(key, value);
                    }
                }
            }
        } catch (Exception ignored) {
            // Sin datos extra, el aviso se muestra igualmente.
        }

        FiunMessageNotifier.show(
            getContext(),
            senderName.isEmpty() ? "Alguien" : senderName,
            body,
            messageId,
            conversationId,
            senderId,
            "message",
            true,
            data,
            dedupeId.isEmpty() ? messageId : dedupeId
        );
        call.resolve();
    }

    @PluginMethod
    public void notifyNudge(PluginCall call) {
        String senderName = call.getString("senderName", "Alguien");
        String nudgeId = call.getString("nudgeId", null);
        String conversationId = call.getString("conversationId", "");
        String senderId = call.getString("senderId", "");

        FiunNudgePlayer.show(
            getContext(),
            senderName,
            nudgeId,
            conversationId,
            senderId
        );

        call.resolve();
    }

    /** Guarda el desfase de reloj (servidor - dispositivo) para validar FCM. */
    @PluginMethod
    public void setClockOffset(PluginCall call) {
        Double requested = call.getDouble("offsetMs", 0d);
        long offsetMs = requested == null ? 0L : Math.round(requested);

        prefs().edit().putLong("clockOffsetMs", offsetMs).apply();
        call.resolve();
    }

    /**
     * Lee la cabecera Date del servidor sin las restricciones CORS de la
     * WebView. Se usa una sola petición ligera cada varios minutos.
     */
    @PluginMethod
    public void getServerTime(PluginCall call) {
        String url = String.valueOf(call.getString("url", "")).trim();
        String apiKey = String.valueOf(call.getString("apiKey", "")).trim();

        if (url.isEmpty()) {
            url = String.valueOf(
                prefs().getString("watcherSupabaseUrl", "")
            ).trim();
        }
        if (apiKey.isEmpty()) {
            apiKey = String.valueOf(
                prefs().getString("watcherAnonKey", "")
            ).trim();
        }
        if (url.isEmpty()) {
            call.reject("Sin URL de servidor.");
            return;
        }

        final String endpoint =
            url.replaceAll("/+$", "") + "/auth/v1/health";
        final String key = apiKey;

        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(endpoint)
                    .openConnection();
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(2500);
                connection.setReadTimeout(2500);
                connection.setUseCaches(false);
                if (!key.isEmpty()) {
                    connection.setRequestProperty("apikey", key);
                }
                connection.getResponseCode();

                String dateHeader = connection.getHeaderField("Date");
                if (dateHeader == null || dateHeader.trim().isEmpty()) {
                    call.reject("El servidor no devolvió cabecera Date.");
                    return;
                }

                long serverTime = ZonedDateTime.parse(
                    dateHeader.trim(),
                    DateTimeFormatter.RFC_1123_DATE_TIME
                ).toInstant().toEpochMilli();

                JSObject result = new JSObject();
                result.put("serverTime", serverTime);
                call.resolve(result);
            } catch (Exception error) {
                String message = error.getMessage();
                call.reject(
                    message == null || message.isEmpty()
                        ? "No se pudo consultar la hora del servidor."
                        : message
                );
            } finally {
                if (connection != null) connection.disconnect();
            }
        }).start();
    }

    /** Informa a Android del chat que la WebView está mostrando ahora. */
    @PluginMethod
    public void setActiveChat(PluginCall call) {
        String conversationId = call.getString("conversationId", "");
        String senderId = call.getString("senderId", "");

        FiunAppState.setActiveChat(conversationId, senderId);
        call.resolve();
    }

    /**
     * Quita de la barra de estado las notificaciones pendientes de un chat al
     * abrirlo o al marcar sus mensajes como leídos.
     */
    @PluginMethod
    public void clearChatNotifications(PluginCall call) {
        String conversationId = call.getString("conversationId", "");
        String senderId = call.getString("senderId", "");

        FiunMessageNotifier.clearForConversation(
            getContext(),
            conversationId,
            senderId
        );
        call.resolve();
    }

    /** Devuelve y consume el chat de la última notificación pulsada. */
    @PluginMethod
    public void consumePendingNotification(PluginCall call) {
        JSONObject pending = FiunNotificationRouter.consumePending(
            getContext()
        );

        if (pending == null) {
            call.resolve(new JSObject());
            return;
        }

        try {
            call.resolve(JSObject.fromJSONObject(pending));
        } catch (Exception ignored) {
            call.resolve(new JSObject());
        }
    }

    /** Devuelve los mensajes/zumbidos recibidos por FCM en segundo plano. */
    @PluginMethod
    public void consumePendingChatEvents(PluginCall call) {
        JSObject result = new JSObject();

        try {
            result.put(
                "events",
                FiunNotificationRouter.consumePendingEvents(getContext())
            );
        } catch (Exception ignored) {
            result.put("events", new org.json.JSONArray());
        }

        call.resolve(result);
    }

    /** Sonido y vibración nativos cuando Fiun ya está en primer plano. */
    @PluginMethod
    public void playNudgeFeedback(PluginCall call) {
        FiunNudgePlayer.playFeedback(getContext());
        call.resolve();
    }

    /** Activa o desactiva los zumbidos nativos (el permiso se conserva). */
    @PluginMethod
    public void setNudgesEnabled(PluginCall call) {
        Boolean requested = call.getBoolean("enabled", true);
        boolean enabled = requested == null || requested;

        prefs().edit().putBoolean("nudgesEnabled", enabled).apply();

        if (!enabled) FiunNudgePlayer.stop(getContext());

        JSObject result = statusObject();
        result.put("nudges", enabled);
        call.resolve(result);
    }

    /** Guarda el tono de notificación (independiente del sonido de zumbido). */
    @PluginMethod
    public void setNotificationSound(PluginCall call) {
        String sound = call.getString("sound", "fiun");
        String normalized = sound == null || sound.isEmpty() ? "fiun" : sound;

        prefs()
            .edit()
            .putString("notificationSound", normalized)
            .apply();
        // Libera el tono anterior y precarga en segundo plano solo el nuevo.
        FiunMessageNotifier.preload(getContext(), normalized);

        call.resolve();
    }

    /**
     * Guarda una copia de la sesión para recuperarla si el WebView pierde su
     * almacenamiento. Ya no arranca ningún servicio de sondeo: los avisos con
     * la app cerrada llegan por FCM.
     */
    @PluginMethod
    public void setNudgeWatcher(PluginCall call) {
        Boolean requested = call.getBoolean("enabled", true);
        boolean enabled = requested == null || requested;
        SharedPreferences preferences = prefs();

        if (!enabled) {
            preferences
                .edit()
                .remove("watcherUserId")
                .remove("watcherAccessToken")
                .remove("watcherRefreshToken")
                .remove("watcherSupabaseUrl")
                .remove("watcherAnonKey")
                .remove("watcherLastNudgeAt")
                .remove("watcherLastMessageAt")
                .remove("seenNudgeIds")
                .remove("seenMessageIds")
                .remove("pendingNudgeSender")
                .remove("pendingNudgeId")
                .remove("pendingNudgeConversationId")
                .remove("pendingNudgeSenderId")
                .remove("pendingNudgeSentAt")
                .remove("pendingNudgeAt")
                .remove("watcherStaleToken")
                .apply();

            FiunNotificationRouter.clearPendingEvents(getContext());
            FiunNotificationRouter.clearPending(getContext());
            FiunReplySender.clearPending(getContext());

            JSObject result = statusObject();
            result.put("watcher", false);
            call.resolve(result);
            return;
        }

        String userId = String.valueOf(call.getString("userId", "")).trim();
        String accessToken = String.valueOf(
            call.getString("accessToken", "")
        ).trim();
        String refreshToken = String.valueOf(
            call.getString("refreshToken", "")
        ).trim();
        String supabaseUrl = String.valueOf(
            call.getString("supabaseUrl", "")
        ).trim();
        String anonKey = String.valueOf(call.getString("anonKey", "")).trim();

        if (
            userId.isEmpty() ||
            accessToken.isEmpty() ||
            supabaseUrl.isEmpty() ||
            anonKey.isEmpty()
        ) {
            call.reject("Faltan datos de sesión para activar los zumbidos.");
            return;
        }

        SharedPreferences.Editor editor = preferences
            .edit()
            .putString("watcherUserId", userId)
            .putString("watcherAccessToken", accessToken)
            .putString("watcherRefreshToken", refreshToken)
            .putString("watcherSupabaseUrl", supabaseUrl)
            .putString("watcherAnonKey", anonKey);

        editor.apply();

        // Con la sesión renovada, reintenta las respuestas que quedaron en
        // cola desde la notificación (por ejemplo sin conexión o token viejo).
        FiunReplySender.flushPendingAsync(getContext());

        JSObject result = statusObject();
        result.put("watcher", true);
        call.resolve(result);
    }

    /** Devuelve la copia de la sesión guardada para el vigilante nativo. */
    @PluginMethod
    public void getNudgeWatcherSession(PluginCall call) {
        SharedPreferences preferences = prefs();
        JSObject result = new JSObject();
        result.put("userId", preferences.getString("watcherUserId", ""));
        result.put(
            "accessToken",
            preferences.getString("watcherAccessToken", "")
        );
        result.put(
            "refreshToken",
            preferences.getString("watcherRefreshToken", "")
        );
        call.resolve(result);
    }

    /** Devuelve el último zumbido nativo que abrió la app, una sola vez. */
    @PluginMethod
    public void consumePendingNudge(PluginCall call) {
        SharedPreferences preferences = prefs();
        String senderName = preferences.getString("pendingNudgeSender", "");
        String nudgeId = preferences.getString("pendingNudgeId", "");
        String conversationId = preferences.getString(
            "pendingNudgeConversationId",
            ""
        );
        String senderId = preferences.getString(
            "pendingNudgeSenderId",
            ""
        );
        String sentAt = preferences.getString("pendingNudgeSentAt", "");
        long at = preferences.getLong("pendingNudgeAt", 0);

        preferences
            .edit()
            .remove("pendingNudgeSender")
            .remove("pendingNudgeId")
            .remove("pendingNudgeConversationId")
            .remove("pendingNudgeSenderId")
            .remove("pendingNudgeSentAt")
            .remove("pendingNudgeAt")
            .apply();

        JSObject result = new JSObject();
        result.put("senderName", senderName);
        result.put("nudgeId", nudgeId);
        result.put("conversationId", conversationId);
        result.put("senderId", senderId);
        result.put("sentAt", sentAt);
        result.put("at", at);
        call.resolve(result);
    }

    /** Borra el aviso pendiente cuando la app ya lo mostró en vivo. */
    @PluginMethod
    public void clearPendingNudge(PluginCall call) {
        String nudgeId = String.valueOf(call.getString("nudgeId", "")).trim();
        SharedPreferences preferences = prefs();
        String pending = preferences.getString("pendingNudgeId", "");

        if (nudgeId.isEmpty() || nudgeId.equals(pending)) {
            preferences
                .edit()
                .remove("pendingNudgeSender")
                .remove("pendingNudgeId")
                .remove("pendingNudgeConversationId")
                .remove("pendingNudgeSenderId")
                .remove("pendingNudgeSentAt")
                .remove("pendingNudgeAt")
                .apply();
        }

        call.resolve();
    }

    private JSObject statusObject() {
        Context context = getContext();
        JSObject result = new JSObject();

        boolean notifications =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;

        PowerManager power = (PowerManager) context.getSystemService(
            Context.POWER_SERVICE
        );
        boolean battery =
            power != null &&
            power.isIgnoringBatteryOptimizations(context.getPackageName());

        result.put("notifications", notifications);
        result.put("battery", battery);
        // Fiun ya no usa un servicio en primer plano (evita el aviso fijo que
        // algunos teléfonos no dejan quitar). Los avisos llegan por FCM.
        result.put("service", false);
        result.put("nudges", FiunNudgePlayer.areNudgesEnabled(context));
        result.put(
            "watcher",
            !String.valueOf(prefs().getString("watcherUserId", "")).isEmpty()
        );

        return result;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(statusObject());
    }

    /**
     * Indica si esta build tiene google-services.json y, por tanto, Firebase
     * inicializado. Evita llamar al plugin de push cuando la app se compiló
     * sin credenciales (lo que lanzaría una excepción nativa).
     */
    @PluginMethod
    public void isPushAvailable(PluginCall call) {
        boolean available = false;

        try {
            available = !FirebaseApp.getApps(getContext()).isEmpty();
        } catch (Exception ignored) {
            // Sin Firebase inicializado.
        }

        JSObject result = new JSObject();
        result.put("available", available);
        call.resolve(result);
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        ) {
            call.resolve(statusObject());
            return;
        }

        if (getActivity() == null) {
            call.reject("No hay una actividad activa.");
            return;
        }

        getActivity().runOnUiThread(() ->
            getActivity().requestPermissions(
                new String[] { Manifest.permission.POST_NOTIFICATIONS },
                PERMISSION_REQUEST
            )
        );

        call.resolve(statusObject());
    }

    @PluginMethod
    public void requestBatteryOptimization(PluginCall call) {
        Context context = getContext();
        PowerManager power = (PowerManager) context.getSystemService(
            Context.POWER_SERVICE
        );

        if (
            power != null &&
            power.isIgnoringBatteryOptimizations(context.getPackageName())
        ) {
            call.resolve(statusObject());
            return;
        }

        try {
            Intent intent = new Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:" + context.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        } catch (Exception error) {
            try {
                Intent fallback = new Intent(
                    Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS
                );
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
            } catch (Exception ignored) {
                call.reject("No se pudo abrir los ajustes de batería.");
                return;
            }
        }

        call.resolve(statusObject());
    }

    /**
     * Método conservado por compatibilidad con versiones antiguas de la web.
     * Fiun ya no arranca servicios en primer plano: las notificaciones llegan
     * por FCM y no se deja ningún aviso fijo en la barra de estado.
     */
    @PluginMethod
    public void setPriorityService(PluginCall call) {
        JSObject result = statusObject();
        result.put("service", false);
        call.resolve(result);
    }
}
