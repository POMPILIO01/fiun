package com.fiun.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Reporta errores de la app a Supabase (tabla app_error_reports mediante la
 * RPC fiun_report_app_error) para que el administrador reciba un aviso push.
 *
 * Los crashes nativos se guardan primero en SharedPreferences de forma
 * síncrona y se envían en el siguiente arranque o en cuanto haya red, para no
 * perder el reporte si el proceso muere de inmediato.
 */
final class FiunErrorReporter {

    private static final String TAG = "FiunErrors";
    private static final String PREFS = "fiun_native";
    private static final String KEY_PENDING = "pendingErrorReports";
    private static final String KEY_URL = "errorReportUrl";
    private static final String KEY_ANON = "errorReportAnonKey";
    private static final String KEY_VERSION = "errorReportAppVersion";
    private static final String KEY_USER = "errorReportUserId";
    private static final int MAX_PENDING = 8;
    private static final int MAX_ATTEMPTS = 5;
    private static final long MAX_AGE_MS = 7L * 24L * 60L * 60L * 1000L;
    private static final int CONNECT_TIMEOUT_MS = 6_000;
    private static final int READ_TIMEOUT_MS = 6_000;

    private static final Object LOCK = new Object();
    private static final ExecutorService FLUSH_EXECUTOR =
        Executors.newSingleThreadExecutor();
    private static final AtomicBoolean FLUSHING = new AtomicBoolean(false);
    private static volatile boolean installed = false;
    private static volatile Context appContext;

    private FiunErrorReporter() {}

