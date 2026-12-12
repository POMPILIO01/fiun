import { Clock3, Hourglass, MessageCircle } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { formatChatListTime } from '../utils/format'
import { formatStatusExpiry, isStatusActive } from '../utils/status'
import ContactAvatar from './ContactAvatar'
import Sheet from './Sheet'
import UserAvatar from './UserAvatar'

export default function StatusQuickView({ status, onClose, onOpenChat }) {
  const { currentUser } = useApp()
  const isOwn = status.userId === currentUser.id
  const isExpired = !isStatusActive(status)

  return (
    <Sheet
      title="Estado"
      subtitle="Vista rápida"
      onClose={onClose}
      className="sheet--status-view"
    >
      <div className="status-view">
        {status.video ? (
          <div className="status-view__media">
            <video
              src={status.video}
              controls
              playsInline
              autoPlay
              preload="metadata"
            />
          </div>
        ) : status.image ? (
          <div className="status-view__media">
            <img
              src={status.image}
              alt={status.imageAlt ?? `Estado de ${status.author}`}
            />
          </div>
        ) : null}

        <div className="status-view__body">
          <header className="status-view__head">
            {isOwn ? (
              <UserAvatar name={status.author} size="md" />
            ) : (
              <ContactAvatar contact={status} size="md" />
            )}

            <div className="status-view__who">
              <strong>{status.author}</strong>
              <span>
                <Clock3 size={11} aria-hidden="true" />
                {formatChatListTime(status.createdAt)}
              </span>
              <span
                className={`status-view__expiry ${
                  isExpired ? 'is-expired' : ''
                }`}
              >
                <Hourglass size={11} aria-hidden="true" />
                {formatStatusExpiry(status)}
              </span>
            </div>

            {isOwn && <span className="status-card__own">Tú</span>}
          </header>

          <p className="status-view__text">{status.text}</p>

          {status.storeId && (
            <button
              type="button"
              className="btn btn--primary status-view__action"
              onClick={() => onOpenChat(status.storeId)}
            >
              <MessageCircle size={17} aria-hidden="true" />
              Abrir chat
            </button>
          )}
        </div>
      </div>
    </Sheet>
  )
}
