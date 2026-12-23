import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import {
  Ban,
  Check,
  ChevronRight,
  Inbox,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useBackOverlay } from '../hooks/useBackOverlay'
import { mapProfileToContact } from '../services/messaging'
import { CONNECTION } from '../services/follows'
import { connectionForStore, isVideoMessage } from '../utils/chat'
import { formatChatListTime } from '../utils/format'
import {
  presenceDotClass,
  presencePriority,
  presenceStateLabel,
  resolveContactPresence,
} from '../utils/presence'
import ContactAvatar from './ContactAvatar'
import Sheet from './Sheet'

const CONNECTION_LABEL = {
  [CONNECTION.pendingIn]: 'Solicitud recibida',
  [CONNECTION.pendingOut]: 'Esperando respuesta',
  [CONNECTION.rejected]: 'Solicitud eliminada',
  [CONNECTION.none]: 'Sin conexión',
}

function profileName(profile) {
  return (
    profile?.full_name?.trim() ||
    (profile?.username ? `@${profile.username}` : 'Alguien')
  )
}

function profileContact(profile, stores) {
  const stored = stores.find((store) => store.id === profile?.id)
  if (stored) return stored

  return (
    mapProfileToContact(profile) ?? {
      name: profileName(profile),
      photo: '',
      emoji: '?',
      accent: '#0b6fd1',
    }
  )
}

function messagePreview(message) {
  if (!message) return 'Sin mensajes todavía'
  if (message.kind === 'audio') return 'Nota de voz'
  if (message.kind === 'image') {
    return message.statusMeta?.mediaType === 'sticker' ? 'Sticker' : 'Foto'
  }
  if (message.kind === 'nudge') return 'Zumbido'
  if (isVideoMessage(message)) return 'Vídeo'
  return message.text || 'Mensaje'
}

function vetoedLabel(count) {
  return count === 1 ? '1 mensaje vetado' : `${count} mensajes vetados`
}

function canAcceptChat(chat) {
  if (chat.connection === CONNECTION.pendingIn) return true
  if (chat.connection === CONNECTION.rejected) return chat.direction !== 'out'
  return false
}

function BuddyAvatar({ contact }) {
  const presence = resolveContactPresence(contact)
  return (
    <span className="msn-buddy__avatar">
      <ContactAvatar contact={contact} size="md" />
      <span
        className={`msn-buddy__presence ${presenceDotClass(presence)}`}
        role="img"
        aria-label={presenceStateLabel(presence)}
        title={presenceStateLabel(presence)}
      />
    </span>
  )
}

function EmptyState({ icon: Icon, title, text }) {
  return (
    <div className="veto-empty msn-empty">
      <span className="veto-empty__icon">
        <Icon size={22} aria-hidden="true" />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  )
}

