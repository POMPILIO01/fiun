package com.fiun.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Zumbidos nativos: notificación heads-up, sonido de alarma, vibración larga
 * y apertura de Fiun por encima de otras apps cuando el usuario lo permite.
 */
@CapacitorPlugin(name = "FiunAlerts")
public class FiunAlertsPlugin extends Plugin {

    private static final String NUDGE_CHANNEL = "fiun_nudge_v4";
    private static final String PREFS = "fiun_native";
    private static final int PERMISSION_REQUEST = 7301;
    private static final AtomicInteger NEXT_NOTIFICATION = new AtomicInteger(7300);

    private final Handler handler = new Handler(Looper.getMainLooper());
    private ToneGenerator toneGenerator;
    private AudioTrack alarmTrack;
    private PowerManager.WakeLock wakeLock;
    private int previousAlarmVolume = -1;
    private int previousMusicVolume = -1;

    private final Runnable restoreVolumes = () -> {
        try {
            AudioManager audio = (AudioManager) getContext()
                .getSystemService(Context.AUDIO_SERVICE);

            if (audio == null) return;

            if (previousAlarmVolume >= 0) {
                audio.setStreamVolume(
                    AudioManager.STREAM_ALARM,
                    previousAlarmVolume,
                    0
                );
            }

            if (previousMusicVolume >= 0) {
                audio.setStreamVolume(
                    AudioManager.STREAM_MUSIC,
                    previousMusicVolume,
                    0
                );
            }
        } catch (Exception ignored) {
            // El volumen se restaura en el siguiente zumbido.
        } finally {
            previousAlarmVolume = -1;
            previousMusicVolume = -1;
        }
    };

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private NotificationManager notificationManager() {
        return (NotificationManager) getContext()
            .getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private void ensureNudgeChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager manager = notificationManager();
        if (manager == null) return;

        NotificationChannel channel = new NotificationChannel(
            NUDGE_CHANNEL,
            "Zumbidos de Fiun",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(
            "Avisos inmediatos cuando otro usuario te envía un zumbido."
        );
        channel.enableLights(true);
        channel.setLightColor(Color.RED);
        channel.enableVibration(false);
        channel.setSound(null, null);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setShowBadge(true);
        manager.createNotificationChannel(channel);
    }

    @PluginMethod
    public void notifyNudge(PluginCall call) {
        if (!prefs().getBoolean("nudgesEnabled", true)) {
            call.resolve();
            return;
        }

        String senderName = call.getString("senderName", "Alguien");

        ensureNudgeChannel();
        wakeScreen();
        playAlarmSound();
        vibrateStrongly();
        postNudgeNotification(senderName);
        bringAppToFront();

        call.resolve();
    }

    @PluginMethod
    public void setNudgesEnabled(PluginCall call) {
        Boolean requested = call.getBoolean("enabled", true);
        boolean enabled = requested == null || requested;

        prefs().edit().putBoolean("nudgesEnabled", enabled).apply();

        if (!enabled) {
            stopAlarmTrack();
            cancelVibration();
            handler.removeCallbacks(restoreVolumes);
            restoreVolumes.run();
        }

        JSObject result = statusObject();
        result.put("nudges", enabled);
        call.resolve(result);
    }

    private void postNudgeNotification(String senderName) {
        Context context = getContext();

        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            return;
        }

        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        open.putExtra("fiun_nudge", true);

        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            7401,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent full = new Intent(open);
        PendingIntent fullIntent = PendingIntent.getActivity(
            context,
            7402,
            full,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String text = "Alguien".equals(senderName)
            ? "Abre Fiun para ver quién te busca."
            : senderName + " te ha enviado un zumbido.";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            context,
            NUDGE_CHANNEL
        )
            .setSmallIcon(R.drawable.ic_stat_fiun)
            .setColor(0xFFD92D20)
            .setContentTitle("Te han enviado un zumbido")
            .setContentText(text)
            .setStyle(
                new NotificationCompat.BigTextStyle()
                    .bigText("Te han enviado un zumbido. " + text)
            )
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent)
            .setFullScreenIntent(fullIntent, true)
            .setDefaults(0)
            .setAutoCancel(true)
            .setTimeoutAfter(30_000);

