import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  BellRing,
  EllipsisVertical,
  FileAudio,
  Forward,
  Images,
  ListChecks,
  Loader2,
  MapPin,
  Mic,
  Palette,
  Paperclip,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Smile,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import useVoiceRecorder from '../hooks/useVoiceRecorder'
import { getChatBackground } from '../config/chatBackgrounds'
import { MESSAGE_REACTIONS } from '../config/messageReactions'
import { formatAudioTime } from '../utils/audio'
import {
  PRESENCE_LABELS,
  groupMessagesByDay,
  messagePreview,
  resolvePresence,
} from '../utils/chat'
import { formatTime, normalizeText } from '../utils/format'
import AudioMessagePlayer from './AudioMessagePlayer'
import ChatBackgroundArt from './ChatBackgroundArt'
import ContactAvatar from './ContactAvatar'
import MessageBubble from './MessageBubble'
import MessagePreview from './MessagePreview'
import Sheet from './Sheet'

const ChatBackgroundSheet = lazy(() => import('./ChatBackgroundSheet'))
const ForwardSheet = lazy(() => import('./ForwardSheet'))
const ImageLightbox = lazy(() => import('./ImageLightbox'))

// Ventana visible inicial de mensajes: los más antiguos se cargan al pedirlo.
const MESSAGE_PAGE_SIZE = 40

function vetoedBody(message) {
  if (message.kind === 'audio') return 'Nota de voz'
  if (message.kind === 'image') return 'Foto'
  if (message.kind === 'nudge') return 'Zumbido'
  return messagePreview(message)
}

/** Texto legible de un mensaje para la búsqueda y los resultados. */
function searchMessageText(message) {
  if (message.kind === 'audio') return 'Nota de voz'
  if (message.kind === 'image') return 'Foto'
  if (message.kind === 'nudge') return 'Zumbido'
  if (message.kind === 'file') return messagePreview(message)
  return String(message.text ?? '')
}

function searchableMessageText(message, ...extra) {
  return normalizeText(
    [searchMessageText(message), message.kind ?? '', ...extra].join(' '),
  )
}

const QUICK_EMOJIS = [
  '😀',
  '😄',
  '😁',
  '😊',
  '😉',
  '😜',
  '😝',
  '🤪',
  '🥳',
  '😍',
  '😘',
  '🤗',
  '😎',
  '🤩',
  '😂',
  '🤭',
  '😇',
  '🙃',
  '🫶',
  '👋',
  '👍',
  '👏',
  '🙌',
  '💪',
  '🎉',
  '❤️',
  '💙',
  '🔥',
  '⭐',
  '🌟',
  '🍀',
  '🌙',
]

