import { AlertCircle, BellRing, Check, Clock3 } from 'lucide-react'
import { formatTime } from '../utils/format'
import AudioMessagePlayer from './AudioMessagePlayer'

const STATUS_META = {
  sent: { className: 'is-sent', label: 'Enviado' },
  delivered: { className: 'is-delivered', label: 'Recibido' },
  read: { className: 'is-read', label: 'Leído' },
  pending: { className: 'is-pending', label: 'Pendiente' },
  failed: { className: 'is-failed', label: 'No enviado' },
}

function StatusIcon({ status }) {
  if (status === 'pending') return <Clock3 size={12} aria-hidden="true" />
  if (status === 'failed') return <AlertCircle size={12} aria-hidden="true" />
  return <Check size={12} strokeWidth={2.6} aria-hidden="true" />
}

export default function MessageBubble({ message, isOwn, senderName }) {
  const status = STATUS_META[message.status] ?? STATUS_META.sent
  const isNudge = message.kind === 'nudge'
  const isAudio = message.kind === 'audio'
  const isWaiting = message.status === 'pending'
  const nudgeText = isOwn
    ? 'Has enviado un zumbido'
    : `${senderName?.trim() || 'Alguien'} te ha enviado un zumbido`

  return (
    <div
      className={`message-row ${isOwn ? 'is-own' : ''} ${
        isWaiting ? 'is-waiting' : ''
      }`.trim()}
    >
      <div
        className={`message-bubble ${
          isNudge ? 'message-bubble--nudge' : ''
        } ${isAudio ? 'message-bubble--audio' : ''}`.trim()}
      >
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
        ) : (
          message.text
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
      </div>
    </div>
  )
}