        try {
            NotificationManagerCompat.from(context).notify(
                NEXT_NOTIFICATION.incrementAndGet(),
                builder.build()
            );
        } catch (SecurityException ignored) {
            // Sin permiso de notificaciones: el sonido y la vibración siguen.
        }
    }

    private Vibrator getVibrator() {
        Context context = getContext();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager manager = (VibratorManager) context.getSystemService(
                Context.VIBRATOR_MANAGER_SERVICE
            );
            return manager != null ? manager.getDefaultVibrator() : null;
        }

        return (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
    }

    private void vibrateStrongly() {
        Vibrator vibrator = getVibrator();

        if (vibrator == null || !vibrator.hasVibrator()) return;

        vibrator.cancel();

        long[] pattern = {
            0, 700, 90, 700, 90, 950, 110, 1200, 140, 1000, 110, 900, 120, 1200,
        };
        int[] amplitudes = {
            0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255,
        };

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(
                VibrationEffect.createWaveform(pattern, amplitudes, -1)
            );
        } else {
            vibrator.vibrate(pattern, -1);
        }
    }

    private void cancelVibration() {
        try {
            Vibrator vibrator = getVibrator();

            if (vibrator != null) vibrator.cancel();
        } catch (Exception ignored) {
            // Sin vibrador disponible.
        }
    }

    /**
     * Sube el volumen de alarma y multimedia al máximo durante el zumbido.
     * Se restaura solo para no cambiar la configuración permanente del móvil.
     */
    private void forceMaxVolumes() {
        try {
            AudioManager audio = (AudioManager) getContext()
                .getSystemService(Context.AUDIO_SERVICE);

            if (audio == null) return;

            if (previousAlarmVolume < 0) {
                previousAlarmVolume = audio.getStreamVolume(
                    AudioManager.STREAM_ALARM
                );
            }

            if (previousMusicVolume < 0) {
                previousMusicVolume = audio.getStreamVolume(
                    AudioManager.STREAM_MUSIC
                );
            }

            handler.removeCallbacks(restoreVolumes);
            audio.setStreamVolume(
                AudioManager.STREAM_ALARM,
                audio.getStreamMaxVolume(AudioManager.STREAM_ALARM),
                0
            );
            audio.setStreamVolume(
                AudioManager.STREAM_MUSIC,
                audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC),
                0
            );
            handler.postDelayed(restoreVolumes, 8000);
        } catch (Exception ignored) {
            // Algunos dispositivos bloquean el cambio de volumen.
        }
    }

    private void stopAlarmTrack() {
        AudioTrack track = alarmTrack;
        alarmTrack = null;

        if (track == null) return;

        try {
            if (track.getPlayState() != AudioTrack.PLAYSTATE_STOPPED) {
                track.stop();
            }
        } catch (Exception ignored) {
            // La pista ya terminó.
        }

        try {
            track.release();
        } catch (Exception ignored) {
            // Liberación best-effort.
        }
    }

    private void playAlarmSound() {
        forceMaxVolumes();
        stopAlarmTrack();

        try {
            final int sampleRate = 44100;
            final int seconds = 7;
            final int sampleCount = sampleRate * seconds;
            final short[] buffer = new short[sampleCount];
            double phase = 0;

            for (int index = 0; index < sampleCount; index += 1) {
                double time = index / (double) sampleRate;
                int segment = (int) (time / 0.24);
                double frequency = segment % 2 == 0 ? 1240.0 : 880.0;

                phase += (2 * Math.PI * frequency) / sampleRate;

                // Sirena con armónicos y pulsos graves: fuerte incluso en
                // altavoces pequeños.
                double tone =
                    Math.sin(phase) * 0.62 +
                    Math.sin(phase * 2.01) * 0.2 +
                    Math.sin(2 * Math.PI * 74 * time) * 0.26;
                double gate = 0.72 + 0.28 * Math.sin(2 * Math.PI * 5.5 * time);
                double sample = Math.max(-1, Math.min(1, tone * gate));

                buffer[index] = (short) (sample * Short.MAX_VALUE * 0.98);
            }

            AudioTrack track = new AudioTrack.Builder()
                .setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                .setAudioFormat(
                    new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(buffer.length * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build();

            track.write(buffer, 0, buffer.length);
            track.setVolume(1f);
            track.play();

            alarmTrack = track;

            handler.postDelayed(() -> {
                if (alarmTrack == track) stopAlarmTrack();
            }, 7200);
        } catch (Exception ignored) {
            // Respaldo con el generador de tonos del sistema.
            try {
                if (toneGenerator == null) {
                    toneGenerator = new ToneGenerator(
                        AudioManager.STREAM_ALARM,
                        100
                    );
                }

                toneGenerator.startTone(
                    ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD,
                    1600
                );
            } catch (Exception ignoredAgain) {
                // El dispositivo puede no tener generador de tonos.
            }
        }
    }

    @SuppressWarnings("deprecation")
    private void wakeScreen() {
        try {
            PowerManager power = (PowerManager) getContext()
                .getSystemService(Context.POWER_SERVICE);

            if (power == null) return;

            if (wakeLock == null) {
                wakeLock = power.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK |
                        PowerManager.ACQUIRE_CAUSES_WAKEUP |
                        PowerManager.ON_AFTER_RELEASE,
                    "Fiun::zumbido"
                );
                wakeLock.setReferenceCounted(false);
            }

            if (wakeLock.isHeld()) wakeLock.release();
            wakeLock.acquire(12_000);
        } catch (Exception ignored) {
            // La pantalla se encenderá con la notificación de pantalla completa.
        }
    }

    private void bringAppToFront() {
        Context context = getContext();

        // Desde Android 10 el sistema solo deja abrir actividades en segundo
        // plano si la app tiene permiso para dibujar encima de otras.
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            !Settings.canDrawOverlays(context)
        ) {
            return;
        }

        try {
            Intent open = new Intent(context, MainActivity.class);
            open.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_REORDER_TO_FRONT |
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            );
            open.putExtra("fiun_nudge", true);
            context.startActivity(open);
        } catch (Exception ignored) {
            // La notificación de pantalla completa sigue siendo el respaldo.
        }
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
        result.put("nudges", prefs().getBoolean("nudgesEnabled", true));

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

    @Override
    protected void handleOnDestroy() {
        stopAlarmTrack();
        handler.removeCallbacks(restoreVolumes);
        restoreVolumes.run();

        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
            wakeLock = null;
        } catch (Exception ignored) {
            // Sin bloqueo de pantalla activo.
        }

        try {
            if (toneGenerator != null) {
                toneGenerator.stopTone();
                toneGenerator.release();
                toneGenerator = null;
            }
        } catch (Exception ignored) {
            // Liberación best-effort.
        }

        super.handleOnDestroy();
    }
}
