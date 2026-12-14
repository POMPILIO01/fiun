import { useState } from 'react'
import {
  AlertCircle,
  BellRing,
  Check,
  Clock3,
  Ellipsis,
  Forward,
  MapPin,
} from 'lucide-react'
import { messagePreview } from '../utils/chat'
import { formatTime } from '../utils/format'
import AudioMessagePlayer from './AudioMessagePlayer'
import ImageLightbox from './ImageLightbox'

const STATUS_META = {
  sent: { className: 'is-sent', label: 'Enviado' },
  delivered: { className: 'is-delivered', label: 'Recibido' },
  read: { className: 'is-read', label: 'Leído' },
  pending: { className: 'is-pending', label: 'Pendiente' },
  failed: { className: 'is-failed', label: 'No enviado' },
}

const URL_PATTERN = /(https?:\/\/[^\s]+)/g

const LOCATION_PREFIX = '📍 Ubicación compartida'

function locationUrlFromText(text) {
  const value = String(text ?? '')

  if (!value.startsWith(LOCATION_PREFIX)) return null

  const match = value.match(/https?:\/\/[^\s]+/)
  return match?.[0] ?? null
}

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
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false)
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

  return (
    <div
      id={`message-${message.id}`}
      className={`message-row ${isOwn ? 'is-own' : ''} ${
        isWaiting ? 'is-waiting' : ''
      } ${highlighted ? 'is-highlighted' : ''}`.trim()}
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
            <span className="message-quote__text">
              {messagePreview(replyTo)}
            </span>
          </button>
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
              <img
                className="message-bubble__image"
                src={message.attachmentUrl}
                alt={isOwn ? 'Foto enviada' : 'Foto recibida'}
                loading="lazy"
              />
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
  )
}
