package com.fiun.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Servicio en primer plano que mantiene el proceso de Fiun vivo y consulta la
 * tabla `nudges` y los mensajes nuevos cada pocos segundos. Así los zumbidos y
 * los mensajes llegan con la app cerrada o el teléfono bloqueado, sin depender
 * de que la WebView siga ejecutándose.
 */
public class FiunPriorityService extends Service {

    public static final String CHANNEL_ID = "fiun_priority_v1";
    public static final int NOTIFICATION_ID = 4101;
    private static final String PREFS = "fiun_native";
    private static final long POLL_SECONDS = 6;

    private ScheduledExecutorService scheduler;

    static Notification buildNotification(Context context) {
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );

        PendingIntent pending = PendingIntent.getActivity(
            context,
            4102,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_fiun)
            .setContentTitle("Fiun está activo")
            .setContentText("Listo para recibir zumbidos y mensajes al instante.")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setShowWhen(false)
            .setContentIntent(pending)
            .build();
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager manager =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Fiun en segundo plano",
            NotificationManager.IMPORTANCE_MIN
        );
        channel.setDescription(
            "Mantiene Fiun listo para recibir zumbidos inmediatos."
        );
        channel.setShowBadge(false);
        channel.setSound(null, null);
        manager.createNotificationChannel(channel);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = buildNotification(this);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceCompat.startForeground(
                    this,
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception error) {
            // Si el sistema bloquea el servicio, la app sigue funcionando.
        }

        getSharedPreferences(PREFS, MODE_PRIVATE)
            .edit()
            .putBoolean("priorityService", true)
            .apply();

        startPolling();

        return START_STICKY;
    }

    private void startPolling() {
        if (scheduler != null) return;

        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(
            this::pollWatch,
            1,
            POLL_SECONDS,
            TimeUnit.SECONDS
        );
    }

    /**
     * Consulta zumbidos y mensajes en cada ciclo. Mientras la app está en
     * primer plano solo avanza las marcas de tiempo: la WebView ya reproduce
     * el sonido y actualiza la interfaz para no duplicar avisos.
     */
    private void pollWatch() {
        pollNudges();
        pollMessages();
        pollActivityNotifications();
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    /**
     * La interfaz solo debe encargarse del aviso si está visible y la pantalla
     * está encendida. Al bloquear el teléfono o apagar la pantalla el servicio
     * toma el control aunque Android todavía no haya pausado la Activity.
     */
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

    private void pollNudges() {
        try {
            String userId = prefs().getString("watcherUserId", "");
            String accessToken = prefs().getString("watcherAccessToken", "");
            String supabaseUrl = prefs().getString("watcherSupabaseUrl", "");
            String anonKey = prefs().getString("watcherAnonKey", "");

            if (
                userId.isEmpty() ||
                accessToken.isEmpty() ||
                supabaseUrl.isEmpty() ||
                anonKey.isEmpty()
            ) {
                return;
            }

            String body = fetchLatestNudge(
                supabaseUrl,
                anonKey,
                accessToken,
                userId
            );

            if (body == null) return;

            JSONArray rows = new JSONArray(body);
            if (rows.length() == 0) return;

            JSONObject row = rows.getJSONObject(0);
            String nudgeId = row.optString("id");
            String createdAt = row.optString("created_at");
            JSONObject sender = row.optJSONObject("sender");
            String senderName = "Alguien";

            if (sender != null) {
                String fullName = sender.optString("full_name", "").trim();
                String username = sender.optString("username", "").trim();
                if (!fullName.isEmpty()) senderName = fullName;
                else if (!username.isEmpty()) senderName = username;
            }

            long seenAt = System.currentTimeMillis();
            try {
                if (!createdAt.isEmpty()) {
                    seenAt = Instant.parse(createdAt).toEpochMilli();
                }
            } catch (Exception ignored) {
                // Usamos la hora actual si el timestamp no se puede leer.
            }

            prefs()
                .edit()
                .putLong("watcherLastNudgeAt", seenAt + 1)
                .apply();

            // Con la app visible, la WebView ya hace temblar la pantalla y
            // reproduce el zumbido. Solo evitamos repetirlo.
            if (isUiActive()) return;

            FiunNudgePlayer.show(this, senderName, nudgeId);
        } catch (Exception ignored) {
            // Se reintenta en el siguiente ciclo.
        }
    }

    /**
     * Busca mensajes de texto nuevos dirigidos al usuario. Las políticas RLS
     * de Supabase limitan la consulta a sus conversaciones; además se comprueba
     * que la conversación sea directa y con el usuario como participante.
     */
    private void pollMessages() {
        try {
            String userId = prefs().getString("watcherUserId", "");
            String accessToken = prefs().getString("watcherAccessToken", "");
            String supabaseUrl = prefs().getString("watcherSupabaseUrl", "");
            String anonKey = prefs().getString("watcherAnonKey", "");

            if (
                userId.isEmpty() ||
                accessToken.isEmpty() ||
                supabaseUrl.isEmpty() ||
                anonKey.isEmpty()
            ) {
                return;
            }

            long last = prefs().getLong(
                "watcherLastMessageAt",
                System.currentTimeMillis()
            );
            long recentFloor = System.currentTimeMillis() - 5 * 60 * 1000L;
            if (last < recentFloor) last = recentFloor;

            String body = fetchMessages(
                supabaseUrl,
                anonKey,
                accessToken,
                userId,
                last
            );

            if (body == null) return;

            JSONArray rows = new JSONArray(body);
            if (rows.length() == 0) return;

            for (int index = 0; index < rows.length(); index += 1) {
                JSONObject row = rows.getJSONObject(index);
                String messageId = row.optString("id");
                String createdAt = row.optString("created_at");
                String kind = row.optString("kind", "text");
                String text = row.optString("body", "");

                long messageAt = System.currentTimeMillis();
                try {
                    if (!createdAt.isEmpty()) {
                        messageAt = Instant.parse(createdAt).toEpochMilli();
                    }
                } catch (Exception ignored) {
                    // Usamos la hora actual si el timestamp no se puede leer.
                }

                if (messageAt >= last) last = messageAt + 1;

                // Los zumbidos los gestiona pollNudges con su aviso fuerte.
                if ("nudge".equals(kind)) continue;

                JSONObject conversation = row.optJSONObject("conversation");

                if (conversation != null) {
                    String low = conversation.optString("direct_low", "");
                    String high = conversation.optString("direct_high", "");

                    if (!userId.equals(low) && !userId.equals(high)) {
                        continue;
                    }
                }

                if (isUiActive()) continue;

                JSONObject sender = row.optJSONObject("sender");
                String senderName = "Alguien";

                if (sender != null) {
                    String fullName = sender.optString("full_name", "").trim();
                    String username = sender.optString("username", "").trim();
                    if (!fullName.isEmpty()) senderName = fullName;
                    else if (!username.isEmpty()) senderName = username;
                }

                FiunMessageNotifier.show(this, senderName, text, messageId);
            }

            prefs()
                .edit()
                .putLong("watcherLastMessageAt", last)
                .apply();
        } catch (Exception ignored) {
            // Se reintenta en el siguiente ciclo.
        }
    }

    /**
     * Busca reacciones y comentarios nuevos en los estados del usuario.
     * Con la app en primer plano la WebView muestra el aviso; en segundo plano
     * el servicio usa FiunMessageNotifier para encender la pantalla y avisar.
     */
    private void pollActivityNotifications() {
        try {
            String userId = prefs().getString("watcherUserId", "");
            String accessToken = prefs().getString("watcherAccessToken", "");
            String supabaseUrl = prefs().getString("watcherSupabaseUrl", "");
            String anonKey = prefs().getString("watcherAnonKey", "");

            if (
                userId.isEmpty() ||
                accessToken.isEmpty() ||
                supabaseUrl.isEmpty() ||
                anonKey.isEmpty()
            ) {
                return;
            }

            long last = prefs().getLong(
                "watcherLastActivityAt",
                System.currentTimeMillis()
            );
            long recentFloor = System.currentTimeMillis() - 5 * 60 * 1000L;
            if (last < recentFloor) last = recentFloor;

            String body = fetchActivityNotifications(
                supabaseUrl,
                anonKey,
                accessToken,
                userId,
                last
            );

            if (body == null) return;

            JSONArray rows = new JSONArray(body);
            if (rows.length() == 0) return;

            for (int index = 0; index < rows.length(); index += 1) {
                JSONObject row = rows.getJSONObject(index);
                String notificationId = row.optString("id");
                String kind = row.optString("kind", "");
                String comment = row.optString("body", "");
                String createdAt = row.optString("created_at");

                long activityAt = System.currentTimeMillis();
                try {
                    if (!createdAt.isEmpty()) {
                        activityAt = Instant.parse(createdAt).toEpochMilli();
                    }
                } catch (Exception ignored) {
                    // Usamos la hora actual si el timestamp no se puede leer.
                }

                if (activityAt >= last) last = activityAt + 1;

                if (isUiActive()) continue;

                JSONObject actor = row.optJSONObject("actor");
                String actorName = "Alguien";

                if (actor != null) {
                    String fullName = actor.optString("full_name", "").trim();
                    String username = actor.optString("username", "").trim();
                    if (!fullName.isEmpty()) actorName = fullName;
                    else if (!username.isEmpty()) actorName = username;
                }

                String message;

                if ("status_like".equals(kind)) {
                    message = "Le gustó tu estado.";
                } else if ("status_funny".equals(kind)) {
                    message = "Se divirtió con tu estado.";
                } else if ("status_comment".equals(kind)) {
                    String trimmed = comment.trim();
                    if (trimmed.length() > 140) {
                        trimmed = trimmed.substring(0, 140) + "…";
                    }
                    message = trimmed.isEmpty()
                        ? "Comentó tu estado."
                        : "Comentó tu estado: \"" + trimmed + "\"";
                } else {
                    message = "Interactuó con tu estado.";
                }

                FiunMessageNotifier.show(
                    this,
                    actorName,
                    message,
                    notificationId
                );
            }

            prefs()
                .edit()
                .putLong("watcherLastActivityAt", last)
                .apply();
        } catch (Exception ignored) {
            // Se reintenta en el siguiente ciclo.
        }
    }

    private String fetchActivityNotifications(
        String supabaseUrl,
        String anonKey,
        String accessToken,
        String userId,
        long last
    ) {
        String body = requestActivityNotifications(
            supabaseUrl,
            anonKey,
            accessToken,
            userId,
            last
        );

        if (body == null) {
            String refreshed = refreshAccessToken(
                supabaseUrl,
                anonKey,
                prefs().getString("watcherRefreshToken", "")
            );

            if (refreshed != null) {
                body = requestActivityNotifications(
                    supabaseUrl,
                    anonKey,
                    refreshed,
                    userId,
                    last
                );
            }
        }

        return body;
    }

    private String requestActivityNotifications(
        String supabaseUrl,
        String anonKey,
        String accessToken,
        String userId,
        long last
    ) {
        HttpURLConnection connection = null;

        try {
            String lastIso = Instant.ofEpochMilli(last).toString();
            String url =
                supabaseUrl.replaceAll("/$", "") +
                "/rest/v1/activity_notifications" +
                "?select=id,kind,body,created_at," +
                "actor:profiles!activity_notifications_actor_id_fkey(full_name,username)" +
                "&recipient_id=eq." +
                URLEncoder.encode(userId, StandardCharsets.UTF_8.name()) +
                "&created_at=gt." +
                URLEncoder.encode(lastIso, StandardCharsets.UTF_8.name()) +
                "&order=created_at.asc&limit=5";

            URL target = new URL(url);
            connection = (HttpURLConnection) target.openConnection();
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(25_000);
            connection.setRequestProperty("apikey", anonKey);
            connection.setRequestProperty(
                "Authorization",
                "Bearer " + accessToken
            );
            connection.setRequestProperty("Accept", "application/json");

            int code = connection.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) return null;

            return readBody(connection.getInputStream());
        } catch (Exception ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String fetchMessages(
        String supabaseUrl,
        String anonKey,
        String accessToken,
        String userId,
        long last
    ) {
        String body = requestMessages(
            supabaseUrl,
            anonKey,
            accessToken,
            userId,
            last
        );

        if (body == null) {
            String refreshed = refreshAccessToken(
                supabaseUrl,
                anonKey,
                prefs().getString("watcherRefreshToken", "")
            );

            if (refreshed != null) {
                body = requestMessages(
                    supabaseUrl,
                    anonKey,
                    refreshed,
                    userId,
                    last
                );
            }
        }

        return body;
    }

    private String requestMessages(
        String supabaseUrl,
        String anonKey,
        String accessToken,
        String userId,
        long last
    ) {
        HttpURLConnection connection = null;

        try {
            String lastIso = Instant.ofEpochMilli(last).toString();
            String url =
                supabaseUrl.replaceAll("/$", "") +
                "/rest/v1/messages?select=id,body,kind,created_at,sender_id," +
                "sender:profiles!messages_sender_id_fkey(full_name,username)," +
                "conversation:conversations!messages_conversation_id_fkey(" +
                "direct_low,direct_high)" +
                "&sender_id=neq." +
                URLEncoder.encode(userId, StandardCharsets.UTF_8.name()) +
                "&deleted_at=is.null" +
                "&created_at=gt." +
                URLEncoder.encode(lastIso, StandardCharsets.UTF_8.name()) +
                "&order=created_at.asc&limit=5";

            URL target = new URL(url);
            connection = (HttpURLConnection) target.openConnection();
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(25_000);
            connection.setRequestProperty("apikey", anonKey);
            connection.setRequestProperty(
                "Authorization",
                "Bearer " + accessToken
            );
            connection.setRequestProperty("Accept", "application/json");

            int code = connection.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) return null;

            return readBody(connection.getInputStream());
        } catch (Exception ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String fetchLatestNudge(
        String supabaseUrl,
        String anonKey,
        String accessToken,
        String userId
    ) {
        String body = requestNudges(
            supabaseUrl,
            anonKey,
            accessToken,
            userId
        );

        if (body == null) {
            String refreshed = refreshAccessToken(
                supabaseUrl,
                anonKey,
                prefs().getString("watcherRefreshToken", "")
            );

            if (refreshed != null) {
                body = requestNudges(supabaseUrl, anonKey, refreshed, userId);
            }
        }

        return body;
    }

    private String requestNudges(
        String supabaseUrl,
        String anonKey,
        String accessToken,
        String userId
    ) {
        HttpURLConnection connection = null;

        try {
            long last = prefs().getLong(
                "watcherLastNudgeAt",
                System.currentTimeMillis()
            );
            // No reproducimos zumbidos antiguos si el teléfono estuvo apagado
            // o sin conexión durante mucho tiempo.
            long recentFloor = System.currentTimeMillis() - 5 * 60 * 1000L;
            if (last < recentFloor) last = recentFloor;
            String lastIso = Instant.ofEpochMilli(last).toString();
            String url =
                supabaseUrl.replaceAll("/$", "") +
                "/rest/v1/nudges?select=id,created_at," +
                "sender:profiles!nudges_sender_id_fkey(full_name,username)" +
                "&recipient_id=eq." +
                URLEncoder.encode(userId, StandardCharsets.UTF_8.name()) +
                "&created_at=gt." +
                URLEncoder.encode(lastIso, StandardCharsets.UTF_8.name()) +
                "&order=created_at.desc&limit=1";

            URL target = new URL(url);
            connection = (HttpURLConnection) target.openConnection();
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(25_000);
            connection.setRequestProperty("apikey", anonKey);
            connection.setRequestProperty(
                "Authorization",
                "Bearer " + accessToken
            );
            connection.setRequestProperty("Accept", "application/json");

            int code = connection.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) return null;

            return readBody(connection.getInputStream());
        } catch (Exception ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String refreshAccessToken(
        String supabaseUrl,
        String anonKey,
        String refreshToken
    ) {
        if (refreshToken == null || refreshToken.trim().isEmpty()) return null;

        HttpURLConnection connection = null;

        try {
            URL target = new URL(
                supabaseUrl.replaceAll("/$", "") +
                    "/auth/v1/token?grant_type=refresh_token"
            );
            connection = (HttpURLConnection) target.openConnection();
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(25_000);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("apikey", anonKey);
            connection.setRequestProperty(
                "Content-Type",
                "application/json"
            );
            connection.setRequestProperty("Accept", "application/json");

            String payload = new JSONObject()
                .put("refresh_token", refreshToken)
                .toString();

            try (
                OutputStream output = connection.getOutputStream()
            ) {
                output.write(payload.getBytes(StandardCharsets.UTF_8));
            }

            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                return null;
            }

            JSONObject json = new JSONObject(
                readBody(connection.getInputStream())
            );
            String accessToken = json.optString("access_token", "");
            String nextRefresh = json.optString("refresh_token", "");

            if (accessToken.isEmpty()) return null;

            SharedPreferences.Editor editor = prefs()
                .edit()
                .putString("watcherAccessToken", accessToken);

            if (!nextRefresh.isEmpty()) {
                editor.putString("watcherRefreshToken", nextRefresh);
            }

            editor.apply();
            return accessToken;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String readBody(InputStream stream) throws Exception {
        StringBuilder builder = new StringBuilder();

        try (
            BufferedReader reader = new BufferedReader(
                new InputStreamReader(stream, StandardCharsets.UTF_8)
            )
        ) {
            String line;
            while ((line = reader.readLine()) != null) {
                builder.append(line);
            }
        }

        return builder.toString();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Si el usuario cierra la app desde recientes, intentamos mantener vivo
        // el vigilante para que los zumbidos sigan llegando.
        try {
            Intent restart = new Intent(
                getApplicationContext(),
                FiunPriorityService.class
            );
            restart.setPackage(getPackageName());

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(restart);
            } else {
                startService(restart);
            }
        } catch (Exception ignored) {
            // Android puede bloquear el reinicio; se recupera al abrir Fiun.
        }

        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }

        getSharedPreferences(PREFS, MODE_PRIVATE)
            .edit()
            .putBoolean("priorityService", false)
            .apply();

        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {
            // Sin servicio activo.
        }

        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
