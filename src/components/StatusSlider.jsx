import { useEffect, useRef, useState } from 'react'
import { Check, Eye, Images, Volume2, VolumeX } from 'lucide-react'
import { STATUS_SLIDER_INTERVAL_MS } from '../config/statusConfig'
import { getStatusBackground } from '../config/statusPalettes'
import useStatusMediaUrl from '../hooks/useStatusMediaUrl'
import { formatChatListTime } from '../utils/format'
import {
  formatStatusExpiry,
  getStatusTextFontSize,
} from '../utils/status'
import ContactAvatar from './ContactAvatar'

function formatStatusAge(isoDate) {
  if (!isoDate) return ''

  const minutes = Math.max(
    1,
    Math.round((Date.now() - new Date(isoDate).getTime()) / 60000),
  )

  if (minutes < 60) return `Hace ${minutes} min`

  const hours = Math.round(minutes / 60)
  if (hours < 24) return `Hace ${hours} h`

  return formatChatListTime(isoDate)
}

/**
 * Miniatura del estado. Usa el archivo cacheado (ObjectURL) cuando ya está
 * disponible y, si no, la URL remota. Se separa en su propio componente para
 * poder usar el hook por cada estado del carrusel.
 */
function StatusSlideMedia({
  status,
  isClone,
  active,
  paused,
  soundEnabled,
  registerVideo,
}) {
  const videoSrc = useStatusMediaUrl(status, 'video')
  const imageSrc = useStatusMediaUrl(status, 'image')

  if (status.video) {
    const videoKey = isClone ? `clone-${status.id}` : status.id

    return (
      <>
        <video
          ref={(element) => registerVideo(`${videoKey}__bg`, element)}
          className="status-slide__backdrop"
          src={videoSrc ?? undefined}
          loop
          playsInline
          muted
          preload="auto"
          aria-hidden="true"
          tabIndex={-1}
          onCanPlay={(event) => {
            if (!active || paused) return
            event.currentTarget.play?.().catch(() => {})
          }}
        />
        <video
          ref={(element) => registerVideo(videoKey, element)}
          className="status-slide__video"
          src={videoSrc ?? undefined}
          loop
          playsInline
          muted={!soundEnabled}
          preload="auto"
          onCanPlay={(event) => {
            if (!active || paused) return
            event.currentTarget.play?.().catch(() => {})
          }}
        />
        <span className="status-slide__shade" aria-hidden="true" />
      </>
    )
  }

  if (status.image) {
    return (
      <>
        <img
          className="status-slide__backdrop"
          src={imageSrc ?? undefined}
          alt=""
          aria-hidden="true"
          draggable="false"
        />
        <img
          className="status-slide__image"
          src={imageSrc ?? undefined}
          alt={status.imageAlt ?? `Estado de ${status.author}`}
          draggable="false"
        />
        <span className="status-slide__shade" aria-hidden="true" />
      </>
    )
  }

  return (
    <>
      <span className="status-slide__texture" aria-hidden="true" />
      <span className="status-slide__quote">
        <span
          className="status-slide__quote-text"
          style={{
            fontSize: getStatusTextFontSize(status.text, 'carousel'),
          }}
        >
          {status.text}
        </span>
      </span>
    </>
  )
}

