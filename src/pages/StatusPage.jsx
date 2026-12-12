import { useMemo, useState } from 'react'
import {
  Clock3,
  EyeOff,
  Hourglass,
  MessageCircle,
  Send,
  Users,
} from 'lucide-react'
import ContactAvatar from '../components/ContactAvatar'
import UserAvatar from '../components/UserAvatar'
import { useApp } from '../context/AppContext'
import { formatChatListTime } from '../utils/format'
import {
  formatStatusExpiry,
  getStatusAuthorId,
  isStatusActive,
} from '../utils/status'

export default function StatusPage() {
  const {
    addStatus,
    currentUser,
    openChatForStore,
    restrictedCarouselAuthorIds,
    shareStatusesInCarousels,
    statuses,
  } = useApp()
  const [draft, setDraft] = useState('')

  const sortedStatuses = useMemo(
    () =>
      [...statuses].sort(
        (first, second) =>
          new Date(second.createdAt).getTime() -
          new Date(first.createdAt).getTime(),
      ),
    [statuses],
  )

  async function handleSubmit(event) {
    event.preventDefault()

    if (await addStatus(draft)) setDraft('')
  }

  return (
    <div className="status-page">
      <header className="chat-pane__head">
        <div>
          <h2>Estados</h2>
          <p>Lo último de tus contactos</p>
        </div>
        <span className="chat-pane__count">{sortedStatuses.length}</span>
      </header>

      <div className="status-page__scroll">
        <div className="status-page__content">
          <form className="status-compose" onSubmit={handleSubmit}>
            <div className="status-compose__row">
              <UserAvatar name={currentUser.nombre} size="md" />
              <label className="sr-only" htmlFor="status-draft">
                Escribe un estado
              </label>
              <textarea
                id="status-draft"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="¿Qué quieres compartir hoy?"
                maxLength={280}
              />
            </div>

            <p
              className={`status-compose__privacy ${
                shareStatusesInCarousels ? 'is-shared' : 'is-private'
              }`}
            >
              {shareStatusesInCarousels ? (
                <Users size={13} aria-hidden="true" />
              ) : (
                <EyeOff size={13} aria-hidden="true" />
              )}
              {shareStatusesInCarousels
                ? 'Tus estados se compartirán en el carrusel de otros usuarios.'
                : 'Tus estados no aparecerán en el carrusel de otros usuarios.'}
            </p>

            <div className="status-compose__foot">
              <span className="status-compose__hint">
                {draft.length}/280 · {currentUser.nombre}
              </span>
              <button
                type="submit"
                className="btn btn--primary btn--sm"
                disabled={!draft.trim()}
              >
                <Send size={15} aria-hidden="true" />
                Publicar
              </button>
            </div>
          </form>

          <div className="status-list">
            {sortedStatuses.map((status) => {
              const isOwn = status.userId === currentUser.id
              const isRestricted = restrictedCarouselAuthorIds.has(
                getStatusAuthorId(status),
              )
              const isExpired = !isStatusActive(status)

              return (
                <article key={status.id} className="status-card">
                  <header className="status-card__head">
                    {isOwn ? (
                      <UserAvatar name={status.author} size="md" />
                    ) : (
                      <ContactAvatar contact={status} size="md" />
                    )}

                    <div className="status-card__who">
                      <strong>{status.author}</strong>
                      <time dateTime={status.createdAt}>
                        {formatChatListTime(status.createdAt)}
                      </time>
                    </div>

                    {isOwn && <span className="status-card__own">Tú</span>}
                  </header>

                  <div className="status-card__flags">
                    <span
                      className={`status-card__flag ${
                        isExpired
                          ? 'status-card__flag--expired'
                          : 'status-card__flag--time'
                      }`}
                    >
                      {isExpired ? (
                        <Hourglass size={10} aria-hidden="true" />
                      ) : (
                        <Clock3 size={10} aria-hidden="true" />
                      )}
                      {formatStatusExpiry(status)}
                    </span>

                    {isRestricted && (
                      <span className="status-card__flag status-card__flag--restricted">
                        <EyeOff size={10} aria-hidden="true" />
                        Oculto del carrusel
                      </span>
                    )}
                  </div>

                  {status.image && (
                    <img
                      className="status-card__image"
                      src={status.image}
                      alt={status.imageAlt ?? `Estado de ${status.author}`}
                      loading="lazy"
                    />
                  )}

                  <p className="status-card__text">{status.text}</p>

                  {status.storeId && (
                    <button
                      type="button"
                      className="status-card__action"
                      onClick={() => openChatForStore(status.storeId)}
                    >
                      <MessageCircle size={14} aria-hidden="true" />
                      Abrir chat
                    </button>
                  )}
                </article>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
