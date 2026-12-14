import { useRef, useState } from 'react'
import {
  AlertCircle,
  BellRing,
  Check,
  Clock3,
  Ellipsis,
  Forward,
  Image as ImageIcon,
  MapPin,
  Reply,
} from 'lucide-react'
import { locationUrlFromText } from '../utils/chat'
import { formatTime } from '../utils/format'
import AudioMessagePlayer from './AudioMessagePlayer'
import ImageLightbox from './ImageLightbox'
import MessagePreview from './MessagePreview'

const SWIPE_SLOP = 8
const SWIPE_TRIGGER = 64
const SWIPE_SOFT_LIMIT = 104
const SWIPE_HARD_LIMIT = 120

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
  onOpenActions,
  onOpenMedia,
  onJumpToMessage,
  onReply,
  onForward,
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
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
  const status = STATUS_META[message.status] ?? STATUS_META.sent
  const isNudge = message.kind === 'nudge'
  const isAudio = message.kind === 'audio'
  const isImage = message.kind === 'image' && Boolean(message.attachmentUrl)
  const reactionGroups = []
  for (const reaction of Array.isArray(message.reactions)
    ? message.reactions
    : []) {
    const group = reactionGroups.find((item) => item.emoji === reaction.emoji)
    if (group) group.users.push(reaction.userId)
    else reactionGroups.push({ emoji: reaction.emoji, users: [reaction.userId] })
  }
  const isWaiting = message.status === 'pending'
  const locationUrl =
    isNudge || isAudio || isImage ? null : locationUrlFromText(message.text)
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

  function handlePointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.isPrimary === false) return

    // Un pointerdown primario siempre inicia un gesto limpio. Así un clic que
    // terminó fuera de la burbuja nunca deja bloqueado el siguiente arrastre.
    gestureRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      cancelled: false,
    }
    readyRef.current = false
  }

  function handlePointerMove(event) {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return

    const dx = event.clientX - gesture.startX
    const dy = event.clientY - gesture.startY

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

    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return

    gestureRef.current = null
    readyRef.current = false
    updateSwipe({ offset: 0, side: null, ready: false, dragging: false })
  }

  function handleClickCapture(event) {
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
        swipe.dragging ? 'is-swiping' : ''
      } ${swipe.side ? `is-swiping-${swipe.side}` : ''} ${
        swipe.ready ? 'is-swipe-ready' : ''
      }`.trim()}
      style={{ '--swipe-progress': swipeProgress.toFixed(2) }}
      onClickCapture={handleClickCapture}
    >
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
        onDragStart={(event) => event.preventDefault()}
      >
        <div
          className={`message-bubble ${
            isNudge ? 'message-bubble--nudge' : ''
          } ${isAudio ? 'message-bubble--audio' : ''} ${
            isImage ? 'message-bubble--image' : ''
          }`.trim()}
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

          {isNudge ? (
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

              return (
                <span
                  key={group.emoji}
                  className={`message-reaction ${mine ? 'is-mine' : ''}`.trim()}
                  title={`Reaccionó: ${names}`}
                >
                  <span aria-hidden="true">{group.emoji}</span>
                  {group.users.length > 1 && <em>{group.users.length}</em>}
                </span>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