    static void install(Context context) {
        if (context == null) return;
        appContext = context.getApplicationContext();

        synchronized (LOCK) {
            if (installed) return;
            installed = true;

            final Thread.UncaughtExceptionHandler previous =
                Thread.getDefaultUncaughtExceptionHandler();

            Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
                try {
                    record(
                        appContext,
                        "native_crash",
                        buildMessage(throwable),
                        stackTrace(throwable),
                        "Crash en hilo " + (thread == null ? "?" : thread.getName()),
                        true
                    );
                } catch (Throwable ignored) {
                    // Nunca se debe tapar el crash original.
                }

                if (previous != null) {
                    previous.uncaughtException(thread, throwable);
                } else {
                    android.os.Process.killProcess(android.os.Process.myPid());
                    System.exit(1);
                }
            });
        }
    }

    /** Guarda la configuración de Supabase que usa el reporte nativo. */
    static void configure(
        Context context,
        String supabaseUrl,
        String anonKey,
        String appVersion,
        String userId
    ) {
        if (context == null) return;
        Context app = context.getApplicationContext();
        SharedPreferences.Editor editor = prefs(app).edit();
        String url = clean(supabaseUrl);
        String key = clean(anonKey);

        if (!url.isEmpty()) editor.putString(KEY_URL, url);
        if (!key.isEmpty()) editor.putString(KEY_ANON, key);
        if (appVersion != null) {
            editor.putString(KEY_VERSION, clean(appVersion));
        }
        if (userId != null) {
            editor.putString(KEY_USER, clean(userId));
        }

        editor.apply();
        flushPendingAsync(app);
    }

    /** Reporta un error no fatal desde código nativo o desde el puente JS. */
    static void reportNonFatal(
        Context context,
        String source,
        String message,
        String stack,
        String contextLabel
    ) {
        try {
            Context app = context == null ? appContext : context.getApplicationContext();
            if (app == null) return;
            record(app, source, message, stack, contextLabel, false);
        } catch (Throwable error) {
            Log.w(TAG, "No se pudo registrar el error: " + error);
        }
    }

    static void reportNonFatal(
        Context context,
        String source,
        String message,
        String stack
    ) {
        reportNonFatal(context, source, message, stack, "");
    }

    private static void record(
        Context context,
        String source,
        String message,
        String stack,
        String contextLabel,
        boolean sync
    ) {
        if (context == null) return;

        String cleanMessage = clean(message);
        if (cleanMessage.isEmpty()) cleanMessage = "Error desconocido";
        if (cleanMessage.length() > 1000) cleanMessage = cleanMessage.substring(0, 1000);

        try {
            JSONObject item = new JSONObject();
            item.put("id", UUID.randomUUID().toString());
            item.put("platform", "android");
            item.put("source", clean(source).isEmpty() ? "native" : clean(source));
            item.put("app_version", appVersion(context));
            item.put("device", deviceLabel());
            item.put("user_id", currentUserId(context));
            item.put("message", cleanMessage);
            item.put("stack", truncate(stack, 6000));
            item.put("context", truncate(clean(contextLabel), 240));
            item.put("created_at", Instant.now().toString());
            item.put("attempts", 0);

            synchronized (LOCK) {
                JSONArray current = readPending(context);
                JSONArray next = new JSONArray();

                // Evita duplicar el mismo error si se dispara en ráfaga.
                for (int index = 0; index < current.length(); index += 1) {
                    JSONObject existing = current.optJSONObject(index);
                    if (existing == null) continue;
                    if (
                        cleanMessage.equals(existing.optString("message", "")) &&
                        clean(source).equals(existing.optString("source", ""))
                    ) {
                        // Se conserva el existente y se actualiza al final.
                        continue;
                    }
                    next.put(existing);
                }

                next.put(item);
                JSONArray trimmed = new JSONArray();
                int start = Math.max(0, next.length() - MAX_PENDING);
                for (int index = start; index < next.length(); index += 1) {
                    trimmed.put(next.opt(index));
                }
                writePending(context, trimmed, true);
            }
        } catch (Throwable error) {
            Log.w(TAG, "No se pudo serializar el error: " + error);
            return;
        }

        if (!sync) flushPendingAsync(context);
    }

    static void flushPendingAsync(Context context) {
        if (context == null) return;
        final Context app = context.getApplicationContext();

        try {
            FLUSH_EXECUTOR.execute(() -> {
                if (!FLUSHING.compareAndSet(false, true)) return;
                try {
                    flushPending(app);
                } catch (Throwable error) {
                    Log.w(TAG, "Fallo al enviar reportes pendientes: " + error);
                } finally {
                    FLUSHING.set(false);
                }
            });
        } catch (Throwable ignored) {
            // Sin cola disponible: se reintentará al próximo arranque.
        }
    }

    private static void flushPending(Context context) {
        SharedPreferences preferences = prefs(context);
        String baseUrl = clean(preferences.getString(KEY_URL, ""));
        String anonKey = clean(preferences.getString(KEY_ANON, ""));

        if (baseUrl.isEmpty() || anonKey.isEmpty()) return;

        JSONArray snapshot;
        synchronized (LOCK) {
            snapshot = readPending(context);
        }

        if (snapshot.length() == 0) return;
        List<String> handledIds = new ArrayList<>();
        long now = System.currentTimeMillis();

        for (int index = 0; index < snapshot.length(); index += 1) {
            JSONObject item = snapshot.optJSONObject(index);
            if (item == null) continue;

            String id = clean(item.optString("id", ""));
            if (id.isEmpty()) continue;

            int attempts = item.optInt("attempts", 0);
            String createdAt = item.optString("created_at", "");
            boolean tooOld = false;

            try {
                tooOld = Instant.parse(createdAt).toEpochMilli() + MAX_AGE_MS < now;
            } catch (Exception ignored) {
                tooOld = false;
            }

            if (attempts >= MAX_ATTEMPTS || tooOld) {
                handledIds.add(id);
                continue;
            }


            int status = sendReport(context, baseUrl, anonKey, item);

            if (status >= 200 && status < 300) {
                handledIds.add(id);
                Log.i(TAG, "Reporte de error enviado. status=" + status);
                continue;
            }

            boolean retryable =
                status == 0 ||
                status == 408 ||
                status == 425 ||
                status == 429 ||
                status >= 500;

            if (!retryable) {
                handledIds.add(id);
                Log.w(TAG, "Reporte de error rechazado. status=" + status);
                continue;
            }

            try {
                item.put("attempts", Math.min(MAX_ATTEMPTS, attempts + 1));
            } catch (Exception ignored) {
                // Si no se puede actualizar el intento, se reintentará igual.
            }
        }

        if (!handledIds.isEmpty()) {
            removeHandled(context, handledIds);
        }
        // Persiste los intentos actualizados de los que quedaron pendientes.
        persistAttempts(context, snapshot);
    }

    private static void removeHandled(Context context, List<String> handledIds) {
        Set<String> remove = new HashSet<>(handledIds);
        synchronized (LOCK) {
            JSONArray current = readPending(context);
            JSONArray next = new JSONArray();
            for (int index = 0; index < current.length(); index += 1) {
                JSONObject item = current.optJSONObject(index);
                if (item == null) continue;
                if (remove.contains(clean(item.optString("id", "")))) continue;
                next.put(item);
            }
            writePending(context, next, true);
        }
    }

    private static void persistAttempts(Context context, JSONArray snapshot) {
        try {
            JSONObject byId = new JSONObject();
            for (int index = 0; index < snapshot.length(); index += 1) {
                JSONObject item = snapshot.optJSONObject(index);
                if (item == null) continue;
                String id = clean(item.optString("id", ""));
                if (!id.isEmpty()) {
                    byId.put(id, item.optInt("attempts", 0));
                }
            }

            synchronized (LOCK) {
                JSONArray current = readPending(context);
                boolean changed = false;
                for (int index = 0; index < current.length(); index += 1) {
                    JSONObject item = current.optJSONObject(index);
                    if (item == null) continue;
                    String id = clean(item.optString("id", ""));
                    if (byId.has(id)) {
                        int attempts = byId.optInt(id, 0);
                        if (item.optInt("attempts", 0) != attempts) {
                            item.put("attempts", attempts);
                            changed = true;
                        }
                    }
                }
                if (changed) writePending(context, current, true);
            }
        } catch (Exception ignored) {
            // Los intentos se recalcularán en el próximo envío.
        }
    }

    private static int sendReport(
        Context context,
        String baseUrl,
        String anonKey,
        JSONObject item
    ) {
        HttpURLConnection connection = null;
        try {
            JSONObject payload = new JSONObject();
            payload.put("p_platform", item.optString("platform", "android"));
            payload.put("p_source", item.optString("source", "native"));
            payload.put("p_message", item.optString("message", "Error"));
            payload.put("p_stack", item.optString("stack", ""));
            payload.put("p_app_version", item.optString("app_version", ""));
            payload.put("p_device", item.optString("device", ""));
            payload.put("p_context", item.optString("context", ""));
            String userId = clean(item.optString("user_id", ""));
            if (userId.isEmpty()) payload.put("p_user_id", JSONObject.NULL);
            else payload.put("p_user_id", userId);

            URL url = new URL(
                baseUrl.replaceAll("/+$", "") +
                    "/rest/v1/rpc/fiun_report_app_error"
            );
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setDoOutput(true);
            connection.setUseCaches(false);
            connection.setRequestProperty("apikey", anonKey);
            connection.setRequestProperty("Authorization", "Bearer " + anonKey);
            connection.setRequestProperty(
                "Content-Type",
                "application/json; charset=utf-8"
            );
            connection.setRequestProperty("Accept", "application/json");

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
                        new InputStreamReader(stream, StandardCharsets.UTF_8)
                    )
                ) {
                    String line;
                    int lines = 0;
                    while ((line = reader.readLine()) != null && lines < 3) {
                        lines += 1;
                    }
                }
            }
            return status;
        } catch (Throwable error) {
            Log.w(TAG, "Fallo de red al reportar error: " + error);
            return 0;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(
            PREFS,
            Context.MODE_PRIVATE
        );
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

    private static void writePending(
        Context context,
        JSONArray array,
        boolean commit
    ) {
        SharedPreferences.Editor editor = prefs(context).edit();
        if (array == null || array.length() == 0) {
            editor.remove(KEY_PENDING);
        } else {
            editor.putString(KEY_PENDING, array.toString());
        }
        if (commit) editor.commit();
        else editor.apply();
    }

    private static String appVersion(Context context) {
        String stored = clean(
            prefs(context).getString(KEY_VERSION, "")
        );
        if (!stored.isEmpty()) return stored;
        try {
            String name = context.getPackageManager()
                .getPackageInfo(context.getPackageName(), 0)
                .versionName;
            return name == null ? "" : name.trim();
        } catch (Exception ignored) {
            return "";
        }
    }

    private static String currentUserId(Context context) {
        SharedPreferences preferences = prefs(context);
        String userId = clean(preferences.getString(KEY_USER, ""));
        if (!userId.isEmpty()) return userId;
        return clean(preferences.getString("watcherUserId", ""));
    }

    private static String deviceLabel() {
        String manufacturer = Build.MANUFACTURER == null
            ? ""
            : Build.MANUFACTURER.trim();
        String model = Build.MODEL == null ? "" : Build.MODEL.trim();
        String brand = manufacturer.isEmpty() ? "" : manufacturer + " ";
        return (
            brand +
            model +
            " · Android " +
            Build.VERSION.RELEASE +
            " (API " +
            Build.VERSION.SDK_INT +
            ")"
        ).trim();
    }

    private static String buildMessage(Throwable throwable) {
        if (throwable == null) return "Error desconocido";
        String message = throwable.getMessage();
        String base = throwable.getClass().getName();
        return message == null || message.trim().isEmpty()
            ? base
            : base + ": " + message.trim();
    }

    private static String stackTrace(Throwable throwable) {
        if (throwable == null) return "";
        try {
            StringWriter writer = new StringWriter();
            throwable.printStackTrace(new PrintWriter(writer));
            return truncate(writer.toString(), 6000);
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static String truncate(String value, int max) {
        if (value == null) return "";
        return value.length() <= max ? value : value.substring(0, max);
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }
}