export default function VetoedPanel({ onClose }) {
  const {
    acceptFollowFromStore,
    acceptFollowRequest,
    blockedUsers,
    blockContact,
    conversations,
    currentUser,
    deleteFollowPermanently,
    followRequests,
    followStates,
    openChatForStore,
    rejectFollowRequest,
    showToast,
    stores,
    unblockContact,
  } = useApp()

  const [tab, setTab] = useState('solicitudes')
  const [confirming, setConfirming] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [confirmBlock, setConfirmBlock] = useState(null)
  const [busy, setBusy] = useState(false)
  const [deletingForever, setDeletingForever] = useState(false)
  const [blocking, setBlocking] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [unblockingId, setUnblockingId] = useState(null)
  const [actionsFor, setActionsFor] = useState(null)
  const actionsRef = useRef(null)
  const confirmingRef = useRef(null)
  const confirmDeleteRef = useRef(null)
  const confirmBlockRef = useRef(null)

  useBackOverlay(Boolean(actionsFor), () => setActionsFor(null), {
    kind: 'sheet',
    getElement: () => actionsRef.current,
  })

  useBackOverlay(
    Boolean(confirming),
    () => {
      if (!busy) setConfirming(null)
    },
    {
      kind: 'sheet',
      getElement: () => confirmingRef.current,
      canBack: () => !busy,
    },
  )

  useBackOverlay(
    Boolean(confirmDelete),
    () => {
      if (!deletingForever) setConfirmDelete(null)
    },
    {
      kind: 'sheet',
      getElement: () => confirmDeleteRef.current,
      canBack: () => !deletingForever,
    },
  )

  useBackOverlay(
    Boolean(confirmBlock),
    () => {
      if (!blocking) setConfirmBlock(null)
    },
    {
      kind: 'sheet',
      getElement: () => confirmBlockRef.current,
      canBack: () => !blocking,
    },
  )

  useEffect(() => {
    if (!actionsFor && !confirming && !confirmDelete && !confirmBlock) {
      return undefined
    }

    function handleKeyDown(event) {
      if (event.key !== 'Escape') return
      if (actionsFor) {
        setActionsFor(null)
        return
      }
      if (confirming && !busy) {
        setConfirming(null)
        return
      }
      if (confirmDelete && !deletingForever) {
        setConfirmDelete(null)
        return
      }
      if (confirmBlock && !blocking) {
        setConfirmBlock(null)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [
    actionsFor,
    blocking,
    busy,
    confirmBlock,
    confirmDelete,
    confirming,
    deletingForever,
  ])

  const blockedIds = useMemo(
    () => new Set(blockedUsers.map((contact) => contact.id)),
    [blockedUsers],
  )

  const requestItems = useMemo(
    () =>
      followRequests.map((request) => ({
        ...request,
        contact: profileContact(request.profile, stores),
        name: profileName(request.profile),
        username: request.profile?.username ?? null,
      })),
    [followRequests, stores],
  )

  const vetoedChats = useMemo(() => {
    const list = []

    for (const conversation of conversations) {
      const store = stores.find((item) => item.id === conversation.storeId)
      if (!store) continue
      if (blockedIds.has(store.id)) continue

      const connection = connectionForStore(store, followStates)
      if (connection === CONNECTION.accepted) continue

      const vetoedMessages = conversation.messages.filter(
        (message) => message.senderId !== currentUser.id,
      )
      if (vetoedMessages.length === 0) continue

      const lastMessage =
        conversation.messages[conversation.messages.length - 1] ?? null
      const stateEntry = followStates.get(store.id) ?? null

      list.push({
        conversation,
        store,
        connection,
        direction:
          stateEntry?.direction ??
          (connection === CONNECTION.pendingIn ? 'in' : null),
        requestId: stateEntry?.requestId ?? null,
        vetoedMessages,
        lastMessage,
        lastAt: lastMessage?.sentAt
          ? new Date(lastMessage.sentAt).getTime()
          : 0,
      })
    }

    return list.sort((first, second) => second.lastAt - first.lastAt)
  }, [blockedIds, conversations, currentUser.id, followStates, stores])

  const rejectedIncoming = useMemo(() => {
    const list = []

    for (const [storeId, stateEntry] of followStates.entries()) {
      if (!storeId || blockedIds.has(storeId)) continue
      if (stateEntry?.state !== CONNECTION.rejected) continue
      if (stateEntry?.direction === 'out') continue

      const store = stores.find((item) => item.id === storeId) ?? null
      const profile = stateEntry?.profile ?? null
      if (!store && !profile) continue

      const conversation =
        conversations.find((item) => item.storeId === storeId) ?? null
      const lastMessage =
        conversation?.messages?.[conversation.messages.length - 1] ?? null
      const contact = store ?? profileContact(profile, stores)

      list.push({
        store: store ?? contact,
        contact,
        name: store?.name ?? profileName(profile),
        username: store?.username ?? profile?.username ?? null,
        requestId: stateEntry?.requestId ?? null,
        direction: 'in',
        lastMessage,
        lastAt: lastMessage?.sentAt
          ? new Date(lastMessage.sentAt).getTime()
          : 0,
      })
    }

    return list.sort(
      (first, second) =>
        second.lastAt - first.lastAt ||
        presencePriority(resolveContactPresence(second.store)) -
          presencePriority(resolveContactPresence(first.store)) ||
        first.name.localeCompare(second.name, 'es'),
    )
  }, [blockedIds, conversations, followStates, stores])

  const suggestionCount = requestItems.length + rejectedIncoming.length
  const totalPending = requestItems.length + vetoedChats.length
  const heroSummary =
    totalPending === 0
      ? 'Todo al día'
      : totalPending === 1
        ? '1 pendiente'
        : `${totalPending} pendientes`

  function askAccept({ requestId, storeId, name, connection, direction }) {
    if (!requestId && !storeId) {
      showToast('Esta solicitud ya no está disponible.')
      return
    }

    if (connection === CONNECTION.pendingOut) {
      showToast(
        `${name} todavía no aceptó tu solicitud. Te avisaremos cuando responda.`,
      )
      return
    }

    if (connection === CONNECTION.rejected && direction === 'out') {
      showToast(
        `${name} rechazó tu solicitud. Vuelve a pedírsela desde Contactos.`,
      )
      return
    }

    if (connection === CONNECTION.none) {
      showToast(
        `Para conectar con ${name}, envíale una solicitud desde Contactos.`,
      )
      return
    }

    const mode =
      connection === CONNECTION.pendingIn && requestId ? 'request' : 'again'

    setConfirming({ requestId, storeId, name, mode })
  }

  async function handleConfirmAccept() {
    if ((!confirming?.requestId && !confirming?.storeId) || busy) return

    setBusy(true)
    try {
      const done =
        confirming.mode === 'request'
          ? await acceptFollowRequest(confirming.requestId)
          : await acceptFollowFromStore(confirming.storeId)

      if (done !== false) setConfirming(null)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteRequest(requestId) {
    if (deletingId) return

    setDeletingId(requestId)
    try {
      await rejectFollowRequest(requestId)
    } finally {
      setDeletingId(null)
    }
  }

  async function handleConfirmDeleteForever() {
    if (!confirmDelete?.storeId || deletingForever) return

    setDeletingForever(true)
    try {
      const done = await deleteFollowPermanently(confirmDelete.storeId)
      if (done !== false) setConfirmDelete(null)
    } finally {
      setDeletingForever(false)
    }
  }

  async function handleConfirmBlock() {
    if (!confirmBlock?.storeId || blocking) return

    setBlocking(true)
    try {
      const done = await blockContact(confirmBlock.storeId)
      if (done !== false) setConfirmBlock(null)
    } finally {
      setBlocking(false)
    }
  }

  async function handleUnblock(contactId) {
    if (unblockingId) return

    setUnblockingId(contactId)
    try {
      await unblockContact(contactId)
    } finally {
      setUnblockingId(null)
    }
  }

  function openChat(storeId) {
    onClose()
    openChatForStore(storeId)
  }

  function closeActions() {
    setActionsFor(null)
  }

  function openActions(kind, item, header) {
    setActionsFor({ ...header, kind, item })
  }

  /** Lista de acciones que se muestra en el menú flotante de cada tarjeta. */
  function buildActions(target) {
    if (!target) return []

    if (target.kind === 'request') {
      const request = target.item
      const canBlock = Boolean(request.profile?.id)

      return [
        {
          key: 'accept',
          label: 'Aceptar solicitud',
          icon: Check,
          tone: 'accept',
          onSelect: () => {
            closeActions()
            askAccept({
              requestId: request.id,
              storeId: request.profile?.id,
              name: request.name,
              connection: CONNECTION.pendingIn,
            })
          },
        },
        {
          key: 'block',
          label: 'Bloquear contacto',
          icon: Ban,
          tone: 'danger',
          separated: true,
          disabled: !canBlock,
          onSelect: () => {
            closeActions()
            setConfirmBlock({
              storeId: request.profile?.id,
              name: request.name,
            })
          },
        },
        {
          key: 'delete',
          label: 'Eliminar solicitud',
          icon: Trash2,
          tone: 'danger',
          disabled: deletingId === request.id,
          onSelect: () => {
            closeActions()
            handleDeleteRequest(request.id)
          },
        },
        {
          key: 'delete-forever',
          label: 'Eliminar definitivamente',
          icon: Trash2,
          tone: 'danger',
          disabled: !canBlock || deletingForever,
          onSelect: () => {
            closeActions()
            setConfirmDelete({
              storeId: request.profile?.id,
              name: request.name,
            })
          },
        },
      ]
    }

    if (target.kind === 'rejected') {
      const item = target.item

      return [
        {
          key: 'accept',
          label: 'Aceptar de nuevo',
          icon: RotateCcw,
          tone: 'accept',
          onSelect: () => {
            closeActions()
            askAccept({
              requestId: item.requestId,
              storeId: item.store.id,
              name: item.name,
              connection: CONNECTION.rejected,
              direction: item.direction,
            })
          },
        },
        ...(item.lastMessage
          ? [
              {
                key: 'open',
                label: 'Abrir chat',
                icon: MessageCircle,
                tone: 'primary',
                onSelect: () => {
                  closeActions()
                  openChat(item.store.id)
                },
              },
            ]
          : []),
        {
          key: 'block',
          label: 'Bloquear contacto',
          icon: Ban,
          tone: 'danger',
          separated: true,
          onSelect: () => {
            closeActions()
            setConfirmBlock({
              storeId: item.store.id,
              name: item.name,
            })
          },
        },
        {
          key: 'delete',
          label: 'Eliminar definitivamente',
          icon: Trash2,
          tone: 'danger',
          onSelect: () => {
            closeActions()
            setConfirmDelete({
              storeId: item.store.id,
              name: item.name,
            })
          },
        },
      ]
    }

    if (target.kind === 'chat') {
      const chat = target.item
      const acceptedAgain = chat.connection === CONNECTION.rejected
      const actions = []

      actions.push({
        key: 'accept',
        label: acceptedAgain ? 'Aceptar de nuevo' : 'Aceptar solicitud',
        icon: acceptedAgain ? RotateCcw : Check,
        tone: 'accept',
        onSelect: () => {
          closeActions()
          askAccept({
            requestId: chat.requestId,
            storeId: chat.store.id,
            name: chat.store.name,
            connection: chat.connection,
            direction: chat.direction,
          })
        },
      })

      actions.push({
        key: 'open',
        label: 'Abrir chat',
        icon: MessageCircle,
        tone: 'primary',
        onSelect: () => {
          closeActions()
          openChat(chat.store.id)
        },
      })

      actions.push({
        key: 'block',
        label: 'Bloquear contacto',
        icon: Ban,
        tone: 'danger',
        separated: true,
        onSelect: () => {
          closeActions()
          setConfirmBlock({
            storeId: chat.store.id,
            name: chat.store.name,
          })
        },
      })

      actions.push({
        key: 'delete',
        label: 'Eliminar definitivamente',
        icon: Trash2,
        tone: 'danger',
        onSelect: () => {
          closeActions()
          setConfirmDelete({
            storeId: chat.store.id,
            name: chat.store.name,
          })
        },
      })

      return actions
    }

    return []
  }

  function renderRequestCard(request, index) {
    return (
      <li
        className="msn-buddy msn-buddy--request"
        key={request.id}
        style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
      >
        <div className="msn-buddy__main">
          <BuddyAvatar contact={request.contact} />

          <div className="msn-buddy__info">
            <span className="msn-buddy__top">
              <strong className="msn-buddy__name">{request.name}</strong>
              <time className="msn-buddy__time">
                {formatChatListTime(request.createdAt)}
              </time>
            </span>
            <span className="msn-buddy__handle">
              {request.username ? `@${request.username}` : 'Nuevo contacto'}
            </span>
            <span className="msn-buddy__note">
              <Sparkles size={12} aria-hidden="true" />
              Quiere seguirte
            </span>
          </div>
        </div>

        <div className="msn-buddy__actions">
          <button
            type="button"
            className="msn-btn msn-btn--actions"
            onClick={() =>
              openActions('request', request, {
                name: request.name,
                contact: request.contact,
                meta: request.username
                  ? `@${request.username}`
                  : 'Solicitud de seguimiento',
              })
            }
            aria-haspopup="dialog"
            aria-expanded={actionsFor?.item === request}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
            Acciones
          </button>
        </div>
      </li>
    )
  }

  function renderRejectedCard(item, index) {
    return (
      <li
        className="msn-buddy msn-buddy--rejected"
        key={`rejected-${item.store.id}`}
        style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
      >
        <div className="msn-buddy__main">
          <BuddyAvatar contact={item.contact} />

          <div className="msn-buddy__info">
            <span className="msn-buddy__top">
              <strong className="msn-buddy__name">{item.name}</strong>
              {item.lastMessage && (
                <time className="msn-buddy__time">
                  {formatChatListTime(item.lastMessage.sentAt)}
                </time>
              )}
            </span>
            <span className="msn-buddy__handle">
              {item.username ? `@${item.username}` : 'Contacto'}
            </span>
            <span className="msn-buddy__note msn-buddy__note--muted">
              <RotateCcw size={12} aria-hidden="true" />
              Solicitud eliminada · puedes aceptarla de nuevo
            </span>
          </div>
        </div>

        <div className="msn-buddy__actions">
          <button
            type="button"
            className="msn-btn msn-btn--actions"
            onClick={() =>
              openActions('rejected', item, {
                name: item.name,
                contact: item.contact,
                meta: item.username
                  ? `@${item.username} · Solicitud eliminada`
                  : 'Solicitud eliminada',
              })
            }
            aria-haspopup="dialog"
            aria-expanded={actionsFor?.item === item}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
            Acciones
          </button>
        </div>
      </li>
    )
  }

  function renderChatCard(chat, index) {
    const ownLastMessage = chat.lastMessage?.senderId === currentUser.id
    const preview = messagePreview(chat.lastMessage)

    return (
      <li
        className={`msn-buddy msn-buddy--chat is-${chat.connection}`}
        key={chat.conversation.id}
        style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
      >
        <button
          type="button"
          className="msn-buddy__main msn-buddy__main--button"
          onClick={() => openChat(chat.store.id)}
          aria-label={`Abrir chat con ${chat.store.name}`}
        >
          <BuddyAvatar contact={chat.store} />

          <span className="msn-buddy__info">
            <span className="msn-buddy__top">
              <strong className="msn-buddy__name">{chat.store.name}</strong>
              <time className="msn-buddy__time">
                {formatChatListTime(chat.lastMessage?.sentAt)}
              </time>
            </span>
            <span className="msn-buddy__preview">
              {ownLastMessage ? 'Tú: ' : ''}
              {preview}
            </span>
            <span className="msn-buddy__meta">
              <MessageCircle size={11} aria-hidden="true" />
              {vetoedLabel(chat.vetoedMessages.length)}
            </span>
          </span>

          <ChevronRight
            className="msn-buddy__chevron"
            size={17}
            aria-hidden="true"
          />
        </button>

        <div className="msn-buddy__actions">
          {!canAcceptChat(chat) && (
            <span className={`msn-state is-${chat.connection}`}>
              {CONNECTION_LABEL[chat.connection] ?? 'Sin conexión'}
            </span>
          )}

          <button
            type="button"
            className="msn-btn msn-btn--actions"
            onClick={() =>
              openActions('chat', chat, {
                name: chat.store.name,
                contact: chat.store,
                meta: CONNECTION_LABEL[chat.connection] ?? 'Conversación',
              })
            }
            aria-haspopup="dialog"
            aria-expanded={actionsFor?.item === chat}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
            Acciones
          </button>
        </div>
      </li>
    )
  }

  return (
    <>
      <Sheet
        title="Vetados"
        subtitle="Tu lista de contactos que esperan respuesta"
        onClose={onClose}
        className="sheet--vetoed msn-sheet"
        escapeDisabled={Boolean(
          actionsFor || confirming || confirmDelete || confirmBlock,
        )}
      >
        <div className="sheet__body vetoed-panel msn-veto">
          <div className="msn-veto__bar">
            <span className="msn-veto__logo" aria-hidden="true">
              <Users size={17} />
            </span>
            <div className="msn-veto__brand">
              <strong>Fiun Messenger</strong>
              <span>
                {heroSummary} · {blockedUsers.length}{' '}
                {blockedUsers.length === 1 ? 'bloqueado' : 'bloqueados'}
              </span>
            </div>
            <span
              className={`msn-veto__signal ${
                totalPending > 0 ? 'is-live' : ''
              }`.trim()}
            >
              <span className="msn-veto__signal-dot" aria-hidden="true" />
              {totalPending > 0 ? 'En espera' : 'Al día'}
            </span>
          </div>

          <div
            className="msn-veto__tabs"
            role="tablist"
            aria-label="Secciones de vetados"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'solicitudes'}
              className={`msn-veto__tab ${
                tab === 'solicitudes' ? 'is-active' : ''
              }`.trim()}
              onClick={() => setTab('solicitudes')}
            >
              <UserPlus size={15} aria-hidden="true" />
              <span>Solicitudes</span>
              {suggestionCount > 0 && (
                <span className="msn-veto__tab-count">{suggestionCount}</span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'mensajes'}
              className={`msn-veto__tab ${
                tab === 'mensajes' ? 'is-active' : ''
              }`.trim()}
              onClick={() => setTab('mensajes')}
            >
              <MessageCircle size={15} aria-hidden="true" />
              <span>Mensajes</span>
              {vetoedChats.length > 0 && (
                <span className="msn-veto__tab-count">
                  {vetoedChats.length}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'bloqueados'}
              className={`msn-veto__tab ${
                tab === 'bloqueados' ? 'is-active' : ''
              }`.trim()}
              onClick={() => setTab('bloqueados')}
            >
              <Ban size={15} aria-hidden="true" />
              <span>Bloqueados</span>
              {blockedUsers.length > 0 && (
                <span className="msn-veto__tab-count">
                  {blockedUsers.length}
                </span>
              )}
            </button>
          </div>

          <div className="msn-veto__content" key={tab}>
            {tab === 'solicitudes' && (
              <>
                <section className="msn-section">
                  <div className="msn-section__head">
                    <h3>
                      Solicitudes no aceptadas
                      {requestItems.length > 0 && (
                        <span className="msn-section__count">
                          {requestItems.length}
                        </span>
                      )}
                    </h3>
                    <p>
                      Personas que quieren seguirte. Puedes aceptarlas o
                      eliminarlas si no te interesan.
                    </p>
                  </div>

                  {requestItems.length === 0 ? (
                    <EmptyState
                      icon={Inbox}
                      title="Sin solicitudes pendientes"
                      text="Cuando alguien quiera seguirte, su solicitud aparecerá aquí."
                    />
                  ) : (
                    <ul className="msn-list">
                      {requestItems.map(renderRequestCard)}
                    </ul>
                  )}
                </section>

                {rejectedIncoming.length > 0 && (
                  <section className="msn-section">
                    <div className="msn-section__head">
                      <h3>
                        Por si te arrepientes
                        <span className="msn-section__count">
                          {rejectedIncoming.length}
                        </span>
                      </h3>
                      <p>
                        Solicitudes que eliminaste. Puedes recuperarlas y
                        aceptarlas desde aquí.
                      </p>
                    </div>

                    <ul className="msn-list">
                      {rejectedIncoming.map(renderRejectedCard)}
                    </ul>
                  </section>
                )}
              </>
            )}

            {tab === 'mensajes' && (
              <section className="msn-section">
                <div className="msn-section__head">
                  <h3>
                    Mensajes vetados
                    {vetoedChats.length > 0 && (
                      <span className="msn-section__count">
                        {vetoedChats.length}
                      </span>
                    )}
                  </h3>
                  <p>
                    Conversaciones de personas que todavía no aceptaste.
                    Acepta la solicitud para que pasen a tu chat principal.
                  </p>
                </div>

                {vetoedChats.length === 0 ? (
                  <EmptyState
                    icon={MessageCircle}
                    title="No hay mensajes vetados"
                    text="Los mensajes de personas que no aceptaste aparecerán aquí."
                  />
                ) : (
                  <ul className="msn-list">
                    {vetoedChats.map(renderChatCard)}
                  </ul>
                )}
              </section>
            )}

            {tab === 'bloqueados' && (
              <section className="msn-section">
                <div className="msn-section__head">
                  <h3>
                    Contactos bloqueados
                    {blockedUsers.length > 0 && (
                      <span className="msn-section__count">
                        {blockedUsers.length}
                      </span>
                    )}
                  </h3>
                  <p>
                    No pueden enviarte solicitudes ni ver tus estados. Puedes
                    desbloquearlos cuando quieras.
                  </p>
                </div>

                {blockedUsers.length === 0 ? (
                  <EmptyState
                    icon={Ban}
                    title="No has bloqueado a nadie"
                    text="Mantén presionado un contacto en la pantalla principal para bloquearlo."
                  />
                ) : (
                  <ul className="msn-list">
                    {blockedUsers.map((contact, index) => (
                      <li
                        className="msn-buddy msn-buddy--blocked"
                        key={contact.id}
                        style={{
                          animationDelay: `${Math.min(index, 8) * 40}ms`,
                        }}
                      >
                        <div className="msn-buddy__main">
                          <span className="msn-buddy__avatar">
                            <ContactAvatar contact={contact} size="md" />
                            <span
                              className="msn-buddy__presence is-blocked"
                              aria-hidden="true"
                            />
                          </span>

                          <div className="msn-buddy__info">
                            <span className="msn-buddy__top">
                              <strong className="msn-buddy__name">
                                {contact.name}
                              </strong>
                            </span>
                            <span className="msn-buddy__note msn-buddy__note--danger">
                              <Ban size={12} aria-hidden="true" />
                              Bloqueado · no puede enviarte solicitudes
                            </span>
                          </div>
                        </div>

                        <div className="msn-buddy__actions">
                          <button
                            type="button"
                            className="msn-btn msn-btn--unblock"
                            onClick={() => handleUnblock(contact.id)}
                            disabled={unblockingId === contact.id}
                          >
                            {unblockingId === contact.id ? (
                              <Loader2
                                size={15}
                                className="veto-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <ShieldCheck size={15} aria-hidden="true" />
                            )}
                            {unblockingId === contact.id
                              ? 'Desbloqueando…'
                              : 'Desbloquear'}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        </div>
      </Sheet>

      {actionsFor && (
        <div
          ref={actionsRef}
          className="veto-confirm-backdrop msn-actions-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeActions()
          }}
        >
          <section
            className="msn-actions-menu"
            role="dialog"
            aria-modal="true"
            aria-label={`Acciones para ${actionsFor.name}`}
          >
            <header className="msn-actions-menu__head">
              <span className="msn-actions-menu__avatar">
                <ContactAvatar contact={actionsFor.contact} size="sm" />
              </span>
              <span className="msn-actions-menu__copy">
                <strong>{actionsFor.name}</strong>
                <small>{actionsFor.meta}</small>
              </span>
              <button
                type="button"
                className="msn-actions-menu__close"
                onClick={closeActions}
                aria-label="Cerrar acciones"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div className="msn-actions-menu__list">
              {buildActions(actionsFor).map((action) => {
                const Icon = action.icon

                return (
                  <Fragment key={action.key}>
                    {action.separated && (
                      <span
                        className="msn-actions-menu__sep"
                        aria-hidden="true"
                      />
                    )}

                    <button
                      type="button"
                      className={`msn-actions-menu__item ${
                        action.tone ? `is-${action.tone}` : ''
                      }`.trim()}
                      onClick={action.onSelect}
                      disabled={action.disabled}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span className="msn-actions-menu__label">
                        {action.label}
                      </span>
                    </button>
                  </Fragment>
                )
              })}
            </div>
          </section>
        </div>
      )}

      {confirming && (
        <div
          ref={confirmingRef}
          className="veto-confirm-backdrop msn-confirm-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setConfirming(null)
            }
          }}
        >
          <section
            className="veto-confirm msn-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="veto-confirm-title"
            aria-describedby="veto-confirm-text"
          >
            <span className="veto-confirm__icon" aria-hidden="true">
              {confirming.mode === 'again' ? (
                <RotateCcw size={22} />
              ) : (
                <UserPlus size={22} />
              )}
            </span>

            <h3 id="veto-confirm-title">
              {confirming.mode === 'again'
                ? '¿Aceptar de nuevo?'
                : '¿Aceptar la solicitud?'}
            </h3>
            <p id="veto-confirm-text">
              <strong>{confirming.name}</strong> podrá chatear contigo,
              enviarte zumbidos y ver tus estados. Sus mensajes vetados pasarán
              a tu chat normal.
            </p>

            <div className="veto-confirm__actions">
              <button
                type="button"
                className="veto-confirm__cancel"
                onClick={() => setConfirming(null)}
                disabled={busy}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="veto-confirm__accept"
                onClick={handleConfirmAccept}
                disabled={busy}
              >
                {busy ? (
                  <Loader2
                    size={16}
                    className="veto-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Check size={16} aria-hidden="true" />
                )}
                {busy
                  ? 'Aceptando…'
                  : confirming.mode === 'again'
                    ? 'Sí, aceptar de nuevo'
                    : 'Sí, aceptar'}
              </button>
            </div>
          </section>
        </div>
      )}
      {confirmDelete && (
        <div
          ref={confirmDeleteRef}
          className="veto-confirm-backdrop msn-confirm-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deletingForever) {
              setConfirmDelete(null)
            }
          }}
        >
          <section
            className="veto-confirm msn-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="veto-delete-title"
            aria-describedby="veto-delete-text"
          >
            <span
              className="veto-confirm__icon veto-confirm__icon--danger"
              aria-hidden="true"
            >
              <Trash2 size={22} />
            </span>

            <h3 id="veto-delete-title">¿Eliminar definitivamente?</h3>
            <p id="veto-delete-text">
              Se borrará la solicitud de <strong>{confirmDelete.name}</strong>.
              No podrás recuperarla ni aceptarla de nuevo; necesitarás que te
              envíe otra solicitud.
            </p>

            <div className="veto-confirm__actions">
              <button
                type="button"
                className="veto-confirm__cancel"
                onClick={() => setConfirmDelete(null)}
                disabled={deletingForever}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="veto-confirm__accept veto-confirm__accept--danger"
                onClick={handleConfirmDeleteForever}
                disabled={deletingForever}
              >
                {deletingForever ? (
                  <Loader2
                    size={16}
                    className="veto-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Trash2 size={16} aria-hidden="true" />
                )}
                {deletingForever ? 'Eliminando…' : 'Sí, eliminar'}
              </button>
            </div>
          </section>
        </div>
      )}

      {confirmBlock && (
        <div
          ref={confirmBlockRef}
          className="veto-confirm-backdrop msn-confirm-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !blocking) {
              setConfirmBlock(null)
            }
          }}
        >
          <section
            className="veto-confirm msn-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="veto-block-title"
            aria-describedby="veto-block-text"
          >
            <span
              className="veto-confirm__icon veto-confirm__icon--danger"
              aria-hidden="true"
            >
              <Ban size={22} />
            </span>

            <h3 id="veto-block-title">¿Bloquear a {confirmBlock.name}?</h3>
            <p id="veto-block-text">
              No podrá volver a enviarte solicitudes ni ver tus estados. Puedes
              desbloquearlo cuando quieras desde la pestaña Bloqueados.
            </p>

            <div className="veto-confirm__actions">
              <button
                type="button"
                className="veto-confirm__cancel"
                onClick={() => setConfirmBlock(null)}
                disabled={blocking}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="veto-confirm__accept veto-confirm__accept--danger"
                onClick={handleConfirmBlock}
                disabled={blocking}
              >
                {blocking ? (
                  <Loader2
                    size={16}
                    className="veto-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Ban size={16} aria-hidden="true" />
                )}
                {blocking ? 'Bloqueando…' : 'Sí, bloquear'}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