export default function StatusSlider({ statuses, onOpen, paused = false }) {
  const [trackIndex, setTrackIndex] = useState(0)
  const [noTransition, setNoTransition] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState(false)
  const frameRef = useRef(null)
  const videoRefs = useRef(new Map())
  const count = statuses.length
  const hasClone = count > 1
  const slides = hasClone ? [...statuses, statuses[0]] : statuses
  const activeIndex = count === 0 ? 0 : trackIndex % count
  const activeTrackKey =
    count === 0
      ? null
      : trackIndex === count
        ? `clone-${statuses[0].id}`
        : statuses[activeIndex]?.id ?? null

  // Solo el estado visible reproduce su vídeo. El audio del carrusel empieza
  // silenciado y se activa únicamente cuando la persona toca el altavoz.
  useEffect(() => {
    videoRefs.current.forEach((video, key) => {
      const isBackdrop = key.endsWith('__bg')
      video.muted = isBackdrop ? true : !soundEnabled

      if (
        paused ||
        (key !== activeTrackKey && key !== `${activeTrackKey}__bg`)
      ) {
        video.pause()
        return
      }

      video.volume = 1
      video.play?.().catch(() => {})
    })
  }, [activeTrackKey, paused, soundEnabled, statuses])

  // Los botones con foco pueden hacer que el navegador desplace el marco
  // (overflow oculto) y arrastre consigo los puntos y la barra de progreso.
  useEffect(() => {
    if (frameRef.current) frameRef.current.scrollLeft = 0
  }, [trackIndex])

  useEffect(() => {
    if (count <= 1 || noTransition) return undefined

    const timer = window.setTimeout(() => {
      setTrackIndex((previous) =>
        previous >= count ? 0 : previous + 1,
      )
    }, STATUS_SLIDER_INTERVAL_MS)

    return () => window.clearTimeout(timer)
  }, [count, noTransition, trackIndex])

  function handleTransitionEnd(event) {
    if (event.target !== event.currentTarget) return
    if (event.propertyName !== 'transform') return
    if (trackIndex !== count) return

    setNoTransition(true)
    setTrackIndex(0)

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setNoTransition(false))
    })
  }

  function selectSlide(index) {
    setNoTransition(false)
    setTrackIndex(index)
  }

  if (count === 0) return null

  return (
    <section
      className="status-slider"
      role="region"
      aria-label="Estados de tus contactos"
      aria-roledescription="carrusel"
    >
      <div
        className="status-slider__frame"
        ref={frameRef}
        onScroll={(event) => {
          event.currentTarget.scrollLeft = 0
        }}
      >
        <div
          className={`status-slider__track ${
            noTransition ? 'is-no-transition' : ''
          }`}
          style={{ transform: `translate3d(-${trackIndex * 100}%, 0, 0)` }}
          onTransitionEnd={handleTransitionEnd}
        >
          {slides.map((status, index) => {
            const isClone = hasClone && index === count
            const isActive = index === trackIndex
            const isMedia = Boolean(status.image || status.video)
            const isSeen = Boolean(status.seen)

            return (
              <button
                key={isClone ? `clone-${status.id}` : status.id}
                type="button"
                className={`status-slide ${
                  isMedia ? 'status-slide--media' : 'status-slide--text'
                } ${isActive ? 'is-active' : ''}${
                  status.video ? ' status-slide--video' : ''
                }${isSeen ? ' is-seen' : ''}`}
                style={
                  isMedia
                    ? undefined
                    : { background: getStatusBackground(status) }
                }
                onClick={() => onOpen(status)}
                tabIndex={isActive && !isClone ? 0 : -1}
                aria-label={`Ver estado de ${status.author}${
                  isSeen ? ', ya visto' : ''
                }`}
                aria-hidden={isClone || !isActive ? 'true' : undefined}
              >
                <StatusSlideMedia
                  status={status}
                  isClone={isClone}
                  active={isActive}
                  paused={paused}
                  soundEnabled={soundEnabled}
                  registerVideo={(key, element) => {
                    if (element) videoRefs.current.set(key, element)
                    else videoRefs.current.delete(key)
                  }}
                />

                <span className="status-slide__aero" aria-hidden="true" />

                <span
                  className={`status-slider__badge ${
                    isSeen ? 'is-seen' : ''
                  }`}
                >
                  {isSeen ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Images size={12} aria-hidden="true" />
                  )}
                  {isSeen ? 'Visto' : 'Estados'}
                  {status.statusCount > 1 ? ` · ${status.statusCount}` : ''}
                </span>

                <span className="status-slide__label">
                  <ContactAvatar
                    contact={status}
                    size="sm"
                    className="status-slide__avatar"
                  />
                  <span className="status-slide__meta">
                    <strong>{status.author}</strong>
                    <span>
                      {formatStatusAge(status.createdAt)} ·{' '}
                      {formatStatusExpiry(status)}
                    </span>
                  </span>
                </span>

                <span className="status-slide__cta" aria-hidden="true">
                  <Eye size={14} />
                  Ver
                </span>
              </button>
            )
          })}
        </div>

        {statuses.some((status) => status.video) && (
          <button
            type="button"
            className={`status-slider__sound ${
              soundEnabled ? 'is-on' : ''
            }`.trim()}
            onClick={() => setSoundEnabled((previous) => !previous)}
            aria-label={
              soundEnabled
                ? 'Silenciar el audio del carrusel'
                : 'Activar el audio del carrusel'
            }
            aria-pressed={soundEnabled}
            title={
              soundEnabled
                ? 'Silenciar audio del carrusel'
                : 'Activar audio del carrusel'
            }
          >
            {soundEnabled ? (
              <Volume2 size={16} aria-hidden="true" />
            ) : (
              <VolumeX size={16} aria-hidden="true" />
            )}
          </button>
        )}

        {count > 1 && (
          <div
            className="status-slider__dots"
            role="group"
            aria-label="Elegir estado"
          >
            {statuses.map((status, index) => (
              <button
                key={status.id}
                type="button"
                className={`status-slider__dot ${
                  index === activeIndex ? 'is-active' : ''
                }`}
                onClick={() => selectSlide(index)}
                aria-label={`Ver estado ${index + 1} de ${count}: ${
                  status.author
                }`}
                aria-current={index === activeIndex ? 'true' : undefined}
              />
            ))}
          </div>
        )}

        {count > 1 && (
          <span
            key={`${trackIndex}-${count}`}
            className="status-slider__progress"
            style={{ animationDuration: `${STATUS_SLIDER_INTERVAL_MS}ms` }}
            aria-hidden="true"
          />
        )}
      </div>
    </section>
  )
}
