import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import StatusBubbleCarousel from '../components/StatusBubbleCarousel'
import StatusOwnSpotlight from '../components/StatusOwnSpotlight'
import StatusPencilIcon from '../components/StatusPencilIcon'
import { getThemeAccent } from '../config/themes'
import { useApp } from '../context/AppContext'
import {
  getStatusAuthorId,
  isStatusActive,
} from '../utils/status'
import { resolveContactPresence } from '../utils/presence'

const StatusComposer = lazy(() => import('../components/StatusComposer'))
const StatusQuickView = lazy(() => import('../components/StatusQuickView'))

export default function StatusPage({ active = true }) {
  const {
    closeQuickStatus,
    currentUser,
    openChatForStore,
    openQuickStatus,
    ownPresenceState,
    quickStatusId,
    seenStatusIds,
    statuses,
    stores,
  } = useApp()
  const [composerOpen, setComposerOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  // Mantiene fuera del bloque superior los estados que ya cumplieron 24 h.
  // En segundo plano no actualiza nada para no re-renderizar la vista oculta.
  useEffect(() => {
    if (!active) return undefined

    // Al volver a la pestaña refresca la hora en el siguiente turno (sin
    // esperar al intervalo); mientras está oculta no se actualiza nada.
    const refreshTimer = window.setTimeout(() => setNow(Date.now()), 0)
    const timer = window.setInterval(() => setNow(Date.now()), 60000)

    return () => {
      window.clearTimeout(refreshTimer)
      window.clearInterval(timer)
    }
  }, [active])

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

  const storesById = useMemo(
    () => new Map((stores ?? []).map((store) => [store.id, store])),
    [stores],
  )

  const otherStatuses = useMemo(
    () =>
      activeStatuses
        .filter((status) => getStatusAuthorId(status) !== currentUser.id)
        .map((status) => {
          const authorId = getStatusAuthorId(status)
          const store = storesById.get(authorId)
          if (!store) return status
          return {
            ...status,
            presenceState: resolveContactPresence(store),
            lastSeen: store.lastSeen ?? status.lastSeen,
          }
        }),
    [activeStatuses, currentUser.id, storesById],
  )

  // Cada anillo e insignia usa el color que ese contacto eligió en su propia
  // interfaz. En las tiendas de ejemplo se conserva su acento propio.
  const contactAccents = useMemo(() => {
    const accents = new Map()

    for (const status of otherStatuses) {
      const authorId = getStatusAuthorId(status)
      if (!authorId) continue

      const themeAccent = getThemeAccent(status.authorTheme)
      if (themeAccent) accents.set(authorId, themeAccent)
      else if (status.authorAccent) accents.set(authorId, status.authorAccent)
    }

    for (const store of stores ?? []) {
      if (!store?.id || accents.has(store.id) || !store.accent) continue
      accents.set(store.id, store.accent)
    }

    return accents
  }, [otherStatuses, stores])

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
            presenceState={ownPresenceState}
            active={active}
            onOpen={openQuickStatus}
            onCreate={() => setComposerOpen(true)}
          />

          <h3 className="status-contacts__title">Estados de tus contactos</h3>


          {otherStatuses.length > 0 ? (
            <StatusBubbleCarousel
              statuses={otherStatuses}
              seenStatusIds={seenStatusIds}
              contactAccents={contactAccents}
              active={active}
              onOpen={openQuickStatus}
              paused={!active || Boolean(quickStatus) || composerOpen}
            />
          ) : (
            <div className="status-empty">
              <span className="status-empty__icon" aria-hidden="true">
                ✨
              </span>
              <h3>
                {ownStatuses.length > 0
                  ? 'Aún no hay estados de tus contactos'
                  : 'Todavía no hay estados de tus contactos'}
              </h3>
              <p>
                Cuando publiquen una foto, un vídeo o un texto, aparecerá aquí
                como un círculo flotante durante 24 horas.
              </p>
            </div>
          )}
        </div>
      </div>

      {composerOpen && (
        <Suspense fallback={null}>
          <StatusComposer onClose={() => setComposerOpen(false)} />
        </Suspense>
      )}

      {active && quickStatus && (
        <Suspense fallback={null}>
          <StatusQuickView
            key={quickStatus.id}
            status={quickStatus}
            statuses={activeStatuses}
            onClose={closeQuickStatus}
            onOpenChat={(storeId) => {
              openChatForStore(storeId)
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
