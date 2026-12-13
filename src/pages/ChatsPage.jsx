import { useEffect, useMemo, useState } from 'react'
import {
  MessageCircle,
  Trash2,
  UserSearch,
  X,
} from 'lucide-react'
import ChatThread from '../components/ChatThread'
import ContactAvatar from '../components/ContactAvatar'
import ContactPickerPanel from '../components/ContactPickerPanel'
import ConversationListItem from '../components/ConversationListItem'
import Sheet from '../components/Sheet'
import StatusCarouselRestrictions from '../components/StatusCarouselRestrictions'
import StatusQuickView from '../components/StatusQuickView'
import StatusSlider from '../components/StatusSlider'
import { useApp } from '../context/AppContext'
import { sortConversationsByRecent } from '../utils/chat'
import { formatLastSeen } from '../utils/format'
import { getStatusAuthorId, groupStatusesByAuthor, isStatusActive } from '../utils/status'

export default function ChatsPage() {
  const {
    activeConversationId,
    closePanel,
    closeQuickStatus,
    conversations,
    currentUser,
    deleteConversation,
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

  useEffect(() => {
    const timer = window.setInterval(() => setStatusNow(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])

  const sortedConversations = useMemo(
    () => sortConversationsByRecent(conversations),
    [conversations],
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
      [...stores].sort(
        (first, second) =>
          Number(second.online) - Number(first.online) ||
          first.name.localeCompare(second.name, 'es'),
      ),
    [stores],
  )

  const onlineCount = stores.filter((store) => store.online).length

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

  const activeConversation =
    conversations.find(
      (conversation) => conversation.id === activeConversationId,
    ) ?? null

  const activeStore = activeConversation
    ? stores.find((store) => store.id === activeConversation.storeId) ?? null
    : null

  const hasActiveThread = Boolean(activeConversation && activeStore)
  const showCarousel =
    showStatusSlider && !hasActiveThread && carouselStatuses.length > 0

  const quickStatus =
    statuses.find((status) => status.id === quickStatusId) ?? null

  const pendingDeletionStore = pendingDeletion
    ? stores.find((store) => store.id === pendingDeletion.storeId) ?? null
    : null

  function pickContact(storeId) {
    openChatForStore(storeId)
  }

  function handleDeleteConversation() {
    if (!pendingDeletion) return

    deleteConversation(pendingDeletion.id)
    setPendingDeletion(null)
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
          paused={Boolean(quickStatus)}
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
                {sortedContacts.map((store) => {
                  const isActive = activeStore?.id === store.id
                  const statusMessage =
                    store.presenceNote ?? 'Desconectado'

                  return (
                    <li key={store.id}>
                      <button
                        type="button"
                        className={`active-contact ${
                          isActive ? 'is-active' : ''
                        } ${store.online ? '' : 'is-offline'}`}
                        onClick={() => openChatForStore(store.id)}
                        aria-label={`Abrir chat con ${store.name}, ${
                          store.online
                            ? 'en línea'
                            : `${statusMessage}, ${formatLastSeen(
                                store.lastSeen,
                              )}`
                        }`}
                      >
                        <ContactAvatar contact={store} size="sm" />

                        <span className="active-contact__info">
                          <span className="active-contact__name">
                            {store.name}
                          </span>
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
                    </li>
                  )
                })}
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
            <ChatThread
              key={activeConversation.id}
              conversation={activeConversation}
              store={activeStore}
              onBack={() => selectConversation(null)}
            />
          ) : (
            <>
              <header className="chat-pane__head">
                <div>
                  <h2>Chat</h2>
                  <p>Tus conversaciones recientes</p>
                </div>
                <span
                  className={`chat-pane__count ${
                    unreadMessageCount > 0 ? 'is-unread' : ''
                  }`.trim()}
                  title={`${unreadMessageCount} ${
                    unreadMessageCount === 1
                      ? 'mensaje pendiente de leer'
                      : 'mensajes pendientes de leer'
                  }`}
                  aria-label={`${unreadMessageCount} ${
                    unreadMessageCount === 1
                      ? 'mensaje pendiente de leer'
                      : 'mensajes pendientes de leer'
                  }`}
                >
                  {unreadMessageCount > 99 ? '99+' : unreadMessageCount}
                </span>
              </header>

              <div className="chat-scroll">
                {sortedConversations.length === 0 ? (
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
                ) : (
                  <ul className="chats-list">
                    {sortedConversations.map((conversation) => {
                      const store = stores.find(
                        (item) => item.id === conversation.storeId,
                      )

                      if (!store) return null

                      return (
                        <ConversationListItem
                          key={conversation.id}
                          conversation={conversation}
                          store={store}
                          isActive={conversation.id === activeConversationId}
                          currentUserId={currentUser.id}
                          onSelect={() => selectConversation(conversation.id)}
                          onLongPress={setPendingDeletion}
                        />
                      )
                    })}
                  </ul>
                )}
              </div>
            </>
          )}
        </section>

        {panel === 'contacts' && (
          <ContactPickerPanel onClose={closePanel} onPick={pickContact} />
        )}

        {panel === 'statusRestrictions' && (
          <StatusCarouselRestrictions onClose={closePanel} />
        )}
      </div>

      {pendingDeletion && (
        <Sheet
          title="Opciones del chat"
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

      {quickStatus && (
        <StatusQuickView
          key={quickStatus.id}
          status={quickStatus}
          statuses={carouselStatuses}
          onClose={closeQuickStatus}
          onOpenChat={(storeId) => {
            openChatForStore(storeId)
          }}
        />
      )}
    </div>
  )
}
