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
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Efectos nativos del zumbido: volumen máximo, sonido por defecto, vibración
 * de ~0,65 s, encendido breve de la pantalla (4 s) y notificación superior.
 * Nunca abre Fiun ni se coloca encima del bloqueo: eso queda para cuando el
 * usuario toca el aviso.
 * Lo usan tanto el plugin (app abierta) como la notificación push nativa
 * (teléfono bloqueado o app cerrada).
 */
final class FiunNudgePlayer {

    private static final String NUDGE_CHANNEL = "fiun_nudge_v7";
    private static final String PREFS = "fiun_native";
    private static final String KEY_SEEN = "seenNudgeIds";
    private static final String TAG = "FiunNudge";
    // Sonido por defecto: MP3 ligero incluido en res/raw.
    private static final int DEFAULT_SOUND_RAW = R.raw.fiun_nudge_default;
    // Vibración corta y seca (~0,36 s): dos golpes fuertes muy seguidos.
    private static final long[] NUDGE_VIBRATION_PATTERN = { 0, 180, 60, 120 };
    private static final long WAKE_LOCK_MS = 4_000;
    private static final AtomicInteger NEXT_NOTIFICATION = new AtomicInteger(7300);
    private static final Handler handler = new Handler(Looper.getMainLooper());
    // Un solo hilo en segundo plano: precarga el clip sin tocar el hilo de UI.
    private static final ExecutorService PRELOAD_EXECUTOR =
        Executors.newSingleThreadExecutor();

