import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  BellRing,
  Check,
  Clock3,
  Ellipsis,
  Forward,
  Image as ImageIcon,
  MapPin,
  Play,
  Reply,
  Type,
} from 'lucide-react'
import { normalizeStatusBackground } from '../config/statusPalettes'
import { locationUrlFromText } from '../utils/chat'
import { formatTime } from '../utils/format'
import {
  getStatusReactionMeta,
  statusReactionSentence,
} from '../utils/status'
import AudioMessagePlayer from './AudioMessagePlayer'
import ImageLightbox from './ImageLightbox'
import MessagePreview from './MessagePreview'
import MessageReactionPicker from './MessageReactionPicker'

const SWIPE_SLOP = 8
const SWIPE_TRIGGER = 64
const SWIPE_SOFT_LIMIT = 104
const SWIPE_HARD_LIMIT = 120
const LONG_PRESS_MS = 480
const LONG_PRESS_TOLERANCE = 12
const CLICK_SUPPRESS_MS = 700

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

function StatusIcon({ status }) {
  if (status === 'pending') return <Clock3 size={12} aria-hidden="true" />
  if (status === 'failed') return <AlertCircle size={12} aria-hidden="true" />
  return <Check size={12} strokeWidth={2.6} aria-hidden="true" />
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

export default function MessageBubble({
  message,
  isOwn,
  senderName,
  currentUserId,
  replyTo = null,
  highlighted = false,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  onOpenActions,
  onOpenMedia,
  onJumpToMessage,
  onReply,
  onForward,
  onReact,
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  const [reactionAnchor, setReactionAnchor] = useState(null)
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
  const bubbleRef = useRef(null)
  const status = STATUS_META[message.status] ?? STATUS_META.sent
  const isNudge = message.kind === 'nudge'
  const isAudio = message.kind === 'audio'
  const isImage = message.kind === 'image' && Boolean(message.attachmentUrl)
  const isStatusReaction = message.kind === 'status_reaction'
  const statusReactionMeta = isStatusReaction
    ? getStatusReactionMeta(message)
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
    isNudge || isAudio || isImage || isStatusReaction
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

  useEffect(() => () => clearLongPressTimer(), [])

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

    window.getSelection?.()?.removeAllRanges?.()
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
    setReactionAnchor(null)
    if (emoji) onReact?.(message, emoji)
  }

  function handlePointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.isPrimary === false) return

    if (selectionMode) {
      clearLongPressTimer()
      gestureRef.current = null
      readyRef.current = false
      return
    }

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

    if (!onReact) return

    const pointerId = event.pointerId
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = 0
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== pointerId) return
      if (gesture.dragging || gesture.cancelled || gesture.longPressed) return

      gesture.longPressed = true
      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS
      updateSwipe({ offset: 0, side: null, ready: false, dragging: false })

      if (gesture.pointerType !== 'mouse') {
        try {
          navigator.vibrate?.(12)
        } catch {
          // La vibración es opcional.
        }
      }

      openReactionPicker(gesture.startY)
    }, LONG_PRESS_MS)
  }

  function handlePointerMove(event) {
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

    const gesture = gestureRef.current
    if (gesture?.dragging) {
      event.preventDefault()
      return
    }

    // En Android mantener presionado abre el menú contextual del sistema;
    // lo sustituimos por la barra de reacciones.
    event.preventDefault()
    clearLongPressTimer()

    if (gesture?.longPressed) return
    if (gesture) gesture.cancelled = true

    suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS
    openReactionPicker(event.clientY)
  }

  function handleClickCapture(event) {
    if (selectionMode) {
      event.preventDefault()
      event.stopPropagation()
      onToggleSelect?.(message.id)
      return
    }

    // Las opciones de la barra de reacciones viven en un portal, pero React
    // sigue propagando sus clics por este componente: no deben bloquearse
    // aunque se toquen justo después del mantenimiento presionado.
    if (event.target?.closest?.('.message-reaction-picker')) return

    if (Date.now() < suppressClickUntilRef.current) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  return (
    <div
      id={`message-${message.id}`}
      className={`message-row ${isOwn ? 'is-own' : ''} ${
        isWaiting ? 'is-waiting' : ''
      } ${highlighted ? 'is-highlighted' : ''} ${
        selectionMode ? 'is-selection-mode' : ''
      } ${selectionMode && selected ? 'is-selected' : ''} ${
        swipe.dragging ? 'is-swiping' : ''
      } ${swipe.side ? `is-swiping-${swipe.side}` : ''} ${
        swipe.ready ? 'is-swipe-ready' : ''
      }`.trim()}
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
            isImage ? 'message-bubble--image' : ''
          } ${isStatusReaction ? 'message-bubble--status-reaction' : ''}`.trim()}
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
                }}
                variant="quote"
              />
            </div>
          )}

          {isStatusReaction ? (
            <div className="status-reaction">
              <div className="status-reaction__quote">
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
                    <span className="status-reaction__thumb-fallback status-reaction__thumb-fallback--video">
                      <Play size={17} fill="currentColor" />
                    </span>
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

                <span className="status-reaction__badge" aria-hidden="true">
                  {statusReactionMeta.emoji}
                </span>
              </div>

              <p className="status-reaction__sentence">
                {statusReactionText}
              </p>
            </div>
          ) : isNudge ? (
            <>
              <BellRing size={15} aria-hidden="true" />
              <span>{nudgeText}</span>
            </>
          ) : isAudio ? (
            <AudioMessagePlayer
              src={message.attachmentUrl}
              durationMs={message.audioDurationMs}
              isOwn={isOwn}
            />
          ) : isImage ? (
            <>
              <button
                type="button"
                className="message-bubble__image-btn"
                onClick={() =>
                  onOpenMedia ? onOpenMedia(message) : setLightboxOpen(true)
                }
                aria-label="Abrir la foto a pantalla completa"
                title="Abrir foto"
              >
                {imageFailed ? (
                  <span className="message-bubble__image-fallback">
                    <ImageIcon size={18} aria-hidden="true" />
                    <span>Foto</span>
                  </span>
                ) : (
                  <img
                    className="message-bubble__image"
                    src={message.attachmentUrl}
                    alt={isOwn ? 'Foto enviada' : 'Foto recibida'}
                    loading="lazy"
                    draggable={false}
                    onError={() => setImageFailed(true)}
                  />
                )}
              </button>
              {lightboxOpen && (
                <ImageLightbox
                  image={message.attachmentUrl}
                  alt={isOwn ? 'Foto enviada' : 'Foto recibida'}
                  onClose={() => setLightboxOpen(false)}
                />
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
