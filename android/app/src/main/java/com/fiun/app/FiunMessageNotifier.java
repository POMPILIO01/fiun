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
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.RemoteInput;
import androidx.core.content.ContextCompat;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Avisos de mensajes de texto recibidos con la app cerrada o minimizada.
 * Enciende la pantalla 4 s, reproduce el tono de notificación elegido (por
 * defecto un MP3 ligero incluido en la app), vibra ~0,65 s y muestra la
 * notificación superior con el nombre de quien escribió. No abre Fiun ni se
 * coloca encima del bloqueo.
 */
final class FiunMessageNotifier {

    // Cada tono tiene su propio canal de alta importancia con sonido y
    // vibración declarados en el sistema. Android bloquea los cambios de
    // sonido/vibración de un canal ya creado, por eso la versión va en el id.
    private static final String CHANNEL_PREFIX = "fiun_messages_v3_";
    private static final String PREFS = "fiun_native";
    private static final String KEY_SEEN = "seenMessageIds";
    private static final long[] MESSAGE_VIBRATION_PATTERN = { 0, 240, 90, 240, 80 };
    private static final String TAG = "FiunNotify";
    // Tono por defecto: MP3 ligero incluido en res/raw. Independiente del
    // sonido de zumbido (que usa su propia preferencia "nudgeSound").
    private static final String DEFAULT_SOUND = "fiun";
    // Tonos MP3 incluidos en res/raw. Deben coincidir con los ids de
    // src/utils/notificationSound.js; los que no estén aquí usan el bip.
    private static final Map<String, Integer> SOUND_RESOURCES = buildSoundResources();
    private static final long WAKE_LOCK_MS = 4_000;
    private static final AtomicInteger NEXT_NOTIFICATION = new AtomicInteger(8300);
    private static final Handler handler = new Handler(Looper.getMainLooper());
    // Un solo hilo en segundo plano: precarga el tono sin tocar el hilo de UI.
    private static final ExecutorService PRELOAD_EXECUTOR =
        Executors.newSingleThreadExecutor();
    private static PowerManager.WakeLock wakeLock;
    private static AudioManager lastAudioManager;
    private static int previousNotificationVolume = -1;
    private static int raisedNotificationVolume = -1;
    private static AudioTrack activeTrack;
    private static MediaPlayer activePlayer;
    // Un único tono activo en memoria; al cambiar de selección se sustituye.
    private static String cachedSoundId = null;
    private static MediaPlayer cachedAssetPlayer = null;
    private static BeepClip cachedBeepClip = null;

    private FiunMessageNotifier() {}

    static synchronized void show(
        Context context,
        String senderName,
        String body,
        String messageId
    ) {
        show(
            context,
            senderName,
            body,
            messageId,
            "",
            "",
            "message",
            true
        );
    }

    static synchronized void show(
        Context context,
        String senderName,
        String body,
        String messageId,
        String conversationId,
        String senderId,
        String notificationType,
        boolean collapseByChat
    ) {
        show(
            context,
            senderName,
            body,
            messageId,
            conversationId,
            senderId,
            notificationType,
            collapseByChat,
            null,
            ""
        );
    }

    static synchronized void show(
        Context context,
        String senderName,
        String body,
        String messageId,
        String conversationId,
        String senderId,
        String notificationType,
        boolean collapseByChat,
        Map<String, String> data,
        String dedupeId
    ) {
        if (context == null) return;
        String duplicateKey = clean(dedupeId);
        if (duplicateKey.isEmpty()) duplicateKey = messageId;
        if (isDuplicate(context, duplicateKey)) return;

        Context appContext = context.getApplicationContext();
        String sound = getStoredSound(appContext);
        String channelId = ensureChannel(appContext, sound);
        wakeScreenBriefly(appContext);
        ensureNotificationAudible(appContext);

        // El canal de alta importancia reproduce el tono y la vibración desde
        // el sistema, incluso con otra app en primer plano. Solo si Android no
        // permite publicar la notificación se usa el reproductor manual.
        boolean posted = postNotification(
            appContext,
            channelId,
            senderName,
            body,
            messageId,
            conversationId,
            senderId,
            notificationType,
            collapseByChat,
            data
        );

        if (!posted) {
            playMessageSound(appContext);
            vibrate(appContext);
        }
    }

