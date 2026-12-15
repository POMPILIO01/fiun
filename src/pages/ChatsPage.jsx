import { createElement, lazy, memo, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Ban,
  CheckCheck,
  ChevronRight,
  MessageCircle,
  Palette,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserSearch,
  X,
} from 'lucide-react'
import ContactAvatar from '../components/ContactAvatar'
import ConversationListItem from '../components/ConversationListItem'
import Sheet from '../components/Sheet'
import StatusSlider from '../components/StatusSlider'
import { useApp } from '../context/AppContext'
import { useLongPress } from '../hooks/useLongPress'
import { CONNECTION } from '../services/follows'
import {
  connectionForStore,
  isVetoedConnection,
  sortConversationsByRecent,
} from '../utils/chat'
import { formatLastSeen } from '../utils/format'
import { scheduleIdle } from '../utils/scheduling'
import {
  getLoadedChatThread,
  loadChatThread,
  preloadChatThread,
} from '../utils/chatThreadLoader'
import { getStatusAuthorId, groupStatusesByAuthor, isStatusActive } from '../utils/status'

const ChatDecorSheet = lazy(() => import('../components/ChatDecorSheet'))
const LazyChatThread = lazy(loadChatThread)
const ContactActionsSheet = lazy(() => import('../components/ContactActionsSheet'))
const ContactPickerPanel = lazy(() => import('../components/ContactPickerPanel'))
const StatusCarouselRestrictions = lazy(
  () => import('../components/StatusCarouselRestrictions'),
)
const StatusQuickView = lazy(() => import('../components/StatusQuickView'))
const VetoedPanel = lazy(() => import('../components/VetoedPanel'))

// Ventana visible inicial: el resto de la lista se añade al pedirlo, sin
// tocar los datos ni la caché local.
const CONVERSATIONS_PAGE_SIZE = 20
const CONTACTS_PAGE_SIZE = 30

const ActiveContactButton = memo(function ActiveContactButton({
  store,
  isActive,
  onSelect,
  onLongPress,
}) {
  const { isPressing, shouldSuppressClick, handlers } = useLongPress(() =>
    onLongPress(store),
  )
  const statusMessage = store.presenceNote ?? 'Desconectado'

  return (
    <button
      type="button"
      className={`active-contact ${isActive ? 'is-active' : ''} ${
        isPressing ? 'is-pressing' : ''
      } ${store.online ? '' : 'is-offline'}`.trim()}
      onClick={() => {
        if (shouldSuppressClick()) return
        onSelect(store)
      }}
      {...handlers}
      aria-label={`Abrir chat con ${store.name}, ${
        store.online
          ? 'en línea'
          : `${statusMessage}, ${formatLastSeen(store.lastSeen)}`
      }. Mantén presionado para bloquear.`}
      title="Mantén presionado para bloquear"
    >
      <ContactAvatar contact={store} size="sm" />

      <span className="active-contact__info">
        <span className="active-contact__name">{store.name}</span>
        <span
          className={`active-contact__presence ${
            store.online ? 'is-online' : 'is-offline'
          }`}
        >
          <span
            className={`presence-dot ${
              store.online ? 'is-online' : 'is-offline'
            }`}
            aria-hidden="true"
          />
          {store.online ? 'En línea' : statusMessage}
        </span>
        {!store.online && (
          <span className="active-contact__lastseen">
            {formatLastSeen(store.lastSeen)}
          </span>
        )}
      </span>
    </button>
  )
})

