import { useEffect, useRef, useState } from 'react'
import { Mic, Pause, Play } from 'lucide-react'
import { audioDurationSeconds, formatAudioTime } from '../utils/audio'

const WAVE_BARS = [
  0.34, 0.58, 0.42, 0.76, 0.5, 0.88, 0.64, 0.4, 0.72, 0.54, 0.82, 0.46,
  0.68, 0.36, 0.78, 0.56, 0.9, 0.5, 0.66, 0.42, 0.8, 0.6, 0.38, 0.7,
  0.52, 0.84, 0.44, 0.62,
]

// Solo una nota de voz suena a la vez en toda la app.
const activePlayers = new Set()

export default function AudioMessagePlayer({
  src,
  durationMs = 0,
  isOwn = false,
  label = 'Nota de voz',
}) {
  const audioRef = useRef(null)
  const fallbackDuration = audioDurationSeconds(durationMs)
  const [duration, setDuration] = useState(fallbackDuration)
  const [current, setCurrent] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return undefined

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
      setCurrent(audio.currentTime || 0)
    }

    function handleLoadedMetadata() {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration)
      }
    }

    function handleEnded() {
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
    audio.addEventListener('loadedmetadata', handleLoadedMetadata)
    audio.addEventListener('ended', handleEnded)
    audio.addEventListener('error', handleError)

    activePlayers.add(pauseFromAnotherPlayer)

    return () => {
      activePlayers.delete(pauseFromAnotherPlayer)
      audio.removeEventListener('play', handlePlay)
      audio.removeEventListener('pause', handlePause)
      audio.removeEventListener('timeupdate', handleTimeUpdate)
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata)
      audio.removeEventListener('ended', handleEnded)
      audio.removeEventListener('error', handleError)
    }
  }, [src])

  const safeDuration = duration > 0 ? duration : fallbackDuration
  const displayCurrent =
    safeDuration > 0 ? Math.min(current, safeDuration) : current
  const progress =
    safeDuration > 0 ? Math.min(1, Math.max(0, current / safeDuration)) : 0

  function togglePlayback() {
    const audio = audioRef.current
    if (!audio || failed) return

    if (!audio.paused) {
      audio.pause()
      return
    }

    activePlayers.forEach((pause) => pause())

    audio.muted = false
    audio.volume = 1
    const attempt = audio.play?.()
    attempt?.catch(() => setFailed(true))
  }

  function seekToRatio(ratio) {
    const audio = audioRef.current
    if (!audio) return

    const safeRatio = Math.min(1, Math.max(0, Number(ratio) || 0))
    const target = safeRatio * (safeDuration || 0)

    try {
      audio.currentTime = target
      setCurrent(target)
    } catch {
      // Si el archivo aún no permite buscar, se ignora el salto.
    }
  }

  function handleSeekClick(event) {
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width) return
    seekToRatio((event.clientX - rect.left) / rect.width)
  }

  function handleSeekKeyDown(event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return

    event.preventDefault()
    const step = event.key === 'ArrowRight' ? 5 : -5
    const audio = audioRef.current
    if (!audio) return

    const next = Math.min(
      safeDuration || 0,
      Math.max(0, (audio.currentTime || 0) + step),
    )
    try {
      audio.currentTime = next
      setCurrent(next)
    } catch {
      // Búsqueda no disponible todavía.
    }
  }

  return (
    <div
      className={`audio-player ${isOwn ? 'is-own' : 'is-received'}`.trim()}
      role="group"
      aria-label={label}
    >
      <audio ref={audioRef} src={src} preload="metadata" />

      <button
        type="button"
        className="audio-player__play"
        onClick={togglePlayback}
        aria-label={playing ? 'Pausar nota de voz' : 'Reproducir nota de voz'}
        aria-pressed={playing}
        disabled={!src || failed}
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

        <button
          type="button"
          className="audio-player__seek"
          onClick={handleSeekClick}
          onKeyDown={handleSeekKeyDown}
          aria-label={`Avance de la nota de voz: ${formatAudioTime(
            displayCurrent,
          )} de ${formatAudioTime(safeDuration)}`}
        >
          {WAVE_BARS.map((height, index) => (
            <span
              key={index}
              className={`audio-player__bar ${
                index / WAVE_BARS.length <= progress ? 'is-played' : ''
              }`}
              style={{ height: `${Math.round(height * 100)}%` }}
              aria-hidden="true"
            />
          ))}
        </button>
      </div>
    </div>
  )
}