    private static Context appContext;
    private static ToneGenerator toneGenerator;
    private static MediaPlayer alarmPlayer;
    private static MediaPlayer cachedAssetPlayer = null;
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
        show(context, senderName, nudgeId, "", "");
    }

    static synchronized void show(
        Context context,
        String senderName,
        String nudgeId,
        String conversationId,
        String senderId
    ) {
        show(context, senderName, nudgeId, conversationId, senderId, "");
    }

    static synchronized void show(
        Context context,
        String senderName,
        String nudgeId,
        String conversationId,
        String senderId,
        String sentAt
    ) {
        if (context == null || !areNudgesEnabled(context)) return;
        if (isDuplicate(context, nudgeId)) return;

        appContext = context.getApplicationContext();

        ensureNudgeChannel(appContext);
        wakeScreen(appContext);
        // El canal de alta importancia reproduce el sonido y la vibración en
        // el sistema aunque el WebView esté en segundo plano o el usuario esté
        // en otra app. Subimos el volumen de alarma mientras suena.
        forceMaxVolumes(appContext);
        boolean posted = postNudgeNotification(
            appContext,
            senderName,
            nudgeId,
            conversationId,
            senderId,
            sentAt
        );

        if (!posted) {
            playAlarmSound(appContext);
            vibrateStrongly(appContext);
        }
        // Nunca abrimos Fiun encima del bloqueo ni de otras apps: solo aviso.
        storePendingNudge(
            appContext,
            senderName,
            nudgeId,
            conversationId,
            senderId,
            sentAt
        );
    }

    static synchronized void stop(Context context) {
        stopAlarmTrack();
        releaseCachedSoundLocked();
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
        String id = nudgeId.trim();

        SharedPreferences preferences = prefs(context);
        String seen = preferences.getString(KEY_SEEN, "");
        String[] entries = seen.isEmpty() ? new String[0] : seen.split(",");

        for (String entry : entries) {
            if (id.equals(entry.trim())) return true;
        }

        StringBuilder next = new StringBuilder(id);
        int count = 1;
        for (String entry : entries) {
            String trimmed = entry.trim();
            if (trimmed.isEmpty() || trimmed.equals(id)) continue;
            if (count >= 40) break;
            next.append(',').append(trimmed);
            count += 1;
        }

        preferences.edit().putString(KEY_SEEN, next.toString()).apply();
        return false;
    }

    private static void storePendingNudge(
        Context context,
        String senderName,
        String nudgeId,
        String conversationId,
        String senderId,
        String sentAt
    ) {
        prefs(context)
            .edit()
            .putString("pendingNudgeSender", senderName == null ? "" : senderName)
            .putString("pendingNudgeId", nudgeId == null ? "" : nudgeId)
            .putString(
                "pendingNudgeConversationId",
                conversationId == null ? "" : conversationId
            )
            .putString("pendingNudgeSenderId", senderId == null ? "" : senderId)
            .putString("pendingNudgeSentAt", sentAt == null ? "" : sentAt)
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

        if (manager.getNotificationChannel(NUDGE_CHANNEL) != null) return;

        NotificationChannel channel = new NotificationChannel(
            NUDGE_CHANNEL,
            "Zumbidos de Fiun",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(
            "Avisos inmediatos con sonido y vibración cuando otro usuario te envía un zumbido."
        );
        channel.enableLights(true);
        channel.setLightColor(Color.RED);
        // Sonido y vibración declarados en el canal: Android los reproduce
        // desde el sistema incluso con otra app en primer plano o la pantalla
        // apagada, sin depender de que la WebView esté activa.
        channel.enableVibration(true);
        channel.setVibrationPattern(NUDGE_VIBRATION_PATTERN);
        Uri soundUri = Uri.parse(
            "android.resource://" +
                context.getPackageName() +
                "/" +
                DEFAULT_SOUND_RAW
        );
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        channel.setSound(soundUri, attributes);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setShowBadge(true);
        manager.createNotificationChannel(channel);
        Log.i(TAG, "Canal de zumbidos creado: " + NUDGE_CHANNEL);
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
        MediaPlayer player = alarmPlayer;
        alarmPlayer = null;

        if (player != null) {
            try {
                if (player.isPlaying()) player.pause();
            } catch (Exception ignored) {
                // El reproductor ya estaba detenido.
            }

            try {
                player.seekTo(0);
            } catch (Exception ignored) {
                // El reproductor se reutilizará en el siguiente zumbido.
            }
        }
    }

    private static void playFallbackTone() {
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

    /** Crea un único reproductor precargado para el MP3 ligero por defecto. */
    private static MediaPlayer buildAssetPlayer(Context context)
        throws Exception {
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        MediaPlayer player = MediaPlayer.create(
            context,
            DEFAULT_SOUND_RAW,
            attributes,
            0
        );

        if (player == null) {
            throw new IllegalStateException("No se pudo cargar el zumbido.");
        }

        player.setVolume(1f, 1f);
        player.setOnCompletionListener(mp -> {
            try {
                mp.seekTo(0);
            } catch (Exception ignored) {
                // La siguiente reproducción lo recoloca igualmente.
            }
        });
        player.setOnErrorListener((mp, what, extra) -> {
            synchronized (FiunNudgePlayer.class) {
                if (alarmPlayer == mp) alarmPlayer = null;
                if (cachedAssetPlayer == mp) cachedAssetPlayer = null;
            }

            try {
                mp.release();
            } catch (Exception ignored) {
                // Liberación best-effort.
            }

            return true;
        });

        return player;
    }

    private static synchronized MediaPlayer getCachedAssetPlayer(
        Context context
    ) throws Exception {
        if (cachedAssetPlayer != null) return cachedAssetPlayer;

        releaseCachedSoundLocked();
        MediaPlayer player = buildAssetPlayer(context);
        cachedAssetPlayer = player;
        return player;
    }

    /** Libera el reproductor precargado para no dejar audio extra en memoria. */
    private static void releaseCachedSoundLocked() {
        stopAlarmTrack();

        if (cachedAssetPlayer != null) {
            try {
                cachedAssetPlayer.release();
            } catch (Exception ignored) {
                // Liberación best-effort.
            }
            cachedAssetPlayer = null;
        }
    }

    private static void playAlarmSound(Context context) {
        forceMaxVolumes(context);
        stopAlarmTrack();

        try {
            MediaPlayer player = getCachedAssetPlayer(context);
            player.seekTo(0);
            player.start();
            alarmPlayer = player;
        } catch (Exception ignored) {
            playFallbackTone();
        }
    }

    /** Precarga en segundo plano el MP3 por defecto. */
    static void preload(Context context) {
        if (context == null) return;

        final Context app = context.getApplicationContext();

        try {
            PRELOAD_EXECUTOR.execute(() -> {
                try {
                    getCachedAssetPlayer(app);
                } catch (Exception ignored) {
                    // Si falla la precarga, el zumbido suena al vuelo.
                }
            });
        } catch (Exception ignored) {
            // Sin cola disponible, el zumbido sigue funcionando al vuelo.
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

    private static boolean postNudgeNotification(
        Context context,
        String senderName,
        String nudgeId,
        String conversationId,
        String senderId,
        String sentAt
    ) {
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            return false;
        }

        try {
            if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
                return false;
            }
        } catch (Exception ignored) {
            // Se intenta publicar igualmente.
        }

        String name = senderName == null || senderName.trim().isEmpty()
            ? "Alguien"
            : senderName;
        String conversation = conversationId == null
            ? ""
            : conversationId.trim();
        String sender = senderId == null ? "" : senderId.trim();
        String nudge = nudgeId == null ? "" : nudgeId.trim();
        String text = "Alguien".equals(name)
            ? "Abre Fiun para ver quién te busca."
            : name + " te ha enviado un zumbido.";

        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        open.putExtra("fiun_nudge", true);
        if (!nudge.isEmpty()) open.putExtra("fiun_nudge_id", nudge);
        if (!conversation.isEmpty() || !sender.isEmpty()) {
            open.putExtra(FiunNotificationRouter.EXTRA_OPEN_CHAT, true);
            open.putExtra(
                FiunNotificationRouter.EXTRA_CONVERSATION_ID,
                conversation
            );
            open.putExtra(FiunNotificationRouter.EXTRA_SENDER_ID, sender);
            open.putExtra(FiunNotificationRouter.EXTRA_SENDER_NAME, name);
            open.putExtra(FiunNotificationRouter.EXTRA_MESSAGE_ID, nudge);
            open.putExtra(
                FiunNotificationRouter.EXTRA_BODY,
                "Te ha enviado un zumbido"
            );
            open.putExtra(FiunNotificationRouter.EXTRA_TYPE, "nudge");
            open.putExtra(FiunNotificationRouter.EXTRA_KIND, "nudge");
            open.putExtra(
                FiunNotificationRouter.EXTRA_SENT_AT,
                sentAt == null ? "" : sentAt
            );
        }

        int requestCode = !nudge.isEmpty()
            ? (nudge.hashCode() & 0x7fffffff)
            : 7401;
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            requestCode,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Bundle extraData = new Bundle();
        extraData.putString("fiun_conversation_id", conversation);
        extraData.putString("fiun_sender_id", sender);
        extraData.putString("fiun_sender_name", name);
        extraData.putString("fiun_notification_type", "nudge");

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
            .setTimeoutAfter(45_000)
            .addExtras(extraData);

        try {
            NotificationManagerCompat.from(context).notify(
                NEXT_NOTIFICATION.incrementAndGet(),
                builder.build()
            );
            return true;
        } catch (SecurityException ignored) {
            // Sin permiso de notificaciones: se usa el reproductor manual.
            return false;
        }
    }
}
