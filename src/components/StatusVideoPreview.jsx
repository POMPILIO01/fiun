import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Pause, Play, Scissors } from 'lucide-react'
import { readVideoInfo, STATUS_VIDEO_MAX_SECONDS } from '../utils/video'
import { VIDEO_PLACEHOLDER_POSTER } from '../utils/videoPoster'

const MAX_CLIP_MS = STATUS_VIDEO_MAX_SECONDS * 1000
const MIN_CLIP_MS = 1000
const FALLBACK_DELAY_MS = 2200
const FIRST_FRAME_TIME = 0.05
const SEEK_MIN_INTERVAL_MS = 45

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/**
 * No añadimos fragmentos `#t=` a las URLs `blob:` porque Android WebView no
 * consigue cargarlas. El primer fotograma real se fuerza buscando 0.05 s en
 * `loadedmetadata`/`loadeddata` y el vídeo permanece oculto hasta pintarlo.
 */

/** Formatea milisegundos como m:ss (admite 0:00). */
function formatTrimTime(durationMs) {
  const totalSeconds = Math.max(0, Math.round(Number(durationMs) / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function initialDuration(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return 0
  return Math.round(numeric)
}

function initialRangeFor(durationMs) {
  if (!durationMs) return { startMs: 0, endMs: 0 }
  return { startMs: 0, endMs: Math.min(durationMs, MAX_CLIP_MS) }
}

/**
 * Vista previa real del vídeo del estado.
 *
 * - Lee la duración directamente de los metadatos del propio <video> (sin
 *   duplicar decodificadores) y solo usa `readVideoInfo` como respaldo.
 * - Para vídeos de más de 60 s muestra dentro de la misma vista previa el
 *   selector de fragmento (inicio/fin, máximo 60 s y marcas de tiempo).
 * - El estado del recorte vive aquí: mover los controles solo vuelve a pintar
 *   este componente, nunca todo el compositor.
 */
function StatusVideoPreview({
  url,
  durationMs: durationProp,
  needsTrim = false,
  disabled = false,
  onMetadata,
  onTrimChange,
  onDurationUnknown,
}) {
  const videoRef = useRef(null)
  const timeLabelRef = useRef(null)
  const seekRafRef = useRef(0)
  const pendingSeekMsRef = useRef(null)
  const lastSeekAtRef = useRef(0)
  const frameCallbackRef = useRef(0)
  const revealTimerRef = useRef(0)
  const firstFrameTimerRef = useRef(0)
  const unknownReportedRef = useRef(false)
  const readyRef = useRef(false)
  const failedRef = useRef(false)
  const skipSeekRef = useRef(false)

  const initialDurationMs = initialDuration(durationProp)
  const [durationMs, setDurationMs] = useState(initialDurationMs)
  const durationRef = useRef(initialDurationMs)

  const [range, setRange] = useState(() => initialRangeFor(initialDurationMs))
  const rangeRef = useRef(range)

  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retryKey, setRetryKey] = useState(0)

  const updateTimeLabel = useCallback((currentSeconds, totalMs = durationRef.current) => {
    const label = timeLabelRef.current
    if (!label) return

    const currentMs = Math.max(0, Math.round(Number(currentSeconds || 0) * 1000))
    label.textContent = `${formatTrimTime(currentMs)} / ${
      totalMs > 0 ? formatTrimTime(totalMs) : '--:--'
    }`
  }, [])

  const applyRange = useCallback(
    (nextRange) => {
      rangeRef.current = nextRange
      setRange(nextRange)
      onTrimChange?.(nextRange.startMs, nextRange.endMs)
    },
    [onTrimChange],
  )

  const applyDuration = useCallback(
    (rawDurationMs, width = 0, height = 0) => {
      const nextDuration = Math.round(Number(rawDurationMs) || 0)
      if (nextDuration <= 0) return

      const previousDuration = durationRef.current
      const previousRange = rangeRef.current
      const alreadyKnown =
        previousDuration > 0 &&
        Math.abs(previousDuration - nextDuration) < 80

      if (alreadyKnown) {
        // La duración ya era válida: solo avisamos al compositor de las
        // dimensiones si acaban de llegar (sin tocar el rango elegido).
        if (width || height) {
          onMetadata?.(url, nextDuration / 1000, width, height)
        }
        if (failedRef.current) {
          failedRef.current = false
          setFailed(false)
        }
        return
      }

      durationRef.current = nextDuration
      setDurationMs(nextDuration)

      const startMs =
        previousDuration > 0
          ? clamp(
              Number(previousRange.startMs) || 0,
              0,
              Math.max(0, nextDuration - MIN_CLIP_MS),
            )
          : 0
      const minEnd = Math.min(nextDuration, startMs + MIN_CLIP_MS)
      const maxEnd = Math.min(nextDuration, startMs + MAX_CLIP_MS)
      const endMs =
        previousDuration > 0 && previousRange.endMs > 0
          ? clamp(previousRange.endMs, minEnd, maxEnd)
          : maxEnd
      const nextRange = {
        startMs,
        endMs: Math.min(nextDuration, Math.max(minEnd, endMs)),
      }

      rangeRef.current = nextRange
      setRange(nextRange)
      onTrimChange?.(nextRange.startMs, nextRange.endMs)
      onMetadata?.(url, nextDuration / 1000, width, height)
      updateTimeLabel(0, nextDuration)
    },
    [onMetadata, onTrimChange, updateTimeLabel, url],
  )

  // Si el compositor conoce la duración (por ejemplo tras el respaldo),
  // sincronizamos el estado local sin volver a decodificar el vídeo.
  useEffect(() => {
    const next = initialDuration(durationProp)
    if (next > 0) applyDuration(next)
  }, [applyDuration, durationProp])

  const readDurationFromElement = useCallback(() => {
    const video = videoRef.current
    if (!video) return false

    const raw = Number(video.duration)
    if (!Number.isFinite(raw) || raw <= 0) return false

    applyDuration(
      Math.round(raw * 1000),
      video.videoWidth || 0,
      video.videoHeight || 0,
    )
    return true
  }, [applyDuration])

  // Respaldo si el WebView no expone la duración en el elemento visible.
  useEffect(() => {
    if (durationMs > 0 || failed) return undefined

    let cancelled = false
    const timer = window.setTimeout(async () => {
      if (cancelled || durationRef.current > 0) return

      try {
        const info = await readVideoInfo(url)
        if (cancelled) return
        if (info?.duration > 0) {
          applyDuration(
            Math.round(info.duration * 1000),
            info.width || 0,
            info.height || 0,
          )
          return
        }
      } catch {
        // El respaldo tampoco pudo leer la duración.
      }

      if (cancelled || durationRef.current > 0) return
      if (!unknownReportedRef.current) {
        unknownReportedRef.current = true
        onDurationUnknown?.(url)
      }
    }, FALLBACK_DELAY_MS)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [applyDuration, durationMs, failed, onDurationUnknown, url])

  const cancelFrameReveal = useCallback(() => {
    window.clearTimeout(revealTimerRef.current)
    revealTimerRef.current = 0

    const video = videoRef.current
    if (
      frameCallbackRef.current &&
      video &&
      typeof video.cancelVideoFrameCallback === 'function'
    ) {
      try {
        video.cancelVideoFrameCallback(frameCallbackRef.current)
      } catch {
        // El callback ya no estaba activo.
      }
    }
    frameCallbackRef.current = 0
  }, [])

  useEffect(
    () => () => {
      window.clearTimeout(firstFrameTimerRef.current)
      firstFrameTimerRef.current = 0
      cancelFrameReveal()
      if (seekRafRef.current && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(seekRafRef.current)
      }
      seekRafRef.current = 0
      pendingSeekMsRef.current = null
    },
    [cancelFrameReveal],
  )

  const revealFrameIfReady = useCallback(
    (video) => {
      if (!video || readyRef.current) return
      if (video.readyState < 2 || !video.videoWidth) return

      readyRef.current = true
      failedRef.current = false
      setFailed(false)
      setReady(true)
      updateTimeLabel(video.currentTime)

      const pendingSeek = pendingSeekMsRef.current
      if (pendingSeek != null) {
        const totalMs = durationRef.current
        const targetSeconds = clamp(
          pendingSeek / 1000,
          0,
          totalMs > 0 ? totalMs / 1000 - 0.05 : pendingSeek / 1000,
        )
        try {
          video.currentTime = Math.max(0, targetSeconds)
        } catch {
          // El WebView aún no permite buscar.
        }
      }
    },
    [updateTimeLabel],
  )

  const scheduleFrameReveal = useCallback(
    (video) => {
      if (!video || readyRef.current) return
      if (video.readyState < 2 || !video.videoWidth) return

      const currentVideo = videoRef.current
      let canUseFrameCallback = false
      try {
        const seekable = video.seekable
        canUseFrameCallback = Boolean(
          seekable?.length &&
            Number.isFinite(seekable.end(seekable.length - 1)) &&
            seekable.end(seekable.length - 1) > 0,
        )
      } catch {
        canUseFrameCallback = false
      }
      // En WebM sin índice de búsqueda, requestVideoFrameCallback provoca un
      // fallo de demuxer en Android WebView; ahí revelamos con temporizador.
      if (
        canUseFrameCallback &&
        currentVideo &&
        typeof currentVideo.requestVideoFrameCallback === 'function'
      ) {
        if (frameCallbackRef.current) return
        try {
          frameCallbackRef.current = currentVideo.requestVideoFrameCallback(
            () => {
              frameCallbackRef.current = 0
              window.clearTimeout(revealTimerRef.current)
              revealTimerRef.current = 0
              revealFrameIfReady(currentVideo)
            },
          )
          // Algunos WebView pausados no entregan el callback de fotograma.
          revealTimerRef.current = window.setTimeout(() => {
            revealTimerRef.current = 0
            if (frameCallbackRef.current) {
              try {
                currentVideo.cancelVideoFrameCallback?.(
                  frameCallbackRef.current,
                )
              } catch {
                // Ya no estaba activo.
              }
              frameCallbackRef.current = 0
            }
            revealFrameIfReady(currentVideo)
          }, 160)
          return
        } catch {
          frameCallbackRef.current = 0
        }
      }

      window.clearTimeout(revealTimerRef.current)
      revealTimerRef.current = window.setTimeout(() => {
        revealTimerRef.current = 0
        revealFrameIfReady(videoRef.current)
      }, 70)
    },
    [revealFrameIfReady],
  )

  const primeFirstFrame = useCallback(
    (video) => {
      if (!video) return
      const rawDuration =
        Number.isFinite(video.duration) && video.duration > FIRST_FRAME_TIME
          ? video.duration
          : 0
      let canSeek = false
      try {
        const seekable = video.seekable
        canSeek = Boolean(
          seekable?.length &&
            Number.isFinite(seekable.end(seekable.length - 1)) &&
            seekable.end(seekable.length - 1) > FIRST_FRAME_TIME,
        )
      } catch {
        canSeek = false
      }
      // Los WebM sin índice de búsqueda exponen duración pero fallan al
      // buscar en Android WebView: en ese caso pintamos el fotograma 0.
      const target =
        rawDuration && canSeek && !skipSeekRef.current ? FIRST_FRAME_TIME : 0

      if (Math.abs(video.currentTime - target) > 0.015) {
        try {
          video.currentTime = target
        } catch {
          // El fotograma llegará igualmente con loadeddata.
        }
      } else if (video.readyState >= 2 && !video.seeking) {
        scheduleFrameReveal(video)
      }

      window.clearTimeout(firstFrameTimerRef.current)
      firstFrameTimerRef.current = window.setTimeout(() => {
        firstFrameTimerRef.current = 0
        const current = videoRef.current
        if (!current || readyRef.current) return
        if (current.readyState < 2) return
        if (current.seeking) {
          firstFrameTimerRef.current = window.setTimeout(() => {
            firstFrameTimerRef.current = 0
            if (videoRef.current && !readyRef.current) {
              scheduleFrameReveal(videoRef.current)
            }
          }, 180)
          return
        }
        scheduleFrameReveal(current)
      }, 200)
    },
    [scheduleFrameReveal],
  )

  const scheduleSeek = useCallback(
    (targetMs) => {
      pendingSeekMsRef.current = targetMs
      if (seekRafRef.current) return

      const applyPendingSeek = () => {
        seekRafRef.current = 0
        const pendingMs = pendingSeekMsRef.current
        if (pendingMs == null) return

        const now =
          typeof performance !== 'undefined' &&
          typeof performance.now === 'function'
            ? performance.now()
            : Date.now()

        // Limita las búsquedas a ~22 por segundo para no cargar el WebView
        // en teléfonos de gama baja mientras se arrastra el recortador.
        if (
          now - lastSeekAtRef.current < SEEK_MIN_INTERVAL_MS &&
          typeof requestAnimationFrame === 'function'
        ) {
          seekRafRef.current = window.requestAnimationFrame(applyPendingSeek)
          return
        }

        pendingSeekMsRef.current = null
        lastSeekAtRef.current = now

        const video = videoRef.current
        if (!video || video.readyState < 1) return

        const totalMs = durationRef.current
        const targetSeconds = Math.max(
          0,
          Math.min(
            pendingMs / 1000,
            totalMs > 0 ? totalMs / 1000 - 0.05 : pendingMs / 1000,
          ),
        )

        try {
          video.currentTime = targetSeconds
        } catch {
          // Si el WebView aún no permite buscar, se reintentará al soltar.
        }
        updateTimeLabel(targetSeconds)
      }

      if (typeof requestAnimationFrame === 'function') {
        seekRafRef.current = window.requestAnimationFrame(applyPendingSeek)
      } else {
        applyPendingSeek()
      }
    },
    [updateTimeLabel],
  )

  function handleLoadedMetadata(event) {
    const video = event.currentTarget

    if (!readDurationFromElement()) {
      // Duración aún desconocida (típico en WebM de MediaRecorder). Solo
      // saltamos al final si el WebView expone un rango buscable finito; un
      // salto ciego a 1e7 provoca error de demuxer en Android.
      try {
        const seekable = video.seekable
        if (seekable?.length) {
          const end = seekable.end(seekable.length - 1)
          if (Number.isFinite(end) && end > 0 && end < 1e6) {
            video.currentTime = end
          }
        }
      } catch {
        // Esperamos al respaldo por tiempo.
      }
      return
    }

    // Con preload="metadata" algunos WebView no pintan el primer fotograma
    // hasta que hay una búsqueda mínima. Buscamos 0.05 s para forzar la
    // decodificación y pintado de un fotograma real (nunca el póster gris).
    primeFirstFrame(video)
  }

  function handleLoadedData(event) {
    readDurationFromElement()
    const video = event.currentTarget

    if (video.readyState < 2) return

    if (video.seeking) return
    if (video.currentTime < 0.02) {
      primeFirstFrame(video)
      return
    }
    scheduleFrameReveal(video)
  }

  function handleSeeked(event) {
    const video = event.currentTarget
    if (!video || video.readyState < 2) return
    if (!readyRef.current) {
      scheduleFrameReveal(video)
    }
  }

  function handleCanPlay(event) {
    const video = event.currentTarget
    if (video.readyState >= 2 && !video.seeking) {
      scheduleFrameReveal(video)
    }
  }

  function handleDurationChange() {
    readDurationFromElement()
  }

  function handleVideoError() {
    window.clearTimeout(firstFrameTimerRef.current)
    firstFrameTimerRef.current = 0
    cancelFrameReveal()

    // Algunos WebM (por ejemplo los grabados con MediaRecorder) fallan al
    // buscar el primer fotograma en Android WebView. Reintentamos una sola vez
    // sin búsqueda para mostrar el fotograma 0 real.
    if (!skipSeekRef.current) {
      skipSeekRef.current = true
      readyRef.current = false
      failedRef.current = false
      setFailed(false)
      setReady(false)
      setPlaying(false)
      setRetryKey((previous) => previous + 1)
      return
    }

    failedRef.current = true
    readyRef.current = false
    setFailed(true)
    setReady(false)
    setPlaying(false)
  }

  function handlePlay() {
    setPlaying(true)
    const video = videoRef.current
    if (video && !readyRef.current && video.readyState >= 2) {
      scheduleFrameReveal(video)
    }
  }

  function handlePause() {
    setPlaying(false)
  }

  function handleEnded() {
    setPlaying(false)
    const video = videoRef.current
    if (!video) return

    const targetMs = needsTrim ? rangeRef.current.startMs : 0
    try {
      video.currentTime = targetMs / 1000
    } catch {
      // El vídeo se queda al final si no se puede reposicionar.
    }
    updateTimeLabel(targetMs / 1000)
  }

  function handleTimeUpdate() {
    const video = videoRef.current
    if (!video) return

    const currentSeconds = video.currentTime
    updateTimeLabel(currentSeconds)

    // Solo detenemos al llegar al final del fragmento durante la reproducción.
    // Al arrastrar el recortador el vídeo está pausado y debemos poder ver el
    // fotograma exacto del punto de corte sin que nos devuelva al inicio.
    if (!needsTrim || video.paused) return

    const { startMs, endMs } = rangeRef.current
    const totalDuration = Number(video.duration)
    if (!Number.isFinite(totalDuration) || totalDuration <= 0) return

    const endSeconds = endMs / 1000
    const shouldStop =
      endSeconds < totalDuration - 0.05 && currentSeconds >= endSeconds

    if (shouldStop) {
      video.pause()
      try {
        video.currentTime = startMs / 1000
      } catch {
        // Sin búsqueda disponible.
      }
      updateTimeLabel(startMs / 1000)
    }
  }

  function togglePlay() {
    const video = videoRef.current
    if (!video || failed || disabled) return

    if (!video.paused) {
      video.pause()
      return
    }

    const { startMs, endMs } = rangeRef.current
    const currentMs = video.currentTime * 1000
    const totalMs = durationRef.current

    if (needsTrim && (currentMs < startMs - 80 || currentMs >= endMs - 80)) {
      try {
        video.currentTime = startMs / 1000
      } catch {
        // Se reproduce desde donde esté.
      }
    } else if (!needsTrim && totalMs > 0 && currentMs >= totalMs - 120) {
      try {
        video.currentTime = 0
      } catch {
        // Se reproduce desde donde esté.
      }
    }

    const playPromise = video.play()
    if (playPromise?.catch) {
      playPromise.catch(() => {
        setPlaying(false)
      })
    }
  }

  function pauseForScrub() {
    const video = videoRef.current
    if (video && !video.paused) video.pause()
  }

  function handleStartChange(event) {
    if (disabled) return
    const totalMs = durationRef.current
    if (!totalMs) return

    const current = rangeRef.current
    const valueMs = Math.round((Number(event.target.value) || 0) * 1000)
    const minStart = Math.max(0, current.endMs - MAX_CLIP_MS)
    const maxStart = Math.max(0, current.endMs - MIN_CLIP_MS)
    const startMs = clamp(valueMs, minStart, maxStart)
    const next = { startMs, endMs: current.endMs }

    if (startMs !== valueMs) {
      event.target.value = String(startMs / 1000)
    }
    if (startMs === current.startMs) return

    pauseForScrub()
    applyRange(next)
    scheduleSeek(startMs)
  }

  function handleEndChange(event) {
    if (disabled) return
    const totalMs = durationRef.current
    if (!totalMs) return

    const current = rangeRef.current
    const valueMs = Math.round((Number(event.target.value) || 0) * 1000)
    const minEnd = Math.min(totalMs, current.startMs + MIN_CLIP_MS)
    const maxEnd = Math.min(totalMs, current.startMs + MAX_CLIP_MS)
    const endMs = clamp(valueMs, minEnd, maxEnd)
    const next = { startMs: current.startMs, endMs }

    if (endMs !== valueMs) {
      event.target.value = String(endMs / 1000)
    }
    if (endMs === current.endMs) return

    pauseForScrub()
    applyRange(next)
    // Al mover el final se previsualiza exactamente el punto de corte elegido.
    scheduleSeek(endMs)
  }

  const totalSeconds = durationMs / 1000
  const startSeconds = range.startMs / 1000
  const endSeconds = range.endMs / 1000
  const showTrim = Boolean(needsTrim && durationMs > 0)
  const startPercent =
    durationMs > 0 ? clamp((range.startMs / durationMs) * 100, 0, 100) : 0
  const spanRatio =
    durationMs > 0
      ? clamp((range.endMs - range.startMs) / durationMs, 0.005, 1)
      : 0
  const selectedSeconds = Math.max(
    0,
    Math.round((range.endMs - range.startMs) / 1000),
  )

  return (
    <div className="status-video-preview">
      <div className="status-video-preview__stage">
        <video
          key={`${url}-${retryKey}`}
          ref={videoRef}
          className={`status-video-preview__video ${ready ? 'is-ready' : ''}`}
          src={url}
          poster={VIDEO_PLACEHOLDER_POSTER}
          playsInline
          preload="metadata"
          controls={false}
          controlsList="nodownload nofullscreen noremoteplayback"
          disablePictureInPicture
          disableRemotePlayback
          onLoadedMetadata={handleLoadedMetadata}
          onLoadedData={handleLoadedData}
          onSeeked={handleSeeked}
          onCanPlay={handleCanPlay}
          onDurationChange={handleDurationChange}
          onError={handleVideoError}
          onPlay={handlePlay}
          onPause={handlePause}
          onEnded={handleEnded}
          onTimeUpdate={handleTimeUpdate}
        />

        {!ready && !failed && (
          <span className="status-video-preview__loading" role="status">
            <Loader2
              size={18}
              className="status-compose__spin"
              aria-hidden="true"
            />
            Cargando vista previa…
          </span>
        )}

        {failed && (
          <span className="status-video-preview__error" role="alert">
            No se pudo cargar la vista previa del vídeo.
          </span>
        )}

        {!failed && (
          <>
            <button
              type="button"
              className="status-video-preview__play"
              onClick={togglePlay}
              disabled={disabled}
              aria-label={playing ? 'Pausar vista previa' : 'Reproducir vista previa'}
              title={playing ? 'Pausar' : 'Reproducir'}
            >
              {playing ? (
                <Pause size={17} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={17} fill="currentColor" aria-hidden="true" />
              )}
            </button>
            <span
              ref={timeLabelRef}
              className="status-video-preview__time"
              aria-hidden="true"
            >
              {`0:00 / ${durationMs > 0 ? formatTrimTime(durationMs) : '--:--'}`}
            </span>
          </>
        )}
      </div>

      {showTrim && (
        <div
          className="status-video-trim"
          role="group"
          aria-label="Fragmento del vídeo que se va a publicar"
        >
          <div className="status-video-trim__head">
            <strong>
              <Scissors size={12} aria-hidden="true" />
              Fragmento · máx. {formatTrimTime(MAX_CLIP_MS)}
            </strong>
            <span>
              {formatTrimTime(range.startMs)} – {formatTrimTime(range.endMs)} ·{' '}
              {selectedSeconds} s
            </span>
          </div>

          <div
            className={`status-video-trim__sliders ${
              disabled ? 'is-disabled' : ''
            }`}
            style={{
              '--trim-start': `${startPercent}%`,
              '--trim-span': String(spanRatio),
            }}
          >
            <div className="status-video-trim__rail" aria-hidden="true">
              <span className="status-video-trim__ticks" />
              <span className="status-video-trim__selected" />
            </div>
            <input
              className="status-video-trim__range"
              type="range"
              min="0"
              max={totalSeconds}
              step="0.1"
              value={startSeconds}
              onChange={handleStartChange}
              onPointerDown={pauseForScrub}
              disabled={disabled}
              aria-label="Inicio del fragmento del vídeo"
              aria-valuetext={`${formatTrimTime(range.startMs)}`}
            />
            <input
              className="status-video-trim__range"
              type="range"
              min="0"
              max={totalSeconds}
              step="0.1"
              value={endSeconds}
              onChange={handleEndChange}
              onPointerDown={pauseForScrub}
              disabled={disabled}
              aria-label="Fin del fragmento del vídeo"
              aria-valuetext={`${formatTrimTime(range.endMs)}`}
            />
          </div>

          <div className="status-video-trim__scale" aria-hidden="true">
            <span>{formatTrimTime(0)}</span>
            <span>{formatTrimTime(durationMs / 2)}</span>
            <span>{formatTrimTime(durationMs)}</span>
          </div>
        </div>
      )}
    </div>
  )
}

export default memo(StatusVideoPreview)
