import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  Eye,
  Hourglass,
  Loader2,
  MapPin,
  MessageCircle,
  MoreVertical,
  Music2,
  Pause,
  Send,
  Share2,
  Smile,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { getStatusBackground } from '../config/statusPalettes'
import { useApp } from '../context/AppContext'
import useStatusMediaUrl from '../hooks/useStatusMediaUrl'
import { formatChatListTime } from '../utils/format'
import {
  formatStatusExpiry,
  formatStatusRelativeTime,
  getStatusAuthorId,
  getStatusTextFontSize,
} from '../utils/status'
import ContactAvatar from './ContactAvatar'
import StatusShareSheet from './StatusShareSheet'
import UserAvatar from './UserAvatar'

const TEXT_STATUS_MS = 6000
const IMAGE_STATUS_MS = 7000
const VIDEO_FALLBACK_MS = 15000
// Un estado de vídeo nunca retiene el carrusel más de medio minuto.
const VIDEO_MAX_MS = 30000
// Mantener presionado este tiempo activa la pausa; al soltar se reanuda.
const HOLD_TO_PAUSE_MS = 240
const EMPTY_REACTIONS = { like: 0, love: 0, funny: 0, wow: 0, mine: null }

const STATUS_REACTIONS = [
  { key: 'like', emoji: '👍', label: 'Me gusta' },
  { key: 'love', emoji: '❤️', label: 'Me encanta' },
  { key: 'funny', emoji: '😂', label: 'Me divierte' },
  { key: 'wow', emoji: '😮', label: 'Me sorprende' },
]

const REPLY_EMOJIS = ['😂', '❤️', '🙌', '🔥', '👏', '😍', '😮', '🥰']

function getCommentEmoji(name) {
  return String(name ?? '').trim().charAt(0).toUpperCase() || '💬'
}

function commentContact(comment) {
  return {
    name: comment.author,
    photo: comment.photo,
    emoji: getCommentEmoji(comment.author),
    accent: '#0b6fd1',
  }
}

function getFirstName(name) {
  return String(name ?? '').trim().split(/\s+/)[0] || 'esta persona'
}