    private static String dataValue(
        Map<String, String> data,
        String key
    ) {
        if (data == null) return "";
        String value = data.get(key);
        return value == null ? "" : value.trim();
    }

    private static String firstDataValue(
        Map<String, String> data,
        String... keys
    ) {
        if (data == null) return "";
        for (String key : keys) {
            String value = dataValue(data, key);
            if (!value.isEmpty()) return value;
        }
        return "";
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }

    /** Id estable por chat: un solo aviso activo por conversación. */
    private static int chatNotificationId(
        String conversationId,
        String senderId
    ) {
        String conversation = clean(conversationId);
        String sender = clean(senderId);
        String key = !conversation.isEmpty()
            ? "c:" + conversation
            : "s:" + sender;
        int hash = key.hashCode() & 0x7fffffff;
        int id = 12000 + (hash % 900000000);
        return id == 0 ? 12001 : id;
    }

    /**
     * Quita de la barra de estado todos los avisos pendientes de un chat
     * (por conversación o por remitente) al abrirlo o leer sus mensajes.
     */
    static void clearForConversation(
        Context context,
        String conversationId,
        String senderId
    ) {
        if (context == null) return;

        String conversation = clean(conversationId);
        String sender = clean(senderId);
        if (conversation.isEmpty() && sender.isEmpty()) return;

        Context appContext = context.getApplicationContext();
        NotificationManager manager =
            (NotificationManager) appContext.getSystemService(
                Context.NOTIFICATION_SERVICE
            );

        if (manager != null) {
            try {
                StatusBarNotification[] active = manager.getActiveNotifications();
                if (active != null) {
                    for (StatusBarNotification item : active) {
                        if (item == null || item.getNotification() == null) {
                            continue;
                        }
                        Bundle extras = item.getNotification().extras;
                        if (extras == null) continue;

                        String itemConversation = clean(
                            extras.getString("fiun_conversation_id", "")
                        );
                        String itemSender = clean(
                            extras.getString("fiun_sender_id", "")
                        );
                        boolean matchesConversation =
                            !conversation.isEmpty() &&
                            conversation.equals(itemConversation);
                        boolean matchesSender =
                            !sender.isEmpty() &&
                            sender.equals(itemSender);

                        if (!matchesConversation && !matchesSender) continue;

                        try {
                            if (item.getTag() != null) {
                                manager.cancel(
                                    item.getTag(),
                                    item.getId()
                                );
                            } else {
                                manager.cancel(item.getId());
                            }
                        } catch (Exception ignored) {
                            // El aviso ya se había retirado.
                        }
                    }
                }
            } catch (Exception ignored) {
                // Sin acceso a la lista activa, se intenta por id estable.
            }
        }

        if (!conversation.isEmpty() || !sender.isEmpty()) {
            try {
                NotificationManagerCompat.from(appContext).cancel(
                    chatNotificationId(conversation, sender)
                );
            } catch (Exception ignored) {
                // El aviso ya no existía.
            }
        }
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

    private static final Runnable restoreNotificationVolume = () -> {
        try {
            AudioManager audio = lastAudioManager;
            if (audio == null) return;
            if (
                previousNotificationVolume >= 0 &&
                raisedNotificationVolume >= 0 &&
                audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION) ==
                raisedNotificationVolume
            ) {
                audio.setStreamVolume(
                    AudioManager.STREAM_NOTIFICATION,
                    previousNotificationVolume,
                    0
                );
            }
        } catch (Exception ignored) {
            // El volumen se restaura en el siguiente aviso.
        } finally {
            previousNotificationVolume = -1;
            raisedNotificationVolume = -1;
        }
    };

