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
import android.media.AudioTrack;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Avisos de mensajes de texto recibidos con la app cerrada o minimizada.
 * Enciende la pantalla 4 s, reproduce un bip sintetizado, vibra ~0,65 s y
 * muestra la notificación superior con el nombre de quien escribió. No abre
 * Fiun ni se coloca encima del bloqueo.
 */
final class FiunMessageNotifier {

    private static final String CHANNEL_ID = "fiun_messages_v2";
    private static final String PREFS = "fiun_native";
    private static final String KEY_SEEN = "seenMessageIds";
    private static final long WAKE_LOCK_MS = 4_000;
    private static final AtomicInteger NEXT_NOTIFICATION = new AtomicInteger(8300);
    private static final Handler handler = new Handler(Looper.getMainLooper());
    private static PowerManager.WakeLock wakeLock;

    private FiunMessageNotifier() {}

    static synchronized void show(
        Context context,
        String senderName,
        String body,
        String messageId
    ) {
        if (context == null) return;
        if (isDuplicate(context, messageId)) return;

        Context appContext = context.getApplicationContext();
        ensureChannel(appContext);
        wakeScreenBriefly(appContext);
        playMessageSound(appContext);
        vibrate(appContext);
        postNotification(appContext, senderName, body);
    }

    /**
     * Enciende la pantalla solo 4 segundos para que se vea el aviso superior
     * sin abrir Fiun ni dejar la pantalla despierta.
     */
    @SuppressWarnings("deprecation")
    private static void wakeScreenBriefly(Context context) {
        try {
            PowerManager power = (PowerManager) context.getSystemService(
                Context.POWER_SERVICE
            );
            if (power == null) return;

            if (wakeLock == null) {
                wakeLock = power.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK |
                        PowerManager.ACQUIRE_CAUSES_WAKEUP,
                    "Fiun::mensaje"
                );
                wakeLock.setReferenceCounted(false);
            }

            if (wakeLock.isHeld()) wakeLock.release();
            wakeLock.acquire(WAKE_LOCK_MS);

            handler.postDelayed(() -> {
                try {
                    if (wakeLock != null && wakeLock.isHeld()) {
                        wakeLock.release();
                    }
                } catch (Exception ignored) {
                    // El WakeLock ya se liberó solo.
                }
            }, WAKE_LOCK_MS);
        } catch (Exception ignored) {
            // La notificación superior se muestra igualmente.
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static boolean isDuplicate(Context context, String messageId) {
        if (messageId == null || messageId.trim().isEmpty()) return false;

        SharedPreferences preferences = prefs(context);
        String seen = preferences.getString(KEY_SEEN, "");

        if (seen.contains(messageId)) return true;

        String[] entries = (messageId + "," + seen).split(",");
        StringBuilder next = new StringBuilder();

        for (int index = 0; index < entries.length && index < 60; index += 1) {
            String entry = entries[index].trim();
            if (entry.isEmpty()) continue;
            if (next.length() > 0) next.append(',');
            next.append(entry);
        }

        preferences.edit().putString(KEY_SEEN, next.toString()).apply();
        return false;
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager manager =
            (NotificationManager) context.getSystemService(
                Context.NOTIFICATION_SERVICE
            );
        if (manager == null) return;

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Mensajes de Fiun",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(
            "Avisos de mensajes nuevos cuando Fiun está en segundo plano."
        );
        channel.enableLights(true);
        channel.setLightColor(Color.RED);
        channel.enableVibration(false);
        channel.setSound(null, null);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setShowBadge(true);
        manager.createNotificationChannel(channel);
    }

    /**
     * Bip corto sintetizado (dos tonos) para los mensajes de texto. Se usa
     * AudioTrack para no depender de sonidos del sistema ni archivos externos.
     */
    private static void playMessageSound(Context context) {
        try {
            final int sampleRate = 44100;
            final double duration = 0.34;
            final int sampleCount = (int) (sampleRate * duration);
            final short[] buffer = new short[sampleCount];
            double phase = 0;

            for (int index = 0; index < sampleCount; index += 1) {
                double time = index / (double) sampleRate;
                double frequency = time < 0.085 ? 1040.0 : 1480.0;
                phase += (2 * Math.PI * frequency) / sampleRate;

                double gate;
                if (time < 0.075) {
                    gate = 1.0;
                } else if (time < 0.13) {
                    gate = 0.0;
                } else if (time < 0.205) {
                    gate = 1.0;
                } else {
                    gate = 0.0;
                }

                double attack = Math.min(1.0, time / 0.008);
                double release = Math.min(1.0, (duration - time) / 0.04);
                double envelope = Math.max(0.0, Math.min(attack, release));
                double sample = Math.sin(phase) * gate * envelope * 0.42;

                buffer[index] = (short) (
                    Math.max(-1, Math.min(1, sample)) * Short.MAX_VALUE
                );
            }

            AudioTrack track = new AudioTrack.Builder()
                .setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(
                            AudioAttributes.CONTENT_TYPE_SONIFICATION
                        )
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

            handler.postDelayed(() -> {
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
            }, 900);
        } catch (Exception ignored) {
            // Si el audio falla, la notificación y la vibración siguen.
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

    private static void vibrate(Context context) {
        try {
            Vibrator vibrator = getVibrator(context);
            if (vibrator == null || !vibrator.hasVibrator()) return;

            // Vibración de ~0,65 s con el mismo ritmo que el zumbido.
            long[] pattern = { 0, 240, 90, 240, 80 };

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(
                    VibrationEffect.createWaveform(pattern, -1)
                );
            } else {
                vibrator.vibrate(pattern, -1);
            }
        } catch (Exception ignored) {
            // Sin vibrador disponible.
        }
    }

    private static void postNotification(
        Context context,
        String senderName,
        String body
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

        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            8401,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String name = senderName == null || senderName.trim().isEmpty()
            ? "Alguien"
            : senderName;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            context,
            CHANNEL_ID
        )
            .setSmallIcon(R.drawable.ic_stat_fiun)
            .setColor(0xFF0B6FD1)
            .setContentTitle(name)
            .setContentText(body == null ? "" : body)
            .setStyle(
                new NotificationCompat.BigTextStyle()
                    .bigText(body == null ? "" : body)
            )
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent)
            .setDefaults(0)
            .setAutoCancel(true)
            .setGroup("fiun_messages");

        try {
            NotificationManagerCompat.from(context).notify(
                NEXT_NOTIFICATION.incrementAndGet(),
                builder.build()
            );
        } catch (SecurityException ignored) {
            // Sin permiso de notificaciones: el sonido sigue funcionando.
        }
    }
}
