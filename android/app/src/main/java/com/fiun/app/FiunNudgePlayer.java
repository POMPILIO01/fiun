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
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Efectos nativos del zumbido: volumen máximo, sonido sintetizado, vibración
 * de ~0,65 s, encendido breve de la pantalla (4 s) y notificación superior.
 * Nunca abre Fiun ni se coloca encima del bloqueo: eso queda para cuando el
 * usuario toca el aviso.
 * Lo usan tanto el plugin (app abierta) como el servicio en segundo plano
 * (teléfono bloqueado o app cerrada).
 */
final class FiunNudgePlayer {

    private static final String NUDGE_CHANNEL = "fiun_nudge_v6";
    private static final String PREFS = "fiun_native";
    private static final String KEY_SEEN = "seenNudgeIds";
    // Un zumbido corto y seco de ~0,65 s: dos golpes fuertes muy seguidos.
    private static final long[] NUDGE_VIBRATION_PATTERN = { 0, 300, 80, 260 };
    private static final long WAKE_LOCK_MS = 4_000;
    private static final AtomicInteger NEXT_NOTIFICATION = new AtomicInteger(7300);
    private static final Handler handler = new Handler(Looper.getMainLooper());

    private static Context appContext;
    private static ToneGenerator toneGenerator;
    private static AudioTrack alarmTrack;
    private static PowerManager.WakeLock wakeLock;
    private static int previousAlarmVolume = -1;
    private static int previousMusicVolume = -1;

    /** Suelta la pantalla encendida en cuanto pasa el aviso. */
    private static final Runnable releaseWakeLock = () -> {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {
            // El WakeLock ya se liberó solo.
        }
    };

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

    /**
     * Solo sonido + vibración, para cuando el usuario está dentro de Fiun.
     * No enciende la pantalla ni publica ninguna notificación.
     */
    static synchronized void playFeedback(Context context) {
        if (context == null || !areNudgesEnabled(context)) return;

        appContext = context.getApplicationContext();
        playAlarmSound(appContext);
        vibrateStrongly(appContext);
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
        // Nunca abrimos Fiun encima del bloqueo ni de otras apps: solo aviso.
        storePendingNudge(appContext, senderName, nudgeId);
    }

    static synchronized void stop(Context context) {
        stopAlarmTrack();
        cancelVibration(context);
        handler.removeCallbacks(releaseWakeLock);
        handler.removeCallbacks(restoreVolumes);
        releaseWakeLock.run();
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
        // La vibración también se declara en el canal para que Android la
        // respalde cuando la app está bloqueada y el proceso está en segundo
        // plano. El reproductor nativo lanza además su propio patrón.
        channel.enableVibration(true);
        channel.setVibrationPattern(NUDGE_VIBRATION_PATTERN);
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
            handler.removeCallbacks(releaseWakeLock);
            // Enciende la pantalla solo 4 segundos para que se vea el aviso
            // superior; después se libera y el teléfono vuelve a apagarse.
            // No se lanza ninguna Activity: Fiun no aparece sobre el bloqueo.
            wakeLock.acquire(WAKE_LOCK_MS);
            handler.postDelayed(releaseWakeLock, WAKE_LOCK_MS);
        } catch (Exception ignored) {
            // La notificación superior seguirá mostrándose igualmente.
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
            // Mismo diseño que src/utils/nudgeSound.js: base de sierra y
            // cuadrada (92/138/184 Hz), seno subgrave, ráfaga de pulsos a
            // 32 Hz + 64 Hz, caída final y saturación suave. Dura ~0,65 s.
            final int sampleRate = 44100;
            final double seconds = 0.65;
            final int sampleCount = (int) (sampleRate * seconds);
            final short[] buffer = new short[sampleCount];
            double lowPhase = 0;
            double midPhase = 0;
            double highPhase = 0;
            double rumblePhase = 0;

            for (int index = 0; index < sampleCount; index += 1) {
                double time = index / (double) sampleRate;
                double progress = time / seconds;
                double lowFrequency = 92.0;
                double midFrequency = 138.0;
                double highFrequency = 184.0;
                double rumbleFrequency = 58.0;

                if (progress > 0.78) {
                    double drop = (progress - 0.78) / 0.22;
                    lowFrequency *= 1 - 0.13 * drop;
                    midFrequency *= 1 - 0.12 * drop;
                    highFrequency *= 1 - 0.13 * drop;
                    rumbleFrequency *= 1 - 0.1 * drop;
                }

                lowPhase += (2 * Math.PI * lowFrequency) / sampleRate;
                midPhase += (2 * Math.PI * midFrequency) / sampleRate;
                highPhase += (2 * Math.PI * highFrequency) / sampleRate;
                rumblePhase += (2 * Math.PI * rumbleFrequency) / sampleRate;

                // Sierra y cuadrada con armónicos ricos, como en Web Audio.
                double lowWave =
                    2 * ((lowPhase / (2 * Math.PI)) % 1.0) - 1;
                double midWave = Math.sin(midPhase) >= 0 ? 1.0 : -1.0;
                double highWave =
                    2 * ((highPhase / (2 * Math.PI)) % 1.0) - 1;
                double rumbleWave = Math.sin(rumblePhase);

                double pulse =
                    Math.sin(2 * Math.PI * 32 * time) >= 0 ? 1.0 : 0.22;
                double grit =
                    Math.sin(2 * Math.PI * 64 * time) >= 0 ? 1.0 : 0.55;
                double modulation = pulse * (0.82 + 0.18 * grit);

                double attack = Math.min(1.0, time / 0.012);
                double release = Math.min(
                    1.0,
                    (seconds - time) / 0.12
                );
                double envelope = Math.max(
                    0.0,
                    Math.min(attack, release)
                );

                double tone =
                    (lowWave * 0.68 +
                        midWave * 0.46 +
                        highWave * 0.34 +
                        rumbleWave * 0.38) *
                    modulation *
                    envelope;

                // Saturación tipo válvula: fuerte, compacta y sin cortes.
                double drive = 2.4;
                double sample =
                    (Math.tanh(tone * drive) / Math.tanh(drive)) * 0.98;

                buffer[index] = (short) (
                    Math.max(-1, Math.min(1, sample)) * Short.MAX_VALUE
                );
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
            }, 900);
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

        long[] pattern = NUDGE_VIBRATION_PATTERN;
        int[] amplitudes = { 0, 255, 0, 255 };

        if (Build.VERSION.SDK_INT >= 33) {
            VibrationEffect effect = VibrationEffect.createWaveform(
                pattern,
                amplitudes,
                -1
            );
            VibrationAttributes attributes =
                new VibrationAttributes.Builder()
                    .setUsage(VibrationAttributes.USAGE_ALARM)
                    .build();

            // USAGE_ALARM hace que el zumbido vibre como una alarma, con más
            // prioridad incluso si el teléfono está bloqueado o en silencio.
            vibrator.vibrate(effect, attributes);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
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
            // Sin CATEGORY_CALL ni FullScreenIntent: así Android muestra solo
            // el aviso superior y jamás abre Fiun sobre el bloqueo.
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent)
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
}