    /**
     * Si el volumen de notificaciones está a cero, lo sube temporalmente para
     * que el canal de mensajes se oiga aunque el usuario esté en otra app.
     * Respeta el volumen elegido por el usuario cuando ya es audible.
     */
    private static synchronized void ensureNotificationAudible(Context context) {
        try {
            AudioManager audio = (AudioManager) context.getSystemService(
                Context.AUDIO_SERVICE
            );
            if (audio == null) return;
            lastAudioManager = audio;

            if (previousNotificationVolume >= 0 && raisedNotificationVolume >= 0) {
                handler.removeCallbacks(restoreNotificationVolume);
                handler.postDelayed(restoreNotificationVolume, 5_000);
                return;
            }

            int current = audio.getStreamVolume(
                AudioManager.STREAM_NOTIFICATION
            );
            if (current > 0) return;

            int max = audio.getStreamMaxVolume(
                AudioManager.STREAM_NOTIFICATION
            );
            int target = Math.max(1, max);
            previousNotificationVolume = current;
            handler.removeCallbacks(restoreNotificationVolume);
            audio.setStreamVolume(
                AudioManager.STREAM_NOTIFICATION,
                target,
                0
            );
            raisedNotificationVolume = target;
            handler.postDelayed(restoreNotificationVolume, 5_000);
        } catch (Exception ignored) {
            // Algunos dispositivos bloquean el cambio de volumen.
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static boolean isDuplicate(Context context, String messageId) {
        String id = clean(messageId);
        if (id.isEmpty()) return false;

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
            if (count >= 60) break;
            next.append(',').append(trimmed);
            count += 1;
        }

        preferences.edit().putString(KEY_SEEN, next.toString()).apply();
        return false;
    }

    private static String channelIdForSound(String sound) {
        String normalized = normalizeSound(sound).replaceAll(
            "[^a-zA-Z0-9_-]",
            "_"
        );
        return CHANNEL_PREFIX + normalized;
    }

    private static String ensureChannel(Context context, String sound) {
        String channelId = channelIdForSound(sound);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return channelId;

        NotificationManager manager =
            (NotificationManager) context.getSystemService(
                Context.NOTIFICATION_SERVICE
            );
        if (manager == null) return channelId;

        if (manager.getNotificationChannel(channelId) != null) {
            return channelId;
        }

        NotificationChannel channel = new NotificationChannel(
            channelId,
            "Mensajes de Fiun",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(
            "Avisos de mensajes nuevos con sonido y vibración, también cuando Fiun está en segundo plano."
        );
        channel.enableLights(true);
        channel.setLightColor(Color.RED);
        channel.enableVibration(true);
        channel.setVibrationPattern(MESSAGE_VIBRATION_PATTERN);

        Integer soundRaw = SOUND_RESOURCES.get(normalizeSound(sound));
        if (soundRaw == null) {
            soundRaw = R.raw.fiun_notification_default;
        }

        Uri soundUri = Uri.parse(
            "android.resource://" +
                context.getPackageName() +
                "/" +
                soundRaw
        );
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        channel.setSound(soundUri, attributes);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setShowBadge(true);
        manager.createNotificationChannel(channel);
        Log.i(TAG, "Canal de mensajes creado: " + channelId);
        return channelId;
    }

    private static String normalizeSound(String sound) {
        return sound == null || sound.isEmpty() ? DEFAULT_SOUND : sound;
    }

    private static String getStoredSound(Context context) {
        return normalizeSound(
            prefs(context).getString("notificationSound", DEFAULT_SOUND)
        );
    }

    private static Map<String, Integer> buildSoundResources() {
        Map<String, Integer> sounds = new HashMap<>();
        sounds.put(DEFAULT_SOUND, R.raw.fiun_notification_default);
        sounds.put("bip", R.raw.fiun_snd_bip);
        sounds.put("campana-cristalina", R.raw.fiun_snd_campana_cristalina);
        sounds.put("campana-clasica", R.raw.fiun_snd_campana_clasica);
        sounds.put("campanilla", R.raw.fiun_snd_campanilla);
        sounds.put("timbre", R.raw.fiun_snd_timbre);
        sounds.put("aviso-dragon", R.raw.fiun_snd_aviso_dragon);
        sounds.put("aviso-loverespect", R.raw.fiun_snd_aviso_loverespect);
        sounds.put("aviso-07", R.raw.fiun_snd_aviso_07);
        sounds.put("aviso-08", R.raw.fiun_snd_aviso_08);
        sounds.put("aviso-09", R.raw.fiun_snd_aviso_09);
        sounds.put("aviso-013", R.raw.fiun_snd_aviso_013);
        sounds.put("aviso-014", R.raw.fiun_snd_aviso_014);
        sounds.put("aviso-015", R.raw.fiun_snd_aviso_015);
        sounds.put("aviso-020", R.raw.fiun_snd_aviso_020);
        sounds.put("aviso-029", R.raw.fiun_snd_aviso_029);
        sounds.put("aviso-033", R.raw.fiun_snd_aviso_033);
        sounds.put("aviso-046", R.raw.fiun_snd_aviso_046);
        sounds.put("aviso-047", R.raw.fiun_snd_aviso_047);
        sounds.put("aviso-054", R.raw.fiun_snd_aviso_054);
        sounds.put("aviso-055", R.raw.fiun_snd_aviso_055);
        sounds.put("aviso-059", R.raw.fiun_snd_aviso_059);
        sounds.put("aviso-062", R.raw.fiun_snd_aviso_062);
        sounds.put("aviso-064", R.raw.fiun_snd_aviso_064);
        return sounds;
    }

    private static boolean isAssetSound(String sound) {
        return SOUND_RESOURCES.containsKey(sound);
    }

    /** Clip de audio sintetizado para el preset "Bip clásico". */
    private static final class BeepClip {

        final short[] samples;
        final double seconds;

        BeepClip(short[] samples, double seconds) {
            this.samples = samples;
            this.seconds = seconds;
        }
    }

    private static void stopActivePlaybackLocked() {
        AudioTrack track = activeTrack;
        activeTrack = null;

        if (track != null) {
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

        MediaPlayer player = activePlayer;
        activePlayer = null;

        if (player != null) {
            try {
                if (player.isPlaying()) player.pause();
            } catch (Exception ignored) {
                // El reproductor ya estaba detenido.
            }

            try {
                player.seekTo(0);
            } catch (Exception ignored) {
                // El reproductor se liberará al cambiar de tono.
            }
        }
    }

    /** Crea un único reproductor precargado para el MP3 elegido. */
    private static MediaPlayer buildAssetPlayer(Context context, int soundRaw)
        throws Exception {
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        MediaPlayer player = MediaPlayer.create(
            context,
            soundRaw,
            attributes,
            0
        );

        if (player == null) {
            throw new IllegalStateException("No se pudo cargar el aviso.");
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
            synchronized (FiunMessageNotifier.class) {
                if (activePlayer == mp) activePlayer = null;
                if (cachedAssetPlayer == mp) {
                    cachedAssetPlayer = null;
                    cachedSoundId = null;
                }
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
        Context context,
        String sound
    ) throws Exception {
        if (sound.equals(cachedSoundId) && cachedAssetPlayer != null) {
            return cachedAssetPlayer;
        }

        Integer soundRaw = SOUND_RESOURCES.get(sound);
        if (soundRaw == null) {
            throw new IllegalStateException("Tono desconocido: " + sound);
        }

        releaseCachedSoundLocked();
        MediaPlayer player = buildAssetPlayer(context, soundRaw);
        cachedSoundId = sound;
        cachedAssetPlayer = player;
        return player;
    }

    /**
     * Libera el tono activo anterior (MP3 o bip sintetizado) para que nunca
     * haya dos sonidos de notificación cargados a la vez en memoria.
     */
    private static void releaseCachedSoundLocked() {
        stopActivePlaybackLocked();

        if (cachedAssetPlayer != null) {
            try {
                cachedAssetPlayer.release();
            } catch (Exception ignored) {
                // Liberación best-effort.
            }
            cachedAssetPlayer = null;
        }

        cachedBeepClip = null;
        cachedSoundId = null;
    }

    private static BeepClip buildBeepClip() {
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

        return new BeepClip(buffer, duration);
    }

    private static synchronized BeepClip getCachedBeepClip(String sound) {
        if (sound.equals(cachedSoundId) && cachedBeepClip != null) {
            return cachedBeepClip;
        }

        releaseCachedSoundLocked();
        BeepClip clip = buildBeepClip();
        cachedSoundId = sound;
        cachedBeepClip = clip;
        return clip;
    }

    private static void playBeepTrack(BeepClip clip) {
        AudioTrack track = new AudioTrack.Builder()
            .setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            )
            .setAudioFormat(
                new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(44100)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(clip.samples.length * 2)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build();

        track.write(clip.samples, 0, clip.samples.length);
        track.setVolume(1f);
        track.play();
        activeTrack = track;

        handler.postDelayed(() -> {
            synchronized (FiunMessageNotifier.class) {
                if (activeTrack != track) return;

                activeTrack = null;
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
        }, 900);
    }

    /**
     * Reproduce el tono de notificación activo: el MP3 precargado por defecto
     * o el bip sintetizado si el usuario eligió ese preset.
     */
    private static synchronized void playMessageSound(Context context) {
        stopActivePlaybackLocked();

        String sound = getStoredSound(context);

        if (isAssetSound(sound)) {
            try {
                MediaPlayer player = getCachedAssetPlayer(context, sound);
                player.seekTo(0);
                player.start();
                activePlayer = player;
                return;
            } catch (Exception ignored) {
                // Si el MP3 falla, cae al bip sintetizado.
            }
        }

        try {
            playBeepTrack(getCachedBeepClip(sound));
        } catch (Exception ignored) {
            // Si el audio falla, la notificación y la vibración siguen.
        }
    }

    /**
     * Precarga en segundo plano únicamente el tono elegido, sin bloquear el
     * hilo principal. Si el usuario cambia de selección se descarta el anterior.
     */
    static void preload(Context context, String sound) {
        if (context == null) return;

        final Context app = context.getApplicationContext();
        final String requested = normalizeSound(sound);

        try {
            PRELOAD_EXECUTOR.execute(() -> {
                try {
                    String current = getStoredSound(app);
                    if (!requested.equals(current)) return;

                    if (isAssetSound(requested)) {
                        getCachedAssetPlayer(app, requested);
                    } else {
                        getCachedBeepClip(requested);
                    }
                } catch (Exception ignored) {
                    // Si falla la precarga, el tono suena al vuelo.
                }
            });
        } catch (Exception ignored) {
            // Sin cola disponible, el tono sigue funcionando al vuelo.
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

    private static boolean canPostNotifications(Context context) {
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
            return NotificationManagerCompat.from(context)
                .areNotificationsEnabled();
        } catch (Exception ignored) {
            return true;
        }
    }

    private static Intent buildOpenIntent(
        Context context,
        String name,
        String text,
        String conversation,
        String sender,
        String notificationMessageId,
        String type
    ) {
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        open.putExtra(FiunNotificationRouter.EXTRA_OPEN_CHAT, true);
        open.putExtra(
            FiunNotificationRouter.EXTRA_CONVERSATION_ID,
            conversation
        );
        open.putExtra(FiunNotificationRouter.EXTRA_SENDER_ID, sender);
        open.putExtra(FiunNotificationRouter.EXTRA_SENDER_NAME, name);
        open.putExtra(
            FiunNotificationRouter.EXTRA_MESSAGE_ID,
            notificationMessageId
        );
        open.putExtra(FiunNotificationRouter.EXTRA_BODY, text);
        open.putExtra(FiunNotificationRouter.EXTRA_TYPE, type);
        return open;
    }

    private static Bundle buildNotificationExtras(
        String conversation,
        String sender,
        String name,
        String notificationMessageId,
        String type
    ) {
        Bundle extraData = new Bundle();
        extraData.putString("fiun_conversation_id", conversation);
        extraData.putString("fiun_sender_id", sender);
        extraData.putString("fiun_sender_name", name);
        extraData.putString("fiun_message_id", notificationMessageId);
        extraData.putString("fiun_notification_type", type);
        return extraData;
    }

    private static int pendingFlags(int baseFlags) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return baseFlags | PendingIntent.FLAG_MUTABLE;
        }
        return baseFlags;
    }

    private static boolean postNotification(
        Context context,
        String channelId,
        String senderName,
        String body,
        String messageId,
        String conversationId,
        String senderId,
        String notificationType,
        boolean collapseByChat,
        Map<String, String> data
    ) {
        if (!canPostNotifications(context)) return false;

        String name = senderName == null || senderName.trim().isEmpty()
            ? "Alguien"
            : senderName;
        String conversation = clean(conversationId);
        String sender = clean(senderId);
        String type = clean(notificationType);
        if (type.isEmpty()) type = "message";
        String text = body == null ? "" : body;
        String notificationMessageId = clean(messageId);

        int notificationId = collapseByChat
            ? chatNotificationId(conversation, sender)
            : NEXT_NOTIFICATION.incrementAndGet();

        Intent open = buildOpenIntent(
            context,
            name,
            text,
            conversation,
            sender,
            notificationMessageId,
            type
        );

        String kind = firstDataValue(data, "message_kind", "kind");
        if (kind.isEmpty() && "nudge".equals(type)) kind = "nudge";
        String attachmentUrl = dataValue(data, "attachment_url");
        String audioDuration = dataValue(data, "attachment_duration_ms");
        String statusMeta = dataValue(data, "status_meta");
        String replyTo = dataValue(data, "reply_to_id");
        String sentAt = firstDataValue(data, "sent_at", "created_at");
        open.putExtra(FiunNotificationRouter.EXTRA_KIND, kind);
        open.putExtra(
            FiunNotificationRouter.EXTRA_ATTACHMENT_URL,
            attachmentUrl
        );
        open.putExtra(
            FiunNotificationRouter.EXTRA_AUDIO_DURATION,
            audioDuration
        );
        open.putExtra(FiunNotificationRouter.EXTRA_STATUS_META, statusMeta);
        open.putExtra(FiunNotificationRouter.EXTRA_REPLY_TO, replyTo);
        open.putExtra(FiunNotificationRouter.EXTRA_SENT_AT, sentAt);

        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            notificationId & 0x7fffffff,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Bundle extraData = buildNotificationExtras(
            conversation,
            sender,
            name,
            notificationMessageId,
            type
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            context,
            channelId
        )
            .setSmallIcon(R.drawable.ic_stat_fiun)
            .setColor(0xFF0B6FD1)
            .setContentTitle(name)
            .setContentText(text)
            .setStyle(
                new NotificationCompat.BigTextStyle().bigText(text)
            )
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent)
            .setDefaults(0)
            .setAutoCancel(true)
            .setGroup("fiun_messages")
            .addExtras(extraData);

        if (
            collapseByChat &&
            !conversation.isEmpty() &&
            !"nudge".equals(type)
        ) {
            Intent replyIntent = new Intent(context, FiunReplyReceiver.class);
            replyIntent.setAction(FiunReplyReceiver.ACTION_REPLY);
            replyIntent.putExtra(
                FiunNotificationRouter.EXTRA_CONVERSATION_ID,
                conversation
            );
            replyIntent.putExtra(
                FiunNotificationRouter.EXTRA_SENDER_ID,
                sender
            );
            replyIntent.putExtra(
                FiunNotificationRouter.EXTRA_SENDER_NAME,
                name
            );
            replyIntent.putExtra(
                FiunNotificationRouter.EXTRA_MESSAGE_ID,
                notificationMessageId
            );
            replyIntent.putExtra(FiunNotificationRouter.EXTRA_TYPE, type);
            replyIntent.putExtra(
                FiunReplyReceiver.EXTRA_NOTIFICATION_ID,
                notificationId
            );
            replyIntent.putExtra(
                FiunReplyReceiver.EXTRA_CHANNEL_ID,
                channelId
            );

            PendingIntent replyPendingIntent = PendingIntent.getBroadcast(
                context,
                (notificationId & 0x7fffffff) ^ 0x1f3a5,
                replyIntent,
                pendingFlags(PendingIntent.FLAG_UPDATE_CURRENT)
            );

            RemoteInput remoteInput = new RemoteInput.Builder(
                FiunReplyReceiver.KEY_REPLY_TEXT
            )
                .setLabel("Responder")
                .setAllowFreeFormInput(true)
                .build();

            NotificationCompat.Action replyAction =
                new NotificationCompat.Action.Builder(
                    R.drawable.ic_fiun_reply,
                    "Responder",
                    replyPendingIntent
                )
                    .addRemoteInput(remoteInput)
                    .setAllowGeneratedReplies(true)
                    .setSemanticAction(
                        NotificationCompat.Action.SEMANTIC_ACTION_REPLY
                    )
                    .build();

            builder.addAction(replyAction);

            Intent markReadIntent = new Intent(
                context,
                FiunReplyReceiver.class
            );
            markReadIntent.setAction(FiunReplyReceiver.ACTION_MARK_READ);
            markReadIntent.putExtra(
                FiunNotificationRouter.EXTRA_CONVERSATION_ID,
                conversation
            );
            markReadIntent.putExtra(
                FiunNotificationRouter.EXTRA_SENDER_ID,
                sender
            );
            markReadIntent.putExtra(
                FiunNotificationRouter.EXTRA_SENDER_NAME,
                name
            );
            markReadIntent.putExtra(
                FiunNotificationRouter.EXTRA_MESSAGE_ID,
                notificationMessageId
            );
            markReadIntent.putExtra(
                FiunNotificationRouter.EXTRA_TYPE,
                type
            );
            markReadIntent.putExtra(
                FiunReplyReceiver.EXTRA_NOTIFICATION_ID,
                notificationId
            );

            PendingIntent markReadPendingIntent = PendingIntent.getBroadcast(
                context,
                (notificationId & 0x7fffffff) ^ 0x2d1b4,
                markReadIntent,
                pendingFlags(PendingIntent.FLAG_UPDATE_CURRENT)
            );

            NotificationCompat.Action markReadAction =
                new NotificationCompat.Action.Builder(
                    R.drawable.ic_fiun_mark_read,
                    "Marcar como leído",
                    markReadPendingIntent
                )
                    .setSemanticAction(
                        NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ
                    )
                    .setShowsUserInterface(false)
                    .build();

            builder.addAction(markReadAction);
        }

        try {
            NotificationManagerCompat.from(context).notify(
                notificationId,
                builder.build()
            );
            return true;
        } catch (SecurityException ignored) {
            // Sin permiso de notificaciones: se usa el sonido manual.
            return false;
        }
    }

    /**
     * Actualiza la notificación de chat mientras se envía la respuesta rápida
     * o si no se pudo entregar. Usa un canal silencioso implícito
     * (setOnlyAlertOnce + setSilent) para no repetir sonido ni vibración.
     */
    static void updateReplyState(
        Context context,
        int notificationId,
        String channelId,
        String senderName,
        String text,
        String conversationId,
        String senderId,
        String messageId,
        String type,
        boolean failed
    ) {
        if (context == null || notificationId == 0) return;
        if (!canPostNotifications(context)) return;

        Context appContext = context.getApplicationContext();
        String name = clean(senderName);
        if (name.isEmpty()) name = "Alguien";
        String conversation = clean(conversationId);
        String sender = clean(senderId);
        String notificationMessageId = clean(messageId);
        String notificationType = clean(type);
        if (notificationType.isEmpty()) notificationType = "message";
        String body = text == null ? "" : text;
        String channel = clean(channelId);
        if (channel.isEmpty()) {
            channel = ensureChannel(appContext, getStoredSound(appContext));
        }

        Intent open = buildOpenIntent(
            appContext,
            name,
            body,
            conversation,
            sender,
            notificationMessageId,
            notificationType
        );
        PendingIntent contentIntent = PendingIntent.getActivity(
            appContext,
            notificationId & 0x7fffffff,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Bundle extraData = buildNotificationExtras(
            conversation,
            sender,
            name,
            notificationMessageId,
            notificationType
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            appContext,
            channel
        )
            .setSmallIcon(R.drawable.ic_stat_fiun)
            .setColor(failed ? 0xFFD92D20 : 0xFF0B6FD1)
            .setContentTitle(name)
            .setContentText(body)
            .setStyle(
                new NotificationCompat.BigTextStyle().bigText(body)
            )
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent)
            .setDefaults(0)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setGroup("fiun_messages")
            .addExtras(extraData);

        try {
            NotificationManagerCompat.from(appContext).notify(
                notificationId,
                builder.build()
            );
        } catch (SecurityException ignored) {
            // La notificación ya no se puede actualizar.
        }
    }

    static void dismissReplyNotification(
        Context context,
        int notificationId,
        String conversationId,
        String senderId
    ) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();

        if (notificationId != 0) {
            try {
                NotificationManagerCompat.from(appContext).cancel(
                    notificationId
                );
            } catch (Exception ignored) {
                // La notificación ya no existía.
            }
        }

        clearForConversation(appContext, conversationId, senderId);
    }
}
