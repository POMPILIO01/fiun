import { BellRing, Image as ImageIcon, MapPin, Mic, Play, Video } from 'lucide-react'
import { useVideoMedia } from '../hooks/useVideoPoster'
import { formatAudioTime } from '../utils/audio'
import {
  isVideoMessage,
  locationUrlFromText,
  messagePreview,
} from '../utils/chat'

function VideoPreviewThumb({ message }) {
  const src = message.attachmentUrl || ''
  const media = useVideoMedia(`chat:${message.id || src}`, src, Boolean(src))
  const durationLabel =
    Number(message.videoDurationMs) > 0
      ? formatAudioTime(Number(message.videoDurationMs) / 1000)
      : media.duration > 0
        ? formatAudioTime(media.duration)
        : ''

  if (!src) {
    return (
      <span className="message-preview__icon" aria-hidden="true">
        <Video size={15} />
      </span>
    )
  }

  return (
    <span className="message-preview__video-thumb" aria-hidden="true">
      {media.poster ? (
        <img
          className="message-preview__thumb"
          src={media.poster}
          alt=""
          draggable={false}
          decoding="async"
        />
      ) : (
        <span className="message-preview__video-placeholder" />
      )}
      <span className="message-preview__video-play">
        <Play size={9} fill="currentColor" />
      </span>
      {durationLabel && (
        <span className="message-preview__video-time">{durationLabel}</span>
      )}
    </span>
  )
}

/** Texto corto de la cita que se conserva al reenviar una respuesta. */
function quotePreview(quote) {
  if (!quote) return ''

  if (quote.kind === 'audio') return 'Nota de voz'
  if (quote.kind === 'image') return 'Foto'
  if (quote.kind === 'video' || quote.kind === 'file') {
    return quote.body && quote.body !== 'Vídeo' ? quote.body : 'Vídeo'
  }
  if (quote.kind === 'status_reaction') {
    return String(quote.body ?? '').trim() || 'Reacción a una publicación'
  }
  if (locationUrlFromText(quote.body)) return 'Ubicación compartida'

  return String(quote.body ?? '').trim() || 'Mensaje'
}

/**
 * Vista previa compacta de un mensaje para citas, reenvíos y el compositor.
 *
 * En lugar de mostrar solo la palabra «Foto» o «Nota de voz», enseña la
 * miniatura real de la imagen y el tipo de contenido con su icono, para que
 * tanto quien envía como quien recibe sepan exactamente qué mensaje se está
 * citando o reenviando. Si el mensaje cita a otro, también se muestra ese
 * contexto.
 */
export default function MessagePreview({ message, variant = 'inline' }) {
  if (!message) return null

  const kind = message.kind ?? 'text'
  const className = `message-preview message-preview--${variant}`
  let content = null

  if (kind === 'image') {
    const isSticker = message.statusMeta?.mediaType === 'sticker'
    content = (
      <>
        {message.attachmentUrl ? (
          <img
            className={`message-preview__thumb ${
              isSticker ? 'message-preview__thumb--sticker' : ''
            }`.trim()}
            src={message.attachmentUrl}
            alt=""
            loading="lazy"
            draggable={false}
          />
        ) : (
          <span className="message-preview__icon" aria-hidden="true">
            <ImageIcon size={15} />
          </span>
        )}
        <span className="message-preview__label">
          {isSticker ? 'Sticker' : 'Foto'}
        </span>
      </>
    )
  } else if (kind === 'video' || (kind === 'file' && isVideoMessage(message))) {
    const seconds = Math.round((Number(message.videoDurationMs) || 0) / 1000)

    content = (
      <>
        <VideoPreviewThumb message={message} />
        <span className="message-preview__label">
          Vídeo{seconds > 0 ? ` · ${formatAudioTime(seconds)}` : ''}
        </span>
      </>
    )
  } else if (kind === 'audio') {
    const seconds = Math.round((Number(message.audioDurationMs) || 0) / 1000)

    content = (
      <>
        <span className="message-preview__icon" aria-hidden="true">
          <Mic size={15} />
        </span>
        <span className="message-preview__label">
          Nota de voz{seconds > 0 ? ` · ${formatAudioTime(seconds)}` : ''}
        </span>
      </>
    )
  } else if (kind === 'nudge') {
    content = (
      <>
        <span className="message-preview__icon" aria-hidden="true">
          <BellRing size={15} />
        </span>
        <span className="message-preview__label">Zumbido</span>
      </>
    )
  } else if (kind === 'status_reaction') {
    content = (
      <>
        <span className="message-preview__icon" aria-hidden="true">
          <span aria-hidden="true">
            {message.statusMeta?.emoji ?? '😂'}
          </span>
        </span>
        <span className="message-preview__label">
          {messagePreview(message)}
        </span>
      </>
    )
  } else if (locationUrlFromText(message.text)) {
    content = (
      <>
        <span className="message-preview__icon" aria-hidden="true">
          <MapPin size={15} />
        </span>
        <span className="message-preview__label">Ubicación compartida</span>
      </>
    )
  } else {
    content = (
      <span className="message-preview__label">
        {messagePreview(message)}
      </span>
    )
  }

  const quote = message.forwardQuote

  return (
    <span className={className}>
      {content}
      {quote && (
        <span className="message-preview__context">
          <span className="message-preview__context-author">
            {quote.senderName?.trim() || 'Contacto'}:
          </span>{' '}
          <span className="message-preview__context-text">
            {quotePreview(quote)}
          </span>
        </span>
      )}
    </span>
  )
}