export default function StatusQuickView({
  status,
  statuses,
  onClose,
  onOpenChat,
}) {
  const {
    addStatusComment,
    currentUser,
    deleteStatus,
    getStatusComments,
    getStatusReactions,
    getStatusViewers,
    markStatusViewed,
    reactToStatus,
    sendNudgeToStore,
    showToast,
  } = useApp()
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
  const [reactions, setReactions] = useState(EMPTY_REACTIONS)
  const [comments, setComments] = useState([])
  const [commentDraft, setCommentDraft] = useState('')
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [postingComment, setPostingComment] = useState(false)
  const [viewersOpen, setViewersOpen] = useState(false)
  const [viewers, setViewers] = useState([])
  const [viewersLoading, setViewersLoading] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [reactionBusy, setReactionBusy] = useState(false)
  const [sendingNudge, setSendingNudge] = useState(false)
  const [replyFocused, setReplyFocused] = useState(false)
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [videoMuted, setVideoMuted] = useState(false)
  const [holding, setHolding] = useState(false)
  const closeButtonRef = useRef(null)
  const surfaceRef = useRef(null)
  const videoRef = useRef(null)
  const replyInputRef = useRef(null)
  const emojiButtonRef = useRef(null)
  const emojiPopRef = useRef(null)
  const touchRef = useRef(null)
  const suppressClickRef = useRef(0)
  const commentsListRef = useRef(null)
  const holdTimerRef = useRef(0)
  const holdPointerIdRef = useRef(null)
  const holdTriggeredRef = useRef(false)
  const playbackTimerRef = useRef({
    statusId: null,
    remaining: 0,
    startedAt: 0,
  })

  const activeIndex = Math.min(index, viewerList.length - 1)
  const activeStatus = viewerList[activeIndex] ?? status
  const isOwn = activeStatus.userId === currentUser.id
  const isVideo = Boolean(activeStatus.video)
  const isImage = Boolean(activeStatus.image)
  const isTextOnly = !isVideo && !isImage
  const hasCaption = !isTextOnly && Boolean(activeStatus.text)
  const views = Math.max(0, Number(activeStatus.views) || 0)
  const isTypingReply = replyFocused || Boolean(commentDraft.trim())
  const canReply = !isOwn && Boolean(activeStatus.storeId)
  const interactionPaused =
    menuOpen ||
    commentsOpen ||
    viewersOpen ||
    deleteOpen ||
    shareOpen ||
    emojiPickerOpen ||
    replyFocused ||
    Boolean(commentDraft.trim())
  // Mantener presionado el estado pausa el tiempo y el vídeo hasta soltarlo.
  const playbackPaused = interactionPaused || holding
  // Primero se intenta el archivo cacheado localmente; si aún no está, se usa
  // la URL remota. Los ObjectURL se revocan solos al cambiar de estado.
  const videoSrc = useStatusMediaUrl(activeStatus, 'video')
  const imageSrc = useStatusMediaUrl(activeStatus, 'image')

  const duration = useMemo(() => {
    if (isVideo) {
      const durationMs = Number(activeStatus.videoDurationMs)

      return Number.isFinite(durationMs) && durationMs > 0
        ? Math.min(Math.max(durationMs + 600, 3000), VIDEO_MAX_MS)
        : VIDEO_FALLBACK_MS
    }

    return isImage ? IMAGE_STATUS_MS : TEXT_STATUS_MS
  }, [activeStatus.videoDurationMs, isImage, isVideo])

  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [])

  // Cuenta la vista del estado que se está mostrando (solo para otras cuentas).
  useEffect(() => {
    if (activeStatus?.id) markStatusViewed(activeStatus.id)
  }, [activeStatus?.id, markStatusViewed])

  // Carga las interacciones del estado que se está mostrando.
  useEffect(() => {
    let active = true

    if (!activeStatus?.id) return undefined

    getStatusReactions(activeStatus.id).then((next) => {
      if (active) setReactions(next ?? EMPTY_REACTIONS)
    })
    getStatusComments(activeStatus.id).then((next) => {
      if (active) setComments(Array.isArray(next) ? next : [])
    })

    return () => {
      active = false
    }
  }, [activeStatus?.id, getStatusComments, getStatusReactions])

  useEffect(() => {
    if (!commentsOpen) return
    const list = commentsListRef.current
    if (!list) return

    const frame = window.requestAnimationFrame(() => {
      list.scrollTop = list.scrollHeight
    })

    return () => window.cancelAnimationFrame(frame)
  }, [comments.length, commentsOpen])

  // Cierra el selector de emojis al tocar fuera de él.
  useEffect(() => {
    if (!emojiPickerOpen) return undefined

    function handlePointerDown(event) {
      if (
        emojiPopRef.current?.contains(event.target) ||
        emojiButtonRef.current?.contains(event.target)
      ) {
        return
      }

      setEmojiPickerOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [emojiPickerOpen])

  const resetInteractions = useCallback(() => {
    window.clearTimeout(holdTimerRef.current)
    holdTimerRef.current = 0
    holdPointerIdRef.current = null
    holdTriggeredRef.current = false
    setHolding(false)
    setMenuOpen(false)
    setCommentsOpen(false)
    setViewersOpen(false)
    setDeleteOpen(false)
    setShareOpen(false)
    setEmojiPickerOpen(false)
    setReplyFocused(false)
    replyInputRef.current?.blur()
    setCommentDraft('')
    setReactions(EMPTY_REACTIONS)
    setComments([])
  }, [])

  const goNext = useCallback(() => {
    resetInteractions()

    if (activeIndex < viewerList.length - 1) {
      setIndex(activeIndex + 1)
      return
    }

    onClose()
  }, [activeIndex, onClose, resetInteractions, viewerList.length])

  const goPrev = useCallback(() => {
    if (activeIndex <= 0) return

    resetInteractions()
    setIndex(activeIndex - 1)
  }, [activeIndex, resetInteractions])

  // El temporizador guarda el tiempo restante al pausar para que la barra de
  // progreso y el avance automático sigan sincronizados al reanudar.
  useEffect(() => {
    const timer = playbackTimerRef.current
    const now = Date.now()

    if (timer.statusId !== activeStatus.id) {
      timer.statusId = activeStatus.id
      timer.remaining = duration
      timer.startedAt = 0
    } else {
      timer.remaining = Math.min(timer.remaining, duration)
    }

    if (playbackPaused) {
      if (timer.startedAt) {
        timer.remaining = Math.max(0, timer.remaining - (now - timer.startedAt))
        timer.startedAt = 0
      }
      return undefined
    }

    timer.startedAt = now
    const timeout = window.setTimeout(() => {
      timer.remaining = 0
      timer.startedAt = 0
      goNext()
    }, Math.max(0, timer.remaining))

    return () => {
      window.clearTimeout(timeout)

      if (timer.startedAt) {
        timer.remaining = Math.max(
          0,
          timer.remaining - (Date.now() - timer.startedAt),
        )
        timer.startedAt = 0
      }
    }
  }, [activeStatus.id, duration, goNext, playbackPaused])

  // Al desmontar el visor se cancela cualquier pulsación larga pendiente.
  useEffect(
    () => () => {
      window.clearTimeout(holdTimerRef.current)
    },
    [],
  )

  // El vídeo arranca solo en cuanto el estado queda visible. Primero intenta
  // sonar; si el WebView bloquea el autoplay con audio, se reproduce silenciado
  // y se ofrece el botón de sonido. Así nunca se queda una imagen "tiesa".
  useEffect(() => {
    const video = videoRef.current
    if (!video || !videoSrc) return undefined

    if (playbackPaused) {
      video.pause()
      return undefined
    }

    let cancelled = false
    video.muted = false
    video.volume = 1

    const attempt = video.play?.()

    attempt?.then(
      () => {
        if (!cancelled) setVideoMuted(false)
      },
      () => {
        if (cancelled) return
        video.muted = true
        setVideoMuted(true)
        video.play?.().catch(() => {})
      },
    )

    return () => {
      cancelled = true
    }
  }, [activeStatus.id, playbackPaused, videoSrc])

  function handleVideoCanPlay(event) {
    if (playbackPaused) return

    // Si el archivo ya está completo en la caché, el navegador puede pausarlo
    // al cambiar la fuente. Reanudamos en cuanto hay fotogramas disponibles.
    event.currentTarget.play?.().catch(() => {})
  }

  function handleToggleSound() {
    const video = videoRef.current
    if (!video) return

    const nextMuted = !video.muted
    video.muted = nextMuted
    video.volume = 1
    setVideoMuted(nextMuted)

    if (!nextMuted) video.play?.().catch(() => {})
  }

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (emojiPickerOpen) {
          setEmojiPickerOpen(false)
          return
        }

        if (replyFocused) {
          replyInputRef.current?.blur()
          setReplyFocused(false)
          return
        }

        if (menuOpen) {
          setMenuOpen(false)
          return
        }

        if (deleteOpen) {
          setDeleteOpen(false)
          return
        }

        if (viewersOpen) {
          setViewersOpen(false)
          return
        }

        if (shareOpen) {
          setShareOpen(false)
          return
        }

        if (commentsOpen) {
          setCommentsOpen(false)
          return
        }

        onClose()
        return
      }

      if (interactionPaused) return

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
  }, [
    commentsOpen,
    deleteOpen,
    emojiPickerOpen,
    goNext,
    goPrev,
    interactionPaused,
    menuOpen,
    onClose,
    replyFocused,
    shareOpen,
    viewersOpen,
  ])

  function handleSurfaceClick(event) {
    if (interactionPaused || holding) return
    if (Date.now() - suppressClickRef.current < 400) return
    if (
      event.target.closest?.(
        'button, a, input, textarea, .status-viewer__sheet, .status-viewer__menu',
      )
    ) {
      return
    }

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
    if (isOwn || !activeStatus.storeId) return

    setMenuOpen(false)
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

  async function handleOpenViewers() {
    setMenuOpen(false)
    setViewersOpen(true)
    setCommentsOpen(false)
    setViewersLoading(true)

    const list = await getStatusViewers(activeStatus.id)
    setViewers(Array.isArray(list) ? list : [])
    setViewersLoading(false)
  }

  function handleOpenComments() {
    setMenuOpen(false)
    setCommentsOpen(true)
    setViewersOpen(false)

    getStatusComments(activeStatus.id).then((next) => {
      setComments(Array.isArray(next) ? next : [])
    })
  }

  async function handleReaction(reaction) {
    if (isOwn || reactionBusy) return

    setReactionBusy(true)
    const next = await reactToStatus(activeStatus.id, reaction)
    if (next) {
      setReactions(next)
      const option = STATUS_REACTIONS.find((item) => item.key === reaction)
      showToast(
        next.mine === reaction
          ? `${option?.label ?? 'Reacción'} enviada.`
          : 'Reacción quitada.',
      )
    }
    setReactionBusy(false)
  }

  async function handleNudge() {
    if (isOwn || sendingNudge) return

    setSendingNudge(true)
    try {
      await sendNudgeToStore({ id: activeStatus.storeId })
    } finally {
      setSendingNudge(false)
    }
  }

  function handlePickEmoji(emoji) {
    setCommentDraft((previous) => `${previous}${emoji}`.slice(0, 280))
    setEmojiPickerOpen(false)
    setReplyFocused(true)
    window.requestAnimationFrame(() => replyInputRef.current?.focus())
  }

  async function handleCommentSubmit(event) {
    event.preventDefault()

    const body = commentDraft.trim()
    if (!body || postingComment) return

    setPostingComment(true)
    const comment = await addStatusComment(activeStatus.id, body)
    if (comment) {
      setComments((previous) => [...previous, comment])
      setCommentDraft('')
      setEmojiPickerOpen(false)
      setReplyFocused(false)
      replyInputRef.current?.blur()
      showToast('Respuesta enviada.')
    }
    setPostingComment(false)
  }

  async function handleDeleteStatus() {
    if (deleting) return

    setDeleting(true)
    const removed = await deleteStatus(activeStatus.id)
    setDeleting(false)

    if (removed) {
      setDeleteOpen(false)
      onClose()
    }
  }

  function handleTouchStart(event) {
    if (interactionPaused) return
    if (
      event.target.closest?.(
        'button, a, input, textarea, .status-viewer__sheet, .status-viewer__menu, .status-viewer__reply',
      )
    ) {
      touchRef.current = null
      return
    }

    const touch = event.touches[0]
    if (!touch) return

    touchRef.current = {
      x: touch.clientX,
      y: touch.clientY,
    }
  }

  function handleTouchEnd(event) {
    if (interactionPaused) return

    const start = touchRef.current
    touchRef.current = null

    if (!start) return

    const touch = event.changedTouches[0]
    if (!touch) return

    const deltaX = touch.clientX - start.x
    const deltaY = touch.clientY - start.y

    if (deltaY > 90 && Math.abs(deltaY) > Math.abs(deltaX) * 1.4) {
      suppressClickRef.current = Date.now()
      onClose()
      return
    }

    // Deslizar hacia arriba abre el chat con la persona autora del estado.
    if (
      deltaY < -70 &&
      Math.abs(deltaY) > Math.abs(deltaX) * 1.4 &&
      canReply
    ) {
      suppressClickRef.current = Date.now()
      openChatWithAuthor()
      return
    }

    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) < Math.abs(deltaY)) return

    // Un deslizamiento horizontal cambia de estado sin que el clic posterior
    // avance otra vez por accidente.
    suppressClickRef.current = Date.now()
    if (deltaX < 0) goNext()
    else goPrev()
  }

  function handleTouchCancel() {
    touchRef.current = null
  }

  function clearHold({ suppressClick = false } = {}) {
    window.clearTimeout(holdTimerRef.current)
    holdTimerRef.current = 0
    holdPointerIdRef.current = null

    if (holdTriggeredRef.current) {
      holdTriggeredRef.current = false
      if (suppressClick) suppressClickRef.current = Date.now()
    }

    setHolding(false)
  }

  function handleStagePointerDown(event) {
    if (interactionPaused) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.pointerType !== 'mouse' && !event.isPrimary) return
    if (
      event.target.closest?.(
        'button, a, input, textarea, select, [role="menu"]',
      )
    ) {
      return
    }
    if (holdPointerIdRef.current !== null || holdTimerRef.current) return

    holdPointerIdRef.current = event.pointerId
    holdTriggeredRef.current = false

    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      // La captura es opcional; los eventos siguen llegando al escenario.
    }

    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = 0
      holdTriggeredRef.current = true
      setHolding(true)
    }, HOLD_TO_PAUSE_MS)
  }

  function handleStagePointerEnd(event) {
    if (holdPointerIdRef.current === null) return
    if (event.pointerId !== holdPointerIdRef.current) return

    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId)
      } catch {
        // La captura ya se había liberado.
      }
    }

    clearHold({ suppressClick: event.type === 'pointerup' })
  }

  function handleStageLostPointerCapture(event) {
    if (holdPointerIdRef.current === null) return
    if (event.pointerId !== holdPointerIdRef.current) return

    clearHold({ suppressClick: true })
  }

  return (
    <div
      className={`status-viewer ${isTextOnly ? 'is-text' : 'is-media'} ${
        isVideo ? 'is-video' : ''
      } ${playbackPaused ? 'is-paused' : ''}`.trim()}
      role="dialog"
      aria-modal="true"
      aria-label={`Estado de ${activeStatus.author}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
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
            src={imageSrc ?? undefined}
            alt=""
            aria-hidden="true"
          />
        )}
      </div>

      <div
        className="status-viewer__stage"
        ref={surfaceRef}
        onClick={handleSurfaceClick}
        onPointerDown={handleStagePointerDown}
        onPointerUp={handleStagePointerEnd}
        onPointerCancel={handleStagePointerEnd}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') handleStagePointerEnd(event)
        }}
        onLostPointerCapture={handleStageLostPointerCapture}
        onContextMenu={(event) => event.preventDefault()}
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
        ) : isVideo ? (
          <video
            key={activeStatus.id}
            ref={videoRef}
            className="status-viewer__media"
            src={videoSrc ?? undefined}
            autoPlay
            playsInline
            preload="auto"
            onCanPlay={handleVideoCanPlay}
            onEnded={() => {
              if (!playbackPaused) goNext()
            }}
          />
        ) : (
          <img
            className="status-viewer__media"
            src={imageSrc ?? undefined}
            alt={
              activeStatus.imageAlt ?? `Estado de ${activeStatus.author}`
            }
            draggable="false"
          />
        )}
      </div>

      <span
        className="status-viewer__shade status-viewer__shade--top"
        aria-hidden="true"
      />
      <span
        className="status-viewer__shade status-viewer__shade--bottom"
        aria-hidden="true"
      />

      {holding && (
        <span className="status-viewer__hold" role="status" aria-live="polite">
          <Pause size={15} fill="currentColor" aria-hidden="true" />
          <span>En pausa</span>
        </span>
      )}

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
            <span className="status-viewer__meta-line">
              <span>{formatStatusRelativeTime(activeStatus.createdAt)}</span>
              <span className="status-viewer__dot" aria-hidden="true">
                ·
              </span>
              {activeStatus.location ? (
                <span className="status-viewer__place">
                  <MapPin size={12} aria-hidden="true" />
                  {activeStatus.location}
                </span>
              ) : (
                <span className="status-viewer__expiry">
                  <Hourglass size={11} aria-hidden="true" />
                  {formatStatusExpiry(activeStatus)}
                </span>
              )}
            </span>
          </div>

          {isOwn && <span className="status-viewer__own">Tú</span>}

          <button
            ref={closeButtonRef}
            type="button"
            className="status-viewer__icon-btn status-viewer__close"
            onClick={onClose}
            aria-label="Cerrar el estado"
          >
            <X size={23} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={`status-viewer__icon-btn status-viewer__more ${
              menuOpen ? 'is-open' : ''
            }`.trim()}
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={
              menuOpen
                ? 'Cerrar las opciones del estado'
                : 'Abrir las opciones del estado'
            }
          >
            <MoreVertical size={22} aria-hidden="true" />
          </button>
        </div>

        {activeStatus.music && (
          <div className="status-viewer__music" title={activeStatus.music}>
            <Music2 size={13} aria-hidden="true" />
            <span>{activeStatus.music}</span>
          </div>
        )}
      </header>

      {isVideo && (
        <button
          type="button"
          className={`status-viewer__sound ${videoMuted ? 'is-muted' : ''}`.trim()}
          onClick={handleToggleSound}
          aria-label={
            videoMuted
              ? 'Activar el sonido del vídeo'
              : 'Silenciar el vídeo'
          }
          aria-pressed={!videoMuted}
        >
          {videoMuted ? (
            <VolumeX size={18} aria-hidden="true" />
          ) : (
            <Volume2 size={18} aria-hidden="true" />
          )}
        </button>
      )}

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
        <div className="status-viewer__bottom-inner">
          {emojiPickerOpen && canReply && (
            <div
              className="status-viewer__emoji-pop"
              ref={emojiPopRef}
              role="group"
              aria-label="Elige un emoji para tu respuesta"
            >
              {REPLY_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handlePickEmoji(emoji)}
                  aria-label={`Insertar ${emoji}`}
                >
                  <span aria-hidden="true">{emoji}</span>
                </button>
              ))}
            </div>
          )}

          {hasCaption && (
            <p className="status-viewer__caption">{activeStatus.text}</p>
          )}

          <span className="status-viewer__brand">
            <Music2 size={12} aria-hidden="true" />
            Fiun
          </span>

          {isOwn ? (
            <div className="status-viewer__own-bar">
              <button
                type="button"
                className="status-viewer__own-btn status-viewer__views-btn"
                onClick={handleOpenViewers}
                aria-label={`Ver quién vio tu estado, ${views} ${
                  views === 1 ? 'vista' : 'vistas'
                }`}
              >
                <Eye size={17} aria-hidden="true" />
                <span>
                  {views} {views === 1 ? 'vista' : 'vistas'}
                </span>
              </button>
              <button
                type="button"
                className="status-viewer__own-btn status-viewer__share-btn"
                onClick={() => {
                  setMenuOpen(false)
                  setShareOpen(true)
                }}
                aria-label="Compartir tu estado"
              >
                <Share2 size={16} aria-hidden="true" />
                <span>Compartir</span>
              </button>
            </div>
          ) : (
            <div
              className={`status-viewer__reply ${
                isTypingReply ? 'is-typing' : ''
              }`.trim()}
            >
              <button
                ref={emojiButtonRef}
                type="button"
                className={`status-viewer__reply-emoji ${
                  emojiPickerOpen ? 'is-open' : ''
                }`.trim()}
                onClick={() => setEmojiPickerOpen((open) => !open)}
                aria-label="Abrir selector de emojis"
                aria-expanded={emojiPickerOpen}
              >
                <Smile size={21} aria-hidden="true" />
              </button>

              <form
                className="status-viewer__reply-form"
                onSubmit={handleCommentSubmit}
              >
                <label className="sr-only" htmlFor="status-reply-input">
                  Responder al estado de {activeStatus.author}
                </label>
                <input
                  ref={replyInputRef}
                  id="status-reply-input"
                  type="text"
                  value={commentDraft}
                  onChange={(event) => setCommentDraft(event.target.value)}
                  onFocus={() => setReplyFocused(true)}
                  onBlur={() => setReplyFocused(false)}
                  placeholder={`Responder a ${getFirstName(activeStatus.author)}…`}
                  maxLength={280}
                  autoComplete="off"
                  enterKeyHint="send"
                />

                {isTypingReply ? (
                  <button
                    type="submit"
                    className="status-viewer__reply-send"
                    disabled={!commentDraft.trim() || postingComment}
                    aria-label="Enviar respuesta"
                  >
                    {postingComment ? (
                      <Loader2
                        size={17}
                        className="status-viewer__spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Send size={17} aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  <div
                    className="status-viewer__quick"
                    role="group"
                    aria-label="Reacciones rápidas"
                  >
                    {STATUS_REACTIONS.map((option) => {
                      const active = reactions.mine === option.key

                      return (
                        <button
                          key={option.key}
                          type="button"
                          className={`status-viewer__quick-btn ${
                            active ? 'is-active' : ''
                          }`.trim()}
                          onClick={() => handleReaction(option.key)}
                          disabled={reactionBusy}
                          aria-label={`${option.label}, ${
                            reactions[option.key] ?? 0
                          } ${
                            reactions[option.key] === 1
                              ? 'reacción'
                              : 'reacciones'
                          }`}
                          aria-pressed={active}
                          title={option.label}
                        >
                          <span aria-hidden="true">{option.emoji}</span>
                        </button>
                      )
                    })}

                    <button
                      type="button"
                      className="status-viewer__nudge-btn"
                      onClick={handleNudge}
                      disabled={!activeStatus.storeId || sendingNudge}
                      aria-label={`Enviar un zumbido a ${activeStatus.author}`}
                      title="Enviar un zumbido"
                    >
                      {sendingNudge ? (
                        <Loader2
                          size={15}
                          className="status-viewer__spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Bell size={15} aria-hidden="true" />
                      )}
                      <span>Zumbido</span>
                    </button>
                  </div>
                )}
              </form>
            </div>
          )}

          {canReply ? (
            <button
              type="button"
              className="status-viewer__hint"
              onClick={openChatWithAuthor}
              aria-label={`Abrir chat con ${activeStatus.author}`}
            >
              <ChevronUp size={15} aria-hidden="true" />
              <span>Desliza para chatear</span>
            </button>
          ) : (
            <span className="status-viewer__hint status-viewer__hint--static">
              <ChevronUp size={15} aria-hidden="true" />
              <span>Desliza para cerrar</span>
            </span>
          )}
        </div>
      </footer>

      {menuOpen && (
        <div
          className="status-viewer__menu-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMenuOpen(false)
          }}
        >
          <div
            className="status-viewer__menu"
            role="menu"
            aria-label={`Opciones del estado de ${activeStatus.author}`}
          >
            <div className="status-viewer__menu-head">
              <strong>Opciones</strong>
              <span>
                <Clock3 size={12} aria-hidden="true" />
                {isOwn ? 'Tu estado' : `Estado de ${activeStatus.author}`}
                <span className="status-viewer__dot" aria-hidden="true">
                  ·
                </span>
                {formatStatusExpiry(activeStatus)}
              </span>
            </div>

            {STATUS_REACTIONS.map((option) => {
              const count = reactions[option.key] ?? 0
              const active = reactions.mine === option.key

              return (
                <button
                  key={option.key}
                  type="button"
                  role="menuitem"
                  className={`status-viewer__menu-item ${
                    active ? 'is-active' : ''
                  }`.trim()}
                  onClick={() => handleReaction(option.key)}
                  disabled={isOwn || reactionBusy}
                  aria-pressed={active}
                  aria-label={`${option.label}, ${count} ${
                    count === 1 ? 'reacción' : 'reacciones'
                  }`}
                >
                  <span className="status-viewer__menu-emoji" aria-hidden="true">
                    {option.emoji}
                  </span>
                  <span>{option.label}</span>
                  <em>{count}</em>
                </button>
              )
            })}

            <button
              type="button"
              role="menuitem"
              className={`status-viewer__menu-item ${
                commentsOpen ? 'is-active' : ''
              }`.trim()}
              onClick={handleOpenComments}
              aria-label={`Ver y escribir comentarios, ${comments.length} ${
                comments.length === 1 ? 'comentario' : 'comentarios'
              }`}
            >
              <MessageCircle size={17} aria-hidden="true" />
              <span>Comentarios</span>
              <em>{comments.length}</em>
            </button>

            <button
              type="button"
              role="menuitem"
              className={`status-viewer__menu-item ${
                shareOpen ? 'is-active' : ''
              }`.trim()}
              onClick={() => {
                setMenuOpen(false)
                setShareOpen(true)
                setCommentsOpen(false)
                setViewersOpen(false)
              }}
              aria-label="Compartir este estado en Facebook, TikTok, Instagram u otras apps"
            >
              <Share2 size={17} aria-hidden="true" />
              <span>Compartir</span>
            </button>

            {isOwn && (
              <button
                type="button"
                role="menuitem"
                className="status-viewer__menu-item"
                onClick={handleOpenViewers}
                aria-label={`Ver quién vio tu estado, ${views} ${
                  views === 1 ? 'vista' : 'vistas'
                }`}
              >
                <Users size={17} aria-hidden="true" />
                <span>Vistas</span>
                <em>{views}</em>
              </button>
            )}

            <div className="status-viewer__menu-group">
              {isOwn ? (
                <button
                  type="button"
                  role="menuitem"
                  className="status-viewer__menu-item status-viewer__menu-item--danger"
                  onClick={() => {
                    setMenuOpen(false)
                    setDeleteOpen(true)
                  }}
                >
                  <Trash2 size={17} aria-hidden="true" />
                  <span>Eliminar estado</span>
                </button>
              ) : activeStatus.storeId ? (
                <button
                  type="button"
                  role="menuitem"
                  className="status-viewer__menu-item status-viewer__menu-item--primary"
                  onClick={openChatWithAuthor}
                >
                  <MessageCircle size={17} aria-hidden="true" />
                  <span>Abrir chat</span>
                  <em>Responde</em>
                </button>
              ) : (
                <span className="status-viewer__menu-note">
                  <Clock3 size={13} aria-hidden="true" />
                  Estado de {activeStatus.author}
                </span>
              )}
            </div>

            <span className="status-viewer__menu-hint">
              Toca para avanzar · Desliza para cambiar · Abajo para cerrar
            </span>
          </div>
        </div>
      )}

      {commentsOpen && (
        <div
          className="status-viewer__sheet-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCommentsOpen(false)
          }}
        >
          <section
            className="status-viewer__sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`Comentarios del estado de ${activeStatus.author}`}
          >
            <header className="status-viewer__sheet-head">
              <div>
                <h3>Comentarios</h3>
                <p>
                  {comments.length === 0
                    ? `Sé la primera persona en comentar a ${activeStatus.author}`
                    : `${comments.length} ${
                        comments.length === 1 ? 'comentario' : 'comentarios'
                      } en este estado`}
                </p>
              </div>
              <button
                type="button"
                className="status-viewer__sheet-close"
                onClick={() => setCommentsOpen(false)}
                aria-label="Cerrar comentarios"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </header>

            <div className="status-viewer__sheet-body" ref={commentsListRef}>
              {comments.length === 0 ? (
                <div className="status-viewer__sheet-empty">
                  <MessageCircle size={26} aria-hidden="true" />
                  <strong>Aún no hay comentarios</strong>
                  <span>Escribe el primero aquí abajo.</span>
                </div>
              ) : (
                <div className="status-viewer__comment-list">
                  {comments.map((comment) => (
                    <article className="status-comment" key={comment.id}>
                      <ContactAvatar
                        contact={commentContact(comment)}
                        size="sm"
                      />
                      <div className="status-comment__body">
                        <header>
                          <strong>{comment.author}</strong>
                          <time dateTime={comment.createdAt}>
                            {formatChatListTime(comment.createdAt)}
                          </time>
                        </header>
                        <p>{comment.body}</p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            <form
              className="status-viewer__comment-form"
              onSubmit={handleCommentSubmit}
            >
              <label className="sr-only" htmlFor="status-comment-input">
                Comentar el estado de {activeStatus.author}
              </label>
              <input
                id="status-comment-input"
                type="text"
                value={commentDraft}
                onChange={(event) => setCommentDraft(event.target.value)}
                placeholder={`Comenta el estado de ${activeStatus.author}…`}
                maxLength={280}
                autoComplete="off"
                enterKeyHint="send"
              />
              <button
                type="submit"
                className="status-viewer__comment-send"
                disabled={!commentDraft.trim() || postingComment}
                aria-label="Enviar comentario"
              >
                {postingComment ? (
                  <Loader2
                    size={18}
                    className="status-viewer__spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Send size={18} aria-hidden="true" />
                )}
              </button>
            </form>
          </section>
        </div>
      )}

      {viewersOpen && (
        <div
          className="status-viewer__sheet-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setViewersOpen(false)
          }}
        >
          <section
            className="status-viewer__sheet status-viewer__sheet--viewers"
            role="dialog"
            aria-modal="true"
            aria-label="Personas que vieron tu estado"
          >
            <header className="status-viewer__sheet-head">
              <div>
                <h3>Vistas del estado</h3>
                <p>
                  {views} {views === 1 ? 'persona la vio' : 'personas la vieron'}
                </p>
              </div>
              <button
                type="button"
                className="status-viewer__sheet-close"
                onClick={() => setViewersOpen(false)}
                aria-label="Cerrar la lista de vistas"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </header>

            <div className="status-viewer__sheet-body">
              {viewersLoading ? (
                <div className="status-viewer__sheet-empty">
                  <Loader2
                    size={24}
                    className="status-viewer__spin"
                    aria-hidden="true"
                  />
                  <span>Cargando vistas…</span>
                </div>
              ) : viewers.length === 0 ? (
                <div className="status-viewer__sheet-empty">
                  <Eye size={26} aria-hidden="true" />
                  <strong>Todavía nadie la ha visto</strong>
                  <span>Las vistas aparecerán aquí con nombre y foto.</span>
                </div>
              ) : (
                <ul className="status-viewer__viewer-list">
                  {viewers.map((viewer) => (
                    <li className="status-viewer__viewer" key={viewer.id}>
                      <ContactAvatar
                        contact={{
                          name: viewer.name,
                          photo: viewer.photo,
                          emoji: getCommentEmoji(viewer.name),
                        }}
                        size="sm"
                      />
                      <span>
                        <strong>{viewer.name}</strong>
                        {viewer.username && <small>@{viewer.username}</small>}
                      </span>
                      <time dateTime={viewer.viewedAt}>
                        {formatChatListTime(viewer.viewedAt)}
                      </time>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}

      {shareOpen && (
        <StatusShareSheet
          status={activeStatus}
          onClose={() => setShareOpen(false)}
        />
      )}

      {deleteOpen && (
        <div
          className="status-viewer__confirm-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDeleteOpen(false)
          }}
        >
          <section
            className="status-viewer__confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="status-delete-title"
          >
            <span className="status-viewer__confirm-icon" aria-hidden="true">
              <Trash2 size={22} />
            </span>
            <h3 id="status-delete-title">¿Eliminar este estado?</h3>
            <p>
              Desaparecerá para todos ahora mismo y no se puede recuperar.
            </p>
            <div className="status-viewer__confirm-actions">
              <button
                type="button"
                className="status-viewer__confirm-cancel"
                onClick={() => setDeleteOpen(false)}
                disabled={deleting}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="status-viewer__confirm-delete"
                onClick={handleDeleteStatus}
                disabled={deleting}
              >
                {deleting ? (
                  <Loader2
                    size={16}
                    className="status-viewer__spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Trash2 size={16} aria-hidden="true" />
                )}
                {deleting ? 'Eliminando…' : 'Sí, eliminar'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
