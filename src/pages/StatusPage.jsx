import { useMemo, useState } from 'react'
import StatusBubbleCarousel from '../components/StatusBubbleCarousel'
import StatusComposer from '../components/StatusComposer'
import StatusPencilIcon from '../components/StatusPencilIcon'
import StatusQuickView from '../components/StatusQuickView'
import { useApp } from '../context/AppContext'

export default function StatusPage() {
  const {
    closeQuickStatus,
    openChatForStore,
    openQuickStatus,
    quickStatusId,
    seenStatusIds,
    statuses,
  } = useApp()
  const [composerOpen, setComposerOpen] = useState(false)

  const sortedStatuses = useMemo(
    () =>
      [...statuses].sort(
        (first, second) =>
          new Date(second.createdAt).getTime() -
          new Date(first.createdAt).getTime(),
      ),
    [statuses],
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
          <span className="chat-pane__count">{sortedStatuses.length}</span>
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
          {sortedStatuses.length > 0 ? (
            <StatusBubbleCarousel
              key={`${sortedStatuses[0]?.id ?? 'status-bubbles'}-${
                seenStatusIds.size
              }`}
              statuses={sortedStatuses}
              seenStatusIds={seenStatusIds}
              onOpen={openQuickStatus}
            />
          ) : (
            <div className="status-empty">
              <span className="status-empty__icon" aria-hidden="true">
                ✨
              </span>
              <h3>Todavía no hay estados</h3>
              <p>
                Cuando tus contactos publiquen algo, aparecerá aquí como un
                círculo flotante.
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
          statuses={sortedStatuses}
          onClose={closeQuickStatus}
          onOpenChat={(storeId) => {
            openChatForStore(storeId)
          }}
        />
      )}
    </div>
  )
}
