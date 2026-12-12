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
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Efectos nativos del zumbido: volumen máximo, sirena, vibración fuerte,
 * encendido de pantalla, notificación de pantalla completa y apertura de Fiun.
 * Lo usan tanto el plugin (app abierta) como el servicio en segundo plano
 * (teléfono bloqueado o app cerrada).
 */
final class FiunNudgePlayer {

    private static final String NUDGE_CHANNEL = "fiun_nudge_v4";
    private static final String PREFS = "fiun_native";
    private static final String KEY_SEEN = "seenNudgeIds";
    private static final AtomicInteger NEXT_NOTIFICATION = new AtomicInteger(7300);
    private static final Handler handler = new Handler(Looper.getMainLooper());

    private static Context appContext;
    private static ToneGenerator toneGenerator;
    private static AudioTrack alarmTrack;
    private static PowerManager.WakeLock wakeLock;
    private static int previousAlarmVolume = -1;
    private static int previousMusicVolume = -1;

    private static final Runnable restoreVolumes = () -> {
        try {
            if (appContext == null) return;

            AudioManager audio = (AudioManager) appContext.getSystemService(
                Context.AUDIO_SERVICE
            );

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

    private FiunNudgePlayer() {}

    static boolean areNudgesEnabled(Context context) {
        return prefs(context).getBoolean("nudgesEnabled", true);
    }

    /** Reproduce el zumbido completo una sola vez por ID. */
    static synchronized void show(
        Context context,
        String senderName,
        String nudgeId
    ) {
        if (context == null || !areNudgesEnabled(context)) return;
        if (isDuplicate(context, nudgeId)) return;

        appContext = context.getApplicationContext();

        ensureNudgeChannel(appContext);
        wakeScreen(appContext);
        playAlarmSound(appContext);
        vibrateStrongly(appContext);
        postNudgeNotification(appContext, senderName, nudgeId);
        bringAppToFront(appContext);
        storePendingNudge(appContext, senderName, nudgeId);
    }

    static synchronized void stop(Context context) {
        stopAlarmTrack();
        cancelVibration(context);
        handler.removeCallbacks(restoreVolumes);
        restoreVolumes.run();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static boolean isDuplicate(Context context, String nudgeId) {
        if (nudgeId == null || nudgeId.trim().isEmpty()) return false;

        SharedPreferences preferences = prefs(context);
        String seen = preferences.getString(KEY_SEEN, "");

        if (seen.contains(nudgeId)) return true;

        String[] entries = (nudgeId + "," + seen).split(",");
        StringBuilder next = new StringBuilder();

        for (int index = 0; index < entries.length && index < 40; index += 1) {
            String entry = entries[index].trim();
            if (entry.isEmpty()) continue;
            if (next.length() > 0) next.append(',');
            next.append(entry);
        }

        preferences.edit().putString(KEY_SEEN, next.toString()).apply();
        return false;
    }

    private static void storePendingNudge(
        Context context,
        String senderName,
        String nudgeId
    ) {
        prefs(context)
            .edit()
            .putString("pendingNudgeSender", senderName == null ? "" : senderName)
            .putString("pendingNudgeId", nudgeId == null ? "" : nudgeId)
            .putLong("pendingNudgeAt", System.currentTimeMillis())
            .apply();
    }

    private static void ensureNudgeChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager manager =
            (NotificationManager) context.getSystemService(
                Context.NOTIFICATION_SERVICE
            );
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

    @SuppressWarnings("deprecation")
    private static void wakeScreen(Context context) {
        try {
            PowerManager power = (PowerManager) context.getSystemService(
                Context.POWER_SERVICE
            );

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

    private static void forceMaxVolumes(Context context) {
        try {
            AudioManager audio = (AudioManager) context.getSystemService(
                Context.AUDIO_SERVICE
            );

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

    private static void stopAlarmTrack() {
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

    private static void playAlarmSound(Context context) {
        forceMaxVolumes(context);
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

    private static Vibrator getVibrator(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager manager =
                (VibratorManager) context.getSystemService(
                    Context.VIBRATOR_MANAGER_SERVICE
                );
            return manager != null ? manager.getDefaultVibrator() : null;
        }

        return (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
    }

    private static void vibrateStrongly(Context context) {
        Vibrator vibrator = getVibrator(context);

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

    private static void cancelVibration(Context context) {
        try {
            Vibrator vibrator = getVibrator(context);

            if (vibrator != null) vibrator.cancel();
        } catch (Exception ignored) {
            // Sin vibrador disponible.
        }
    }

    private static void postNudgeNotification(
        Context context,
        String senderName,
        String nudgeId
    ) {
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
        if (nudgeId != null) open.putExtra("fiun_nudge_id", nudgeId);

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

        String name = senderName == null || senderName.trim().isEmpty()
            ? "Alguien"
            : senderName;
        String text = "Alguien".equals(name)
            ? "Abre Fiun para ver quién te busca."
            : name + " te ha enviado un zumbido.";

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
            .setTimeoutAfter(45_000);

        try {
            NotificationManagerCompat.from(context).notify(
                NEXT_NOTIFICATION.incrementAndGet(),
                builder.build()
            );
        } catch (SecurityException ignored) {
            // Sin permiso de notificaciones: el sonido y la vibración siguen.
        }
    }

    private static void bringAppToFront(Context context) {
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
}
