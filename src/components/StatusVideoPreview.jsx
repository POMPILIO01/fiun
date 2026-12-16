import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Pause, Play, Scissors } from 'lucide-react'
import { readVideoInfo, STATUS_VIDEO_MAX_SECONDS } from '../utils/video'

const MAX_CLIP_MS = STATUS_VIDEO_MAX_SECONDS * 1000
const MIN_CLIP_MS = 1000
const SEEK_DELAY_MS = 90
const FALLBACK_DELAY_MS = 2200

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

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
  const seekTimerRef = useRef(0)
  const unknownReportedRef = useRef(false)
  const readyRef = useRef(false)
  const failedRef = useRef(false)

  const initialDurationMs = initialDuration(durationProp)
  const [durationMs, setDurationMs] = useState(initialDurationMs)
  const durationRef = useRef(initialDurationMs)

  const [range, setRange] = useState(() => initialRangeFor(initialDurationMs))
  const rangeRef = useRef(range)

  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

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

  useEffect(
    () => () => {
      window.clearTimeout(seekTimerRef.current)
      seekTimerRef.current = 0
    },
    [],
  )

  const scheduleSeek = useCallback(
    (targetMs) => {
      window.clearTimeout(seekTimerRef.current)
      seekTimerRef.current = window.setTimeout(() => {
        seekTimerRef.current = 0
        const video = videoRef.current
        if (!video || !readyRef.current) return

        const totalMs = durationRef.current
        const targetSeconds = Math.max(
          0,
          Math.min(
            targetMs / 1000,
            totalMs > 0 ? totalMs / 1000 - 0.05 : targetMs / 1000,
          ),
        )

        try {
          video.currentTime = targetSeconds
        } catch {
          // Si el WebView aún no permite buscar, se reintentará al soltar.
        }
        updateTimeLabel(targetSeconds)
      }, SEEK_DELAY_MS)
    },
    [updateTimeLabel],
  )

  function handleLoadedMetadata(event) {
    const video = event.currentTarget

    if (!readDurationFromElement()) {
      // Duración infinita o aún desconocida: forzamos un salto al final para
      // que el navegador termine de calcularla y dispare durationchange.
      try {
        if (video.seekable?.length) {
          video.currentTime = video.seekable.end(video.seekable.length - 1)
        } else {
          video.currentTime = 1e7
        }
      } catch {
        // Esperamos al respaldo por tiempo.
      }
      return
    }

    // Con preload="metadata" algunos WebView no pintan el primer fotograma
    // hasta que hay una búsqueda mínima. Así la vista previa nunca queda negra.
    if (video.readyState < 2) {
      try {
        video.currentTime = Math.min(0.01, Math.max(0, video.duration - 0.1))
      } catch {
        // El fotograma llegará igualmente con loadeddata.
      }
    }
  }

  function handleLoadedData(event) {
    readDurationFromElement()
    const video = event.currentTarget

    if (video.readyState >= 2) {
      readyRef.current = true
      setReady(true)
      setFailed(false)
      failedRef.current = false
      updateTimeLabel(video.currentTime)
    }
  }

  function handleCanPlay(event) {
    const video = event.currentTarget
    if (video.readyState >= 2) {
      readyRef.current = true
      setReady(true)
    }
  }

  function handleDurationChange() {
    readDurationFromElement()
  }

  function handleVideoError() {
    failedRef.current = true
    readyRef.current = false
    setFailed(true)
    setReady(false)
    setPlaying(false)
  }

  function handlePlay() {
    setPlaying(true)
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

    if (!needsTrim) return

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
    scheduleSeek(current.startMs)
  }

  const totalSeconds = durationMs / 1000
  const startSeconds = range.startMs / 1000
  const endSeconds = range.endMs / 1000
  const showTrim = Boolean(needsTrim && durationMs > MAX_CLIP_MS)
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
          ref={videoRef}
          className={`status-video-preview__video ${ready ? 'is-ready' : ''}`}
          src={url}
          playsInline
          preload="metadata"
          controls={false}
          disablePictureInPicture
          onLoadedMetadata={handleLoadedMetadata}
          onLoadedData={handleLoadedData}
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
