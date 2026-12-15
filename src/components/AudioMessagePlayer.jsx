import { useEffect, useRef, useState } from 'react'
import { Mic, Pause, Play, RotateCcw } from 'lucide-react'
import useChatMediaSrc from '../hooks/useChatMediaSrc'
import { audioDurationSeconds, formatAudioTime } from '../utils/audio'

const WAVE_BARS = [
  0.34, 0.58, 0.42, 0.76, 0.5, 0.88, 0.64, 0.4, 0.72, 0.54, 0.82, 0.46,
  0.68, 0.36, 0.78, 0.56, 0.9, 0.5, 0.66, 0.42, 0.8, 0.6, 0.38, 0.7,
  0.52, 0.84, 0.44, 0.62,
]

const SKIP_SECONDS = 5
const TAP_SLOP_PX = 4

// Solo una nota de voz suena a la vez en toda la app.
const activePlayers = new Set()

export default function AudioMessagePlayer({
  src,
  durationMs = 0,
  isOwn = false,
  label = 'Nota de voz',
  onSeekingChange,
}) {
  const audioRef = useRef(null)
  const seekRef = useRef(null)
  const scrubbingRef = useRef(false)
  const seekGestureRef = useRef(null)
  const onSeekingChangeRef = useRef(onSeekingChange)
  const fallbackDuration = audioDurationSeconds(durationMs)
  // Lee primero la copia guardada en el teléfono; sin conexión una nota de
  // voz ya descargada o enviada se sigue reproduciendo.
  const resolvedSrc = useChatMediaSrc(src, { kind: 'audio', mode: 'auto' })
  const [duration, setDuration] = useState(fallbackDuration)
  const [current, setCurrent] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    onSeekingChangeRef.current = onSeekingChange
  }, [onSeekingChange])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return undefined

    setCurrent(0)
    setPlaying(false)
    setFailed(false)

    function pauseFromAnotherPlayer() {
      if (!audio.paused) audio.pause()
    }

    function handlePlay() {
      setPlaying(true)
      setFailed(false)
    }

    function handlePause() {
      setPlaying(false)
    }

    function handleTimeUpdate() {
      if (scrubbingRef.current) return
      setCurrent(audio.currentTime || 0)
    }

    function handleSeeked() {
      setCurrent(audio.currentTime || 0)
    }

    function handleLoadedMetadata() {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration)
      }
    }

    function handleEnded() {
      scrubbingRef.current = false
      seekGestureRef.current = null
      setIsDragging(false)
      onSeekingChangeRef.current?.(false)
      setPlaying(false)
      setCurrent(0)
      try {
        audio.currentTime = 0
      } catch {
        // Algunos WebView no permiten volver al inicio hasta cargar de nuevo.
      }
    }

    function handleError() {
      setPlaying(false)
      setFailed(true)
    }

    audio.addEventListener('play', handlePlay)
    audio.addEventListener('pause', handlePause)
    audio.addEventListener('timeupdate', handleTimeUpdate)
    audio.addEventListener('seeked', handleSeeked)
    audio.addEventListener('loadedmetadata', handleLoadedMetadata)
    audio.addEventListener('ended', handleEnded)
    audio.addEventListener('error', handleError)

    activePlayers.add(pauseFromAnotherPlayer)

    return () => {
      activePlayers.delete(pauseFromAnotherPlayer)
      audio.removeEventListener('play', handlePlay)
      audio.removeEventListener('pause', handlePause)
      audio.removeEventListener('timeupdate', handleTimeUpdate)
      audio.removeEventListener('seeked', handleSeeked)
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata)
      audio.removeEventListener('ended', handleEnded)
      audio.removeEventListener('error', handleError)
    }
  }, [resolvedSrc])

  const safeDuration = duration > 0 ? duration : fallbackDuration
  const displayCurrent =
    safeDuration > 0 ? Math.min(current, safeDuration) : current
  const progress =
    safeDuration > 0 ? Math.min(1, Math.max(0, current / safeDuration)) : 0

  function resolvedDuration() {
    const audio = audioRef.current
    if (
      audio &&
      Number.isFinite(audio.duration) &&
      audio.duration > 0
    ) {
      return audio.duration
    }

    return safeDuration
  }

  function seekToSeconds(seconds) {
    const audio = audioRef.current
    const total = resolvedDuration()
    const target = Math.min(total || 0, Math.max(0, Number(seconds) || 0))

    if (audio) {
      try {
        audio.currentTime = target
      } catch {
        // Si el archivo aún no permite buscar, se conserva el estado visual.
      }
    }

    setCurrent(target)
  }

  function seekToRatio(ratio) {
    const safeRatio = Math.min(1, Math.max(0, Number(ratio) || 0))
    seekToSeconds(safeRatio * resolvedDuration())
  }

  function togglePlayback() {
    const audio = audioRef.current
    if (!audio || failed) return

    if (!audio.paused) {
      audio.pause()
      return
    }

    activePlayers.forEach((pause) => pause())

    const total = resolvedDuration()
    if (
      audio.ended ||
      (total > 0 && (audio.currentTime || 0) >= total - 0.05)
    ) {
      try {
        audio.currentTime = 0
      } catch {
        // Se intenta reproducir de todos modos.
      }
      setCurrent(0)
    }

    audio.muted = false
    audio.volume = 1
    const attempt = audio.play?.()
    attempt?.catch(() => setFailed(true))
  }

  function skipBackward() {
    const audio = audioRef.current
    if (!audio || failed) return
    seekToSeconds((audio.currentTime || 0) - SKIP_SECONDS)
  }

  function ratioFromPointer(event) {
    const rect = seekRef.current?.getBoundingClientRect()
    if (!rect?.width) return null

    return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
  }

  function stopSeekPropagation(event) {
    event.stopPropagation()
  }

  function handleSeekPointerDown(event) {
    event.stopPropagation()
    if (failed || !resolvedSrc) return
    if (event.pointerType === 'mouse' && event.button !== 0) return

    const ratio = ratioFromPointer(event)
    if (ratio === null) return

    scrubbingRef.current = true
    seekGestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      moved: false,
    }
    setIsDragging(true)
    onSeekingChangeRef.current?.(true)

    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      // Sin captura el arrastre sigue funcionando mientras no salga del área.
    }

    // Un toque simple también salta de inmediato a esa posición.
    seekToRatio(ratio)
  }

  function handleSeekPointerMove(event) {
    event.stopPropagation()
    if (!scrubbingRef.current) return
    const gesture = seekGestureRef.current
    if (gesture && gesture.pointerId !== event.pointerId) return

    const ratio = ratioFromPointer(event)
    if (ratio === null) return

    if (
      gesture &&
      Math.abs(event.clientX - gesture.startX) > TAP_SLOP_PX
    ) {
      gesture.moved = true
    }

    if (event.cancelable) event.preventDefault()
    seekToRatio(ratio)
  }

  function finishScrub(event) {
    event?.stopPropagation?.()
    if (!scrubbingRef.current) return

    const gesture = seekGestureRef.current
    if (
      gesture &&
      event?.pointerId !== undefined &&
      gesture.pointerId !== event.pointerId
    ) {
      return
    }

    const isRelease =
      event?.type === 'pointerup' && Number.isFinite(event?.clientX)
    const ratio = isRelease ? ratioFromPointer(event) : null
    const shouldSeek = isRelease && ratio !== null

    scrubbingRef.current = false
    seekGestureRef.current = null
    setIsDragging(false)

    if (event?.pointerId !== undefined) {
      try {
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId)
        }
      } catch {
        // La captura pudo liberarse sola.
      }
    }

    if (shouldSeek) seekToRatio(ratio)
    onSeekingChangeRef.current?.(false)
  }

  function handleSeekPointerCancel(event) {
    event.stopPropagation()
    finishScrub(event)
  }

  function handleSeekKeyDown(event) {
    const audio = audioRef.current
    if (!audio) return

    let next = null

    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      next = (audio.currentTime || 0) - SKIP_SECONDS
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      next = (audio.currentTime || 0) + SKIP_SECONDS
    } else if (event.key === 'Home') {
      next = 0
    } else if (event.key === 'End') {
      next = resolvedDuration()
    }

    if (next === null) return

    event.preventDefault()
    seekToSeconds(next)
  }

  return (
    <div
      className={`audio-player ${isOwn ? 'is-own' : 'is-received'}`.trim()}
      role="group"
      aria-label={label}
    >
      <audio ref={audioRef} src={resolvedSrc || undefined} preload="metadata" />

      <button
        type="button"
        className="audio-player__play"
        onClick={togglePlayback}
        aria-label={playing ? 'Pausar nota de voz' : 'Reproducir nota de voz'}
        aria-pressed={playing}
        disabled={!resolvedSrc || failed}
      >
        {playing ? (
          <Pause size={17} fill="currentColor" aria-hidden="true" />
        ) : (
          <Play size={17} fill="currentColor" aria-hidden="true" />
        )}
      </button>

      <div className="audio-player__body">
        <div className="audio-player__top">
          <span className="audio-player__label">
            <Mic size={11} aria-hidden="true" />
            {failed ? 'No se pudo cargar el audio' : label}
          </span>
          <span className="audio-player__time" aria-hidden="true">
            {formatAudioTime(displayCurrent)} / {formatAudioTime(safeDuration)}
          </span>
        </div>

        <div
          ref={seekRef}
          className={`audio-player__seek ${
            isDragging ? 'is-scrubbing is-dragging' : ''
          }`.trim()}
          data-dragging={isDragging ? 'true' : 'false'}
          role="slider"
          tabIndex={0}
          aria-label="Avance de la nota de voz"
          aria-valuemin={0}
          aria-valuemax={Math.round(safeDuration)}
          aria-valuenow={Math.round(displayCurrent)}
          aria-valuetext={`${formatAudioTime(displayCurrent)} de ${formatAudioTime(
            safeDuration,
          )}`}
          aria-disabled={failed || !resolvedSrc}
          onPointerDown={handleSeekPointerDown}
          onPointerMove={handleSeekPointerMove}
          onPointerUp={finishScrub}
          onPointerCancel={handleSeekPointerCancel}
          onLostPointerCapture={finishScrub}
          onTouchStart={stopSeekPropagation}
          onTouchMove={stopSeekPropagation}
          onTouchEnd={stopSeekPropagation}
          onTouchCancel={stopSeekPropagation}
          onClick={stopSeekPropagation}
          onContextMenu={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
          onKeyDown={handleSeekKeyDown}
        >
          {WAVE_BARS.map((height, index) => (
            <span
              key={index}
              className={`audio-player__bar ${
                (index + 0.5) / WAVE_BARS.length <= progress
                  ? 'is-played'
                  : ''
              }`}
              style={{ height: `${Math.round(height * 100)}%` }}
              aria-hidden="true"
            />
          ))}
          <span
            className="audio-player__time-bubble"
            style={{
              left: `clamp(20px, ${(progress * 100).toFixed(2)}%, calc(100% - 20px))`,
            }}
            aria-hidden="true"
          >
            {formatAudioTime(displayCurrent)}
          </span>
        </div>
      </div>

      <button
        type="button"
        className="audio-player__skip"
        onClick={skipBackward}
        aria-label={`Retroceder ${SKIP_SECONDS} segundos`}
        title={`Retroceder ${SKIP_SECONDS} segundos`}
        disabled={!resolvedSrc || failed}
      >
        <RotateCcw size={12} aria-hidden="true" />
        <span>{SKIP_SECONDS}s</span>
      </button>
    </div>
  )
}
