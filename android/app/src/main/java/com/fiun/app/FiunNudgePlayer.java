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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Efectos nativos del zumbido: volumen máximo, sonido sintetizado, vibración
 * de ~0,65 s, encendido breve de la pantalla (4 s) y notificación superior.
 * Nunca abre Fiun ni se coloca encima del bloqueo: eso queda para cuando el
 * usuario toca el aviso.
 * Lo usan tanto el plugin (app abierta) como la notificación push nativa
 * (teléfono bloqueado o app cerrada).
 */
final class FiunNudgePlayer {

    private static final String NUDGE_CHANNEL = "fiun_nudge_v6";
    private static final String PREFS = "fiun_native";
    private static final String KEY_SEEN = "seenNudgeIds";
    // Primer preset y sonido por defecto: MP3 ligero incluido en res/raw.
    private static final String DEFAULT_SOUND = "classic";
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
    private static AudioTrack alarmTrack;
    private static MediaPlayer alarmPlayer;
    // Un único clip activo en RAM; al cambiar de sonido se sustituye.
    private static String cachedSoundId = null;
    private static NudgeClip cachedClip = null;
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
                // El reproductor se liberará al cambiar de sonido.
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

    private static String normalizeSound(String sound) {
        return sound == null || sound.isEmpty() ? DEFAULT_SOUND : sound;
    }

    private static String getStoredSound(Context context) {
        return normalizeSound(
            prefs(context).getString("nudgeSound", DEFAULT_SOUND)
        );
    }

    private static boolean isAssetSound(String sound) {
        return DEFAULT_SOUND.equals(sound);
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

        releaseCachedSoundLocked();
        MediaPlayer player = buildAssetPlayer(context);
        cachedSoundId = sound;
        cachedAssetPlayer = player;
        return player;
    }

    /**
     * Libera el sonido activo anterior (clip sintetizado o reproductor del
     * MP3) para que nunca haya dos presets cargados a la vez en memoria.
     */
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

