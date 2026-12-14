import ContactAvatar from './ContactAvatar'
import {
  activityNotificationBody,
  activityNotificationMessage,
} from '../services/notifications'
import { formatChatListTime } from '../utils/format'

const REACTION_EMOJIS = {
  status_like: '👍',
  status_love: '❤️',
  status_funny: '😂',
  status_wow: '😮',
  status_comment: '💬',
}

function activityEmoji(kind) {
  return REACTION_EMOJIS[kind] ?? '🔔'
}

export default function StatusActivityListItem({ notification, onSelect }) {
  const actorName = notification?.actorName || 'Alguien'
  const preview = activityNotificationBody(notification)
  const fullMessage = activityNotificationMessage(notification)
  const unread = !notification?.readAt
  const contact = {
    name: actorName,
    photo: notification?.actorPhoto ?? '',
    emoji: actorName.trim().charAt(0).toUpperCase() || '💬',
  }

  return (
    <li>
      <button
        type="button"
        className={`chat-item status-activity-item ${
          unread ? 'is-unread' : ''
        }`.trim()}
        onClick={() => onSelect(notification)}
        aria-label={`${fullMessage}${
          unread ? '. Aviso sin leer' : ''
        }. Abrir para ver el detalle.`}
        title={fullMessage}
      >
        <span className="chat-item__info">
          <span className="chat-item__top">
            <span className="chat-item__name">{actorName}</span>
            <time
              className="chat-item__time"
              dateTime={notification?.createdAt}
            >
              {formatChatListTime(notification?.createdAt)}
            </time>
          </span>
          <span className="chat-item__snippet">{preview}</span>
        </span>

        <span className="chat-item__avatar">
          <ContactAvatar contact={contact} size="lg" />
          <span
            className="status-activity-item__badge"
            aria-hidden="true"
          >
            {activityEmoji(notification?.kind)}
          </span>
          {unread && (
            <span
              className="status-activity-item__dot"
              aria-hidden="true"
            />
          )}
        </span>
      </button>
    </li>
  )
}
