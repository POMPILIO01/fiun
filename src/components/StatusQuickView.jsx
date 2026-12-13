import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  Hourglass,
  MessageCircle,
  X,
} from 'lucide-react'
import { getStatusBackground } from '../config/statusPalettes'
import { useApp } from '../context/AppContext'
import { formatChatListTime } from '../utils/format'
import {
  formatStatusExpiry,
  getStatusAuthorId,
  getStatusTextFontSize,
} from '../utils/status'
import ContactAvatar from './ContactAvatar'
import UserAvatar from './UserAvatar'

const TEXT_STATUS_MS = 6200
const IMAGE_STATUS_MS = 7600
const VIDEO_FALLBACK_MS = 60000

export default function StatusQuickView({
  status,
  statuses,
  onClose,
  onOpenChat,
}) {
  const { currentUser } = useApp()
  const viewerList = useMemo(() => {
    const source = Array.isArray(statuses)
      ? statuses.filter((item) => Boolean(item?.id))
      : []
    const authorId = getStatusAuthorId(status)
    const sameAuthor = authorId
      ? source.filter((item) => getStatusAuthorId(item) === authorId)
      : []
    const list = sameAuthor.length ? sameAuthor : [status]

    return [...list].sort(
      (first, second) =>
        new Date(second.createdAt).getTime() -
        new Date(first.createdAt).getTime(),
    )
  }, [status, statuses])

  const initialIndex = Math.max(
    0,
    viewerList.findIndex((item) => item.id === status.id),
  )
  const [index, setIndex] = useState(initialIndex)
  const closeButtonRef = useRef(null)
  const surfaceRef = useRef(null)
  const touchRef = useRef(null)

  const activeIndex = Math.min(index, viewerList.length - 1)
  const activeStatus = viewerList[activeIndex] ?? status
  const isOwn = activeStatus.userId === currentUser.id
  const isVideo = Boolean(activeStatus.video)
  const isImage = Boolean(activeStatus.image)
  const isTextOnly = !isVideo && !isImage

  const duration = useMemo(() => {
    if (isVideo) {
      const durationMs = Number(activeStatus.videoDurationMs)

      return Number.isFinite(durationMs) && durationMs > 0
        ? Math.min(durationMs + 900, 60000)
        : VIDEO_FALLBACK_MS
    }

    return isImage ? IMAGE_STATUS_MS : TEXT_STATUS_MS
  }, [activeStatus.videoDurationMs, isImage, isVideo])

  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [])

  const goNext = useCallback(() => {
    if (activeIndex < viewerList.length - 1) {
      setIndex(activeIndex + 1)
      return
    }

    onClose()
  }, [activeIndex, onClose, viewerList.length])

  const goPrev = useCallback(() => {
    if (activeIndex > 0) setIndex(activeIndex - 1)
  }, [activeIndex])

  useEffect(() => {
    const timer = window.setTimeout(goNext, duration)

    return () => window.clearTimeout(timer)
  }, [duration, goNext])

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose()
        return
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault()
        goNext()
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        goPrev()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [goNext, goPrev, onClose])

  function handleSurfaceClick(event) {
    if (event.target.closest?.('button, a, input, textarea, video')) return

    const rect = surfaceRef.current?.getBoundingClientRect()
    if (!rect) return

    const relativeX = event.clientX - rect.left

    if (relativeX < rect.width * 0.32) {
      goPrev()
      return
    }

    goNext()
  }

  function openChatWithAuthor() {
    onOpenChat({
      id: activeStatus.storeId,
      name: activeStatus.author,
      emoji: activeStatus.emoji ?? '💬',
      photo: activeStatus.photo ?? '',
      accent: activeStatus.accent ?? '#0b6fd1',
      online: true,
      lastSeen: new Date().toISOString(),
      city: '',
      category: 'Fiun',
      description: '',
      address: '',
      hours: '',
      tags: [],
      presenceNote: 'En línea',
    })
  }

  function handleTouchStart(event) {
    const touch = event.touches[0]
    if (!touch) return

    touchRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      at: Date.now(),
    }
  }

  function handleTouchEnd(event) {
    const start = touchRef.current
    touchRef.current = null

    if (!start) return

    const touch = event.changedTouches[0]
    if (!touch) return

    const deltaX = touch.clientX - start.x
    const deltaY = touch.clientY - start.y

    if (deltaY > 90 && Math.abs(deltaY) > Math.abs(deltaX) * 1.4) {
      onClose()
      return
    }

    if (Date.now() - start.at > 650) return
    if (Math.abs(deltaX) < 60 || Math.abs(deltaX) < Math.abs(deltaY)) return

    if (deltaX < 0) goNext()
    else goPrev()
  }

  return (
    <div
      className={`status-viewer ${isTextOnly ? 'is-text' : 'is-media'} ${
        isVideo ? 'is-video' : ''
      }`.trim()}
      role="dialog"
      aria-modal="true"
      aria-label={`Estado de ${activeStatus.author}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div
        className="status-viewer__bg"
        style={
          isTextOnly
            ? { background: getStatusBackground(activeStatus) }
            : undefined
        }
        aria-hidden="true"
      >
        {isImage && (
          <img
            className="status-viewer__backdrop"
            src={activeStatus.image}
            alt=""
            aria-hidden="true"
          />
        )}
        <span className="status-viewer__glow" />
        <span className="status-viewer__scrim" />
      </div>

      <header className="status-viewer__top">
        <div
          className="status-viewer__progress"
          role="group"
          aria-label={`Estado ${activeIndex + 1} de ${viewerList.length}`}
        >
          {viewerList.map((item, itemIndex) => (
            <span
              key={item.id}
              className={`status-viewer__progress-track ${
                itemIndex < activeIndex
                  ? 'is-done'
                  : itemIndex === activeIndex
                    ? 'is-active'
                    : ''
              }`}
            >
              <span
                className="status-viewer__progress-fill"
                style={
                  itemIndex === activeIndex
                    ? { animationDuration: `${duration}ms` }
                    : undefined
                }
              />
            </span>
          ))}
        </div>

        <div className="status-viewer__meta">
          <span
            className="status-viewer__avatar-ring"
            style={{ '--viewer-accent': activeStatus.accent ?? '#0b6fd1' }}
          >
            {isOwn ? (
              <UserAvatar name={activeStatus.author} size="md" />
            ) : (
              <ContactAvatar contact={activeStatus} size="md" />
            )}
          </span>

          <div className="status-viewer__who">
            <strong>{activeStatus.author}</strong>
            <span>
              <Clock3 size={11} aria-hidden="true" />
              {formatChatListTime(activeStatus.createdAt)}
              <span className="status-viewer__dot" aria-hidden="true">
                ·
              </span>
              <Hourglass size={11} aria-hidden="true" />
              {formatStatusExpiry(activeStatus)}
              {viewerList.length > 1 && (
                <>
                  <span className="status-viewer__dot" aria-hidden="true">
                    ·
                  </span>
                  {viewerList.length} estados
                </>
              )}
            </span>
          </div>

          {isOwn && <span className="status-viewer__own">Tú</span>}

          <button
            ref={closeButtonRef}
            type="button"
            className="status-viewer__close"
            onClick={onClose}
            aria-label="Cerrar el estado"
          >
            <X size={22} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div
        className="status-viewer__stage"
        ref={surfaceRef}
        onClick={handleSurfaceClick}
      >
        {isTextOnly ? (
          <p
            className="status-viewer__text"
            style={{
              fontSize: getStatusTextFontSize(activeStatus.text, 'viewer'),
            }}
          >
            {activeStatus.text}
          </p>
        ) : (
          <div className="status-viewer__media-wrap">
            <figure
              className={`status-viewer__media-frame ${
                isVideo ? 'is-video' : 'is-image'
              }`}
            >
              {isVideo ? (
                <video
                  key={activeStatus.id}
                  className="status-viewer__media"
                  src={activeStatus.video}
                  autoPlay
                  playsInline
                  controls
                  preload="metadata"
                  onLoadedMetadata={(event) => {
                    const video = event.currentTarget
                    video.muted = false
                    video.volume = 1
                    video.play?.().catch(() => {})
                  }}
                  onEnded={goNext}
                />
              ) : (
                <img
                  className="status-viewer__media"
                  src={activeStatus.image}
                  alt={
                    activeStatus.imageAlt ??
                    `Estado de ${activeStatus.author}`
                  }
                  draggable="false"
                />
              )}
            </figure>

            {activeStatus.text && (
              <p className="status-viewer__caption">{activeStatus.text}</p>
            )}
          </div>
        )}
      </div>

      {activeIndex > 0 && (
        <button
          type="button"
          className="status-viewer__nav status-viewer__nav--prev"
          onClick={goPrev}
          aria-label="Estado anterior"
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
      )}

      {activeIndex < viewerList.length - 1 && (
        <button
          type="button"
          className="status-viewer__nav status-viewer__nav--next"
          onClick={goNext}
          aria-label="Estado siguiente"
        >
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      )}

      <footer className="status-viewer__bottom">
        {!isOwn && activeStatus.storeId ? (
          <button
            type="button"
            className="status-viewer__chat"
            onClick={openChatWithAuthor}
          >
            <MessageCircle size={18} aria-hidden="true" />
            <span>Abrir chat</span>
            <span className="status-viewer__chat-hint">
              Responde a {activeStatus.author}
            </span>
          </button>
        ) : (
          <span className="status-viewer__own-note">
            <Clock3 size={14} aria-hidden="true" />
            {isOwn
              ? `Tu estado · ${formatStatusExpiry(activeStatus)}`
              : `Estado de ${activeStatus.author}`}
          </span>
        )}

        <span className="status-viewer__gesture-hint">
          Toca para avanzar · Desliza hacia abajo para cerrar
        </span>
      </footer>
    </div>
  )
}
