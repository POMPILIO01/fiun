import { useEffect, useMemo, useState } from 'react'
import StatusBubbleCarousel from '../components/StatusBubbleCarousel'
import StatusComposer from '../components/StatusComposer'
import StatusOwnSpotlight from '../components/StatusOwnSpotlight'
import StatusPencilIcon from '../components/StatusPencilIcon'
import StatusQuickView from '../components/StatusQuickView'
import { useApp } from '../context/AppContext'
import {
  getStatusAuthorId,
  isStatusActive,
} from '../utils/status'

export default function StatusPage() {
  const {
    closeQuickStatus,
    currentUser,
    openChatForStore,
    openQuickStatus,
    quickStatusId,
    seenStatusIds,
    statuses,
  } = useApp()
  const [composerOpen, setComposerOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  // Mantiene fuera del bloque superior los estados que ya cumplieron 24 h.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])

  const activeStatuses = useMemo(
    () =>
      [...statuses]
        .filter((status) => isStatusActive(status, now))
        .sort(
          (first, second) =>
            new Date(second.createdAt).getTime() -
            new Date(first.createdAt).getTime(),
        ),
    [now, statuses],
  )

  const ownStatuses = useMemo(
    () =>
      activeStatuses.filter(
        (status) => getStatusAuthorId(status) === currentUser.id,
      ),
    [activeStatuses, currentUser.id],
  )

  const otherStatuses = useMemo(
    () =>
      activeStatuses.filter(
        (status) => getStatusAuthorId(status) !== currentUser.id,
      ),
    [activeStatuses, currentUser.id],
  )

  const quickStatus =
    statuses.find((status) => status.id === quickStatusId) ?? null

  return (
    <div className="status-page">
      <header className="chat-pane__head status-page__head">
        <div>
          <h2>Estados</h2>
          <p>Lo último de tus contactos</p>
        </div>

        <div className="status-page__head-actions">
          <span className="chat-pane__count">{activeStatuses.length}</span>
          <button
            type="button"
            className="status-create-btn"
            onClick={() => setComposerOpen(true)}
            aria-label="Crear un nuevo estado"
            title="Crear un nuevo estado"
          >
            <StatusPencilIcon className="status-create-btn__icon" size={32} />
            <span className="status-create-btn__label">Crear estado</span>
          </button>
        </div>
      </header>

      <div className="status-page__scroll">
        <div className="status-page__content">
          <StatusOwnSpotlight
            statuses={ownStatuses}
            currentUser={currentUser}
            onOpen={openQuickStatus}
            onCreate={() => setComposerOpen(true)}
          />

          {otherStatuses.length > 0 ? (
            <StatusBubbleCarousel
              key={`${otherStatuses[0]?.id ?? 'status-bubbles'}-${
                seenStatusIds.size
              }`}
              statuses={otherStatuses}
              seenStatusIds={seenStatusIds}
              onOpen={openQuickStatus}
            />
          ) : (
            <div className="status-empty">
              <span className="status-empty__icon" aria-hidden="true">
                ✨
              </span>
              <h3>
                {ownStatuses.length > 0
                  ? 'Aún no hay estados de tus contactos'
                  : 'Todavía no hay estados'}
              </h3>
              <p>
                {ownStatuses.length > 0
                  ? 'Tu estado ya está publicado arriba. Cuando tus contactos compartan algo, aparecerá aquí como un círculo flotante.'
                  : 'Cuando tus contactos publiquen algo, aparecerá aquí como un círculo flotante.'}
              </p>
              <button
                type="button"
                className="status-create-btn"
                onClick={() => setComposerOpen(true)}
              >
                <StatusPencilIcon
                  className="status-create-btn__icon"
                  size={28}
                />
                <span className="status-create-btn__label">Crear estado</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {composerOpen && (
        <StatusComposer onClose={() => setComposerOpen(false)} />
      )}

      {quickStatus && (
        <StatusQuickView
          key={quickStatus.id}
          status={quickStatus}
          statuses={activeStatuses}
          onClose={closeQuickStatus}
          onOpenChat={(storeId) => {
            openChatForStore(storeId)
          }}
        />
      )}
    </div>
  )
}
