import { lazy, memo, Suspense, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  BellRing,
  Check,
  Clock3,
  Ellipsis,
  FileText,
  Forward,
  Image as ImageIcon,
  Images,
  MapPin,
  Play,
  Reply,
  Type,
  Video,
} from 'lucide-react'
import { normalizeStatusBackground } from '../config/statusPalettes'
import useChatMediaSrc from '../hooks/useChatMediaSrc'
import useVideoPoster, { useVideoMedia } from '../hooks/useVideoPoster'
import { ensureChatMediaCached } from '../services/chatMediaCache'
import { formatAudioTime } from '../utils/audio'
import {
  isVideoMessage,
  locationUrlFromText,
  normalizeChatMessage,
} from '../utils/chat'
import { formatTime } from '../utils/format'
import { isBrowserOnline } from '../utils/network'
import {
  getStatusMessageMeta,
  statusReactionSentence,
} from '../utils/status'
import AudioMessagePlayer from './AudioMessagePlayer'
import MessagePreview from './MessagePreview'
import MessageReactionPicker from './MessageReactionPicker'

const ImageLightbox = lazy(() => import('./ImageLightbox'))

const SWIPE_SLOP = 8
const SWIPE_TRIGGER = 64
const SWIPE_SOFT_LIMIT = 104
const SWIPE_HARD_LIMIT = 120
const LONG_PRESS_MS = 480
const LONG_PRESS_TOLERANCE = 12
const CLICK_SUPPRESS_MS = 700
const AUDIO_SEEK_GUARD_MS = 360

function resistSwipe(dx) {
  const distance = Math.abs(dx)

  if (distance <= SWIPE_SOFT_LIMIT) return dx

  return (
    Math.sign(dx) *
    Math.min(
      SWIPE_HARD_LIMIT,
      SWIPE_SOFT_LIMIT + (distance - SWIPE_SOFT_LIMIT) * 0.28,
    )
  )
}

const STATUS_META = {
  sent: { className: 'is-sent', label: 'Enviado' },
  delivered: { className: 'is-delivered', label: 'Recibido' },
  read: { className: 'is-read', label: 'Leído' },
  pending: { className: 'is-pending', label: 'Pendiente' },
  failed: { className: 'is-failed', label: 'No enviado' },
}

const URL_PATTERN = /(https?:\/\/[^\s]+)/g

function attachmentCaption(message) {
  const text = String(message?.text ?? '').trim()
  if (!text || text === 'Foto' || text === 'Vídeo' || text === 'Video') {
    return ''
  }
  return text
}

function StatusIcon({ status }) {
  if (status === 'pending') return <Clock3 size={12} aria-hidden="true" />
  if (status === 'failed') return <AlertCircle size={12} aria-hidden="true" />
  return <Check size={12} strokeWidth={2.6} aria-hidden="true" />
}

/** Miniatura real del estado de vídeo reaccionado; nunca usa el póster nativo. */
function StatusReactionVideoThumb({ statusId, src }) {
  const poster = useVideoPoster(statusId || src || '', src)

  if (poster) {
    return (
      <img
        className="status-reaction__thumb-image"
        src={poster}
        alt=""
        draggable={false}
      />
    )
  }

  return (
    <span className="status-reaction__thumb-fallback status-reaction__thumb-fallback--video">
      <Play size={17} fill="currentColor" />
    </span>
  )
}

/**
 * Tarjeta compacta de vídeo en el chat: usa un fotograma real como miniatura,
 * un botón de reproducción cristalino pequeño y la duración como metadato.
 */
function ChatVideoCard({ message, isOwn, onOpen }) {
  const src = message.attachmentUrl
  const resolvedSrc = useChatMediaSrc(src, { kind: 'video', mode: 'none' })
  const cacheKey = `chat:${message.id || src}`
  // Si el vídeo ya está en el teléfono se usa la copia local también para la
  // miniatura; si no, se usa la URL remota cuando hay red.
  const media = useVideoMedia(cacheKey, resolvedSrc, Boolean(resolvedSrc))
  const poster = media.poster
  const messageDuration = Number(message.videoDurationMs) / 1000
  const durationSeconds =
    Number.isFinite(messageDuration) && messageDuration > 0
      ? messageDuration
      : Number(media.duration) || 0
  const durationLabel =
    durationSeconds > 0 ? formatAudioTime(durationSeconds) : ''
  const label = isOwn ? 'Reproducir vídeo enviado' : 'Reproducir vídeo recibido'

  return (
    <button
      type="button"
      className="message-bubble__video-btn"
      onClick={() => onOpen?.(message)}
      aria-label={
        durationLabel ? `${label} (${durationLabel})` : label
      }
      title="Reproducir vídeo"
    >
      <span
        className={`message-bubble__video-frame ${
          poster ? 'has-poster' : 'is-loading'
        }`.trim()}
      >
        {poster ? (
          <img
            className="message-bubble__video-poster"
            src={poster}
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
          />
        ) : (
          <span className="message-bubble__video-skeleton" aria-hidden="true" />
        )}
        <span className="message-bubble__video-shade" aria-hidden="true" />
        <span className="message-bubble__video-play" aria-hidden="true">
          <Play size={15} fill="currentColor" />
        </span>
        <span className="message-bubble__video-tag" aria-hidden="true">
          <Video size={11} aria-hidden="true" />
          Vídeo
        </span>
        {durationLabel && (
          <span className="message-bubble__video-duration" aria-hidden="true">
            {durationLabel}
          </span>
        )}
      </span>
    </button>
  )
}