export default function ChatsPage({ active = true }) {
  const {
    activeConversationId,
    blockedUserIds,
    chatDecorations,
    closePanel,
    closeQuickStatus,
    conversations,
    currentUser,
    deleteConversation,
    followRequests,
    followStates,
    isBlocked,
    markAllChatsRead,
    mutedConversationIds,
    openChatForStore,
    openQuickStatus,
    openSearch,
    panel,
    quickStatusId,
    restrictedCarouselAuthorIds,
    seenStatusIds,
    selectConversation,
    showActiveUsers,
    showStatusSlider,
    statuses,
    stores,
  } = useApp()

  const [statusNow, setStatusNow] = useState(() => Date.now())
  const [pendingDeletion, setPendingDeletion] = useState(null)
  const [pendingChat, setPendingChat] = useState(null)
  const [decoratingChat, setDecoratingChat] = useState(null)
  const [pendingContact, setPendingContact] = useState(null)
  const [vetoedOpen, setVetoedOpen] = useState(false)
  const [visibleConversationCount, setVisibleConversationCount] = useState(
    CONVERSATIONS_PAGE_SIZE,
  )
  const [visibleContactCount, setVisibleContactCount] = useState(
    CONTACTS_PAGE_SIZE,
  )

  useEffect(() => {
    if (!active) return undefined

    // Al volver a la pestaña refresca la hora en el siguiente turno (sin
    // esperar al intervalo); mientras está oculta no se actualiza nada.
    const refreshTimer = window.setTimeout(
      () => setStatusNow(Date.now()),
      0,
    )
    const timer = window.setInterval(() => setStatusNow(Date.now()), 60000)

    return () => {
      window.clearTimeout(refreshTimer)
      window.clearInterval(timer)
    }
  }, [active])

  // El hilo del chat es el componente más pesado de la lista: se adelanta en
  // cuanto el navegador queda libre para que el primer toque sea inmediato.
  useEffect(
    () =>
      scheduleIdle(
        () => {
          preloadChatThread().catch(() => {})
        },
        { delay: 80, timeout: 1200 },
      ),
    [],
  )

  const loadedChatThread = getLoadedChatThread()

  const storesById = useMemo(
    () => new Map(stores.map((store) => [store.id, store])),
    [stores],
  )

  const sortedConversations = useMemo(
    () =>
      sortConversationsByRecent(conversations).filter((conversation) => {
        if (blockedUserIds.has(conversation.storeId)) return false

        const store = storesById.get(conversation.storeId)
        if (!store) return false

        return !isVetoedConnection(connectionForStore(store, followStates))
      }),
    [blockedUserIds, conversations, followStates, storesById],
  )

  const carouselStatuses = useMemo(
    () =>
      statuses
        .filter(
          (status) =>
            getStatusAuthorId(status) !== currentUser.id &&
            isStatusActive(status, statusNow) &&
            !restrictedCarouselAuthorIds.has(getStatusAuthorId(status)),
        )
        .sort(
          (first, second) =>
            new Date(second.createdAt).getTime() -
            new Date(first.createdAt).getTime(),
        ),
    [currentUser.id, restrictedCarouselAuthorIds, statuses, statusNow],
  )

  const carouselGroups = useMemo(
    () =>
      groupStatusesByAuthor(carouselStatuses)
        .map((group, index) => ({
          ...group,
          seen: group.statuses.every((status) => seenStatusIds.has(status.id)),
          order: index,
        }))
        .sort(
          (first, second) =>
            Number(first.seen) - Number(second.seen) ||
            first.order - second.order,
        ),
    [carouselStatuses, seenStatusIds],
  )

  const carouselSlides = useMemo(
    () =>
      carouselGroups.map((group) => ({
        ...group.latest,
        seen: group.seen,
        statusCount: group.statuses.length,
      })),
    [carouselGroups],
  )

  const sortedContacts = useMemo(
    () =>
      [...stores]
        .filter(
          (store) =>
            !blockedUserIds.has(store.id) &&
            !isVetoedConnection(connectionForStore(store, followStates)),
        )
        .sort(
          (first, second) =>
            Number(second.online) - Number(first.online) ||
            first.name.localeCompare(second.name, 'es'),
        ),
    [blockedUserIds, followStates, stores],
  )

  const onlineCount = sortedContacts.filter((store) => store.online).length

  const visibleContacts = sortedContacts.slice(0, visibleContactCount)
  const remainingContacts = sortedContacts.length - visibleContacts.length
  const visibleConversations = sortedConversations.slice(
    0,
    visibleConversationCount,
  )
  const remainingConversations =
    sortedConversations.length - visibleConversations.length

  const unreadMessageCount = useMemo(
    () =>
      sortedConversations.reduce(
        (total, conversation) =>
          total +
          conversation.messages.filter(
            (message) =>
              message.senderId !== currentUser.id && message.status !== 'read',
          ).length,
        0,
      ),
    [currentUser.id, sortedConversations],
  )

  const unreadTotalCount = unreadMessageCount

  const vetoedContactCount = useMemo(() => {
    const ids = new Set()

    followRequests.forEach((request) => {
      const id = request.profile?.id
      if (id && !blockedUserIds.has(id)) ids.add(id)
    })

    for (const conversation of conversations) {
      if (blockedUserIds.has(conversation.storeId)) continue

      const store = storesById.get(conversation.storeId)
      if (!store) continue

      const connection =
        store.connection ??
        followStates.get(store.id)?.state ??
        CONNECTION.accepted
      if (connection === CONNECTION.accepted) continue

      const hasVetoedMessages = conversation.messages.some(
        (message) => message.senderId !== currentUser.id,
      )
      if (hasVetoedMessages) ids.add(store.id)
    }

    return ids.size
  }, [
    blockedUserIds,
    conversations,
    currentUser.id,
    followRequests,
    followStates,
    storesById,
  ])

  const activeConversation =
    conversations.find(
      (conversation) => conversation.id === activeConversationId,
    ) ?? null

  const activeStore = activeConversation
    ? storesById.get(activeConversation.storeId) ?? null
    : null

  const hasActiveThread = Boolean(activeConversation && activeStore)
  const showCarousel =
    showStatusSlider && !hasActiveThread && carouselStatuses.length > 0

  const quickStatus =
    statuses.find((status) => status.id === quickStatusId) ?? null

  const pendingDeletionStore = pendingDeletion
    ? storesById.get(pendingDeletion.storeId) ?? null
    : null

  const pendingChatStore = pendingChat
    ? storesById.get(pendingChat.storeId) ?? null
    : null

  const decoratingStore = decoratingChat
    ? storesById.get(decoratingChat.storeId) ?? null
    : null

  function pickContact(storeId) {
    openChatForStore(storeId)
  }

  function handleDeleteConversation() {
    if (!pendingDeletion) return

    deleteConversation(pendingDeletion.id)
    setPendingDeletion(null)
  }

  const openChatOptions = useCallback((conversation) => {
    setPendingChat(conversation)
  }, [])

  function openDecoration(conversation) {
    setDecoratingChat(conversation)
    setPendingChat(null)
  }

  function openContactOptions(store) {
    setPendingChat(null)
    setPendingContact(store)
  }

  return (
    <div
      className={`chats-page ${
        showCarousel ? 'has-status-slider' : 'is-slider-hidden'
      }`}
    >
      {showCarousel && (
        <StatusSlider
          key={`${carouselSlides[0]?.id ?? 'status-slider'}-${
            carouselSlides.length
          }-${seenStatusIds.size}`}
          statuses={carouselSlides}
          active={active}
          paused={!active || Boolean(quickStatus)}
          onOpen={openQuickStatus}
        />
      )}

      <div
        className={`chats-layout ${hasActiveThread ? 'is-thread-open' : ''} ${
          showActiveUsers ? '' : 'is-actives-hidden'
        }`}
      >
        {showActiveUsers && (
          <aside className="actives-pane" aria-label="Usuarios activos">
            <div className="actives-head">
              <div className="actives-head__top">
                <h2>Activos</h2>
                <span className="actives-count">{onlineCount}</span>
              </div>
              <p>{onlineCount} en línea</p>
            </div>

            <div className="actives-scroll">
              <ul className="actives-list">
                {visibleContacts.map((store) => {
                  const isActive = activeStore?.id === store.id

                  return (
                    <li key={store.id}>
                      <ActiveContactButton
                        store={store}
                        isActive={isActive}
                        onSelect={openChatForStore}
                        onLongPress={setPendingContact}
                      />
                    </li>
                  )
                })}
                {remainingContacts > 0 && (
                  <li>
                    <button
                      type="button"
                      className="list-load-more list-load-more--compact"
                      onClick={() =>
                        setVisibleContactCount(
                          (count) => count + CONTACTS_PAGE_SIZE,
                        )
                      }
                    >
                      Ver más ({remainingContacts})
                    </button>
                  </li>
                )}
              </ul>
            </div>

            <div className="actives-foot">
              <button
                type="button"
                className="actives-search"
                onClick={openSearch}
                aria-label="Buscar usuarios de Fiun por @usuario"
                title="Buscar usuarios de Fiun por @usuario"
              >
                <UserSearch size={17} aria-hidden="true" />
              </button>
            </div>
            </aside>
        )}

        <section className="chat-pane" aria-label="Chats">
          {hasActiveThread ? (
            <Suspense
              fallback={
                <div
                  className="chat-thread-loading"
                  role="status"
                  aria-label="Abriendo chat"
                />
              }
            >
              {loadedChatThread ? (
                createElement(loadedChatThread, {
                  key: activeConversation.id,
                  conversation: activeConversation,
                  store: activeStore,
                  onBack: () => selectConversation(null),
                })
              ) : (
                <LazyChatThread
                  key={activeConversation.id}
                  conversation={activeConversation}
                  store={activeStore}
                  onBack={() => selectConversation(null)}
                />
              )}
            </Suspense>
          ) : (
            <>
              <header className="chat-pane__head">
                <div className="chat-pane__head-row">
                  <div>
                    <h2>Chat</h2>
                    <p>Tus conversaciones recientes</p>
                  </div>
                  <span
                    className={`chat-pane__count ${
                      unreadTotalCount > 0 ? 'is-unread' : ''
                    }`.trim()}
                    title={`${unreadTotalCount} ${
                      unreadTotalCount === 1
                        ? 'mensaje pendiente de leer'
                        : 'mensajes pendientes de leer'
                    }`}
                    aria-label={`${unreadTotalCount} ${
                      unreadTotalCount === 1
                        ? 'mensaje pendiente de leer'
                        : 'mensajes pendientes de leer'
                    }`}
                  >
                    {unreadTotalCount > 99 ? '99+' : unreadTotalCount}
                  </span>
                </div>
                <button
                  type="button"
                  className={`chat-pane__mark-read ${
                    unreadTotalCount > 0 ? 'is-active' : ''
                  }`.trim()}
                  onClick={markAllChatsRead}
                  disabled={unreadTotalCount === 0}
                  aria-label="Marcar todos los mensajes como leídos"
                  title={
                    unreadTotalCount > 0
                      ? 'Marcar todo como leído'
                      : 'No hay mensajes pendientes por leer'
                  }
                >
                  <CheckCheck size={15} aria-hidden="true" />
                  <span>Marcar todo como leído</span>
                </button>
              </header>

              <div className="chat-scroll">
                {sortedConversations.length === 0 ? (
                  vetoedContactCount > 0 ? (
                    <div className="chat-empty chat-empty--vetoed">
                      <span className="chat-empty__icon">
                        <ShieldAlert size={30} aria-hidden="true" />
                      </span>
                      <h3>Tus chats están en Vetados</h3>
                      <p>
                        Las solicitudes y los mensajes de personas que todavía
                        no aceptaste no aparecen en el chat principal.
                      </p>
                      <button
                        type="button"
                        className="chat-empty__vetoed-action"
                        onClick={() => setVetoedOpen(true)}
                      >
                        Abrir Vetados
                      </button>
                    </div>
                  ) : (
                    <div className="chat-empty">
                      <span className="chat-empty__icon">
                        <MessageCircle size={30} aria-hidden="true" />
                      </span>
                      <h3>Todavía no tienes chats</h3>
                      <p>
                        Toca <strong>CHAT</strong> y elige a quién quieres
                        escribir.
                      </p>
                    </div>
                  )
                ) : (
                  <ul className="chats-list">
                    {visibleConversations.map((conversation) => {
                      const store = storesById.get(conversation.storeId)

                      if (!store) return null

                      return (
                        <ConversationListItem
                          key={conversation.id}
                          conversation={conversation}
                          store={store}
                          decoration={chatDecorations[conversation.storeId]}
                          muted={mutedConversationIds.has(conversation.id)}
                          isActive={conversation.id === activeConversationId}
                          currentUserId={currentUser.id}
                          onSelect={selectConversation}
                          onLongPress={openChatOptions}
                        />
                      )
                    })}
                    {remainingConversations > 0 && (
                      <li>
                        <button
                          type="button"
                          className="list-load-more"
                          onClick={() =>
                            setVisibleConversationCount(
                              (count) => count + CONVERSATIONS_PAGE_SIZE,
                            )
                          }
                        >
                          Mostrar más chats ({remainingConversations})
                        </button>
                      </li>
                    )}
                  </ul>
                )}
              </div>
            </>
          )}

          {!hasActiveThread && (
            <button
              type="button"
              className="vetoed-fab"
              onClick={() => setVetoedOpen(true)}
              aria-label={`Abrir Vetados: solicitudes, mensajes y bloqueados${
                vetoedContactCount > 0
                  ? `, ${vetoedContactCount} pendientes`
                  : ''
              }`}
              title="Vetados"
            >
              <ShieldAlert size={20} aria-hidden="true" />
            </button>
          )}
        </section>

        {panel === 'contacts' && (
          <Suspense fallback={null}>
            <ContactPickerPanel
              onClose={closePanel}
              onPick={pickContact}
              onContactLongPress={setPendingContact}
            />
          </Suspense>
        )}

        {panel === 'statusRestrictions' && (
          <Suspense fallback={null}>
            <StatusCarouselRestrictions onClose={closePanel} />
          </Suspense>
        )}
      </div>

      {pendingChat && (
        <Sheet
          title="Opciones del chat"
          subtitle={pendingChatStore?.name ?? 'Conversación'}
          onClose={() => setPendingChat(null)}
          className="sheet--chat-actions"
        >
          <div className="sheet__body chat-actions-sheet">
            <p className="chat-actions-sheet__text">
              Elige qué quieres hacer con esta conversación. Mantén presionado
              cualquier contacto de la lista para bloquearlo.
            </p>

            <button
              type="button"
              className="chat-actions-sheet__item chat-actions-sheet__item--brand"
              onClick={() => openDecoration(pendingChat)}
            >
              <Palette size={18} aria-hidden="true" />
              <span>Decorar</span>
              <ChevronRight
                className="chat-actions-sheet__chevron"
                size={17}
                aria-hidden="true"
              />
            </button>

            {pendingChatStore && (
              <button
                type="button"
                className={`chat-actions-sheet__item ${
                  isBlocked(pendingChatStore.id)
                    ? 'chat-actions-sheet__item--success'
                    : 'chat-actions-sheet__item--danger'
                }`}
                onClick={() => openContactOptions(pendingChatStore)}
              >
                {isBlocked(pendingChatStore.id) ? (
                  <ShieldCheck size={18} aria-hidden="true" />
                ) : (
                  <Ban size={18} aria-hidden="true" />
                )}
                <span>
                  {isBlocked(pendingChatStore.id)
                    ? 'Desbloquear contacto'
                    : 'Bloquear contacto'}
                </span>
              </button>
            )}

            <button
              type="button"
              className="chat-actions-sheet__item chat-actions-sheet__item--danger"
              onClick={() => {
                setPendingDeletion(pendingChat)
                setPendingChat(null)
              }}
            >
              <Trash2 size={18} aria-hidden="true" />
              <span>Eliminar conversación</span>
            </button>

            <button
              type="button"
              className="chat-actions-sheet__item chat-actions-sheet__item--ghost"
              onClick={() => setPendingChat(null)}
            >
              <X size={18} aria-hidden="true" />
              <span>Cancelar</span>
            </button>
          </div>
        </Sheet>
      )}

      {pendingDeletion && (
        <Sheet
          title="Eliminar conversación"
          subtitle={pendingDeletionStore?.name ?? 'Conversación'}
          onClose={() => setPendingDeletion(null)}
          className="sheet--chat-actions"
        >
          <div className="sheet__body chat-actions-sheet">
            <p className="chat-actions-sheet__text">
              Se eliminarán todos los mensajes de esta conversación. Esta acción
              no se puede deshacer.
            </p>

            <button
              type="button"
              className="chat-actions-sheet__item chat-actions-sheet__item--danger"
              onClick={handleDeleteConversation}
            >
              <Trash2 size={18} aria-hidden="true" />
              <span>Eliminar conversación</span>
            </button>

            <button
              type="button"
              className="chat-actions-sheet__item chat-actions-sheet__item--ghost"
              onClick={() => setPendingDeletion(null)}
            >
              <X size={18} aria-hidden="true" />
              <span>Cancelar</span>
            </button>
          </div>
        </Sheet>
      )}

      {decoratingStore && (
        <Suspense fallback={null}>
          <ChatDecorSheet
            store={decoratingStore}
            onClose={() => setDecoratingChat(null)}
          />
        </Suspense>
      )}

      {pendingContact && (
        <Suspense fallback={null}>
          <ContactActionsSheet
            contact={pendingContact}
            onClose={() => setPendingContact(null)}
          />
        </Suspense>
      )}

      {vetoedOpen && (
        <Suspense fallback={null}>
          <VetoedPanel onClose={() => setVetoedOpen(false)} />
        </Suspense>
      )}

      {active && quickStatus && (
        <Suspense fallback={null}>
          <StatusQuickView
            key={quickStatus.id}
            status={quickStatus}
            statuses={carouselStatuses}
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
