package com.fiun.app;

import android.Manifest;
import android.app.NotificationManager;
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

/**
 * Zumbidos nativos, permisos de prioridad y configuración del vigilante que
 * recibe zumbidos con la app cerrada o el teléfono bloqueado.
 */
@CapacitorPlugin(name = "FiunAlerts")
public class FiunAlertsPlugin extends Plugin {

    private static final String PREFS = "fiun_native";
    private static final int PERMISSION_REQUEST = 7301;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private NotificationManager notificationManager() {
        return (NotificationManager) getContext()
            .getSystemService(Context.NOTIFICATION_SERVICE);
    }

    @PluginMethod
    public void notifyNudge(PluginCall call) {
        String senderName = call.getString("senderName", "Alguien");
        String nudgeId = call.getString("nudgeId", null);

        FiunNudgePlayer.show(getContext(), senderName, nudgeId);

        call.resolve();
    }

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

    /**
     * Guarda la sesión que usará el servicio en segundo plano para consultar
     * zumbidos sin depender de que la WebView siga viva.
     */
    @PluginMethod
    public void setNudgeWatcher(PluginCall call) {
        Boolean requested = call.getBoolean("enabled", true);
        boolean enabled = requested == null || requested;
        Context context = getContext();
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
                .remove("pendingNudgeAt")
                .putBoolean("priorityService", false)
                .apply();
            context.stopService(new Intent(context, FiunPriorityService.class));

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
            .putString("watcherAnonKey", anonKey)
            .putBoolean("priorityService", true);

        if (!preferences.contains("watcherLastNudgeAt")) {
            editor.putLong("watcherLastNudgeAt", System.currentTimeMillis());
        }

        if (!preferences.contains("watcherLastMessageAt")) {
            editor.putLong("watcherLastMessageAt", System.currentTimeMillis());
        }

        editor.apply();

        try {
            ContextCompat.startForegroundService(
                context,
                new Intent(context, FiunPriorityService.class)
            );
        } catch (Exception error) {
            call.reject("No se pudo iniciar el servicio de zumbidos.");
            return;
        }

        JSObject result = statusObject();
        result.put("watcher", true);
        call.resolve(result);
    }

    /** Devuelve el último zumbido nativo que abrió la app, una sola vez. */
    @PluginMethod
    public void consumePendingNudge(PluginCall call) {
        SharedPreferences preferences = prefs();
        String senderName = preferences.getString("pendingNudgeSender", "");
        String nudgeId = preferences.getString("pendingNudgeId", "");
        long at = preferences.getLong("pendingNudgeAt", 0);

        preferences
            .edit()
            .remove("pendingNudgeSender")
            .remove("pendingNudgeId")
            .remove("pendingNudgeAt")
            .apply();

        JSObject result = new JSObject();
        result.put("senderName", senderName);
        result.put("nudgeId", nudgeId);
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

        NotificationManager manager = notificationManager();
        boolean fullScreen =
            Build.VERSION.SDK_INT < 34 ||
            manager == null ||
            manager.canUseFullScreenIntent();

        result.put("notifications", notifications);
        result.put("battery", battery);
        result.put("fullScreen", fullScreen);
        result.put("overlay", Settings.canDrawOverlays(context));
        result.put("service", prefs().getBoolean("priorityService", false));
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

    @PluginMethod
    public void requestFullScreenIntent(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 34) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            } catch (Exception ignored) {
                // Algunos fabricantes no exponen esta pantalla.
            }
        }

        call.resolve(statusObject());
    }

    @PluginMethod
    public void requestOverlay(PluginCall call) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception error) {
            call.reject("No se pudo abrir el permiso para mostrarse encima.");
            return;
        }

        call.resolve(statusObject());
    }

    @PluginMethod
    public void setPriorityService(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Context context = getContext();
        Intent service = new Intent(context, FiunPriorityService.class);

        try {
            if (enabled) {
                ContextCompat.startForegroundService(context, service);
            } else {
                context.stopService(service);
            }

            prefs().edit().putBoolean("priorityService", enabled).apply();
        } catch (Exception error) {
            call.reject("No se pudo cambiar el servicio en segundo plano.");
            return;
        }

        JSObject result = statusObject();
        result.put("service", enabled);
        call.resolve(result);
    }
}