function AlbumImageTile({ item, index, total, onOpenMedia }) {
  const [failedSrc, setFailedSrc] = useState('')
  const rawSrc = String(item.attachmentUrl ?? '')
  const src = useChatMediaSrc(rawSrc, { kind: 'image', mode: 'auto' })
  const failed = Boolean(src) && failedSrc === src

  return (
    <button
      type="button"
      className="message-album__image-btn"
      onClick={() => onOpenMedia?.(item)}
      aria-label={`Abrir foto ${index + 1} de ${total} del álbum`}
      title="Abrir foto"
    >
      {failed || !src ? (
        <span className="message-album__image-fallback" aria-hidden="true">
          <ImageIcon size={18} />
          <span>Foto</span>
        </span>
      ) : (
        <img
          className="message-album__image"
          src={src}
          alt={`Foto ${index + 1} del álbum`}
          loading={index === 0 ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          onError={() => setFailedSrc(src)}
        />
      )}
    </button>
  )
}

/**
 * Bloque único para varias fotos o vídeos enviados a la vez. Conserva el pie
 * individual de cada archivo y muestra el total de elementos como indicador.
 */
function ChatAlbumContent({ items, isOwn, onOpenMedia }) {
  const total = items.length
  const videoCount = items.filter((item) => isVideoMessage(item)).length
  const imageCount = total - videoCount
  const summary = [
    imageCount > 0
      ? `${imageCount} ${imageCount === 1 ? 'foto' : 'fotos'}`
      : '',
    videoCount > 0
      ? `${videoCount} ${videoCount === 1 ? 'vídeo' : 'vídeos'}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div
      className="message-album"
      role="group"
      aria-label={`Álbum de ${total} archivos`}
    >
      <div className="message-album__head">
        <span className="message-album__badge">
          <Images size={13} aria-hidden="true" />
          <strong>{total}</strong>
          <span>{total === 1 ? 'archivo' : 'archivos'}</span>
        </span>
        {summary && (
          <span className="message-album__summary">{summary}</span>
        )}
      </div>

      <div className="message-album__grid">
        {items.map((item, index) => {
          const video = isVideoMessage(item)
          const caption = attachmentCaption(item)
          return (
            <figure
              key={item.id}
              className={`message-album__item ${
                video ? 'is-video' : 'is-image'
              }`.trim()}
            >
              {video ? (
                <ChatVideoCard
                  message={item}
                  isOwn={isOwn}
                  onOpen={(selected) => onOpenMedia?.(selected)}
                />
              ) : (
                <AlbumImageTile
                  item={item}
                  index={index}
                  total={total}
                  onOpenMedia={onOpenMedia}
                />
              )}
              <span className="message-album__order" aria-hidden="true">
                {index + 1}
              </span>
              {caption && (
                <figcaption className="message-album__caption">
                  {caption}
                </figcaption>
              )}
            </figure>
          )
        })}
      </div>
    </div>
  )
}

function renderText(text) {
  const value = String(text ?? '')

  return value.split(URL_PATTERN).map((part, index) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={`${part}-${index}`}
          href={part}
          target="_blank"
          rel="noreferrer noopener"
          draggable={false}
        >
          {part}
        </a>
      )
    }

    return part
  })
}

function MessageBubble({
  message: rawMessage,
  isOwn,
  senderName,
  currentUserId,
  disableEntryAnimation = false,
  replyTo = null,
  highlighted = false,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  onOpenActions,
  onOpenMedia,
  onOpenStatus,
  onJumpToMessage,
  onReply,
  onForward,
  onReact,
}) {
  const message = normalizeChatMessage(rawMessage)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [imageFailedSrc, setImageFailedSrc] = useState('')
  const [reactionAnchor, setReactionAnchor] = useState(null)
  const [isPressing, setIsPressing] = useState(false)
  const [isSeekingAudio, setIsSeekingAudio] = useState(false)
  const [swipe, setSwipe] = useState({
    offset: 0,
    side: null,
    ready: false,
    dragging: false,
  })
  const gestureRef = useRef(null)
  const swipeRef = useRef({ offset: 0 })
  const readyRef = useRef(false)
  const suppressClickUntilRef = useRef(0)
  const longPressTimerRef = useRef(0)
  const isSeekingAudioRef = useRef(false)
  const seekGuardUntilRef = useRef(0)
  const bubbleRef = useRef(null)
  const status = STATUS_META[message.status] ?? STATUS_META.sent
  const isNudge = message.kind === 'nudge'
  const mediaKind =
    message.kind === 'image'
      ? 'image'
      : message.kind === 'audio'
        ? 'audio'
        : isVideoMessage(message)
          ? 'video'
          : 'file'
  // Fotos y notas de voz salen de la caché local del teléfono y, si no están,
  // se descargan y guardan en segundo plano cuando hay red. Vídeos y archivos
  // solo se guardan al abrirlos para no llenar el almacenamiento.
  const mediaSrc = useChatMediaSrc(message.attachmentUrl, {
    kind: mediaKind,
    mode: mediaKind === 'image' || mediaKind === 'audio' ? 'auto' : 'none',
  })
  const imageFailed = Boolean(mediaSrc) && imageFailedSrc === mediaSrc
  const isAudio = message.kind === 'audio'
  const isSticker =
    message.kind === 'image' && message.statusMeta?.mediaType === 'sticker'
  const isImage =
    message.kind === 'image' &&
    Boolean(message.attachmentUrl || message.attachmentId)
  const mediaResolving =
    (isSticker || isImage) &&
    Boolean(message.attachmentUrl || message.attachmentId) &&
    !mediaSrc
  const isVideo = isVideoMessage(message)
  const isFile = message.kind === 'file' && !isVideo
  const albumItems = Array.isArray(message.albumItems)
    ? message.albumItems.filter(Boolean)
    : []
  const isAlbum = albumItems.length > 1
  const fileName = String(
    message.statusMeta?.fileName || message.text || 'Archivo',
  ).trim()
  const isStatusReaction = message.kind === 'status_reaction'
  const isStatusReply = message.kind === 'status_reply'
  const hasStatusContext = isStatusReaction || isStatusReply
  const statusReactionMeta = hasStatusContext
    ? getStatusMessageMeta(message)
    : null
  const statusReactionText = isStatusReaction
    ? statusReactionSentence(message, {
        isOwn,
        contactName: senderName,
      })
    : ''
  const statusReactionPreview = String(
    statusReactionMeta?.statusBody ?? '',
  ).trim()
  const statusReactionMediaType =
    statusReactionMeta?.statusMediaType === 'image' &&
    statusReactionMeta?.statusMediaUrl
      ? 'image'
      : statusReactionMeta?.statusMediaType === 'video'
        ? 'video'
        : 'text'
  const statusReactionBackground = normalizeStatusBackground(
    statusReactionMeta?.statusBgColor ||
      statusReactionMeta?.statusBackground ||
      '',
  )
  const statusReactionQuoteLabel = isOwn ? 'Publicación' : 'Tu publicación'
  const statusReactionStatusId = String(
    statusReactionMeta?.statusId ?? '',
  ).trim()
  const canOpenStatus = Boolean(onOpenStatus && statusReactionStatusId)
  const StatusQuoteTag = canOpenStatus ? 'button' : 'div'
  const statusReactionQuoteBody =
    statusReactionPreview ||
    (statusReactionMediaType === 'video'
      ? 'Video'
      : statusReactionMediaType === 'image'
        ? 'Foto'
        : 'Publicación')
  const reactionGroups = []
  let myReaction = null
  for (const reaction of Array.isArray(message.reactions)
    ? message.reactions
    : []) {
    if (reaction.userId === currentUserId) myReaction = reaction.emoji
    const group = reactionGroups.find((item) => item.emoji === reaction.emoji)
    if (group) group.users.push(reaction.userId)
    else reactionGroups.push({ emoji: reaction.emoji, users: [reaction.userId] })
  }
  const isWaiting = message.status === 'pending'
  const locationUrl =
    isNudge || isAudio || isImage || isVideo || isFile || hasStatusContext
      ? null
      : locationUrlFromText(message.text)
  const nudgeText = isOwn
    ? 'Has enviado un zumbido'
    : `${senderName?.trim() || 'Alguien'} te ha enviado un zumbido`
  const quoteName =
    replyTo?.senderId === currentUserId
      ? 'Tú'
      : senderName?.trim() || 'Contacto'
  const forwardQuoteName = (() => {
    const quote = message.forwardQuote
    if (!quote) return ''

    if (quote.senderId && quote.senderId === currentUserId) return 'Tú'

    if (quote.senderId && quote.senderId === message.senderId) {
      return isOwn ? 'Tú' : senderName?.trim() || 'Contacto'
    }

    return quote.senderName?.trim() || 'Contacto'
  })()
  const swipeProgress = Math.min(1, Math.abs(swipe.offset) / SWIPE_TRIGGER)

  function updateSwipe(next) {
    swipeRef.current = next
    setSwipe(next)
  }

  function clearLongPressTimer() {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = 0
    }
  }

  function clearNativeSelection() {
    try {
      window.getSelection?.()?.removeAllRanges?.()
    } catch {
      // Algunos WebView no exponen la selección.
    }
  }

  useEffect(() => () => clearLongPressTimer(), [])

  function isAudioSeekGuarded() {
    return (
      isSeekingAudioRef.current ||
      Date.now() < seekGuardUntilRef.current
    )
  }

  function handleAudioSeekingChange(seeking) {
    isSeekingAudioRef.current = seeking
    setIsSeekingAudio(seeking)
    clearLongPressTimer()

    if (gestureRef.current) {
      gestureRef.current.dragging = false
      gestureRef.current.cancelled = true
      gestureRef.current = null
    }
    readyRef.current = false
    setIsPressing(false)

    if (seeking) {
      updateSwipe({ offset: 0, side: null, ready: false, dragging: false })
      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS
      return
    }

    seekGuardUntilRef.current = Date.now() + AUDIO_SEEK_GUARD_MS
    suppressClickUntilRef.current = Date.now() + AUDIO_SEEK_GUARD_MS
    updateSwipe({ offset: 0, side: null, ready: false, dragging: false })
  }

  function openReactionPicker(pressY) {
    if (!onReact) return

    const bubble = bubbleRef.current
    if (!bubble) return

    const rect = bubble.getBoundingClientRect()
    const bandHeight = Math.min(rect.height, 46)
    let bandTop = rect.top

    // En mensajes altos (por ejemplo una foto) la barra se coloca cerca del
    // punto presionado para que no quede fuera de la pantalla.
    if (rect.height > 120 && Number.isFinite(pressY)) {
      bandTop = Math.min(
        Math.max(pressY - bandHeight / 2, rect.top),
        rect.bottom - bandHeight,
      )
    }

    // En Android WebView el long-press puede dejar una selección nativa
    // azul/turquesa sobre el texto o los emojis: la limpiamos antes y después
    // de montar la barra de reacciones.
    clearNativeSelection()
    window.requestAnimationFrame(clearNativeSelection)
    setReactionAnchor({
      top: bandTop,
      bottom: bandTop + bandHeight,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      height: bandHeight,
    })
  }

  function handleReactionPick(emoji) {
    clearNativeSelection()
    setReactionAnchor(null)
    setIsPressing(false)
    if (emoji) onReact?.(message, emoji)
  }

  function openLongPressTarget(pressY) {
    // En stickers recibidos, tocar o mantener presionado abre las opciones del
    // mensaje (donde está «Guardar sticker» y también las reacciones).
    if (isSticker && !isOwn && onOpenActions) {
      setReactionAnchor(null)
      onOpenActions(message)
      return
    }
    openReactionPicker(pressY)
  }

  function handlePointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.isPrimary === false) return

    if (isAudioSeekGuarded()) {
      clearLongPressTimer()
      gestureRef.current = null
      readyRef.current = false
      setIsPressing(false)
      return
    }

    if (selectionMode) {
      clearLongPressTimer()
      gestureRef.current = null
      readyRef.current = false
      setIsPressing(false)
      return
    }

    clearNativeSelection()
    setIsPressing(true)

    // Un pointerdown primario siempre inicia un gesto limpio. Así un clic que
    // terminó fuera de la burbuja nunca deja bloqueado el siguiente arrastre.
    gestureRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      cancelled: false,
      longPressed: false,
    }
    readyRef.current = false
    clearLongPressTimer()

    if (!onReact && !(isSticker && !isOwn && onOpenActions)) return

    const pointerId = event.pointerId
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = 0
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== pointerId) return
      if (gesture.dragging || gesture.cancelled || gesture.longPressed) return

      gesture.longPressed = true
      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS
      setIsPressing(false)
      updateSwipe({ offset: 0, side: null, ready: false, dragging: false })
      clearNativeSelection()

      if (gesture.pointerType !== 'mouse') {
        try {
          navigator.vibrate?.(12)
        } catch {
          // La vibración es opcional.
        }
      }

      openLongPressTarget(gesture.startY)
    }, LONG_PRESS_MS)
  }

  function handlePointerMove(event) {
    if (isAudioSeekGuarded()) {
      if (event.cancelable) event.preventDefault()
      return
    }

    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return

    if (gesture.longPressed) {
      if (event.cancelable) event.preventDefault()
      return
    }

    const dx = event.clientX - gesture.startX
    const dy = event.clientY - gesture.startY

    if (
      Math.abs(dx) > LONG_PRESS_TOLERANCE ||
      Math.abs(dy) > LONG_PRESS_TOLERANCE
    ) {
      clearLongPressTimer()
    }

    if (!gesture.dragging) {
      const absX = Math.abs(dx)
      const absY = Math.abs(dy)

      if (absX < SWIPE_SLOP && absY < SWIPE_SLOP) return
      if (gesture.cancelled) return

      // Si el primer movimiento es vertical, dejamos que la lista se desplace.
      if (absY >= absX) {
        gesture.cancelled = true
        setIsPressing(false)
        return
      }

      gesture.dragging = true

      try {
        event.currentTarget.setPointerCapture?.(event.pointerId)
      } catch {
        // Algunos WebView no permiten capturar; seguimos con los eventos locales.
      }

      window.getSelection?.()?.removeAllRanges?.()
    }

    if (event.cancelable) event.preventDefault()

    const offset = resistSwipe(dx)
    const side = offset > 0 ? 'reply' : offset < 0 ? 'forward' : null
    const ready =
      Math.abs(offset) >= SWIPE_TRIGGER && !(side === 'forward' && isNudge)

    if (ready && !readyRef.current && gesture.pointerType !== 'mouse') {
      try {
        navigator.vibrate?.(8)
      } catch {
        // La vibración es opcional.
      }
    }

    readyRef.current = ready
    updateSwipe({ offset, side, ready, dragging: true })
  }

  function finishSwipe(event, cancelled) {
    clearLongPressTimer()
    setIsPressing(false)

    if (isAudioSeekGuarded()) {
      const gesture = gestureRef.current
      if (
        gesture &&
        event?.pointerId !== undefined &&
        gesture.pointerId !== event.pointerId
      ) {
        return
      }
      gestureRef.current = null
      readyRef.current = false
      suppressClickUntilRef.current = Date.now() + AUDIO_SEEK_GUARD_MS
      updateSwipe({ offset: 0, side: null, ready: false, dragging: false })
      return
    }

    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return

    gestureRef.current = null
    if (!gesture.dragging) return

    try {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // La captura ya pudo liberarse sola.
    }

    const offset = swipeRef.current.offset
    const shouldReply = !cancelled && offset >= SWIPE_TRIGGER
    const shouldForward = !cancelled && offset <= -SWIPE_TRIGGER

    // El navegador sintetiza un clic al soltar: lo ignoramos tras arrastrar
    // para no abrir sin querer una foto, un enlace o el menú del mensaje.
    suppressClickUntilRef.current = Date.now() + 320
    readyRef.current = false
    updateSwipe({ offset: 0, side: null, ready: false, dragging: false })

    if (shouldReply) onReply?.(message)
    else if (shouldForward) onForward?.(message)
  }

  function handleLostPointerCapture(event) {
    // Al empezar el arrastre el navegador mueve la captura implícita de la
    // burbuja a la superficie del gesto. Ese `lostpointercapture` atraviesa
    // la superficie y no debe cancelar el arrastre que acaba de comenzar.
    if (event.target !== event.currentTarget) return

    clearLongPressTimer()
    setIsPressing(false)
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return

    gestureRef.current = null
    readyRef.current = false
    updateSwipe({ offset: 0, side: null, ready: false, dragging: false })
  }

  function handleContextMenu(event) {
    if (selectionMode) {
      event.preventDefault()
      return
    }

    if (isAudioSeekGuarded()) {
      event.preventDefault()
      return
    }

    const gesture = gestureRef.current
    if (gesture?.dragging) {
      event.preventDefault()
      return
    }

    // En Android mantener presionado abre el menú contextual del sistema;
    // lo sustituimos por la barra de reacciones.
    event.preventDefault()
    clearLongPressTimer()
    clearNativeSelection()
    setIsPressing(false)

    if (gesture?.longPressed) return
    if (gesture) gesture.cancelled = true

    suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS
    openLongPressTarget(event.clientY)
  }

  function handleClickCapture(event) {
    // Las opciones de la barra de reacciones viven en un portal, pero React
    // sigue propagando sus clics por este componente: no deben bloquearse
    // aunque se toquen justo después del mantenimiento presionado.
    if (event.target?.closest?.('.message-reaction-picker')) return

    if (isAudioSeekGuarded()) {
      event.preventDefault()
      event.stopPropagation()
      return
    }

    if (selectionMode) {
      event.preventDefault()
      event.stopPropagation()
      onToggleSelect?.(message.id)
      return
    }

    if (Date.now() < suppressClickUntilRef.current) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  return (
    <div
      id={`message-${message.id}`}
      className={`message-row ${isOwn ? 'is-own' : ''} ${
        disableEntryAnimation ? 'no-entry-animation' : ''
      } ${message.kind === 'image' ? 'media-instant' : ''} ${
        isWaiting ? 'is-waiting' : ''
      } ${
        highlighted ? 'is-highlighted' : ''
      } ${
        selectionMode ? 'is-selection-mode' : ''
      } ${selectionMode && selected ? 'is-selected' : ''} ${
        isPressing ? 'is-pressing' : ''
      } ${reactionAnchor ? 'is-react-selected' : ''} ${
        swipe.dragging ? 'is-swiping' : ''
      } ${swipe.side ? `is-swiping-${swipe.side}` : ''} ${
        swipe.ready ? 'is-swipe-ready' : ''
      } ${isSeekingAudio ? 'is-seeking-audio' : ''}`.trim()}
      style={{ '--swipe-progress': swipeProgress.toFixed(2) }}
      onClickCapture={handleClickCapture}
      aria-selected={selectionMode ? selected : undefined}
    >
      {selectionMode && (
        <span
          className={`message-select-mark ${
            selected ? 'is-selected' : ''
          }`.trim()}
          aria-hidden="true"
        >
          {selected && <Check size={15} strokeWidth={3} />}
        </span>
      )}
      <span
        className="message-swipe__rail message-swipe__rail--reply"
        aria-hidden="true"
      >
        <Reply size={19} strokeWidth={2.5} />
      </span>
      <span
        className="message-swipe__rail message-swipe__rail--forward"
        aria-hidden="true"
      >
        <Forward size={19} strokeWidth={2.5} />
      </span>

      <div
        className="message-swipe__content"
        style={{
          transform: swipe.offset
            ? `translate3d(${swipe.offset}px, 0, 0)`
            : undefined,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishSwipe(event, false)}
        onPointerCancel={(event) => finishSwipe(event, true)}
        onLostPointerCapture={handleLostPointerCapture}
        onContextMenu={handleContextMenu}
        onDragStart={(event) => event.preventDefault()}
      >
        <div
          ref={bubbleRef}
          className={`message-bubble ${
            isNudge ? 'message-bubble--nudge' : ''
          } ${isAudio ? 'message-bubble--audio' : ''} ${
            isAlbum ? 'message-bubble--album' : ''
          } ${
            isImage && !isAlbum && !isSticker ? 'message-bubble--image' : ''
          } ${isSticker ? 'message-bubble--sticker' : ''} ${
            isVideo && !isAlbum ? 'message-bubble--video' : ''
          } ${hasStatusContext ? 'message-bubble--status-reaction' : ''}`.trim()}
        >
          {message.forwarded && (
            <span className="message-forwarded">
              <Forward size={11} strokeWidth={2.4} aria-hidden="true" />
              Reenviado
            </span>
          )}

          {replyTo && (
            <button
              type="button"
              className="message-quote"
              onClick={() => onJumpToMessage?.(replyTo.id)}
              aria-label={`Ir al mensaje citado de ${quoteName}`}
              title="Ir al mensaje citado"
            >
              <span className="message-quote__name">{quoteName}</span>
              <MessagePreview message={replyTo} variant="quote" />
            </button>
          )}

          {message.forwardQuote && (
            <div
              className="message-quote message-quote--forward"
              title="Cita del mensaje original"
            >
              <span className="message-quote__name">
                {forwardQuoteName}
              </span>
              <MessagePreview
                message={{
                  kind: message.forwardQuote.kind ?? 'text',
                  text: message.forwardQuote.body ?? '',
                  attachmentUrl: message.forwardQuote.attachmentUrl ?? '',
                  audioDurationMs: message.forwardQuote.audioDurationMs ?? 0,
                  statusMeta: message.forwardQuote.statusMeta ?? null,
                }}
                variant="quote"
              />
            </div>
          )}

          {hasStatusContext ? (
            <div className="status-reaction">
              <StatusQuoteTag
                type={canOpenStatus ? 'button' : undefined}
                className={`status-reaction__quote ${
                  isStatusReply ? 'status-reaction__quote--reply' : ''
                } ${canOpenStatus ? 'is-openable' : ''}`.trim()}
                onClick={
                  canOpenStatus
                    ? () => onOpenStatus(statusReactionStatusId)
                    : undefined
                }
                aria-label={
                  canOpenStatus
                    ? `Ver publicación: ${statusReactionQuoteBody}`
                    : undefined
                }
                title={canOpenStatus ? 'Ver publicación' : undefined}
              >
                <span
                  className="status-reaction__thumb"
                  style={{ background: statusReactionBackground }}
                  aria-hidden="true"
                >
                  {statusReactionMediaType === 'image' ? (
                    <img
                      className="status-reaction__thumb-image"
                      src={statusReactionMeta.statusMediaUrl}
                      alt=""
                      loading="lazy"
                      draggable={false}
                    />
                  ) : statusReactionMediaType === 'video' ? (
                    <StatusReactionVideoThumb
                      statusId={statusReactionMeta?.statusId}
                      src={statusReactionMeta?.statusMediaUrl}
                    />
                  ) : (
                    <span className="status-reaction__thumb-fallback status-reaction__thumb-fallback--text">
                      <Type size={16} />
                    </span>
                  )}
                </span>

                <span className="status-reaction__quote-info">
                  <span className="status-reaction__quote-label">
                    {statusReactionQuoteLabel}
                  </span>
                  <span className="status-reaction__quote-body">
                    {statusReactionQuoteBody}
                  </span>
                </span>

                {isStatusReaction && (
                  <span className="status-reaction__badge" aria-hidden="true">
                    {statusReactionMeta.emoji}
                  </span>
                )}
              </StatusQuoteTag>

              {isStatusReply ? (
                <p className="status-reaction__reply">{message.text}</p>
              ) : (
                <p className="status-reaction__sentence">
                  {statusReactionText}
                </p>
              )}
            </div>
          ) : isNudge ? (
            <>
              <BellRing size={15} aria-hidden="true" />
              <span>{nudgeText}</span>
            </>
          ) : isAudio ? (
            <AudioMessagePlayer
              src={mediaSrc}
              durationMs={message.audioDurationMs}
              isOwn={isOwn}
              onSeekingChange={handleAudioSeekingChange}
            />
          ) : isAlbum ? (
            <ChatAlbumContent
              items={albumItems}
              isOwn={isOwn}
              onOpenMedia={onOpenMedia}
            />
          ) : isVideo ? (
            <>
              <ChatVideoCard
                message={message}
                isOwn={isOwn}
                onOpen={(item) =>
                  onOpenMedia ? onOpenMedia(item) : setLightboxOpen(true)
                }
              />
              {attachmentCaption(message) && (
                <p className="message-bubble__caption">
                  {attachmentCaption(message)}
                </p>
              )}
              {lightboxOpen && !onOpenMedia && (
                <Suspense fallback={null}>
                  <ImageLightbox
                    image={mediaSrc || message.attachmentUrl}
                    kind="video"
                    alt={isOwn ? 'Vídeo enviado' : 'Vídeo recibido'}
                    title={isOwn ? 'Tú' : senderName?.trim() || 'Contacto'}
                    onClose={() => setLightboxOpen(false)}
                  />
                </Suspense>
              )}
            </>
          ) : isSticker ? (
            <>
              {mediaResolving ? (
                <span
                  className="message-bubble__media-skeleton message-bubble__media-skeleton--sticker"
                  aria-hidden="true"
                />
              ) : imageFailed || !mediaSrc ? (
                <span
                  className="message-bubble__sticker-fallback"
                  role="img"
                  aria-label="Sticker"
                >
                  <ImageIcon size={22} aria-hidden="true" />
                </span>
              ) : !isOwn && onOpenActions ? (
                <button
                  type="button"
                  className="message-bubble__sticker-btn"
                  onClick={() => onOpenActions(message)}
                  aria-label="Abrir opciones del sticker recibido para guardarlo"
                  title="Toca para guardar o reaccionar"
                >
                  <img
                    className="message-bubble__sticker"
                    src={mediaSrc}
                    alt="Sticker recibido"
                    loading={disableEntryAnimation ? 'lazy' : 'eager'}
                    decoding="async"
                    draggable={false}
                    onError={() => setImageFailedSrc(mediaSrc || '')}
                  />
                </button>
              ) : (
                <img
                  className="message-bubble__sticker"
                  src={mediaSrc}
                  alt={isOwn ? 'Sticker enviado' : 'Sticker recibido'}
                  loading={disableEntryAnimation ? 'lazy' : 'eager'}
                  decoding="async"
                  draggable={false}
                  onError={() => setImageFailedSrc(mediaSrc || '')}
                />
              )}
            </>
          ) : isImage ? (
            <>
              <button
                type="button"
                className="message-bubble__image-btn"
                onClick={() => {
                  if (!mediaSrc) return
                  if (onOpenMedia) onOpenMedia(message)
                  else setLightboxOpen(true)
                }}
                aria-label="Abrir la foto a pantalla completa"
                title="Abrir foto"
              >
                {mediaResolving ? (
                  <span
                    className="message-bubble__media-skeleton"
                    aria-hidden="true"
                  />
                ) : imageFailed || !mediaSrc ? (
                  <span className="message-bubble__image-fallback">
                    <ImageIcon size={18} aria-hidden="true" />
                    <span>Foto</span>
                  </span>
                ) : (
                  <img
                    className="message-bubble__image"
                    src={mediaSrc}
                    alt={isOwn ? 'Foto enviada' : 'Foto recibida'}
                    loading={disableEntryAnimation ? 'lazy' : 'eager'}
                    fetchPriority={
                      disableEntryAnimation ? 'auto' : 'high'
                    }
                    decoding="async"
                    draggable={false}
                    onError={() => setImageFailedSrc(mediaSrc || '')}
                  />
                )}
              </button>
              {attachmentCaption(message) && (
                <p className="message-bubble__caption">
                  {attachmentCaption(message)}
                </p>
              )}
              {lightboxOpen && (
                <Suspense fallback={null}>
                  <ImageLightbox
                    image={mediaSrc || message.attachmentUrl}
                    alt={isOwn ? 'Foto enviada' : 'Foto recibida'}
                    onClose={() => setLightboxOpen(false)}
                  />
                </Suspense>
              )}
            </>
          ) : isFile ? (
            <>
              {mediaSrc ? (
                <a
                  className="message-location message-file"
                  href={mediaSrc}
                  target="_blank"
                  rel="noreferrer noopener"
                  download={fileName}
                  draggable={false}
                  title="Abrir archivo"
                  onClick={() => {
                    if (!message.attachmentUrl) return
                    ensureChatMediaCached(message.attachmentUrl, {
                      kind: 'file',
                      mode: 'force',
                      fileName,
                    }).catch(() => {})
                  }}
                >
                  <span
                    className="message-location__pin"
                    aria-hidden="true"
                  >
                    <FileText size={17} />
                  </span>
                  <span className="message-location__body">
                    <strong>{fileName}</strong>
                    <span>{isOwn ? 'Archivo enviado' : 'Abrir archivo'}</span>
                  </span>
                </a>
              ) : (
                <span className="message-location message-file">
                  <span
                    className="message-location__pin"
                    aria-hidden="true"
                  >
                    <FileText size={17} />
                  </span>
                  <span className="message-location__body">
                    <strong>{fileName}</strong>
                    <span>
                      {!message.attachmentUrl || isBrowserOnline()
                        ? 'Preparando archivo…'
                        : 'No disponible sin conexión'}
                    </span>
                  </span>
                </span>
              )}
              {attachmentCaption(message) && (
                <p className="message-bubble__caption">
                  {attachmentCaption(message)}
                </p>
              )}
            </>
          ) : locationUrl ? (
            <a
              className="message-location"
              href={locationUrl}
              target="_blank"
              rel="noreferrer noopener"
              draggable={false}
              title="Abrir la ubicación en el mapa"
            >
              <span className="message-location__pin" aria-hidden="true">
                <MapPin size={17} />
              </span>
              <span className="message-location__body">
                <strong>Ubicación compartida</strong>
                <span>Abrir en el mapa</span>
              </span>
            </a>
          ) : (
            renderText(message.text)
          )}
        </div>
        <div className="message-meta">
          <time dateTime={message.sentAt}>{formatTime(message.sentAt)}</time>
          {isOwn && (
            <span className={`message-status ${status.className}`}>
              <StatusIcon status={message.status} />
              {status.label}
            </span>
          )}
          {onOpenActions && (
            <button
              type="button"
              className="message-menu"
              onClick={() => onOpenActions(message)}
              aria-label="Responder o reenviar este mensaje"
              title="Responder o reenviar"
            >
              <Ellipsis size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {reactionGroups.length > 0 && (
          <div className="message-reactions" aria-label="Reacciones al mensaje">
            {reactionGroups.map((group) => {
              const mine = group.users.includes(currentUserId)
              const names = group.users
                .map((userId) =>
                  userId === currentUserId
                    ? 'Tú'
                    : senderName?.trim() || 'Contacto',
                )
                .join(', ')

              const className = `message-reaction ${
                mine ? 'is-mine' : ''
              }`.trim()

              if (!onReact) {
                return (
                  <span
                    key={group.emoji}
                    className={className}
                    title={`Reaccionó: ${names}`}
                  >
                    <span aria-hidden="true">{group.emoji}</span>
                    {group.users.length > 1 && <em>{group.users.length}</em>}
                  </span>
                )
              }

              return (
                <button
                  key={group.emoji}
                  type="button"
                  className={className}
                  onClick={() => onReact(message, group.emoji)}
                  aria-label={
                    mine
                      ? `Quitar tu reacción ${group.emoji}`
                      : `Reaccionar con ${group.emoji}`
                  }
                  aria-pressed={mine}
                  title={
                    mine
                      ? `Reaccionó: ${names} · Toca para quitar`
                      : `Reaccionó: ${names}`
                  }
                >
                  <span aria-hidden="true">{group.emoji}</span>
                  {group.users.length > 1 && <em>{group.users.length}</em>}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {reactionAnchor && (
        <MessageReactionPicker
          anchor={reactionAnchor}
          isOwn={isOwn}
          activeEmoji={myReaction}
          onPick={handleReactionPick}
          onClose={() => setReactionAnchor(null)}
        />
      )}
    </div>
  )
}

/**
 * Las burbujas que no cambiaron no se vuelven a renderizar cuando llega un
 * mensaje o una reacción: evita recorrer todo el historial en gama baja.
 */
function areMessageBubblePropsEqual(previous, next) {
  return (
    previous.message === next.message &&
    previous.isOwn === next.isOwn &&
    previous.senderName === next.senderName &&
    previous.currentUserId === next.currentUserId &&
    previous.disableEntryAnimation === next.disableEntryAnimation &&
    previous.replyTo === next.replyTo &&
    previous.highlighted === next.highlighted &&
    previous.selectionMode === next.selectionMode &&
    previous.selected === next.selected &&
    previous.onOpenStatus === next.onOpenStatus
  )
}

export default memo(MessageBubble, areMessageBubblePropsEqual)