export default function ChatThread({ conversation, store, onBack }) {
  const {
    acceptFollowFromStore,
    acceptFollowRequest,
    blockContact,
    chatDecorations,
    clearConversationMessages,
    currentUser,
    deleteMessages,
    deleteMessagesForEveryone,
    followStates,
    forwardMessage,
    markChatRead,
    mutedConversationIds,
    reactToMessage,
    rejectFollowRequest,
    remoteChatsEnabled,
    sendAudioMessage,
    sendImageMessage,
    sendMessage,
    sendNudge,
    showToast,
    toggleConversationMute,
  } = useApp()
  const [draft, setDraft] = useState('')
  const [preview, setPreview] = useState(null)
  const [viewerMessageId, setViewerMessageId] = useState(null)
  const [vetoedOpen, setVetoedOpen] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [locating, setLocating] = useState(false)
  const [replyTarget, setReplyTarget] = useState(null)
  const [actionsMessage, setActionsMessage] = useState(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedMessageIds, setSelectedMessageIds] = useState(
    () => new Set(),
  )
  const [deletingSelected, setDeletingSelected] = useState(false)
  const [forwardTarget, setForwardTarget] = useState(null)
  const [highlightedMessageId, setHighlightedMessageId] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [mediaOpen, setMediaOpen] = useState(false)
  const [customizeOpen, setCustomizeOpen] = useState(false)
  const [confirmAction, setConfirmAction] = useState(null)
  const [messageWindow, setMessageWindow] = useState(MESSAGE_PAGE_SIZE)
  const bodyRef = useRef(null)
  const inputRef = useRef(null)
  const imageInputRef = useRef(null)
  const emojiPanelRef = useRef(null)
  const emojiButtonRef = useRef(null)
  const emojiFieldButtonRef = useRef(null)
  const menuRef = useRef(null)
  const menuButtonRef = useRef(null)
  const searchInputRef = useRef(null)
  const highlightTimerRef = useRef(0)
  const hasDraft = Boolean(draft.trim())
  const isMuted = mutedConversationIds.has(conversation.id)
  const chatBackground = getChatBackground(
    chatDecorations[store.id]?.backgroundId,
  )

  const connection = store.connection ?? 'accepted'
  const connected = connection === 'accepted'
  const followState = followStates.get(store.id) ?? null
  const requestId = followState?.requestId ?? null
  const canAcceptRelation =
    connection === 'pending_in' ||
    (connection === 'rejected' && followState?.direction !== 'out')

  const peerMessages = conversation.messages.filter(
    (message) => message.senderId !== currentUser.id,
  )
  const vetoed = connected ? [] : peerMessages
  const visibleMessages = useMemo(
    () =>
      connected
        ? conversation.messages
        : conversation.messages.filter(
            (message) => message.senderId === currentUser.id,
          ),
    [connected, conversation.messages, currentUser.id],
  )
  const messagesById = useMemo(
    () => new Map(conversation.messages.map((message) => [message.id, message])),
    [conversation.messages],
  )
  const renderedMessages = useMemo(
    () =>
      visibleMessages.length > messageWindow
        ? visibleMessages.slice(-messageWindow)
        : visibleMessages,
    [messageWindow, visibleMessages],
  )
  const olderMessageCount = visibleMessages.length - renderedMessages.length
  const hasOlderMessages = olderMessageCount > 0
  const messageGroups = useMemo(
    () => groupMessagesByDay(renderedMessages),
    [renderedMessages],
  )
  const selectableMessageIds = useMemo(
    () => visibleMessages.map((message) => message.id),
    [visibleMessages],
  )
  const selectedCount = selectedMessageIds.size
  const selectedMessages = useMemo(
    () =>
      visibleMessages.filter((message) =>
        selectedMessageIds.has(message.id),
      ),
    [selectedMessageIds, visibleMessages],
  )
  const selectedOwnCount = selectedMessages.filter(
    (message) =>
      message.senderId === currentUser.id &&
      !message.pending &&
      !message.failed,
  ).length
  const allSelectedAreOwn =
    selectedCount > 0 && selectedOwnCount === selectedMessages.length
  const canDeleteForEveryone = Boolean(
    remoteChatsEnabled && allSelectedAreOwn,
  )
  const deleteForEveryoneHint = !remoteChatsEnabled
    ? 'Solo disponible en chats sincronizados con tu cuenta.'
    : !allSelectedAreOwn
      ? 'Solo puedes eliminar para todos tus propios mensajes ya enviados.'
      : ''
  const allMessagesSelected =
    selectableMessageIds.length > 0 &&
    selectableMessageIds.every((id) => selectedMessageIds.has(id))
  const mediaMessages = useMemo(
    () =>
      visibleMessages.filter(
        (message) => message.kind === 'image' && message.attachmentUrl,
      ),
    [visibleMessages],
  )
  const mediaItems = useMemo(
    () =>
      mediaMessages.map((message) => {
        const own = message.senderId === currentUser.id

        return {
          id: message.id,
          src: message.attachmentUrl,
          alt: own ? 'Foto enviada' : `Foto enviada por ${store.name}`,
          title: own ? 'Tú' : store.name,
          subtitle: formatTime(message.sentAt),
          message,
        }
      }),
    [currentUser.id, mediaMessages, store.name],
  )
  const voiceMessages = useMemo(
    () =>
      visibleMessages.filter(
        (message) => message.kind === 'audio' && message.attachmentUrl,
      ),
    [visibleMessages],
  )
  const searchResults = useMemo(() => {
    const query = normalizeText(searchQuery)
    if (!query) return []

    return [...visibleMessages]
      .reverse()
      .filter((message) =>
        searchableMessageText(
          message,
          message.senderId === currentUser.id ? 'tú' : store.name,
        ).includes(query),
      )
      .slice(0, 80)
  }, [currentUser.id, searchQuery, store.name, visibleMessages])
  const viewerIndex = mediaItems.findIndex(
    (item) => item.id === viewerMessageId,
  )
  const viewerItem = viewerIndex >= 0 ? mediaItems[viewerIndex] : null
  const viewerReaction =
    viewerItem?.message?.reactions?.find(
      (reaction) => reaction.userId === currentUser.id,
    )?.emoji ?? null
  const actionsReaction =
    actionsMessage?.reactions?.find(
      (reaction) => reaction.userId === currentUser.id,
    )?.emoji ?? null

  const lockText =
    connection === 'pending_out'
      ? `Esperando que ${store.name} acepte tu solicitud.`
      : connection === 'pending_in'
        ? `${store.name} quiere seguirte.`
        : connection === 'rejected'
          ? followState?.direction === 'in'
            ? `Eliminaste la solicitud de ${store.name}.`
            : `${store.name} no aceptó tu solicitud.`
          : `Aún no sigues a ${store.name}.`

  const voice = useVoiceRecorder({
    onSend: async (file, durationMs) => {
      const replyToId = replyTarget?.id ?? null
      const sent = await sendAudioMessage(conversation.id, {
        file,
        durationMs,
        replyToId,
      })

      if (sent) setReplyTarget(null)
      return sent
    },
    onError: showToast,
  })

  const voiceActive = voice.status !== 'idle'

  useEffect(() => {
    if (!emojiOpen) return undefined

    function handlePointerDown(event) {
      if (emojiPanelRef.current?.contains(event.target)) return
      if (emojiButtonRef.current?.contains(event.target)) return
      if (emojiFieldButtonRef.current?.contains(event.target)) return
      setEmojiOpen(false)
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') setEmojiOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [emojiOpen])

  useEffect(() => {
    if (!menuOpen) return undefined

    function handlePointerDown(event) {
      if (menuRef.current?.contains(event.target)) return
      if (menuButtonRef.current?.contains(event.target)) return
      setMenuOpen(false)
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') setMenuOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!searchOpen) return undefined

    const frame = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus()
    })

    function handleKeyDown(event) {
      if (event.key !== 'Escape') return
      setSearchOpen(false)
      setSearchQuery('')
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [searchOpen])

  useEffect(() => {
    function markIfVisible() {
      if (!connected) return
      if (document.visibilityState !== 'visible') return
      if (
        !conversation.messages.some(
          (message) => message.senderId !== currentUser.id,
        )
      ) {
        return
      }

      markChatRead(conversation.id)
    }

    markIfVisible()
    document.addEventListener('visibilitychange', markIfVisible)
    window.addEventListener('focus', markIfVisible)

    return () => {
      document.removeEventListener('visibilitychange', markIfVisible)
      window.removeEventListener('focus', markIfVisible)
    }
  }, [
    connected,
    conversation.id,
    conversation.messages,
    currentUser.id,
    markChatRead,
  ])

  useEffect(() => {
    const body = bodyRef.current
    if (!body) return undefined

    const frame = window.requestAnimationFrame(() => {
      body.scrollTop = body.scrollHeight
    })

    return () => window.cancelAnimationFrame(frame)
  }, [conversation.id, visibleMessages.length])

  useEffect(
    () => () => window.clearTimeout(highlightTimerRef.current),
    [],
  )

  // Al abrir el teclado la vista se encoge: mantenemos el último mensaje visible.
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return undefined

    let frame = 0
    let timer = 0

    function pinToBottom() {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      frame = window.requestAnimationFrame(() => {
        body.scrollTop = body.scrollHeight
      })
      timer = window.setTimeout(() => {
        body.scrollTop = body.scrollHeight
      }, 180)
    }

    const viewport = window.visualViewport
    window.addEventListener('resize', pinToBottom)
    viewport?.addEventListener('resize', pinToBottom)

    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      window.removeEventListener('resize', pinToBottom)
      viewport?.removeEventListener('resize', pinToBottom)
    }
  }, [])

  function handleSubmit(event) {
    event.preventDefault()

    if (!draft.trim()) return

    sendMessage(conversation.id, draft, {
      replyToId: replyTarget?.id ?? null,
    })
    setDraft('')
    setReplyTarget(null)
  }

  function insertEmoji(emoji) {
    const input = inputRef.current
    const start = input?.selectionStart ?? draft.length
    const end = input?.selectionEnd ?? draft.length
    const nextDraft = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`

    setDraft(nextDraft)
    setEmojiOpen(false)
    window.requestAnimationFrame(() => {
      input?.focus()
      const position = start + emoji.length
      input?.setSelectionRange(position, position)
    })
  }

  function handlePickImage() {
    if (uploadingImage) return
    imageInputRef.current?.click()
  }

  function startVoice() {
    setEmojiOpen(false)
    voice.start()
  }

  async function handleImageChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) return

    const replyToId = replyTarget?.id ?? null

    setUploadingImage(true)
    try {
      const sent = await sendImageMessage(conversation.id, file, {
        replyToId,
      })
      if (sent) setReplyTarget(null)
    } finally {
      setUploadingImage(false)
    }
  }

  function handleLocation() {
    if (locating) return

    if (!navigator.geolocation) {
      showToast('Este dispositivo no permite compartir la ubicación.')
      return
    }

    const replyToId = replyTarget?.id ?? null

    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords
        const lat = latitude.toFixed(5)
        const lng = longitude.toFixed(5)
        const url = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`

        setLocating(false)
        sendMessage(conversation.id, `📍 Ubicación compartida\n${url}`, {
          replyToId,
        })
        if (replyToId) setReplyTarget(null)
      },
      () => {
        setLocating(false)
        showToast(
          'No se pudo obtener tu ubicación. Revisa los permisos del dispositivo.',
        )
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }

  function openMessageActions(message) {
    if (!message) return
    setEmojiOpen(false)
    setActionsMessage(message)
  }

  function startReply(message) {
    if (!message) return

    if (message.pending || message.failed) {
      showToast('Espera a que el mensaje se envíe antes de responderlo.')
      return
    }

    setActionsMessage(null)
    setEmojiOpen(false)
    setReplyTarget(message)
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }

  function startForward(message) {
    if (!message) return

    if (message.kind === 'nudge') {
      showToast('Los zumbidos no se pueden reenviar.')
      return
    }

    // Si el mensaje reenvía una respuesta, conservamos la cita para que se
    // entienda el contexto en la conversación de destino.
    const quoted = message.replyToId
      ? (messagesById.get(message.replyToId) ?? null)
      : null
    const inheritedQuote =
      !quoted && message.forwardQuote ? message.forwardQuote : null

    setActionsMessage(null)
    setEmojiOpen(false)
    setForwardTarget({
      ...message,
      forwardQuote: quoted
        ? {
            kind: quoted.kind ?? 'text',
            body: quoted.text ?? '',
            attachmentUrl: quoted.attachmentUrl ?? '',
            audioDurationMs: quoted.audioDurationMs ?? 0,
            senderId: quoted.senderId ?? null,
            senderName:
              quoted.senderId === currentUser.id ? 'Tú' : store.name,
          }
        : inheritedQuote,
    })
  }

  function openMedia(message) {
    if (!message?.attachmentUrl) return
    setEmojiOpen(false)
    setViewerMessageId(message.id)
  }

  function handleViewerIndexChange(nextIndex) {
    const nextItem = mediaItems[nextIndex]
    setViewerMessageId(nextItem ? nextItem.id : null)
  }

  function handleViewerReply(item) {
    if (!item?.message) return
    setViewerMessageId(null)
    startReply(item.message)
  }

  function handleViewerForward(item) {
    if (!item?.message) return
    setViewerMessageId(null)
    startForward(item.message)
  }

  function handleViewerOpenMessage(item) {
    if (!item?.message) return
    const messageId = item.message.id
    setViewerMessageId(null)
    window.requestAnimationFrame(() => jumpToMessage(messageId))
  }

  async function handleViewerReact(emoji, item) {
    if (!item?.message) return { ok: false }
    return reactToMessage(conversation.id, item.message.id, emoji)
  }

  function handleMessageReact(message, emoji) {
    if (!message) return Promise.resolve({ ok: false })
    return reactToMessage(conversation.id, message.id, emoji)
  }

  function loadOlderMessages() {
    const body = bodyRef.current
    const previousHeight = body?.scrollHeight ?? 0
    const previousTop = body?.scrollTop ?? 0

    setMessageWindow((count) => count + MESSAGE_PAGE_SIZE)

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!body) return
        body.scrollTop = previousTop + (body.scrollHeight - previousHeight)
      })
    })
  }

  function jumpToMessage(messageId) {
    if (!messageId) return

    const index = visibleMessages.findIndex(
      (message) => message.id === messageId,
    )
    const positionFromEnd = index >= 0 ? visibleMessages.length - index : 0
    const needsMore =
      positionFromEnd > 0 && positionFromEnd > messageWindow

    function scrollAndHighlight() {
      const target = document.getElementById(`message-${messageId}`)
      if (!target) return

      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setHighlightedMessageId(messageId)
      window.clearTimeout(highlightTimerRef.current)
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedMessageId(null)
      }, 1600)
    }

    if (needsMore) {
      setMessageWindow(positionFromEnd)
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(scrollAndHighlight)
      })
      return
    }

    scrollAndHighlight()
  }

  function handleNudge() {
    if (!connected) {
      showToast(
        connection === 'pending_in'
          ? `Acepta la solicitud de ${store.name} para enviarse zumbidos.`
          : `Podrás enviar zumbidos a ${store.name} cuando acepte tu solicitud.`,
      )
      return
    }

    sendNudge(conversation.id)
  }

  async function handleAcceptRequest() {
    if (connection === 'pending_in' && requestId) {
      await acceptFollowRequest(requestId)
      return
    }

    await acceptFollowFromStore(store.id)
  }

  async function handleRejectRequest() {
    if (!requestId) return
    await rejectFollowRequest(requestId)
    setVetoedOpen(false)
  }

  function openMenu() {
    setEmojiOpen(false)
    setMenuOpen((open) => !open)
  }

  function handleOpenSearch() {
    setMenuOpen(false)
    setSearchQuery('')
    setSearchOpen(true)
  }

  function handleOpenMedia() {
    setMenuOpen(false)
    setMediaOpen(true)
  }

  function handleOpenCustomize() {
    setMenuOpen(false)
    setSearchOpen(false)
    setCustomizeOpen(true)
  }

  function handleToggleMute() {
    setMenuOpen(false)
    toggleConversationMute(conversation.id)
  }

  function handleSearchResult(message) {
    setSearchOpen(false)
    setSearchQuery('')
    window.requestAnimationFrame(() => jumpToMessage(message.id))
  }

  function openGalleryItem(messageId) {
    setMediaOpen(false)
    setViewerMessageId(messageId)
  }

  async function handleConfirmBlock() {
    setConfirmAction(null)
    // Cerramos el chat antes de bloquear para que el hilo no quede abierto
    // mientras la conversación desaparece de la lista.
    onBack?.()
    await blockContact(store)
  }

  function handleConfirmClear() {
    setConfirmAction(null)
    clearConversationMessages(conversation.id)
  }

  function enterSelectionMode() {
    setMenuOpen(false)
    setEmojiOpen(false)
    setSearchOpen(false)
    setSearchQuery('')
    setPreview(null)
    setViewerMessageId(null)
    setForwardTarget(null)
    setActionsMessage(null)
    setReplyTarget(null)
    setSelectedMessageIds(new Set())
    setSelectionMode(true)
  }

  function exitSelectionMode() {
    setSelectionMode(false)
    setSelectedMessageIds(new Set())
  }

  function toggleMessageSelection(messageId) {
    if (!messageId) return

    setSelectedMessageIds((previous) => {
      const next = new Set(previous)
      if (next.has(messageId)) next.delete(messageId)
      else next.add(messageId)
      return next
    })
  }

  function toggleSelectAllMessages() {
    if (allMessagesSelected) {
      setSelectedMessageIds(new Set())
      return
    }

    setSelectedMessageIds(new Set(selectableMessageIds))
  }

  function handleDeleteSelectedForMe() {
    if (selectedMessageIds.size === 0) {
      setConfirmAction(null)
      return
    }

    deleteMessages(conversation.id, [...selectedMessageIds])
    setConfirmAction(null)
    exitSelectionMode()
  }

  async function handleDeleteSelectedForEveryone() {
    if (!canDeleteForEveryone || deletingSelected) return

    setDeletingSelected(true)
    try {
      const deleted = await deleteMessagesForEveryone(
        conversation.id,
        [...selectedMessageIds],
      )
      if (deleted) {
        setConfirmAction(null)
        exitSelectionMode()
      }
    } finally {
      setDeletingSelected(false)
    }
  }

  const presence = resolvePresence(store)
  const presenceLabel = PRESENCE_LABELS[presence]
  const personalStatus =
    String(store.phrase ?? store.statusMessage ?? '').trim() || presenceLabel
  const subStatus =
    personalStatus.toLocaleLowerCase('es') === presenceLabel.toLocaleLowerCase('es')
      ? 'Sin frase personal'
      : personalStatus
  const banner = String(store.banner ?? '').trim()
  const bannerOriginal = String(store.bannerOriginal || banner).trim()
  const photoOriginal = String(store.photoOriginal || store.photo || '').trim()

  return (
    <div className="chat-thread">
      <header
        className={`thread-head thread-head--${presence} ${
          banner ? 'has-banner' : ''
        }`.trim()}
        aria-label={`Conversación con ${store.name}, ${presenceLabel}`}
      >
        {banner && (
          <>
            <div
              className="thread-head__banner"
              style={{ backgroundImage: `url("${banner}")` }}
              aria-hidden="true"
            />
            <button
              type="button"
              className="thread-head__banner-open"
              onClick={() =>
                setPreview({
                  src: bannerOriginal,
                  alt: `Banner de ${store.name}`,
                })
              }
              aria-label={`Ampliar el banner de ${store.name}`}
              title="Ampliar banner"
            />
          </>
        )}
        <span className="thread-head__veil" aria-hidden="true" />

        <div className="thread-head__topbar">
          <button
            type="button"
            className="icon-btn thread-head__back"
            onClick={onBack}
            aria-label="Volver a la lista de chats"
            title="Volver a los chats"
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>

          <div className="thread-head__actions">
            {isMuted && (
              <span
                className="thread-head__muted"
                title="Notificaciones silenciadas"
                aria-label="Notificaciones silenciadas"
              >
                <BellOff size={15} aria-hidden="true" />
              </span>
            )}
            <button
              ref={menuButtonRef}
              type="button"
              className={`icon-btn thread-head__menu ${
                menuOpen ? 'is-active' : ''
              }`.trim()}
              onClick={openMenu}
              aria-label="Más opciones del chat"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls="thread-options-menu"
              title="Más opciones"
            >
              <EllipsisVertical size={20} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="thread-head__content">
          <span className="thread-head__avatar-frame">
            {store.photo ? (
              <button
                type="button"
                className="thread-head__avatar-open"
                onClick={() =>
                  setPreview({
                    src: photoOriginal,
                    alt: `Foto de perfil de ${store.name}`,
                  })
                }
                aria-label={`Ampliar la foto de perfil de ${store.name}`}
                title="Ampliar foto de perfil"
              >
                <ContactAvatar
                  contact={store}
                  size="lg"
                  className="thread-head__avatar"
                />
              </button>
            ) : (
              <ContactAvatar
                contact={store}
                size="lg"
                className="thread-head__avatar"
              />
            )}
            <span className="thread-head__presence" aria-hidden="true" />
          </span>

          <div className="thread-head__identity">
            <div className="thread-head__title-row">
              <h2 className="thread-head__name">{store.name}</h2>
              <span className="thread-head__state">
                <span className="thread-head__state-dot" aria-hidden="true" />
                {presenceLabel}
              </span>
            </div>
            <p className="thread-head__status" title={subStatus}>
              {subStatus}
            </p>
          </div>
        </div>
      </header>

      {selectionMode && (
        <div
          className={`thread-select-bar ${
            selectedCount > 0 ? 'has-selection' : ''
          }`.trim()}
          role="toolbar"
          aria-label="Acciones de los mensajes seleccionados"
        >
          <button
            type="button"
            className="thread-select-bar__cancel"
            onClick={exitSelectionMode}
            aria-label="Cancelar selección"
            title="Cancelar selección"
          >
            <X size={18} aria-hidden="true" />
          </button>
          <span className="thread-select-bar__badge" aria-hidden="true">
            <ListChecks size={17} />
          </span>
          <span className="thread-select-bar__info">
            <strong className="thread-select-bar__count" aria-live="polite">
              {selectedCount === 0
                ? 'Elige mensajes'
                : `${selectedCount} seleccionado${
                    selectedCount === 1 ? '' : 's'
                  }`}
            </strong>
            <span className="thread-select-bar__hint">
              {selectedCount === 0
                ? 'Toca las burbujas que quieras eliminar'
                : 'Toca otro mensaje para sumarlo o quitarlo'}
            </span>
          </span>
          <button
            type="button"
            className="thread-select-bar__all"
            onClick={toggleSelectAllMessages}
            disabled={selectableMessageIds.length === 0}
          >
            {allMessagesSelected ? 'Quitar' : 'Todos'}
          </button>
          <button
            type="button"
            className="thread-select-bar__delete"
            onClick={() => setConfirmAction('delete-selected')}
            disabled={selectedCount === 0}
            aria-label="Eliminar mensajes seleccionados"
            aria-haspopup="dialog"
            title="Eliminar mensajes seleccionados"
          >
            <Trash2 size={16} aria-hidden="true" />
            <span>Eliminar</span>
          </button>
        </div>
      )}

      {menuOpen && (
        <div
          ref={menuRef}
          id="thread-options-menu"
          className="thread-menu"
          role="menu"
          aria-label={`Opciones de la conversación con ${store.name}`}
        >
          <button
            type="button"
            className="thread-menu__item"
            role="menuitem"
            onClick={enterSelectionMode}
            disabled={visibleMessages.length === 0}
            title={
              visibleMessages.length === 0
                ? 'No hay mensajes para seleccionar'
                : 'Elegir varios mensajes para eliminar'
            }
          >
            <ListChecks size={18} aria-hidden="true" />
            <span>Seleccionar mensajes</span>
          </button>
          <button
            type="button"
            className="thread-menu__item"
            role="menuitem"
            onClick={handleOpenSearch}
          >
            <Search size={18} aria-hidden="true" />
            <span>Buscar en el chat</span>
          </button>
          <button
            type="button"
            className="thread-menu__item"
            role="menuitem"
            onClick={handleOpenMedia}
          >
            <Images size={18} aria-hidden="true" />
            <span>Fotos, videos y archivos</span>
          </button>
          <button
            type="button"
            className="thread-menu__item"
            role="menuitem"
            onClick={handleOpenCustomize}
          >
            <Palette size={18} aria-hidden="true" />
            <span>Personalizar</span>
          </button>
          <button
            type="button"
            className="thread-menu__item"
            role="menuitem"
            onClick={handleToggleMute}
          >
            {isMuted ? (
              <Bell size={18} aria-hidden="true" />
            ) : (
              <BellOff size={18} aria-hidden="true" />
            )}
            <span>
              {isMuted ? 'Activar notificaciones' : 'Silenciar notificaciones'}
            </span>
          </button>
          <button
            type="button"
            className="thread-menu__item thread-menu__item--danger"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              setConfirmAction('block')
            }}
          >
            <Ban size={18} aria-hidden="true" />
            <span>Vetar / Bloquear</span>
            <span className="thread-menu__dot" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="thread-menu__item thread-menu__item--danger"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              setConfirmAction('clear')
            }}
          >
            <Trash2 size={18} aria-hidden="true" />
            <span>Vaciar conversación</span>
          </button>
        </div>
      )}

      <div
        className={`thread-body-shell ${
          chatBackground ? 'has-custom-bg' : ''
        }`.trim()}
      >
        {chatBackground && (
          <ChatBackgroundArt
            background={chatBackground}
            variant="chat"
            className="thread-wallpaper"
          />
        )}
        {searchOpen && (
          <div className="thread-search" role="search">
            <div className="thread-search__bar">
              <Search size={17} aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Buscar en el chat…"
                aria-label="Buscar mensajes en esta conversación"
                autoComplete="off"
              />
              {searchQuery.trim() && (
                <span className="thread-search__count" aria-live="polite">
                  {searchResults.length}
                </span>
              )}
              <button
                type="button"
                className="thread-search__close"
                onClick={() => {
                  setSearchOpen(false)
                  setSearchQuery('')
                }}
                aria-label="Cerrar la búsqueda"
                title="Cerrar búsqueda"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            {searchQuery.trim() && (
              <div className="thread-search__panel">
                {searchResults.length === 0 ? (
                  <p className="thread-search__empty">
                    No hay mensajes que coincidan con «{searchQuery.trim()}».
                  </p>
                ) : (
                  <ul className="thread-search__results">
                    {searchResults.map((message) => (
                      <li key={message.id}>
                        <button
                          type="button"
                          className="thread-search__result"
                          onClick={() => handleSearchResult(message)}
                        >
                          <span className="thread-search__result-top">
                            <strong>
                              {message.senderId === currentUser.id
                                ? 'Tú'
                                : store.name}
                            </strong>
                            <time dateTime={message.sentAt}>
                              {formatTime(message.sentAt)}
                            </time>
                          </span>
                          <span className="thread-search__result-text">
                            {searchMessageText(message)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {!chatBackground && (
          <span className="thread-body__watermark" aria-hidden="true">
            <svg viewBox="0 0 240 240" fill="none">
              <path
                d="M10 176c38 0 50-44 94-44s54 34 100 16 36-26 44-26"
                stroke="currentColor"
                strokeWidth="11"
                strokeLinecap="round"
                opacity="0.55"
              />
              <path
                d="M18 210c40 0 54-38 98-38s56 28 98 12"
                stroke="currentColor"
                strokeWidth="8"
                strokeLinecap="round"
                opacity="0.4"
              />
              <circle
                cx="158"
                cy="62"
                r="21"
                stroke="currentColor"
                strokeWidth="8"
                opacity="0.45"
              />
              <circle
                cx="198"
                cy="96"
                r="10"
                stroke="currentColor"
                strokeWidth="6"
                opacity="0.4"
              />
              <circle
                cx="122"
                cy="40"
                r="8"
                stroke="currentColor"
                strokeWidth="5"
                opacity="0.32"
              />
            </svg>
          </span>
        )}

        <div
          ref={bodyRef}
          className="thread-body"
          role="log"
          aria-label={`Conversación con ${store.name}`}
        >
          {visibleMessages.length === 0 && vetoed.length === 0 && (
            <div className="thread-empty">
              <ContactAvatar contact={store} size="lg" />
              <h3>Aún no hay mensajes</h3>
              <p>Envía el primero y empieza a conversar con {store.name}.</p>
            </div>
          )}

          {!connected && vetoed.length > 0 && (
            <div className="thread-vetoed-hint">
              <ShieldAlert size={18} aria-hidden="true" />
              <p>
                {vetoed.length === 1
                  ? `${store.name} te envió 1 mensaje`
                  : `${store.name} te envió ${vetoed.length} mensajes`}
                , pero quedan en <strong>Vetado</strong> hasta que aceptes la
                solicitud.
              </p>
              <button type="button" onClick={() => setVetoedOpen(true)}>
                Ver vetados
              </button>
            </div>
          )}

          {hasOlderMessages && (
            <button
              type="button"
              className="thread-load-older"
              onClick={loadOlderMessages}
            >
              Ver mensajes anteriores ({olderMessageCount})
            </button>
          )}

          {messageGroups.map((group) => (
            <Fragment key={group.key}>
              <div
                className="thread-day"
                role="separator"
                aria-label={`Mensajes del ${group.label}`}
              >
                <span>{group.label}</span>
              </div>
              {group.messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  isOwn={message.senderId === currentUser.id}
                  senderName={store.name}
                  currentUserId={currentUser.id}
                  replyTo={
                    message.replyToId
                      ? (messagesById.get(message.replyToId) ?? null)
                      : null
                  }
                  highlighted={highlightedMessageId === message.id}
                  selectionMode={selectionMode}
                  selected={selectedMessageIds.has(message.id)}
                  onToggleSelect={toggleMessageSelection}
                  onOpenActions={openMessageActions}
                  onOpenMedia={openMedia}
                  onJumpToMessage={jumpToMessage}
                  onReply={startReply}
                  onForward={startForward}
                  onReact={handleMessageReact}
                />
              ))}
            </Fragment>
          ))}
        </div>
      </div>

      {!connected && (
        <div className="thread-lockbar" role="status">
          <ShieldAlert size={15} aria-hidden="true" />
          <span>{lockText}</span>
          {canAcceptRelation && (
            <button type="button" onClick={handleAcceptRequest}>
              {connection === 'rejected' ? 'Aceptar de nuevo' : 'Aceptar'}
            </button>
          )}
        </div>
      )}

      {vetoed.length > 0 && (
        <button
          type="button"
          className="vetoed-chip"
          onClick={() => setVetoedOpen(true)}
          aria-label={`Abrir mensajes vetados de ${store.name}`}
        >
          <ShieldAlert size={14} aria-hidden="true" />
          <span>Vetado</span>
          <span className="vetoed-chip__count">{vetoed.length}</span>
        </button>
      )}

      {!selectionMode && (
        <div className="thread-composer">
        {voice.error && (
          <div className="composer__voice-error" role="alert">
            <AlertCircle size={15} aria-hidden="true" />
            <span>{voice.error}</span>
            <button
              type="button"
              onClick={voice.clearError}
              aria-label="Descartar aviso de audio"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )}

        <div
          className="composer-tools"
          role="toolbar"
          aria-label="Acciones del chat"
        >
          <button
            ref={emojiButtonRef}
            type="button"
            className={`composer-tool composer-tool--emoji ${
              emojiOpen ? 'is-active' : ''
            }`.trim()}
            onClick={() => setEmojiOpen((open) => !open)}
            aria-expanded={emojiOpen}
            aria-controls="chat-emojis"
            title="Guiños y emojis"
          >
            <Smile size={15} aria-hidden="true" />
            <span>Guiños</span>
          </button>

          <button
            type="button"
            className={`composer-tool ${uploadingImage ? 'is-busy' : ''}`.trim()}
            onClick={handlePickImage}
            aria-disabled={uploadingImage}
            title="Adjuntar una foto"
          >
            {uploadingImage ? (
              <Loader2
                size={15}
                className="composer__voice-spin"
                aria-hidden="true"
              />
            ) : (
              <Paperclip size={15} aria-hidden="true" />
            )}
            <span>{uploadingImage ? 'Subiendo…' : 'Adjuntar'}</span>
          </button>

          <button
            type="button"
            className={`composer-tool composer-tool--nudge ${
              connected ? '' : 'is-locked'
            }`.trim()}
            onClick={handleNudge}
            aria-label={
              connected
                ? `Enviar un zumbido a ${store.name}`
                : `Zumbidos bloqueados hasta que ${store.name} acepte tu solicitud`
            }
            aria-disabled={!connected}
            title={
              connected
                ? 'Enviar zumbido'
                : 'Los zumbidos se activan cuando acepten tu solicitud'
            }
          >
            <BellRing size={15} aria-hidden="true" />
            <span>Zumbido</span>
          </button>

          <button
            type="button"
            className={`composer-tool ${locating ? 'is-busy' : ''}`.trim()}
            onClick={handleLocation}
            aria-disabled={locating}
            title="Compartir mi ubicación"
          >
            {locating ? (
              <Loader2
                size={15}
                className="composer__voice-spin"
                aria-hidden="true"
              />
            ) : (
              <MapPin size={15} aria-hidden="true" />
            )}
            <span>{locating ? 'Buscando…' : 'Ubicación'}</span>
          </button>
        </div>

        {replyTarget && (
          <div className="composer-reply" role="status">
            <span className="composer-reply__icon" aria-hidden="true">
              <Reply size={16} />
            </span>
            <span className="composer-reply__body">
              <span className="composer-reply__title">
                {replyTarget.senderId === currentUser.id
                  ? 'Respondiendo a tu mensaje'
                  : `Respondiendo a ${store.name}`}
              </span>
              <MessagePreview message={replyTarget} variant="composer" />
            </span>
            <button
              type="button"
              className="composer-reply__close"
              onClick={() => setReplyTarget(null)}
              aria-label="Cancelar la respuesta"
              title="Cancelar respuesta"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="composer__file-input"
          onChange={handleImageChange}
          aria-hidden="true"
          tabIndex={-1}
        />

        <form
          className={`composer ${voiceActive ? 'composer--voice' : ''}`.trim()}
          onSubmit={handleSubmit}
        >
          {voice.status === 'idle' ? (
            <>
              <label className="sr-only" htmlFor="chat-message">
                Escribe un mensaje a {store.name}
              </label>
              <div className="composer__field">
                <button
                  ref={emojiFieldButtonRef}
                  type="button"
                  className="composer__emoji"
                  onClick={() => setEmojiOpen((open) => !open)}
                  aria-label="Abrir guiños y emojis"
                  aria-expanded={emojiOpen}
                  title="Guiños y emojis"
                >
                  <Smile size={19} aria-hidden="true" />
                </button>
                <input
                  ref={inputRef}
                  id="chat-message"
                  type="text"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={`Escribe a ${store.name}…`}
                  autoComplete="off"
                  enterKeyHint="send"
                />
              </div>
              <button
                type={hasDraft ? 'submit' : 'button'}
                className={hasDraft ? 'composer__send' : 'composer__mic'}
                onClick={hasDraft ? undefined : startVoice}
                aria-label={
                  hasDraft ? 'Enviar mensaje' : 'Grabar una nota de voz'
                }
                title={hasDraft ? 'Enviar mensaje' : 'Grabar nota de voz'}
              >
                {hasDraft ? (
                  <Send size={19} aria-hidden="true" />
                ) : (
                  <Mic size={19} aria-hidden="true" />
                )}
              </button>
            </>
          ) : voice.status === 'preview' && voice.draft ? (
            <div className="composer__voice-preview">
              <AudioMessagePlayer
                key={voice.draft.url}
                src={voice.draft.url}
                durationMs={voice.draft.durationMs}
                label="Vista previa"
              />
              <div className="composer__voice-actions">
                <button
                  type="button"
                  className="composer__voice-btn is-cancel"
                  onClick={voice.discard}
                  aria-label="Descartar nota de voz"
                  title="Descartar"
                >
                  <X size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="composer__voice-btn is-send"
                  onClick={voice.sendDraft}
                  aria-label="Enviar nota de voz"
                  title="Enviar nota de voz"
                >
                  <Send size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`composer__voice-status ${
                voice.status === 'recording' ? 'is-recording' : ''
              }`.trim()}
              aria-live="polite"
            >
              {voice.status === 'recording' ? (
                <>
                  <span className="composer__rec-dot" aria-hidden="true" />
                  <span className="composer__rec-time">
                    {formatAudioTime(voice.elapsedMs / 1000)}
                  </span>
                  <span className="composer__rec-hint">
                    Grabando nota de voz…
                  </span>
                  <button
                    type="button"
                    className="composer__voice-btn is-cancel"
                    onClick={voice.cancel}
                    aria-label="Cancelar la grabación"
                    title="Cancelar"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="composer__voice-btn is-stop"
                    onClick={() => voice.stop()}
                    aria-label="Detener y escuchar antes de enviar"
                    title="Detener y escuchar"
                  >
                    <Square size={15} fill="currentColor" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="composer__voice-btn is-send"
                    onClick={voice.sendNow}
                    aria-label="Enviar la nota de voz"
                    title="Enviar ahora"
                  >
                    <Send size={18} aria-hidden="true" />
                  </button>
                </>
              ) : (
                <>
                  <Loader2
                    size={17}
                    className="composer__voice-spin"
                    aria-hidden="true"
                  />
                  <span className="composer__rec-hint">
                    {voice.status === 'requesting'
                      ? 'Pidiendo permiso del micrófono…'
                      : voice.status === 'sending'
                        ? 'Enviando nota de voz…'
                        : 'Preparando nota de voz…'}
                  </span>
                  {voice.status === 'requesting' && (
                    <button
                      type="button"
                      className="composer__voice-btn is-cancel"
                      onClick={voice.cancel}
                      aria-label="Cancelar la solicitud del micrófono"
                    >
                      <X size={18} aria-hidden="true" />
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </form>

        {emojiOpen && (
          <div
            ref={emojiPanelRef}
            id="chat-emojis"
            className="composer__emoji-pop"
            role="dialog"
            aria-label="Guiños y emojis"
          >
            <div className="composer__emoji-head">
              <span>Guiños rápidos</span>
              <button
                type="button"
                onClick={() => setEmojiOpen(false)}
                aria-label="Cerrar guiños y emojis"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="composer__emoji-grid">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => insertEmoji(emoji)}
                  aria-label={`Insertar ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}
        </div>
      )}

      {vetoedOpen && (
        <Sheet
          title="Vetado"
          subtitle={`Mensajes de ${store.name}`}
          onClose={() => setVetoedOpen(false)}
          className="sheet--vetoed"
        >
          <div className="sheet__body vetoed-sheet">
            <div className="vetoed-sheet__person">
              <ContactAvatar contact={store} size="md" />
              <div>
                <strong>{store.name}</strong>
                <span>
                  @{store.username ?? store.name} ·{' '}
                  {vetoed.length === 1
                    ? '1 mensaje vetado'
                    : `${vetoed.length} mensajes vetados`}
                </span>
              </div>
            </div>

            <p className="vetoed-sheet__note">
              {connection === 'pending_in'
                ? `Acepta la solicitud de ${store.name} para que estos mensajes pasen a tu chat normal, con zumbidos y estados.`
                : connection === 'pending_out'
                  ? `Tu solicitud sigue pendiente. Cuando ${store.name} la acepte, estos mensajes se unirán al chat.`
                  : connection === 'rejected'
                    ? followState?.direction === 'in'
                      ? `Eliminaste la solicitud de ${store.name}. Puedes aceptarla de nuevo para recuperar el chat.`
                      : `${store.name} no aceptó tu solicitud. Puedes volver a pedirle seguir desde Contactos.`
                    : `Sigue a ${store.name} para desbloquear el chat completo.`}
            </p>

            <ul className="vetoed-sheet__list">
              {vetoed.map((message) => (
                <li
                  key={message.id}
                  className={`vetoed-item vetoed-item--${message.kind ?? 'text'}`}
                >
                  <ContactAvatar contact={store} size="sm" />
                  <div className="vetoed-item__body">
                    <div className="vetoed-item__head">
                      <strong>{store.name}</strong>
                      <time dateTime={message.sentAt}>
                        {formatTime(message.sentAt)}
                      </time>
                    </div>
                    <p className="vetoed-item__text">
                      {vetoedBody(message)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            {connection === 'pending_in' && requestId && (
              <div className="vetoed-sheet__actions">
                <button
                  type="button"
                  className="vetoed-sheet__accept"
                  onClick={async () => {
                    await handleAcceptRequest()
                    setVetoedOpen(false)
                  }}
                >
                  Aceptar y desbloquear
                </button>
                <button
                  type="button"
                  className="vetoed-sheet__reject"
                  onClick={handleRejectRequest}
                >
                  Rechazar
                </button>
              </div>
            )}

            {vetoedOpen && connection === 'pending_in' && !requestId && (
              <p className="vetoed-sheet__note">
                La solicitud ya no está disponible.
              </p>
            )}
          </div>
        </Sheet>
      )}

      {customizeOpen && (
        <Suspense fallback={null}>
          <ChatBackgroundSheet
            store={store}
            onClose={() => setCustomizeOpen(false)}
          />
        </Suspense>
      )}

      {mediaOpen && (
        <Sheet
          title="Fotos, videos y archivos"
          subtitle={`Compartido con ${store.name}`}
          onClose={() => setMediaOpen(false)}
          className="sheet--chat-media"
        >
          <div className="sheet__body chat-media">
            <section className="chat-media__section">
              <h3 className="chat-media__title">
                <Images size={16} aria-hidden="true" />
                <span>Fotos y videos</span>
                <span className="chat-media__count">{mediaItems.length}</span>
              </h3>
              {mediaItems.length === 0 ? (
                <p className="chat-media__empty">
                  Todavía no hay fotos ni videos en este chat.
                </p>
              ) : (
                <div className="chat-media__grid">
                  {mediaItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="chat-media__tile"
                      onClick={() => openGalleryItem(item.id)}
                      aria-label={`Abrir ${item.alt}`}
                      title={`${item.alt} · ${item.subtitle}`}
                    >
                      <img src={item.src} alt={item.alt} loading="lazy" />
                      <span className="chat-media__stamp">
                        {item.subtitle}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="chat-media__section">
              <h3 className="chat-media__title">
                <FileAudio size={16} aria-hidden="true" />
                <span>Notas de voz</span>
                <span className="chat-media__count">
                  {voiceMessages.length}
                </span>
              </h3>
              {voiceMessages.length === 0 ? (
                <p className="chat-media__empty">
                  No hay notas de voz guardadas en este chat.
                </p>
              ) : (
                <ul className="chat-media__voices">
                  {voiceMessages.map((message) => (
                    <li key={message.id} className="chat-media__voice">
                      <div className="chat-media__voice-meta">
                        <strong>
                          {message.senderId === currentUser.id
                            ? 'Tú'
                            : store.name}
                        </strong>
                        <time dateTime={message.sentAt}>
                          {formatTime(message.sentAt)}
                        </time>
                      </div>
                      <AudioMessagePlayer
                        src={message.attachmentUrl}
                        durationMs={message.audioDurationMs}
                        isOwn={message.senderId === currentUser.id}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </Sheet>
      )}

      {confirmAction && (
        <Sheet
          title={
            confirmAction === 'block'
              ? `Vetar / Bloquear a ${store.name}`
              : confirmAction === 'delete-selected'
                ? selectedCount === 1
                  ? '¿Eliminar este mensaje?'
                  : `¿Eliminar ${selectedCount} mensajes?`
                : 'Vaciar conversación'
          }
          subtitle={
            confirmAction === 'block'
              ? 'Dejará de poder contactarte'
              : confirmAction === 'delete-selected'
                ? `${selectedCount} seleccionado${selectedCount === 1 ? '' : 's'} · ${store.name}`
                : `Mensajes con ${store.name}`
          }
          onClose={() => {
            if (!deletingSelected) setConfirmAction(null)
          }}
          className="sheet--chat-confirm sheet--delete-choice"
        >
          {confirmAction === 'delete-selected' ? (
            <div className="sheet__body chat-confirm chat-delete-choice">
              <p>
                Elige si quieres ocultar la selección solo en este dispositivo
                o retirarla también para {store.name}.
              </p>
              <div className="chat-delete-choice__options">
                <button
                  type="button"
                  className="chat-delete-option chat-delete-option--me"
                  onClick={handleDeleteSelectedForMe}
                  disabled={deletingSelected}
                >
                  <span className="chat-delete-option__icon" aria-hidden="true">
                    <Trash2 size={18} />
                  </span>
                  <span className="chat-delete-option__text">
                    <strong>Eliminar para mí</strong>
                    <small>
                      Se oculta solo en este dispositivo. El resto de la
                      conversación no cambia.
                    </small>
                  </span>
                </button>
                <button
                  type="button"
                  className="chat-delete-option chat-delete-option--all"
                  onClick={handleDeleteSelectedForEveryone}
                  disabled={!canDeleteForEveryone || deletingSelected}
                  title={deleteForEveryoneHint || 'Eliminar para ambos'}
                >
                  <span className="chat-delete-option__icon" aria-hidden="true">
                    <Users size={18} />
                  </span>
                  <span className="chat-delete-option__text">
                    <strong>Eliminar para todos</strong>
                    <small>
                      {deleteForEveryoneHint ||
                        `Desaparecerá del chat de ${store.name} y del tuyo.`}
                    </small>
                  </span>
                </button>
              </div>
              <div className="chat-confirm__actions">
                <button
                  type="button"
                  className="chat-confirm__cancel"
                  onClick={() => setConfirmAction(null)}
                  disabled={deletingSelected}
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <div className="sheet__body chat-confirm">
              <p>
                {confirmAction === 'block'
                  ? `No podrá enviarte mensajes ni solicitudes de seguimiento. Podrás desbloquearlo más tarde desde Vetados.`
                  : 'Se ocultarán todos los mensajes de este chat en este dispositivo. Los mensajes que lleguen después seguirán apareciendo con normalidad.'}
              </p>
              <div className="chat-confirm__actions">
                <button
                  type="button"
                  className="chat-confirm__cancel"
                  onClick={() => setConfirmAction(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="chat-confirm__danger"
                  onClick={
                    confirmAction === 'block'
                      ? handleConfirmBlock
                      : handleConfirmClear
                  }
                >
                  {confirmAction === 'block' ? 'Vetar / Bloquear' : 'Vaciar'}
                </button>
              </div>
            </div>
          )}
        </Sheet>
      )}

      {actionsMessage && (
        <Sheet
          title="Opciones del mensaje"
          subtitle={
            actionsMessage.senderId === currentUser.id
              ? 'Tu mensaje'
              : `Mensaje de ${store.name}`
          }
          onClose={() => setActionsMessage(null)}
          className="sheet--message-actions"
        >
          <div className="sheet__body message-actions-sheet">
            <div className="message-actions__preview">
              <strong>
                {actionsMessage.senderId === currentUser.id
                  ? 'Tú'
                  : store.name}
              </strong>
              <MessagePreview message={actionsMessage} variant="sheet" />
            </div>

            <div
              className="message-actions__reactions"
              role="group"
              aria-label="Reaccionar al mensaje"
            >
              {MESSAGE_REACTIONS.map((reaction) => {
                const active = actionsReaction === reaction.emoji
                const blocked = Boolean(
                  actionsMessage.pending || actionsMessage.failed,
                )

                return (
                  <button
                    key={reaction.emoji}
                    type="button"
                    className={`message-reaction-option ${
                      active ? 'is-active' : ''
                    }`.trim()}
                    onClick={() => {
                      const target = actionsMessage
                      setActionsMessage(null)
                      handleMessageReact(target, reaction.emoji)
                    }}
                    disabled={blocked}
                    aria-label={
                      active
                        ? `Quitar reacción: ${reaction.label}`
                        : `Reaccionar con ${reaction.label}`
                    }
                    aria-pressed={active}
                    title={
                      blocked
                        ? 'Espera a que el mensaje se envíe'
                        : active
                          ? `${reaction.label} · Toca para quitar`
                          : reaction.label
                    }
                  >
                    <span aria-hidden="true">{reaction.emoji}</span>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              className="chat-actions-sheet__item"
              onClick={() => startReply(actionsMessage)}
              disabled={Boolean(
                actionsMessage.pending || actionsMessage.failed,
              )}
              title={
                actionsMessage.pending || actionsMessage.failed
                  ? 'Espera a que el mensaje se envíe'
                  : 'Responder citando este mensaje'
              }
            >
              <Reply size={18} aria-hidden="true" />
              <span>Responder</span>
            </button>

            <button
              type="button"
              className="chat-actions-sheet__item"
              onClick={() => startForward(actionsMessage)}
              disabled={actionsMessage.kind === 'nudge'}
              title={
                actionsMessage.kind === 'nudge'
                  ? 'Los zumbidos no se pueden reenviar'
                  : 'Reenviar a otra persona'
              }
            >
              <Forward size={18} aria-hidden="true" />
              <span>Reenviar</span>
            </button>

            <button
              type="button"
              className="chat-actions-sheet__item chat-actions-sheet__item--ghost"
              onClick={() => setActionsMessage(null)}
            >
              <X size={18} aria-hidden="true" />
              <span>Cancelar</span>
            </button>
          </div>
        </Sheet>
      )}

      {forwardTarget && (
        <Suspense fallback={null}>
          <ForwardSheet
            message={forwardTarget}
            excludeStoreId={store.id}
            onClose={() => setForwardTarget(null)}
            onForward={forwardMessage}
          />
        </Suspense>
      )}

      {preview && (
        <Suspense fallback={null}>
          <ImageLightbox
            image={preview.src}
            alt={preview.alt}
            onClose={() => setPreview(null)}
          />
        </Suspense>
      )}

      {viewerItem && (
        <Suspense fallback={null}>
          <ImageLightbox
            items={mediaItems}
            index={viewerIndex}
            onIndexChange={handleViewerIndexChange}
            onClose={() => setViewerMessageId(null)}
            onReply={handleViewerReply}
            onReact={handleViewerReact}
            onForward={handleViewerForward}
            onOpenMessage={handleViewerOpenMessage}
            myReaction={viewerReaction}
            backLabel="Volver al chat"
          />
        </Suspense>
      )}
    </div>
  )
}
