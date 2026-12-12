import { Check } from 'lucide-react'
import { formatTime } from '../utils/format'

export default function MessageBubble({ message, isOwn }) {
  return (
    <div className={`message-row ${isOwn ? 'is-own' : ''}`}>
      <div className="message-bubble">{message.text}</div>
      <div className="message-meta">
        <time dateTime={message.sentAt}>{formatTime(message.sentAt)}</time>
        {isOwn && message.status === 'sent' && (
          <span className="message-status">
            <Check size={12} strokeWidth={2.6} aria-hidden="true" />
            Enviado
          </span>
        )}
      </div>
    </div>
  )
}