        cachedClip = null;
        cachedSoundId = null;
    }

    private static void playAlarmSound(Context context) {
        forceMaxVolumes(context);
        stopAlarmTrack();

        String sound = getStoredSound(context);

        if (isAssetSound(sound)) {
            try {
                MediaPlayer player = getCachedAssetPlayer(context, sound);
                player.seekTo(0);
                player.start();
                alarmPlayer = player;
                return;
            } catch (Exception ignored) {
                playFallbackTone();
                return;
            }
        }

        try {
            // Mismo diseño que src/utils/nudgeSound.js. El sonido elegido se
            // guarda en SharedPreferences, así también vale con la app cerrada.
            NudgeClip clip = synthesizeNudge(context, sound);
            final int sampleRate = 44100;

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
                .setBufferSizeInBytes(clip.samples.length * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build();

            track.write(clip.samples, 0, clip.samples.length);
            track.setVolume(1f);
            track.play();

            alarmTrack = track;

            handler.postDelayed(() -> {
                if (alarmTrack == track) stopAlarmTrack();
            }, (long) Math.ceil((clip.seconds + 0.25) * 1000));
        } catch (Exception ignored) {
            playFallbackTone();
        }
    }

    /** Muestras del zumbido y su duración total. */
    private static final class NudgeClip {

        final short[] samples;
        final double seconds;

        NudgeClip(short[] samples, double seconds) {
            this.samples = samples;
            this.seconds = seconds;
        }
    }

    /**
     * Precarga en segundo plano únicamente el sonido elegido, para que el
     * primer zumbido no tenga que sintetizar en el hilo principal.
     */
    static void preload(Context context, String sound) {
        if (context == null) return;

        final Context app = context.getApplicationContext();
        final String requested = normalizeSound(sound);

        try {
            PRELOAD_EXECUTOR.execute(() -> {
                try {
                    String current = getStoredSound(app);
                    // Si el usuario cambió de sonido mientras había otro en
                    // cola, se descarta el antiguo y solo se deja el nuevo.
                    if (!requested.equals(current)) return;

                    if (isAssetSound(requested)) {
                        getCachedAssetPlayer(app, requested);
                    } else {
                        synthesizeNudge(app, requested);
                    }
                } catch (Exception ignored) {
                    // Si falla la precarga, el zumbido suena al vuelo.
                }
            });
        } catch (Exception ignored) {
            // Sin cola disponible, el zumbido sigue funcionando al vuelo.
        }
    }

    /**
     * Sintetiza el sonido elegido por el usuario. Cada preset cambia la
     * afinación, la velocidad de la ráfaga de pulsos y la saturación, pero
     * todos mantienen el carácter fuerte del zumbido clásico.
     */
    private static synchronized NudgeClip synthesizeNudge(
        Context context,
        String requestedSound
    ) {
        String sound = normalizeSound(requestedSound);

        if (sound.equals(cachedSoundId) && cachedClip != null) {
            return cachedClip;
        }

        releaseCachedSoundLocked();
        NudgeClip clip = buildNudgeClip(sound);
        cachedSoundId = sound;
        cachedClip = clip;
        return clip;
    }

    private static NudgeClip buildNudgeClip(String sound) {
        double seconds = 0.65;
        double drive = 2.4;
        double pulseRate = 32;
        double pulseMin = 0.22;
        double gritRate = 64;
        double gritMin = 0.55;
        double sweepRate = 0;
        double sweepDepth = 0;
        // Cada voz: { forma (0 sierra, 1 cuadrada, 2 seno), desde, hasta, ganancia }.
        double[][] voices;

        switch (sound) {
            case "thunder":
                seconds = 0.85;
                drive = 2.9;
                pulseRate = 22;
                pulseMin = 0.18;
                gritRate = 44;
                voices = new double[][] {
                    { 0, 60, 48, 0.82 },
                    { 1, 90, 76, 0.52 },
                    { 0, 126, 102, 0.3 },
                    { 2, 40, 33, 0.55 },
                };
                break;
            case "metal":
                seconds = 0.55;
                drive = 3.4;
                pulseRate = 52;
                pulseMin = 0.18;
                gritRate = 104;
                gritMin = 0.45;
                voices = new double[][] {
                    { 0, 152, 118, 0.5 },
                    { 1, 228, 176, 0.58 },
                    { 0, 336, 252, 0.36 },
                    { 2, 76, 64, 0.3 },
                };
                break;
            case "alarm":
                seconds = 0.9;
                drive = 2.1;
                pulseRate = 16;
                pulseMin = 0.25;
                gritRate = 32;
                voices = new double[][] {
                    { 1, 660, 620, 0.36 },
                    { 1, 880, 820, 0.3 },
                    { 0, 1320, 1180, 0.14 },
                    { 2, 110, 96, 0.42 },
                };
                break;
            case "siren":
                seconds = 0.95;
                drive = 2.7;
                pulseRate = 28;
                pulseMin = 0.2;
                gritRate = 56;
                sweepRate = 3.2;
                sweepDepth = 0.42;
                voices = new double[][] {
                    { 0, 250, 460, 0.45 },
                    { 1, 380, 620, 0.3 },
                    { 2, 92, 120, 0.46 },
                };
                break;
            case "nudge2000":
                seconds = 0.7;
                drive = 3.0;
                pulseRate = 44;
                pulseMin = 0.18;
                gritRate = 88;
                gritMin = 0.5;
                voices = new double[][] {
                    { 0, 130, 105, 0.6 },
                    { 1, 196, 160, 0.5 },
                    { 0, 262, 214, 0.34 },
                    { 2, 66, 58, 0.3 },
                };
                break;
            case "bell":
                seconds = 1.0;
                drive = 2.0;
                pulseRate = 8;
                pulseMin = 0.55;
                gritRate = 16;
                gritMin = 0.72;
                voices = new double[][] {
                    { 2, 880, 830, 0.4 },
                    { 2, 1320, 1240, 0.26 },
                    { 1, 1760, 1660, 0.12 },
                    { 2, 440, 415, 0.32 },
                };
                break;
            case "klaxon":
                seconds = 0.85;
                drive = 2.4;
                pulseRate = 12;
                pulseMin = 0.2;
                gritRate = 24;
                gritMin = 0.62;
                sweepRate = 2.0;
                sweepDepth = 0.12;
                voices = new double[][] {
                    { 1, 440, 392, 0.34 },
                    { 1, 554, 494, 0.3 },
                    { 0, 220, 196, 0.3 },
                    { 2, 110, 98, 0.2 },
                };
                break;
            case "desk":
                seconds = 0.5;
                drive = 3.2;
                pulseRate = 18;
                pulseMin = 0.3;
                gritRate = 36;
                gritMin = 0.5;
                voices = new double[][] {
                    { 0, 48, 38, 0.9 },
                    { 1, 72, 58, 0.55 },
                    { 0, 96, 76, 0.3 },
                    { 2, 32, 27, 0.6 },
                };
                break;
            case "turbine":
                seconds = 1.0;
                drive = 2.8;
                pulseRate = 26;
                pulseMin = 0.18;
                gritRate = 52;
                sweepRate = 2.2;
                sweepDepth = 0.28;
                voices = new double[][] {
                    { 0, 160, 520, 0.45 },
                    { 1, 240, 780, 0.28 },
                    { 2, 60, 150, 0.4 },
                };
                break;
            default:
                voices = new double[][] {
                    { 0, 92, 80, 0.68 },
                    { 1, 138, 121, 0.46 },
                    { 0, 184, 160, 0.34 },
                    { 2, 58, 52, 0.38 },
                };
                break;
        }

        final int sampleRate = 44100;
        final int sampleCount = (int) (sampleRate * seconds);
        final short[] buffer = new short[sampleCount];
        final double[] phases = new double[voices.length];
        final double twoPi = 2 * Math.PI;
        final double driveDivisor = Math.tanh(drive);

        for (int index = 0; index < sampleCount; index += 1) {
            double time = index / (double) sampleRate;
            double progress = time / seconds;
            double sweep = sweepRate > 0
                ? 1 + sweepDepth * Math.sin(twoPi * sweepRate * time)
                : 1;
            double tone = 0;

            for (int voice = 0; voice < voices.length; voice += 1) {
                double from = voices[voice][1];
                double to = voices[voice][2];
                double frequency = from;

                if (progress > 0.78) {
                    frequency +=
                        (to - from) * ((progress - 0.78) / 0.22);
                }

                phases[voice] +=
                    (twoPi * frequency * sweep) / sampleRate;

                double wave;
                int shape = (int) voices[voice][0];

                if (shape == 1) {
                    wave = Math.sin(phases[voice]) >= 0 ? 1.0 : -1.0;
                } else if (shape == 2) {
                    wave = Math.sin(phases[voice]);
                } else {
                    wave =
                        2 *
                        ((phases[voice] / twoPi) % 1.0) -
                        1;
                }

                tone += wave * voices[voice][3];
            }

            double pulse = Math.sin(twoPi * pulseRate * time) >= 0
                ? 1.0
                : pulseMin;
            double grit = Math.sin(twoPi * gritRate * time) >= 0
                ? 1.0
                : gritMin;
            double modulation = pulse * (0.82 + 0.18 * grit);

            double attack = Math.min(1.0, time / 0.012);
            double release = Math.min(1.0, (seconds - time) / 0.12);
            double envelope = Math.max(0.0, Math.min(attack, release));

            // Saturación tipo válvula: fuerte, compacta y sin cortes.
            double sample =
                (Math.tanh(tone * modulation * envelope * drive) /
                    driveDivisor) *
                0.98;

            buffer[index] = (short) (
                Math.max(-1, Math.min(1, sample)) * Short.MAX_VALUE
            );
        }

        return new NudgeClip(buffer, seconds);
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
