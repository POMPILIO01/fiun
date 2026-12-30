import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import {
  getInitialProfile,
  getProfileStorageKey,
  normalizeProfile,
} from '../config/profile'
import {
  DEFAULT_SIGNATURE,
  normalizeSignature,
  SIGNATURE_STORAGE_KEY,
} from '../config/signature'
import {
  applyColorMode,
  DARK_MODE_STORAGE_KEY,
  DEFAULT_THEME_ID,
  getStoredDarkMode,
  getThemeAccent,
  getThemeById,
  normalizeThemeId,
  THEME_PENDING_SYNC_KEY,
  THEME_PRESETS,
  THEME_STORAGE_KEY,
} from '../config/themes'
import {
  DEFAULT_STATUS_BG_COLOR,
  normalizeStatusBackground,
} from '../config/statusPalettes'
import { STATUS_TTL_MS } from '../config/statusConfig'
import {
  normalizeChatDecoration,
  readChatDecorations,
  writeChatDecorations,
} from '../config/chatDecorations'
import {
  readClearedChats,
  readHiddenMessageIds,
  readMutedConversationIds,
  writeClearedChats,
  writeHiddenMessageIds,
  writeMutedConversationIds,
} from '../config/chatPreferences'
import { getSupabaseSync } from '../config/supabase'
import { INITIAL_CONVERSATIONS } from '../data/conversations'
import {
  DEV_FOLLOW_CONTACTS,
  DEV_FOLLOW_CONVERSATIONS,
  DEV_FOLLOW_REQUESTS,
  DEV_FOLLOW_STATES,
} from '../data/follows'
import { INITIAL_REVIEWS } from '../data/reviews'
import { INITIAL_STATUSES } from '../data/statuses'
import { STORES } from '../data/stores'
import {
  createAudioMessage,
  createFileMessage,
  createImageMessage,
  createStatusReplyMessage,
  deleteConversationRow,
  deleteMessagesForEveryone,
  fetchDirectConversations,
  mapMessage,
  mapProfileToContact,
  markConversationDelivered,
  markConversationRead,
  saveMessageReaction,
  sendNudgeMessage,
  sendTextMessage,
  startDirectConversation,
  subscribeToMessages,
  unsubscribeFromMessages,
  uploadChatAudio,
  uploadChatFile,
  uploadChatImage,
  uploadChatVideo,
} from '../services/messaging'
import {
  cacheChatMediaFromBlob,
  prefetchChatMedia,
} from '../services/chatMediaCache'
import {
  composeShareBody,
  isCurrencyConversionShare,
} from '../services/shareTarget'
import { prepareStickerFile } from '../services/stickerStore'
import { cleanStickerLabel, isStickerFile } from '../utils/stickerImport'
import {
  beginOfflineSession,
  buildOfflineSnapshot,
  deletePendingAttachment,
  readCachedSnapshot,
  readCachedSnapshotSync,
  patchCachedSnapshot,
  readPendingAttachment,
  readPendingMessages,
  readPendingMessagesSync,
  savePendingAttachment,
  writeCachedSnapshot,
  writePendingMessages,
} from '../services/offlineCache'
import {
  clearNativeChatNotifications,
  clearPendingNudge,
  consumePendingChatEvents,
  consumePendingNudge,
  ensureNativePriority,
  isNativeApp,
  notifyNativeMessage,
  notifyNativeNudge,
  setClockOffset as setNativeClockOffset,
  setNativeActiveChat,
  setNotificationSound as setNativeNotificationSound,
  setNudgesEnabled as setNativeNudgesEnabled,
  subscribeToNativeChatEvents,
} from '../services/nativeAlerts'
import {
  getClockOffset,
  getServerNow,
  persistSharedClockOffset,
  syncServerClock,
} from '../services/serverClock'
import { syncOwnPresence } from '../services/presence'
import {
  PRESENCE_ACTIVE,
  PRESENCE_BACKGROUND,
  PRESENCE_HEARTBEAT_MS,
  PRESENCE_OFFLINE,
  presenceStateLabel,
} from '../utils/presence'
import {
  notificationTargetKey,
  normalizeNotificationTarget,
  peekBootNotificationTargetSync,
  subscribeToNotificationOpenTargets,
} from '../services/notificationRouting'
import {
  activityNotificationBody,
  activityNotificationMessage,
  fetchActivityNotification,
  subscribeToActivityNotifications,
  unsubscribeFromActivityNotifications,
} from '../services/notifications'
import {
  cacheStatusMedia,
  deleteStatusMedia,
  prefetchStatusMedia,
  pruneStatusMedia,
} from '../services/statusMediaCache'
import {
  CONNECTION,
  acceptFollowAgain,
  blockUser,
  deleteFollowForever,
  fetchFollowGraph,
  requestFollow,
  respondFollowRequest,
  subscribeToFollows,
  unfollowUser,
  unblockUser,
  unsubscribeFromFollows,
} from '../services/follows'
import {
  subscribeToThemeChanges,
  unsubscribeFromThemeChanges,
  updateOwnProfile,
} from '../services/social'
import {
  createStatus,
  deleteStatusRow,
  EMPTY_STATUS_REACTIONS,
  fetchStatusReactions,
  fetchStatuses,
  fetchStatusViewers,
  registerStatusView,
  saveStatusReaction,
  subscribeToStatuses,
  unsubscribeFromStatuses,
  uploadStatusMedia,
} from '../services/statuses'
import { normalizeText } from '../utils/format'
import {
  ALERT_FRESH_MS,
  firstTimestamp,
  isFreshAlertMessage,
  isFreshAlertTimestamp,
  isFreshLocalTimestamp,
  isValidIncomingSenderId,
  markSeenBounded,
  messageAlertTime,
  readLastAlertedTs,
  shouldSkipByWatermark,
  writeLastAlertedTs,
} from '../utils/alertGate'
import {
  albumFromStatusMeta,
  albumStatusMeta,
  incomingMessagePreview,
  isVideoMessage,
  isViewingChatFromSender,
  messagePreview,
  normalizeChatMessage,
} from '../utils/chat'
import {
  STATUS_DEFAULT_FRAMING,
  normalizeFraming,
  resolveFraming,
  sameFraming,
} from '../utils/framing'
import {
  MEDIA_QUALITY_OPTIMIZED,
  MEDIA_QUALITY_ORIGINAL,
  normalizeMediaQuality,
} from '../utils/chatMediaQuality'
import { prepareStatusImage } from '../utils/images'
import { prepareChatVideoForUpload } from '../utils/video'
import { prefetchStatusVideoPosters } from '../utils/videoPoster'
import {
  isAbortError,
  isBrowserOnline,
  isNetworkError,
} from '../utils/network'
import { preloadNudgeSound } from '../utils/nudgeSound'
import {
  getNotificationSoundPresetId,
  preloadNotificationSound,
} from '../utils/notificationSound'
import {
  handleOverlayPopState,
  markProgrammaticHistoryBack,
} from '../utils/backNavigation'
import { afterPaint, scheduleIdle } from '../utils/scheduling'
import {
  buildStatusMessageMeta,
  getStatusAuthorId,
  statusAllowsDownload,
} from '../utils/status'
import {
  playReceiveBeep,
  shakeScreen,
  showMessageNotification,
  showNudgeNotification,
  triggerNudgeEffect,
  wakeScreenForNudge,
} from '../utils/nudge'
import { AppContext } from './AppContext'
import { useAuth } from './auth'

const NUDGE_STORAGE_KEY = 'fiun-nudges-enabled'
const SEEN_STATUSES_STORAGE_KEY = 'fiun-seen-statuses'

function getInitialSeenStatusIds() {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(SEEN_STATUSES_STORAGE_KEY) ?? '[]',
    )

    return new Set(
      Array.isArray(stored)
        ? stored.filter((id) => typeof id === 'string').slice(-600)
        : [],
    )
  } catch {
    return new Set()
  }
}

function getInitialNudgesEnabled() {
  try {
    return window.localStorage.getItem(NUDGE_STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

const BLOCKED_STORAGE_PREFIX = 'fiun-blocked-contacts'
const CONNECTION_STATES = new Set(Object.values(CONNECTION))

function normalizeConnectionState(value) {
  return typeof value === 'string' && CONNECTION_STATES.has(value)
    ? value
    : null
}

function normalizeBlockedContact(raw, { confirmed = false } = {}) {
  if (!raw || typeof raw.id !== 'string' || !raw.id) return null

  const name = String(raw.name ?? '').trim() || 'Contacto bloqueado'

  return {
    id: raw.id,
    name,
    photo: typeof raw.photo === 'string' ? raw.photo : '',
    emoji:
      typeof raw.emoji === 'string' && raw.emoji
        ? raw.emoji
        : name.charAt(0).toUpperCase(),
    accent:
      typeof raw.accent === 'string' && raw.accent ? raw.accent : '#0b6fd1',
    // Solo un bloqueo confirmado (RPC del servidor o bloqueo local explícito
    // en modo de prueba) puede mostrarse en «Vetados».
    confirmed: confirmed === true || raw.confirmed === true,
  }
}

function normalizeCachedBlockedUsers(list) {
  if (!Array.isArray(list)) return []
  return list
    .map((contact) => normalizeBlockedContact(contact))
    .filter((contact) => contact?.confirmed === true)
}

function getInitialBlockedUsers(userId) {
  if (!userId) return []

  try {
    const stored = JSON.parse(
      window.localStorage.getItem(`${BLOCKED_STORAGE_PREFIX}-${userId}`) ??
        '[]',
    )

    return Array.isArray(stored)
      ? stored
          .map((contact) =>
            normalizeBlockedContact(contact, { confirmed: true }),
          )
          .filter(Boolean)
      : []
  } catch {
    return []
  }
}

function saveBlockedUsers(userId, users) {
  if (!userId) return

  try {
    window.localStorage.setItem(
      `${BLOCKED_STORAGE_PREFIX}-${userId}`,
      JSON.stringify(users),
    )
  } catch {
    // El almacenamiento puede no estar disponible.
  }
}

function createId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }

  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function messageTimestamp(message) {
  const time = new Date(message?.sentAt ?? 0).getTime()
  return Number.isFinite(time) ? time : 0
}

function sortMessages(messages) {
  return [...messages].sort(
    (first, second) => messageTimestamp(first) - messageTimestamp(second),
  )
}

/**
 * Copia ligera de la cita para los mensajes reenviados.
 *
 * El mensaje original vive en otra conversación, así que no se puede reutilizar
 * su `reply_to_id`. Guardamos solo lo necesario para pintar la cita (autor,
 * tipo, texto y archivo) con un tamaño acotado.
 */
function sanitizeForwardQuote(quote) {
  if (!quote || typeof quote !== 'object') return null

  const body = String(quote.body ?? '').slice(0, 1000)
  const attachmentUrl =
    typeof quote.attachmentUrl === 'string' ? quote.attachmentUrl : ''
  const senderName = String(quote.senderName ?? '').slice(0, 80)
  const kind =
    typeof quote.kind === 'string' && quote.kind
      ? quote.kind
      : attachmentUrl
        ? 'image'
        : 'text'
  const audioDurationMs = Math.max(
    0,
    Math.round(Number(quote.audioDurationMs) || 0),
  )

  if (!body && !attachmentUrl) return null

  const rawStatusMeta =
    quote.statusMeta && typeof quote.statusMeta === 'object'
      ? quote.statusMeta
      : null
  const statusMeta = rawStatusMeta
    ? {
        mediaType:
          typeof rawStatusMeta.mediaType === 'string'
            ? rawStatusMeta.mediaType
            : '',
        mimeType:
          typeof rawStatusMeta.mimeType === 'string'
            ? rawStatusMeta.mimeType
            : '',
        ...(typeof rawStatusMeta.statusId === 'string'
          ? { statusId: rawStatusMeta.statusId }
          : {}),
        ...(typeof rawStatusMeta.mediaUrl === 'string'
          ? { mediaUrl: rawStatusMeta.mediaUrl }
          : {}),
        ...(typeof rawStatusMeta.background === 'string'
          ? { background: rawStatusMeta.background }
          : {}),
        ...(typeof rawStatusMeta.bgColor === 'string'
          ? { bgColor: rawStatusMeta.bgColor }
          : {}),
      }
    : null

  return {
    kind,
    body,
    senderName,
    senderId:
      typeof quote.senderId === 'string' ? quote.senderId : null,
    attachmentUrl,
    audioDurationMs,
    statusMeta,
  }
}

/**
 * Vuelve a colocar los mensajes pendientes de la cola en sus conversaciones.
 * Sirve cuando Supabase reemplaza la lista (al arrancar o al refrescar) y evita
 * que un mensaje escrito sin conexión desaparezca de la interfaz.
 */
function attachPendingToConversations(conversations, pendingMessages) {
  if (!Array.isArray(conversations)) return []

  const pending = Array.isArray(pendingMessages) ? pendingMessages : []
  if (pending.length === 0) return conversations

  const byConversation = new Map()

  for (const message of pending) {
    if (!message?.conversationId) continue
    const list = byConversation.get(message.conversationId) ?? []
    list.push(message)
    byConversation.set(message.conversationId, list)
  }

  if (byConversation.size === 0) return conversations

  return conversations.map((conversation) => {
    const list = byConversation.get(conversation.id)
    if (!list?.length) return conversation

    const knownIds = new Set(
      conversation.messages.map((message) => message.id),
    )
    const missing = list.filter((message) => !knownIds.has(message.id))

    if (missing.length === 0) return conversation

    return {
      ...conversation,
      messages: sortMessages([...conversation.messages, ...missing]),
    }
  })
}

/**
 * Contacto mínimo para pintar el chat desde el primer frame cuando la
 * notificación llega de alguien que todavía no está en la caché local.
 */
function createNotificationStore(storeId, senderName) {
  const name = String(senderName ?? '').trim() || 'Alguien'

  return {
    id: storeId,
    name,
    username: null,
    photo: '',
    photoOriginal: '',
    photoFraming: null,
    banner: '',
    bannerOriginal: '',
    bannerFraming: null,
    emoji: name.charAt(0).toUpperCase() || '?',
    accent: '#0b6fd1',
    presenceState: PRESENCE_OFFLINE,
    online: false,
    presenceNote: presenceStateLabel(PRESENCE_OFFLINE),
    phrase: '',
    lastSeen: null,
    isRemoteContact: true,
    connection: 'accepted',
  }
}

const CHAT_MESSAGE_KINDS = new Set([
  'text',
  'image',
  'audio',
  'file',
  'nudge',
  'status_reaction',
  'status_reply',
])

function pickChatKind(target) {
  let kind = String(target?.kind ?? '').trim().toLowerCase()
  if (kind === 'video') kind = 'file'
  if (CHAT_MESSAGE_KINDS.has(kind)) return kind

  const type = String(target?.type ?? '').trim().toLowerCase()
  if (type === 'nudge') return 'nudge'

  const rawBody = String(target?.body ?? '').trim()
  const rawId = String(target?.messageId ?? '')

  if (
    type === 'status_reaction' ||
    rawId.includes(':') ||
    rawBody.startsWith('Reaccionó a tu publicación')
  ) {
    return 'status_reaction'
  }
  if (rawBody.startsWith('🎤') || rawBody === 'Nota de voz') return 'audio'
  if (rawBody.startsWith('💬 Respondió a tu estado')) return 'status_reply'
  if (rawBody === '📷 Foto' || rawBody === 'Foto') return 'image'
  if (rawBody === '🎥 Vídeo' || rawBody === 'Vídeo') return 'file'
  if (rawBody === '📎 Archivo' || rawBody === 'Archivo') return 'file'

  return 'text'
}

function statusReactionMetaFromTarget(target, rawBody) {
  const meta =
    target.statusMeta && typeof target.statusMeta === 'object'
      ? { ...target.statusMeta }
      : {}

  if (!meta.emoji && rawBody.includes(' con ')) {
    const tail = rawBody.split(' con ').pop().trim()
    const space = tail.indexOf(' ')
    if (space > 0) {
      meta.emoji = tail.slice(0, space).trim()
      meta.label = tail.slice(space + 1).trim()
    } else if (tail) {
      meta.emoji = tail
    }
  }

  if (!meta.actorName) meta.actorName = target.senderName
  if (!meta.actorId) meta.actorId = target.senderId
  return meta
}

/**
 * Mensaje optimista con los datos de la propia notificación para que el chat
 * muestre el evento nuevo en el primer frame; la sincronización en segundo
 * plano lo sustituye por la fila real de Supabase.
 */
function notificationTargetMessage(target, currentUserId) {
  if (!target) return null
  const type = String(target.type || 'message')
  if (type === 'follow_request' || type === 'status_activity') return null
  if (!target.messageId || !target.senderId) return null
  if (target.senderId === currentUserId) return null

  const kind = pickChatKind(target)
  const rawBody = String(target.body ?? '').trim()
  const isVideo =
    (kind === 'file' &&
      (target.statusMeta?.mediaType === 'video' ||
        String(target.statusMeta?.mimeType ?? '')
          .toLowerCase()
          .startsWith('video/') ||
        rawBody === '🎥 Vídeo' ||
        rawBody === 'Vídeo')) ||
    undefined

  let statusMeta = null
  if (kind === 'status_reaction') {
    statusMeta = statusReactionMetaFromTarget(target, rawBody)
  } else if (target.statusMeta && typeof target.statusMeta === 'object') {
    statusMeta = target.statusMeta
  } else if (isVideo) {
    statusMeta = { mediaType: 'video' }
  }

  let text = rawBody
  if (kind === 'nudge') text = 'Zumbido'
  else if (kind === 'audio') text = 'Nota de voz'
  else if (kind === 'image') {
    text = rawBody && rawBody !== '📷 Foto' ? rawBody : 'Foto'
  } else if (kind === 'file') {
    if (isVideo) text = rawBody && rawBody !== '🎥 Vídeo' ? rawBody : 'Vídeo'
    else text = rawBody && rawBody !== '📎 Archivo' ? rawBody : 'Archivo'
  } else if (kind === 'status_reaction') {
    text =
      rawBody ||
      `Reaccionó a tu publicación${
        statusMeta?.emoji ? ` con ${statusMeta.emoji}` : ''
      }${statusMeta?.label ? ` ${statusMeta.label}` : ''}`
  } else if (kind === 'status_reply') {
    text = rawBody.replace(/^💬\s*/, '') || 'Respondió a tu estado'
  } else if (!text) {
    text = 'Nuevo mensaje'
  }

  const rawAt = Number(target.at) || 0
  const parsedSentAt = target.sentAt ? new Date(target.sentAt) : null
  const sentAt =
    parsedSentAt && Number.isFinite(parsedSentAt.getTime())
      ? parsedSentAt.toISOString()
      : new Date(rawAt || Date.now()).toISOString()

  return normalizeChatMessage({
    id: target.messageId,
    senderId: target.senderId,
    text,
    kind,
    attachmentUrl: target.attachmentUrl || '',
    audioDurationMs: Math.max(0, Number(target.audioDurationMs) || 0),
    replyToId: target.replyToId ?? null,
    forwarded: false,
    forwardQuote: null,
    statusMeta,
    reactions: [],
    sentAt,
    status: 'delivered',
    deletedAt: null,
  })
}

function mergeChatMessage(existing, incoming) {
  if (!existing) return incoming

  const reactions =
    Array.isArray(incoming.reactions) && incoming.reactions.length > 0
      ? incoming.reactions
      : (existing.reactions ?? [])
  const status =
    existing.status === 'read' && incoming.status !== 'read'
      ? 'read'
      : (incoming.status ?? existing.status)
  const statusMeta =
    incoming.statusMeta !== null && incoming.statusMeta !== undefined
      ? incoming.statusMeta
      : (existing.statusMeta ?? null)

  return {
    ...existing,
    ...incoming,
    attachmentUrl: incoming.attachmentUrl || existing.attachmentUrl || '',
    statusMeta,
    status,
    reactions,
  }
}

function sameChatMessage(first, second) {
  if (first === second) return true
  if (!first || !second) return false

  return (
    first.id === second.id &&
    first.senderId === second.senderId &&
    first.text === second.text &&
    first.kind === second.kind &&
    first.attachmentUrl === second.attachmentUrl &&
    first.audioDurationMs === second.audioDurationMs &&
    first.replyToId === second.replyToId &&
    first.forwarded === second.forwarded &&
    JSON.stringify(first.statusMeta ?? null) ===
      JSON.stringify(second.statusMeta ?? null) &&
    JSON.stringify(first.reactions ?? []) ===
      JSON.stringify(second.reactions ?? []) &&
    first.sentAt === second.sentAt &&
    first.status === second.status &&
    first.deletedAt === second.deletedAt &&
    first.pending === second.pending &&
    first.failed === second.failed
  )
}

function upsertConversationMessage(
  conversation,
  message,
  removeMessageIds = [],
) {
  const remove = new Set(removeMessageIds)
  const existingIndex = conversation.messages.findIndex(
    (item) => item.id === message.id,
  )

  if (existingIndex >= 0) {
    const existing = conversation.messages[existingIndex]
    const merged = mergeChatMessage(existing, message)
    if (remove.size === 0 && sameChatMessage(existing, merged)) {
      return conversation
    }

    const messages = conversation.messages
      .filter((item, index) => index === existingIndex || !remove.has(item.id))
      .map((item) => (item.id === message.id ? merged : item))

    return { ...conversation, messages: sortMessages(messages) }
  }

  const messages =
    remove.size > 0
      ? conversation.messages.filter((item) => !remove.has(item.id))
      : conversation.messages

  return {
    ...conversation,
    messages: sortMessages([...messages, message]),
  }
}

/** Avisa al hilo abierto de que llegó un mensaje nuevo para mostrar el contador. */
function publishIncomingChatMessage(conversationId, senderId, kind = 'text') {
  if (typeof window === 'undefined' || !conversationId || !senderId) return

  try {
    window.dispatchEvent(
      new CustomEvent('fiun:incoming-chat', {
        detail: {
          conversationId,
          senderId,
          kind,
          at: Date.now(),
        },
      }),
    )
  } catch {
    // Si el navegador no admite CustomEvent, el mensaje se pinta igualmente.
  }
}

/** Empieza a descargar la foto entrante antes de que termine el render. */
function warmIncomingMedia(message) {
  if (!message?.attachmentUrl || typeof Image === 'undefined') return
  if (message.kind !== 'image') return

  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = message.attachmentUrl
  } catch {
    // La imagen se cargará igualmente desde la burbuja.
  }
}

/**
 * Inserta al instante un mensaje entrante (tiempo real, FCM o notificación),
 * creando la conversación/contacto provisional si todavía no estaba en la
 * caché local. Devuelve las listas nuevas para actualizar estado y caché.
 */
function mergeIncomingChatMessage({
  stores,
  conversations,
  conversationId,
  storeId,
  storeName,
  message,
  removeMessageIds = [],
}) {
  if (!message?.id) return null

  const safeStores = Array.isArray(stores) ? stores : []
  const safeConversations = Array.isArray(conversations) ? conversations : []

  let existing = conversationId
    ? safeConversations.find((item) => item.id === conversationId)
    : null
  let migratedFromId = null

  if (!existing && storeId) {
    existing = safeConversations.find(
      (item) =>
        item.storeId === storeId && String(item.id).startsWith('notif-'),
    )
    if (existing) migratedFromId = existing.id
  }

  if (!existing && !conversationId && !storeId) return null

  const resolvedStoreId = storeId || existing?.storeId || null
  if (!resolvedStoreId) return null

  let nextStores = safeStores
  let store = safeStores.find((item) => item.id === resolvedStoreId) ?? null
  let storeChanged = false

  if (!store) {
    store = createNotificationStore(resolvedStoreId, storeName)
    nextStores = [store, ...safeStores]
    storeChanged = true
  }

  if (existing && !migratedFromId) {
    const hadMessage = existing.messages.some(
      (item) => item.id === message.id,
    )
    const updatedConversation = upsertConversationMessage(
      existing,
      message,
      removeMessageIds,
    )

    if (updatedConversation === existing) {
      return {
        store,
        storeId: resolvedStoreId,
        conversation: existing,
        conversationId: existing.id,
        stores: nextStores,
        conversations: safeConversations,
        storesChanged: storeChanged,
        conversationsChanged: false,
        messageAdded: false,
        message,
      }
    }

    const nextConversations = safeConversations.map((item) =>
      item.id === existing.id ? updatedConversation : item,
    )

    return {
      store,
      storeId: resolvedStoreId,
      conversation: updatedConversation,
      conversationId: updatedConversation.id,
      stores: nextStores,
      conversations: nextConversations,
      storesChanged: storeChanged,
      conversationsChanged: true,
      messageAdded: !hadMessage,
      message,
    }
  }

  if (existing && migratedFromId) {
    const hadMessage = existing.messages.some(
      (item) => item.id === message.id,
    )
    const baseConversation = { ...existing, id: conversationId || existing.id }
    const updatedConversation = upsertConversationMessage(
      baseConversation,
      message,
      removeMessageIds,
    )
    const nextConversations = safeConversations
      .filter((item) => item.id !== migratedFromId)
      .map((item) =>
        item.id === updatedConversation.id ? updatedConversation : item,
      )

    if (!nextConversations.some((item) => item.id === updatedConversation.id)) {
      nextConversations.unshift(updatedConversation)
    }

    return {
      store,
      storeId: resolvedStoreId,
      conversation: updatedConversation,
      conversationId: updatedConversation.id,
      stores: nextStores,
      conversations: nextConversations,
      storesChanged: storeChanged,
      conversationsChanged: true,
      messageAdded: !hadMessage,
      message,
    }
  }

  const newConversation = {
    id: conversationId || `notif-${resolvedStoreId}`,
    storeId: resolvedStoreId,
    createdBy: null,
    messages: sortMessages([message]),
  }
  const nextConversations = [newConversation, ...safeConversations]

  return {
    store,
    storeId: resolvedStoreId,
    conversation: newConversation,
    conversationId: newConversation.id,
    stores: nextStores,
    conversations: nextConversations,
    storesChanged: storeChanged,
    conversationsChanged: true,
    messageAdded: true,
    message,
  }
}

/**
 * Resuelve el destino de una notificación usando solo memoria/caché local.
 * Devuelve el chat listo para pintar y las listas actualizadas si hizo falta
 * añadir un contacto o una conversación provisional.
 */
/**
 * Combina la caché hidratada con lo que ya está en memoria sin perder eventos
 * recién llegados (tiempo real, notificación o zumbido) que la caché aún no
 * incluía.
 */
function withNormalizedMessages(conversation) {
  if (!conversation || typeof conversation !== 'object') return conversation
  if (!Array.isArray(conversation.messages)) return conversation

  return {
    ...conversation,
    messages: conversation.messages.map((message) =>
      normalizeChatMessage(message),
    ),
  }
}

function mergeCachedConversations(current, cached) {
  const byId = new Map()

  for (const conversation of Array.isArray(cached) ? cached : []) {
    if (conversation?.id) {
      byId.set(conversation.id, withNormalizedMessages(conversation))
    }
  }

  for (const conversation of Array.isArray(current) ? current : []) {
    if (!conversation?.id) continue
    const base = byId.get(conversation.id)
    const normalizedCurrent = withNormalizedMessages(conversation)

    if (!base) {
      byId.set(conversation.id, normalizedCurrent)
      continue
    }

    const messagesById = new Map(
      (base.messages ?? []).map((message) => [message.id, message]),
    )
    for (const message of normalizedCurrent.messages ?? []) {
      if (message?.id) messagesById.set(message.id, message)
    }

    byId.set(conversation.id, {
      ...base,
      ...normalizedCurrent,
      messages: sortMessages([...messagesById.values()]),
    })
  }

  return [...byId.values()]
}

/**
 * Aplica una lista completa de servidor conservando mensajes locales que aún
 * no aparecen en esa respuesta (por ejemplo un INSERT de Realtime llegado
 * mientras la petición estaba en vuelo). Para mensajes ya existentes gana el
 * servidor porque trae recibos y metadatos más recientes.
 */
function mergeServerConversations(current, server) {
  const currentById = new Map(
    (Array.isArray(current) ? current : [])
      .filter((conversation) => conversation?.id)
      .map((conversation) => [conversation.id, conversation]),
  )
  const result = new Map()

  for (const incoming of Array.isArray(server) ? server : []) {
    if (!incoming?.id) continue
    const existing = currentById.get(incoming.id)

    if (!existing) {
      result.set(incoming.id, incoming)
      continue
    }

    const messagesById = new Map(
      (existing.messages ?? []).map((message) => [message.id, message]),
    )
    for (const message of incoming.messages ?? []) {
      if (message?.id) messagesById.set(message.id, message)
    }

    result.set(incoming.id, {
      ...existing,
      ...incoming,
      messages: sortMessages([...messagesById.values()]),
    })
  }

  // Conserva conversaciones provisionales locales (notif-...) hasta que su
  // identificador real llegue desde el servidor.
  for (const existing of currentById.values()) {
    if (!result.has(existing.id) && String(existing.id).startsWith('notif-')) {
      result.set(existing.id, existing)
    }
  }

  return [...result.values()]
}

function mergeCachedStores(current, cached) {
  const byId = new Map()

  for (const store of Array.isArray(cached) ? cached : []) {
    if (store?.id) byId.set(store.id, store)
  }

  for (const store of Array.isArray(current) ? current : []) {
    if (!store?.id) continue
    const base = byId.get(store.id)
    byId.set(store.id, base ? { ...store, ...base } : store)
  }

  return [...byId.values()]
}

function applyNotificationTarget(
  stores,
  conversations,
  rawTarget,
  currentUserId,
) {
  const target = normalizeNotificationTarget(rawTarget)
  if (!target) return null

  const safeStores = Array.isArray(stores) ? stores : []
  const safeConversations = Array.isArray(conversations) ? conversations : []

  let conversation = target.conversationId
    ? safeConversations.find((item) => item.id === target.conversationId)
    : null

  if (!conversation && target.senderId) {
    conversation = safeConversations.find(
      (item) => item.storeId === target.senderId,
    )
  }

  const storeId = conversation?.storeId || target.senderId || null
  if (!storeId) return null

  let nextStores = safeStores
  let nextConversations = safeConversations
  let storesChanged = false
  let conversationsChanged = false

  let store = nextStores.find((item) => item.id === storeId) ?? null
  if (!store) {
    store = createNotificationStore(storeId, target.senderName)
    nextStores = [store, ...nextStores]
    storesChanged = true
  }

  const optimisticMessage = notificationTargetMessage(target, currentUserId)

  if (!conversation) {
    const id = target.conversationId || `notif-${storeId}`
    conversation = {
      id,
      storeId,
      createdBy: null,
      messages: optimisticMessage ? [optimisticMessage] : [],
    }
    nextConversations = [conversation, ...nextConversations]
    conversationsChanged = true
  } else if (optimisticMessage) {
    const updated = upsertConversationMessage(conversation, optimisticMessage)

    if (updated !== conversation) {
      conversation = updated
      nextConversations = nextConversations.map((item) =>
        item.id === conversation.id ? conversation : item,
      )
      conversationsChanged = true
    }
  }

  return {
    target,
    store,
    storeId,
    conversation,
    conversationId: conversation.id,
    message: optimisticMessage,
    stores: nextStores,
    conversations: nextConversations,
    storesChanged,
    conversationsChanged,
  }
}

/** Lee la orientación EXIF (1..8) de un segmento APP1 JPEG dentro de la cabecera. */
function readJpegExifOrientation(bytes, start, end) {
  if (start + 14 > end) return 0
  if (
    bytes[start] !== 0x45 ||
    bytes[start + 1] !== 0x78 ||
    bytes[start + 2] !== 0x69 ||
    bytes[start + 3] !== 0x66
  ) {
    return 0
  }
  const tiff = start + 6
  const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49
  const big = bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d
  if (!little && !big) return 0

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ifd = tiff + view.getUint32(tiff + 4, little)
  if (ifd + 2 > end) return 0
  const entries = view.getUint16(ifd, little)
  for (let index = 0; index < entries; index += 1) {
    const entry = ifd + 2 + index * 12
    if (entry + 12 > end) break
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little)
      return value >= 1 && value <= 8 ? value : 0
    }
  }
  return 0
}

/**
 * Lee las dimensiones reales de la cabecera (JPEG/PNG/WebP/GIF) sin decodificar
 * la imagen completa. Así se puede pedir a `createImageBitmap` una decodificación
 * ya reducida y evitar el pico de RAM de fotos gigantes en gama baja.
 */
async function readImageDimensionsFromBlob(file) {
  try {
    const size = Number(file?.size) || 0
    if (size <= 0 || typeof file.slice !== 'function') return null

    const head = new Uint8Array(
      await file.slice(0, Math.min(size, 512 * 1024)).arrayBuffer(),
    )
    if (head.length < 10) return null

    // PNG: IHDR en los bytes 16..23.
    if (
      head[0] === 0x89 &&
      head[1] === 0x50 &&
      head[2] === 0x4e &&
      head[3] === 0x47
    ) {
      if (head.length < 24) return null
      const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
      const width = view.getUint32(16, false)
      const height = view.getUint32(20, false)
      return width > 0 && height > 0 ? { width, height } : null
    }

    // GIF: ancho y alto little-endian en los bytes 6..9.
    if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) {
      const width = head[6] | (head[7] << 8)
      const height = head[8] | (head[9] << 8)
      return width > 0 && height > 0 ? { width, height } : null
    }

    // WebP: VP8X, VP8 o VP8L.
    if (
      head.length >= 30 &&
      head[0] === 0x52 &&
      head[1] === 0x49 &&
      head[2] === 0x46 &&
      head[3] === 0x46 &&
      head[8] === 0x57 &&
      head[9] === 0x45 &&
      head[10] === 0x42 &&
      head[11] === 0x50
    ) {
      const chunk = String.fromCharCode(head[12], head[13], head[14], head[15])

      if (chunk === 'VP8X') {
        const width = 1 + (head[24] | (head[25] << 8) | (head[26] << 16))
        const height = 1 + (head[27] | (head[28] << 8) | (head[29] << 16))
        return width > 0 && height > 0 ? { width, height } : null
      }

      if (
        chunk === 'VP8 ' &&
        head[23] === 0x9d &&
        head[24] === 0x01 &&
        head[25] === 0x2a
      ) {
        const width = (head[26] | (head[27] << 8)) & 0x3fff
        const height = (head[28] | (head[29] << 8)) & 0x3fff
        return width > 0 && height > 0 ? { width, height } : null
      }

      if (chunk === 'VP8L' && head[20] === 0x2f) {
        const bits =
          head[21] | (head[22] << 8) | (head[23] << 16) | (head[24] << 24)
        const width = (bits & 0x3fff) + 1
        const height = ((bits >> 14) & 0x3fff) + 1
        return width > 0 && height > 0 ? { width, height } : null
      }
    }

    // JPEG: recorrer marcadores hasta el bloque SOF.
    if (head[0] === 0xff && head[1] === 0xd8) {
      let offset = 2
      let orientation = 1

      while (offset + 8 < head.length) {
        if (head[offset] !== 0xff) {
          offset += 1
          continue
        }

        let marker = head[offset + 1]
        while (marker === 0xff && offset + 2 < head.length) {
          offset += 1
          marker = head[offset + 1]
        }

        if (
          marker === 0xd8 ||
          marker === 0x01 ||
          (marker >= 0xd0 && marker <= 0xd9)
        ) {
          offset += 2
          continue
        }

        if (offset + 3 >= head.length) break
        const length = (head[offset + 2] << 8) | head[offset + 3]
        if (length < 2) break

        if (marker === 0xe1 && offset + 2 + length <= head.length) {
          const exif = readJpegExifOrientation(
            head,
            offset + 4,
            offset + 2 + length,
          )
          if (exif) orientation = exif
        }

        const isSof =
          marker >= 0xc0 &&
          marker <= 0xcf &&
          marker !== 0xc4 &&
          marker !== 0xc8 &&
          marker !== 0xcc
        if (isSof) {
          if (offset + 8 >= head.length) break
          // SOF: FF marker(2), longitud(2), precisión(1), alto(2), ancho(2).
          let height = (head[offset + 5] << 8) | head[offset + 6]
          let width = (head[offset + 7] << 8) | head[offset + 8]
          // La foto de cámara suele guardarse girada con orientación EXIF:
          // las dimensiones visible y de decodificación están intercambiadas.
          if (orientation >= 5 && orientation <= 8) {
            ;[width, height] = [height, width]
          }
          return width > 0 && height > 0 ? { width, height } : null
        }

        offset += 2 + length
      }
    }
  } catch {
    // Cabecera no reconocida: se usará el fallback de decodificación.
  }

  return null
}

function chatCanvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }

    try {
      canvas.toBlob((blob) => finish(blob), type, quality)
    } catch {
      finish(null)
    }
  })
}

/**
 * Reducción con decodificación reducida real para el modo «Optimizada».
 *
 * - Intenta `createImageBitmap(blob, { resizeWidth, resizeHeight, resizeQuality })`
 *   para que el decodificador nativo entregue directamente un bitmap pequeño.
 * - Si el WebView no soporta esas opciones, usa un único bitmap (o `<img>`)
 *   como fallback, sin crear buffers duplicados.
 * - El bitmap/Canvas se liberan siempre en `finally`, incluso si el envío se
 *   cancela o ocurre un error.
 */
async function reduceChatImageForOptimized(
  file,
  { maxSide = 1920, quality = 0.86 } = {},
) {
  if (!file || !String(file.type ?? '').startsWith('image/')) return file
  if (String(file.type ?? '').toLowerCase().includes('gif')) return file

  const dimensions = await readImageDimensionsFromBlob(file)
  let targetWidth = 0
  let targetHeight = 0

  if (dimensions) {
    const scale = Math.min(
      1,
      maxSide / Math.max(dimensions.width, dimensions.height),
    )
    // Si ya es pequeña y ligera, no hace falta recomprimirla.
    if (scale === 1 && file.size <= 900 * 1024) return file
    targetWidth = Math.max(1, Math.round(dimensions.width * scale))
    targetHeight = Math.max(1, Math.round(dimensions.height * scale))
  }

  let bitmap = null
  let imageElement = null
  let objectUrl = ''
  let canvas = null
  let context = null
  let releaseSource = null

  try {
    if (typeof createImageBitmap === 'function') {
      if (targetWidth > 0 && targetHeight > 0) {
        try {
          const useWidth = targetWidth >= targetHeight
          bitmap = await createImageBitmap(file, {
            resizeQuality: 'low',
            // Una sola dimensión: el decodificador calcula la otra conservando
            // la proporción real aunque la foto tenga rotación EXIF.
            ...(useWidth
              ? { resizeWidth: targetWidth }
              : { resizeHeight: targetHeight }),
          })
        } catch {
          bitmap = null
        }
      } else {
        // Sin dimensiones en la cabecera: una sola decodificación reducida
        // para obtener la proporción sin cargar el bitmap original completo.
        try {
          bitmap = await createImageBitmap(file, {
            resizeWidth: maxSide,
            resizeQuality: 'low',
          })
          const sourceWidth = bitmap.width || maxSide
          const sourceHeight = bitmap.height || maxSide
          const scale = Math.min(
            1,
            maxSide / Math.max(sourceWidth, sourceHeight),
          )
          targetWidth = Math.max(1, Math.round(sourceWidth * scale))
          targetHeight = Math.max(1, Math.round(sourceHeight * scale))
        } catch {
          bitmap = null
        }
      }

      releaseSource = () => {
        try {
          bitmap?.close?.()
        } catch {
          // El bitmap ya estaba cerrado.
        }
        bitmap = null
      }

      if (!bitmap) {
        // Fallback para WebView sin opciones de resize: un único bitmap.
        try {
          bitmap = await createImageBitmap(file)
          const sourceWidth = bitmap.width || 1
          const sourceHeight = bitmap.height || 1
          const scale = Math.min(
            1,
            maxSide / Math.max(sourceWidth, sourceHeight),
          )
          if (!targetWidth || !targetHeight) {
            targetWidth = Math.max(1, Math.round(sourceWidth * scale))
            targetHeight = Math.max(1, Math.round(sourceHeight * scale))
          }
        } catch {
          bitmap = null
        }
      }
    }

    if (!bitmap) {
      // Fallback final: <img> con object URL; se revoca siempre en finally.
      objectUrl = URL.createObjectURL(file)
      imageElement = await new Promise((resolve, reject) => {
        const image = new Image()
        image.decoding = 'async'
        image.onload = () => resolve(image)
        image.onerror = () =>
          reject(new Error('La imagen seleccionada no es válida.'))
        image.src = objectUrl
      })
      const sourceWidth = imageElement.naturalWidth || imageElement.width || 1
      const sourceHeight =
        imageElement.naturalHeight || imageElement.height || 1
      const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight))
      if (!targetWidth || !targetHeight) {
        targetWidth = Math.max(1, Math.round(sourceWidth * scale))
        targetHeight = Math.max(1, Math.round(sourceHeight * scale))
      }
      releaseSource = () => {
        try {
          imageElement.src = ''
        } catch {
          // La imagen ya no estaba cargada.
        }
        imageElement = null
      }
    }

    // El lienzo toma siempre la proporción real del bitmap ya decodificado
    // (con su orientación aplicada), nunca dimensiones forzadas de la cabecera.
    const sourceWidth = bitmap
      ? bitmap.width || 0
      : imageElement?.naturalWidth || imageElement?.width || 0
    const sourceHeight = bitmap
      ? bitmap.height || 0
      : imageElement?.naturalHeight || imageElement?.height || 0
    if (!sourceWidth || !sourceHeight) return file
    const outputScale = Math.min(
      1,
      maxSide / Math.max(sourceWidth, sourceHeight),
    )
    const outputWidth = Math.max(1, Math.round(sourceWidth * outputScale))
    const outputHeight = Math.max(1, Math.round(sourceHeight * outputScale))

    canvas = document.createElement('canvas')
    canvas.width = outputWidth
    canvas.height = outputHeight
    context = canvas.getContext('2d')
    if (!context) return file

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, outputWidth, outputHeight)
    context.drawImage(
      bitmap || imageElement,
      0,
      0,
      outputWidth,
      outputHeight,
    )

    // Liberar la fuente decodificada antes de codificar el JPEG.
    releaseSource?.()
    releaseSource = null

    const blob = await chatCanvasToBlob(canvas, 'image/jpeg', quality)
    if (!blob?.size || blob.size >= file.size) return file

    const baseName =
      String(file.name ?? 'foto').replace(/\.[^.]+$/, '') || 'foto'
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    })
  } catch {
    return file
  } finally {
    releaseSource?.()
    if (bitmap) {
      try {
        bitmap.close?.()
      } catch {
        // El bitmap ya estaba cerrado.
      }
      bitmap = null
    }
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl)
      } catch {
        // La URL ya estaba revocada.
      }
      objectUrl = ''
    }
    imageElement = null
    if (canvas) {
      try {
        canvas.width = 0
        canvas.height = 0
      } catch {
        // El canvas ya no estaba disponible.
      }
      canvas = null
    }
    context = null
  }
}

/**
 * Prepara una foto del chat en calidad «Optimizada»: convierte formatos no
 * compatibles y aplica un redimensionado/compresión ligera (máx. 1920 px en
 * JPEG) con decodificación reducida para que viaje ligera y sin picos de
 * memoria en gama baja.
 */
async function prepareChatImageForUpload(file) {
  const maxBytes = 15 * 1024 * 1024
  const rawType = String(file.type ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()
  const supportedType = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
  ].includes(rawType)
  let prepared = file

  if (!supportedType) {
    prepared = await prepareStatusImage(file, {
      maxSide: 8192,
      quality: 0.96,
    })
  }

  const isGif = String(prepared.type ?? '').toLowerCase().includes('gif')
  if (!isGif) {
    const light = await reduceChatImageForOptimized(prepared, {
      maxSide: 1920,
      quality: 0.86,
    }).catch(() => prepared)
    if (light?.size) prepared = light
  }

  if (prepared.size > maxBytes) {
    const attempts = [
      { maxSide: 1920, quality: 0.8 },
      { maxSide: 1280, quality: 0.76 },
      { maxSide: 1080, quality: 0.7 },
    ]

    for (const attempt of attempts) {
      const candidate = await prepareStatusImage(prepared, attempt)
      if (candidate?.size && candidate.size < prepared.size) {
        prepared = candidate
      }
      if (prepared.size <= maxBytes) break
    }
  }

  return prepared
}

/** Envía a Supabase un elemento de la cola pendiente (texto o adjunto). */
async function submitQueuedMessage(item, file, userId) {
  const conversationId = item.conversationId
  const replyToId = item.replyToId ?? null
  const forwarded = Boolean(item.forwarded)
  const forwardQuote = item.forwardQuote ?? null

  if (item.kind === 'audio') {
    if (!file) throw new Error('No se encontró el audio pendiente.')
    const audioUrl = await uploadChatAudio(userId, conversationId, file)
    return createAudioMessage(conversationId, userId, {
      audioUrl,
      durationMs: item.audioDurationMs,
      body: item.text || 'Nota de voz',
      replyToId,
      forwarded,
      forwardQuote,
    })
  }

  if (item.kind === 'image') {
    if (!file) throw new Error('No se encontró la foto pendiente.')
    const isSticker = item.statusMeta?.mediaType === 'sticker'
    const quality = normalizeMediaQuality(item.mediaQuality)
    const prepared =
      isSticker || quality === MEDIA_QUALITY_ORIGINAL
        ? file
        : await prepareChatImageForUpload(file)
    const imageUrl = await uploadChatImage(userId, conversationId, prepared)
    const row = await createImageMessage(conversationId, userId, {
      imageUrl,
      body: item.text || 'Foto',
      replyToId,
      forwarded,
      forwardQuote,
      statusMeta: item.statusMeta ?? null,
    })
    return { row, file: prepared }
  }

  if (item.kind === 'file') {
    if (!file) throw new Error('No se encontró el archivo pendiente.')
    const meta = item.statusMeta ?? {}
    const baseMimeType = meta.mimeType || file.type || 'application/octet-stream'
    const mediaType =
      meta.mediaType || (baseMimeType.toLowerCase().startsWith('video/') ? 'video' : 'file')
    const quality = normalizeMediaQuality(item.mediaQuality)
    const prepared =
      mediaType === 'video' && quality !== MEDIA_QUALITY_ORIGINAL
        ? await prepareChatVideoForUpload(file)
        : file
    const mimeType = prepared.type || baseMimeType
    const fileName =
      (prepared !== file && prepared.name) ||
      meta.fileName ||
      prepared.name ||
      'archivo'
    const attachmentUrl =
      mediaType === 'video'
        ? await uploadChatVideo(userId, conversationId, prepared)
        : await uploadChatFile(userId, conversationId, file)
    const row = await createFileMessage(conversationId, userId, {
      attachmentUrl,
      body: item.text || (mediaType === 'video' ? 'Vídeo' : 'Archivo'),
      fileName,
      mimeType,
      mediaType,
      replyToId,
      forwarded,
      forwardQuote,
      album: albumFromStatusMeta(meta),
    })
    return { row, file: prepared }
  }

  const row = await sendTextMessage(conversationId, userId, item.text, {
    replyToId,
    forwarded,
    forwardQuote,
  })
  return { row, file: null }
}

/**
 * Guarda en la caché local del teléfono el archivo que se acaba de enviar,
 * asociado a la URL real de Supabase. Así el remitente conserva sus fotos,
 * notas de voz, vídeos y archivos disponibles sin conexión y no tiene que
 * descargarlos otra vez.
 */
function cacheSentChatMedia(message, file) {
  if (!message?.attachmentUrl || !(file instanceof Blob)) return null

  const meta = message.statusMeta ?? {}
  const mime = String(meta.mimeType || file.type || '').toLowerCase()
  const kind =
    message.kind === 'audio'
      ? 'audio'
      : message.kind === 'image'
        ? 'image'
        : meta.mediaType === 'video' || mime.startsWith('video/')
          ? 'video'
          : 'file'

  return cacheChatMediaFromBlob(message.attachmentUrl, file, {
    kind,
    mime: meta.mimeType || file.type || '',
    fileName: meta.fileName || file.name || '',
  }).catch(() => false)
}

/**
 * Selecciona fotos y notas de voz recientes para precargarlas en tiempo libre
 * y que el chat se pueda abrir sin conexión. Los vídeos y archivos pesados no
 * se descargan solos para cuidar datos, batería y almacenamiento.
 */
function chatMediaPrefetchCandidates(conversations, limit = 120) {
  if (!Array.isArray(conversations) || conversations.length === 0) return []

  const ordered = conversations
    .map((conversation) => {
      const messages = Array.isArray(conversation.messages)
        ? conversation.messages
        : []
      const last = messages[messages.length - 1]
      return {
        messages,
        time: new Date(last?.sentAt ?? 0).getTime() || 0,
      }
    })
    .sort((first, second) => second.time - first.time)

  const candidates = []
  const seen = new Set()

  for (const conversation of ordered) {
    let perConversation = 0

    for (
      let index = conversation.messages.length - 1;
      index >= 0 && perConversation < 40 && candidates.length < limit;
      index -= 1
    ) {
      const message = conversation.messages[index]
      if (!message || message.pending || message.failed) continue

      const kind =
        message.kind === 'image'
          ? 'image'
          : message.kind === 'audio'
            ? 'audio'
            : null
      if (!kind) continue

      const url = String(message.attachmentUrl ?? '').trim()
      if (!/^https?:\/\//i.test(url) || seen.has(url)) continue

      seen.add(url)
      candidates.push({ url, kind })
      perConversation += 1
    }

    if (candidates.length >= limit) break
  }

  return candidates
}

/** Traduce errores crudos de Postgres/Supabase a algo entendible. */
function conversationErrorMessage(error) {
  const message = String(error?.message ?? '').trim()
  const code = String(error?.code ?? '')

  if (
    code === '23503' ||
    /foreign key|violates|perfil|profile|sesión/i.test(message)
  ) {
    return 'No se pudo abrir el chat. Vuelve a iniciar sesión para actualizar tu perfil.'
  }

  return message || 'No se pudo abrir la conversación.'
}

function sameStoreList(next, previous) {
  if (next.length !== previous.length) return false

  const byId = new Map(previous.map((store) => [store.id, store]))

  return next.every((store) => {
    const current = byId.get(store.id)

    return (
      current &&
      current.name === store.name &&
      current.photo === store.photo &&
      current.photoOriginal === store.photoOriginal &&
      sameFraming(current.photoFraming, store.photoFraming) &&
      current.banner === store.banner &&
      current.bannerOriginal === store.bannerOriginal &&
      sameFraming(current.bannerFraming, store.bannerFraming) &&
      current.online === store.online &&
      current.presenceState === store.presenceState &&
      (store.presenceState === PRESENCE_ACTIVE ||
        current.lastSeen === store.lastSeen) &&
      current.presenceNote === store.presenceNote &&
      current.phrase === store.phrase &&
      current.lastSeen === store.lastSeen &&
      current.connection === store.connection &&
      current.username === store.username &&
      current.emoji === store.emoji &&
      current.accent === store.accent
    )
  })
}

/**
 * Compara dos listas de estados para evitar re-renderizar toda la interfaz
 * cuando el sondeo periódico devuelve exactamente lo mismo que ya se pinta.
 */
function sameStatusList(next, previous) {
  if (next === previous) return true
  if (next.length !== previous.length) return false

  for (let index = 0; index < next.length; index += 1) {
    const current = next[index]
    const stored = previous[index]

    if (current === stored) continue
    if (!current || !stored) return false

    if (
      current.id !== stored.id ||
      current.createdAt !== stored.createdAt ||
      current.expiresAt !== stored.expiresAt ||
      current.text !== stored.text ||
      current.image !== stored.image ||
      current.video !== stored.video ||
      current.mediaType !== stored.mediaType ||
      current.videoDurationMs !== stored.videoDurationMs ||
      current.author !== stored.author ||
      current.photo !== stored.photo ||
      !sameFraming(
        current.photoFraming,
        stored.photoFraming,
      ) ||
      !sameFraming(current.framing, stored.framing) ||
      current.userId !== stored.userId ||
      current.bgColor !== stored.bgColor ||
      current.accent !== stored.accent ||
      current.authorTheme !== stored.authorTheme ||
      current.authorAccent !== stored.authorAccent ||
      current.location !== stored.location ||
      current.music !== stored.music ||
      current.allowDownload !== stored.allowDownload ||
      current.views !== stored.views
    ) {
      return false
    }
  }

  return true
}

function applyStatusReactionOptimistic(current, reaction) {
  const next = {
    ...EMPTY_STATUS_REACTIONS,
    ...(current ?? {}),
    like: Math.max(0, Number(current?.like) || 0),
    love: Math.max(0, Number(current?.love) || 0),
    funny: Math.max(0, Number(current?.funny) || 0),
    wow: Math.max(0, Number(current?.wow) || 0),
    mine: current?.mine ?? null,
  }

  if (next.mine === reaction) return next
  if (next.mine) next[next.mine] = Math.max(0, next[next.mine] - 1)
  next[reaction] = Math.max(0, Number(next[reaction]) || 0) + 1
  next.mine = reaction
  return next
}

const BASE_NAVIGATION = {
  activeTab: 'chats',
  activeConversationId: null,
  selectedStoreId: null,
  panel: null,
  searchOpen: false,
  quickStatusId: null,
}

function getInitialThemeId() {
  try {
    const storedThemeId = window.localStorage.getItem(THEME_STORAGE_KEY)

    if (THEME_PRESETS.some((theme) => theme.id === storedThemeId)) {
      return storedThemeId
    }
  } catch {
    // El almacenamiento puede no estar disponible.
  }

  return DEFAULT_THEME_ID
}

function getInitialSignature() {
  try {
    const storedSignature = window.localStorage.getItem(SIGNATURE_STORAGE_KEY)

    if (storedSignature) {
      return normalizeSignature(JSON.parse(storedSignature))
    }
  } catch {
    // El almacenamiento puede no estar disponible.
  }

  return DEFAULT_SIGNATURE
}

function normalizeNavigation(snapshot = {}) {
  const next = {
    ...BASE_NAVIGATION,
    ...snapshot,
  }

  // Compatibilidad con versiones anteriores que abrían Estados como panel.
  if (next.panel === 'status') {
    next.panel = null
    next.activeTab = 'status'
  }

  next.activeTab =
    next.activeTab === 'stores'
      ? 'stores'
      : next.activeTab === 'status'
        ? 'status'
        : next.activeTab === 'tools'
          ? 'tools'
          : 'chats'

  return next
}

export function AppProvider({ children, authUser = null }) {
  const auth = useAuth()
  const patchAuthProfile = auth.patchProfile
  const accountProfile = auth.profile
  const accountProfileLoading = auth.profileLoading
  const remoteUserId = !auth.isDev && auth.user?.id ? auth.user.id : null
  const isRemoteChat = Boolean(remoteUserId)
  const [localCurrentUser, setLocalCurrentUser] = useState(() =>
    getInitialProfile(authUser),
  )

  // En una sesión real el perfil de Supabase es la fuente de verdad. En modo
  // desarrollo seguimos usando el perfil guardado en localStorage.
  const currentUser = useMemo(() => {
    const authProfile = auth.isDev ? null : auth.profile

    if (!authProfile) return localCurrentUser

    return {
      ...localCurrentUser,
      id: authProfile.id,
      nombre:
        authProfile.full_name?.trim() ||
        authProfile.username ||
        authUser?.email ||
        localCurrentUser.nombre,
      email: authProfile.email || authUser?.email || localCurrentUser.email,
      phrase: authProfile.status_message ?? '',
      photo: authProfile.avatar_url ?? '',
      photoOriginal:
        authProfile.avatar_original_url || authProfile.avatar_url || '',
      photoFraming: resolveFraming(
        null,
        authProfile.avatar_url || authProfile.avatar_original_url,
      ),
      banner: authProfile.banner_url ?? '',
      bannerOriginal:
        authProfile.banner_original_url || authProfile.banner_url || '',
      bannerFraming: resolveFraming(
        null,
        authProfile.banner_url || authProfile.banner_original_url,
      ),
      username: authProfile.username ?? null,
      status: authProfile.status ?? 'online',
      statusMessage: authProfile.status_message ?? '',
    }
  }, [auth.profile, auth.isDev, authUser, localCurrentUser])

  const [ownPresenceState, setOwnPresenceState] = useState(PRESENCE_ACTIVE)
  const [themeId, setThemeId] = useState(getInitialThemeId)
  const themeChannelRef = useRef(null)
  const themePushRef = useRef('')
  const [darkMode, setDarkMode] = useState(getStoredDarkMode)
  const [signature, setSignature] = useState(getInitialSignature)
  const [activeTab, setActiveTab] = useState('chats')

  // Caché offline aislada por usuario. La copia compacta de localStorage se
  // lee de forma sincrónica para pintar contactos, chats y estados en el primer
  // render; IndexedDB completa la hidratación justo después.
  const cacheUserId = remoteUserId ?? currentUser.id
  const alertUserId = remoteUserId ?? currentUser.id ?? 'local'
  const [bootCache] = useState(() => {
    const snapshot = readCachedSnapshotSync(cacheUserId)
    const pending = readPendingMessagesSync(cacheUserId)
    const notification = peekBootNotificationTargetSync()

    const baseStores = snapshot
      ? snapshot.contacts ?? []
      : isRemoteChat
        ? []
        : [...STORES, ...DEV_FOLLOW_CONTACTS]

    const baseConversations = snapshot
      ? attachPendingToConversations(
          (snapshot.conversations ?? []).map(withNormalizedMessages),
          pending,
        )
      : isRemoteChat
        ? []
        : [...INITIAL_CONVERSATIONS, ...DEV_FOLLOW_CONVERSATIONS]

    const resolved = applyNotificationTarget(
      baseStores,
      baseConversations,
      notification,
      cacheUserId,
    )

    return {
      snapshot,
      pending,
      notification,
      resolved,
      stores: resolved?.stores ?? baseStores,
      conversations: resolved?.conversations ?? baseConversations,
      activeConversationId: resolved?.conversationId ?? null,
    }
  })
  const cachedSnapshot = bootCache.snapshot
  const cachedPending = bootCache.pending
  const bootNotification = bootCache.notification
  const bootResolved = bootCache.resolved

  const [stores, setStores] = useState(bootCache.stores)
  const [conversations, setConversations] = useState(
    bootCache.conversations,
  )
  const [pendingMessages, setPendingMessages] = useState(cachedPending)
  const [cacheReady, setCacheReady] = useState(false)
  const [activeConversationId, setActiveConversationId] = useState(
    bootCache.activeConversationId,
  )
  const [selectedStoreId, setSelectedStoreId] = useState(null)
  const [followedStoreIds, setFollowedStoreIds] = useState(
    () => new Set(['store_pizza_mia', 'store_burger_lab']),
  )
  const [reviewsByStore, setReviewsByStore] = useState(INITIAL_REVIEWS)
  const [statuses, setStatuses] = useState(() => {
    if (cachedSnapshot) return cachedSnapshot.statuses ?? []
    return isRemoteChat ? [] : INITIAL_STATUSES
  })
  // En modo de prueba las reacciones y vistas viven en memoria para poder
  // probar toda la experiencia sin base de datos. En remoto las reacciones se
  // cachean por estado y se notifican solo a los suscriptores de ese estado.
  const [, setLocalStatusViewers] = useState({})
  const [seenStatusIds, setSeenStatusIds] = useState(getInitialSeenStatusIds)
  const [showStatusSlider, setShowStatusSlider] = useState(true)
  const [showActiveUsers, setShowActiveUsers] = useState(true)
  const [shareStatusesInCarousels, setShareStatusesInCarousels] = useState(true)
  const [nudgesEnabled, setNudgesEnabled] = useState(getInitialNudgesEnabled)
  const [restrictedCarouselAuthorIds, setRestrictedCarouselAuthorIds] =
    useState(() => new Set())
  const [panel, setPanel] = useState(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [quickStatusId, setQuickStatusId] = useState(null)
  const [toast, setToast] = useState(null)
  const [nudgeNotice, setNudgeNotice] = useState(null)
  const [chatFocus, setChatFocus] = useState(null)
  const [followStates, setFollowStates] = useState(() => {
    if (cachedSnapshot) return new Map(cachedSnapshot.follow?.states ?? [])
    return isRemoteChat ? new Map() : new Map(DEV_FOLLOW_STATES)
  })
  const [followRequests, setFollowRequests] = useState(() => {
    if (cachedSnapshot) return cachedSnapshot.follow?.requests ?? []
    return isRemoteChat ? [] : DEV_FOLLOW_REQUESTS
  })
  const [followContacts, setFollowContacts] = useState(() => {
    if (cachedSnapshot) return cachedSnapshot.follow?.contacts ?? []
    return []
  })
  const [followNotice, setFollowNotice] = useState(null)
  const [blockedUsers, setBlockedUsers] = useState(() => {
    if (cachedSnapshot) {
      return normalizeCachedBlockedUsers(cachedSnapshot.follow?.blocked)
    }
    return isRemoteChat ? [] : getInitialBlockedUsers(localCurrentUser.id)
  })
  const [chatDecorations, setChatDecorations] = useState(() =>
    readChatDecorations(currentUser.id),
  )
  const [mutedConversationIds, setMutedConversationIds] = useState(() =>
    readMutedConversationIds(currentUser.id),
  )
  const [clearedChats, setClearedChats] = useState(() =>
    readClearedChats(currentUser.id),
  )
  const [hiddenMessageIds, setHiddenMessageIds] = useState(() =>
    readHiddenMessageIds(currentUser.id),
  )

  /**
   * Aplica el tema de interfaz de un contacto a sus estados y a su ficha para
   * que los círculos cambien al instante, incluso antes del siguiente sondeo.
   */
  const applyContactTheme = useCallback((userId, rawThemeId) => {
    const contactTheme = normalizeThemeId(rawThemeId)
    if (!userId || !contactTheme) return

    const accent = getThemeAccent(contactTheme, '#0b6fd1')

    setStores((previous) => {
      let changed = false
      const next = previous.map((store) => {
        if (store?.id !== userId || store.accent === accent) return store
        changed = true
        return { ...store, accent }
      })
      return changed ? next : previous
    })

    setStatuses((previous) => {
      let changed = false
      const next = previous.map((status) => {
        if (getStatusAuthorId(status) !== userId) return status
        if (
          status.authorTheme === contactTheme &&
          status.authorAccent === accent
        ) {
          return status
        }
        changed = true
        return { ...status, authorTheme: contactTheme, authorAccent: accent }
      })
      return changed ? next : previous
    })
  }, [])

  const broadcastTheme = useCallback((userId, nextThemeId) => {
    const channel = themeChannelRef.current
    if (!channel || channel.state !== 'joined' || !userId || !nextThemeId) {
      return
    }

    channel
      .send({
        type: 'broadcast',
        event: 'theme',
        payload: { userId, themeId: nextThemeId },
      })
      .catch(() => {})
  }, [])

  /**
   * Guarda el color de interfaz propio en Supabase y avisa por Realtime a los
   * demás dispositivos. Si falla la red queda pendiente para el próximo
   * arranque o cambio de color.
   */
  const pushProfileTheme = useCallback(
    (userId, nextThemeId) => {
      const nextTheme = normalizeThemeId(nextThemeId)
      if (!userId || !nextTheme) return

      const key = `${userId}:${nextTheme}`
      if (themePushRef.current === key) return
      themePushRef.current = key

      try {
        window.localStorage.setItem(THEME_PENDING_SYNC_KEY, nextTheme)
      } catch {
        // El almacenamiento puede no estar disponible.
      }

      updateOwnProfile(userId, { interface_theme: nextTheme })
        .then(() => {
          try {
            if (
              window.localStorage.getItem(THEME_PENDING_SYNC_KEY) === nextTheme
            ) {
              window.localStorage.removeItem(THEME_PENDING_SYNC_KEY)
            }
          } catch {
            // El almacenamiento puede no estar disponible.
          }

          broadcastTheme(userId, nextTheme)
        })
        .catch(() => {
          themePushRef.current = ''
        })
    },
    [broadcastTheme],
  )

  // Mantiene sincronizado el color propio con el perfil remoto: al entrar en
  // una cuenta nueva se publica el color local; si la cuenta ya tiene uno
  // guardado, se adopta en este dispositivo.
  useEffect(() => {
    if (!remoteUserId || !accountProfile || accountProfileLoading) {
      return undefined
    }

    let pending = ''
    try {
      pending = normalizeThemeId(
        window.localStorage.getItem(THEME_PENDING_SYNC_KEY),
      )
    } catch {
      // El almacenamiento puede no estar disponible.
    }

    if (pending) {
      pushProfileTheme(remoteUserId, pending)
      if (pending === themeId) return undefined

      const timer = window.setTimeout(() => setThemeId(pending), 0)
      return () => window.clearTimeout(timer)
    }

    const remoteTheme = normalizeThemeId(accountProfile.interface_theme)
    if (remoteTheme) {
      if (remoteTheme === themeId) return undefined

      const timer = window.setTimeout(() => setThemeId(remoteTheme), 0)
      return () => window.clearTimeout(timer)
    }

    patchAuthProfile?.({ interface_theme: themeId })
    pushProfileTheme(remoteUserId, themeId)
    return undefined
  }, [
    accountProfile,
    accountProfileLoading,
    patchAuthProfile,
    pushProfileTheme,
    remoteUserId,
    themeId,
  ])

  // Escucha en vivo los cambios de color de interfaz de los contactos.
  useEffect(() => {
    if (!remoteUserId) return undefined

    let active = true
    let channel = null
    const cancel = scheduleIdle(
      () => {
        subscribeToThemeChanges((payload) => {
          if (!active || !payload?.userId || !payload?.themeId) return
          applyContactTheme(payload.userId, payload.themeId)
        })
          .then((next) => {
            if (!active) {
              if (next) unsubscribeFromThemeChanges(next)
              return
            }
            channel = next
            themeChannelRef.current = next
          })
          .catch(() => {})
      },
      { delay: 280, timeout: 1100 },
    )

    return () => {
      active = false
      cancel()
      if (channel) unsubscribeFromThemeChanges(channel)
      themeChannelRef.current = null
    }
  }, [applyContactTheme, remoteUserId])

  const blockedUserIds = useMemo(
    () => new Set(blockedUsers.map((contact) => contact.id)),
    [blockedUsers],
  )

  const seenStatusesSavedRef = useRef(false)

  useEffect(() => {
    // La primera lectura ya viene de localStorage; no hace falta reescribirla
    // en el arranque. Los cambios posteriores se guardan en tiempo libre.
    if (!seenStatusesSavedRef.current) {
      seenStatusesSavedRef.current = true
      return undefined
    }

    return scheduleIdle(
      () => {
        try {
          window.localStorage.setItem(
            SEEN_STATUSES_STORAGE_KEY,
            JSON.stringify([...seenStatusIds].slice(-600)),
          )
        } catch {
          // El almacenamiento puede no estar disponible.
        }
      },
      { delay: 300, timeout: 1500 },
    )
  }, [seenStatusIds])

  // Precarga los archivos de los estados activos y retira de la caché los que
  // ya caducaron. Todo ocurre en segundo plano, sin bloquear el primer render.
  useEffect(() => {
    return scheduleIdle(
      () => {
        prefetchStatusMedia(statuses)
        prefetchStatusVideoPosters(statuses)
      },
      { delay: 900, timeout: 2500 },
    )
  }, [statuses])

  useEffect(() => {
    return scheduleIdle(
      () => {
        pruneStatusMedia().catch(() => {})
      },
      { delay: 2600, timeout: 3500 },
    )
  }, [])

  const [initialNavigation] = useState(() =>
    normalizeNavigation({
      ...BASE_NAVIGATION,
      activeTab: 'chats',
      activeConversationId: bootCache.activeConversationId,
    }),
  )
  const currentNavigationRef = useRef(initialNavigation)
  // Copia en memoria de la pila de historial por profundidad. Permite aplicar
  // el retroceso de forma síncrona (sin esperar al popstate asíncrono) para
  // que la vista destino ya esté montada cuando termina el gesto de borde.
  const navigationStackRef = useRef([initialNavigation])
  const pendingTabRef = useRef(null)
  const remoteConversationIdsRef = useRef(
    new Set(bootCache.conversations.map((conversation) => conversation.id)),
  )
  const conversationsRef = useRef(bootCache.conversations)
  const storesRef = useRef(bootCache.stores)
  const lastNotificationKeyRef = useRef(
    bootNotification ? notificationTargetKey(bootNotification) : '',
  )
  const notificationOpenRef = useRef(null)
  const viewedStatusIdsRef = useRef(new Set())
  const localStatusReactionsRef = useRef({})
  const statusReactionConfirmedRef = useRef(new Map())
  const statusReactionSyncRef = useRef(new Map())
  const statusReactionVersionRef = useRef(new Map())
  const statusReactionListenersRef = useRef(new Map())
  const localStatusViewersRef = useRef({})
  const nudgeSeenRef = useRef(new Set())
  const activitySeenRef = useRef(new Set())
  const activityTimerRef = useRef(0)
  const nudgeBannerTimerRef = useRef(0)
  const lastNudgeSentAtRef = useRef(0)
  // En Android, document.visibilityState puede seguir en «visible» con la
  // pantalla apagada. Capacitor sí sabe si la app está realmente en primer
  // plano, así que lo usamos para no duplicar avisos.
  const nativeAppActiveRef = useRef(true)
  const messageSoundRef = useRef(new Set())
  const lastAlertedTsRef = useRef({ userId: '', value: 0 })
  const appliedClockOffsetRef = useRef(null)
  const followSignatureRef = useRef('')
  const followSeenRef = useRef(
    new Set(
      (bootCache.snapshot?.follow?.requests ?? [])
        .map((request) => request?.id)
        .filter((id) => typeof id === 'string' && id),
    ),
  )
  const blockedUserIdsRef = useRef(new Set())
  const mutedConversationIdsRef = useRef(new Set())
  const chatOriginRef = useRef(null)
  const pendingMessagesRef = useRef(cachedPending)
  // Adjuntos pendientes: archivo en memoria (mientras dura el envío), su URL
  // temporal para la vista previa y la escritura en IndexedDB en curso.
  const pendingFilesRef = useRef(new Map())
  const pendingObjectUrlsRef = useRef(new Map())
  const pendingAttachmentWritesRef = useRef(new Map())
  // Las escrituras a IndexedDB de adjuntos pendientes se encadenan de una en
  // una para no saturar la memoria ni el almacenamiento en gama baja.
  const pendingAttachmentWriteQueueRef = useRef(Promise.resolve())
  const networkFetchedRef = useRef(false)
  const flushingPendingRef = useRef(false)
  const flushCacheNowRef = useRef(false)
  // Peticiones iniciales compartidas: si dos efectos piden lo mismo a la vez
  // (arranque + foco + Realtime), todos esperan la misma promesa.
  const followGraphPromiseRef = useRef(null)
  const remoteChatsPromiseRef = useRef(null)
  const statusesPromiseRef = useRef(null)
  const initialSyncDoneRef = useRef(false)
  const [realtimeKey, setRealtimeKey] = useState(0)

  const getLastAlertedTs = useCallback(() => {
    const state = lastAlertedTsRef.current
    if (state.userId !== alertUserId) {
      state.userId = alertUserId
      state.value = readLastAlertedTs(alertUserId)
    }
    return state.value
  }, [alertUserId])

  const recordLastAlertedTs = useCallback(
    (timestamp) => {
      const state = lastAlertedTsRef.current
      if (state.userId !== alertUserId) {
        state.userId = alertUserId
        state.value = readLastAlertedTs(alertUserId)
      }
      const value = firstTimestamp(timestamp) || getServerNow()
      if (value > state.value) {
        state.value = value
        writeLastAlertedTs(alertUserId, value)
      }
    },
    [alertUserId],
  )

  const applyServerClockOffset = useCallback(() => {
    const offset = getClockOffset()
    if (offset === appliedClockOffsetRef.current) return
    appliedClockOffsetRef.current = offset
    setNativeClockOffset(offset).catch(() => {})
    persistSharedClockOffset(offset)
  }, [])

  // Latido de presencia: activo mientras la app está en primer plano, se
  // detiene al pasar a segundo plano y aplica un TTL corto para que un cierre
  // forzado no deje el contacto «en línea» de forma fantasma.
  useEffect(() => {
    let active = true
    let appListener = null
    let heartbeatTimer = 0
    let lastState = ''
    let lastSentAt = 0
    const nativePlatform = Capacitor.isNativePlatform()

    function isForeground() {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState !== 'visible'
      ) {
        return false
      }
      if (nativePlatform && !nativeAppActiveRef.current) return false
      return true
    }

    function sendPresence(nextState, { force = false } = {}) {
      if (!active) return

      const now = Date.now()
      if (
        nextState === lastState &&
        nextState !== PRESENCE_ACTIVE &&
        now - lastSentAt < 1200
      ) {
        return
      }
      if (
        !force &&
        nextState === PRESENCE_ACTIVE &&
        nextState === lastState &&
        now - lastSentAt < PRESENCE_HEARTBEAT_MS - 3000
      ) {
        return
      }

      lastState = nextState
      lastSentAt = now
      setOwnPresenceState((previous) =>
        previous === nextState ? previous : nextState,
      )

      if (!remoteUserId) return

      syncOwnPresence(remoteUserId, nextState)
        .then((result) => {
          if (!active || !result) return
          patchAuthProfile?.({
            presence_state: result.state,
            last_seen_at: result.lastSeenAt,
          })
        })
        .catch(() => {})
    }

    function stopHeartbeat() {
      if (!heartbeatTimer) return
      window.clearInterval(heartbeatTimer)
      heartbeatTimer = 0
    }

    function startHeartbeat() {
      if (heartbeatTimer || !active) return
      heartbeatTimer = window.setInterval(() => {
        if (!active) return
        if (!isForeground()) {
          stopHeartbeat()
          sendPresence(PRESENCE_BACKGROUND)
          return
        }
        sendPresence(PRESENCE_ACTIVE, { force: true })
      }, PRESENCE_HEARTBEAT_MS)
    }

    function enterForeground() {
      if (!active || !isForeground()) return
      sendPresence(PRESENCE_ACTIVE, { force: true })
      startHeartbeat()
    }

    function enterBackground() {
      stopHeartbeat()
      sendPresence(PRESENCE_BACKGROUND, { force: true })
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') enterForeground()
      else enterBackground()
    }

    function handleFocus() {
      enterForeground()
    }

    function handleBlur() {
      if (!nativePlatform) enterBackground()
    }

    function handleOnline() {
      if (isForeground()) enterForeground()
      else enterBackground()
    }

    function handlePageHide() {
      // En web/escritorio, cerrar la pestaña o ventana sí es un cierre real.
      // En Android el paso a segundo plano se gestiona con appStateChange.
      if (nativePlatform) return
      stopHeartbeat()
      sendPresence(PRESENCE_OFFLINE, { force: true })
    }

    const cancelIdle = scheduleIdle(
      () => {
        if (!active) return
        if (isForeground()) enterForeground()
        else enterBackground()
      },
      { delay: 250, timeout: 1200 },
    )

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleFocus)
    window.addEventListener('blur', handleBlur)
    window.addEventListener('online', handleOnline)
    if (!nativePlatform) {
      window.addEventListener('pagehide', handlePageHide)
    }

    if (nativePlatform) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        nativeAppActiveRef.current = Boolean(isActive)
        if (isActive) enterForeground()
        else enterBackground()
      }).then((handle) => {
        if (active) appListener = handle
        else handle.remove()
      })
    }

    return () => {
      active = false
      cancelIdle()
      stopHeartbeat()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('blur', handleBlur)
      window.removeEventListener('online', handleOnline)
      if (!nativePlatform) {
        window.removeEventListener('pagehide', handlePageHide)
      }
      appListener?.remove()
    }
  }, [patchAuthProfile, remoteUserId])

  useEffect(() => {
    remoteConversationIdsRef.current = new Set(
      conversations.map((conversation) => conversation.id),
    )
    conversationsRef.current = conversations
  }, [conversations])

  useEffect(() => {
    storesRef.current = stores
  }, [stores])

  useEffect(() => {
    blockedUserIdsRef.current = blockedUserIds
  }, [blockedUserIds])

  useEffect(() => {
    mutedConversationIdsRef.current = mutedConversationIds
  }, [mutedConversationIds])

  // Si Fiun arrancó desde una notificación, el evento optimista ya está en el
  // estado inicial: lo fijamos también en la caché local antes de que termine
  // la hidratación para que nunca se pierda ni parpadee.
  useEffect(() => {
    if (
      !bootResolved ||
      (!bootResolved.storesChanged && !bootResolved.conversationsChanged)
    ) {
      return
    }

    flushCacheNowRef.current = true
    if (cacheUserId) {
      patchCachedSnapshot(cacheUserId, {
        conversations: bootResolved.conversationsChanged
          ? [bootResolved.conversation]
          : [],
        stores: bootResolved.storesChanged ? [bootResolved.store] : [],
      })
    }
  }, [bootResolved, cacheUserId])

  /**
   * Los chats «vaciados» conservan la conversación, pero ocultan los mensajes
   * anteriores al momento en que se vaciaron. Así la lista y el hilo dejan de
   * mostrar el historial y los mensajes nuevos siguen llegando con normalidad.
   */
  const visibleConversations = useMemo(() => {
    const hasClearedChats = Object.keys(clearedChats).length > 0
    const hasHiddenMessages = hiddenMessageIds.size > 0

    if (!hasClearedChats && !hasHiddenMessages) return conversations

    return conversations.map((conversation) => {
      const clearedAt = clearedChats[conversation.id]
      const cutoff = clearedAt ? new Date(clearedAt).getTime() : NaN
      const hasCutoff = Number.isFinite(cutoff)

      if (!hasCutoff && !hasHiddenMessages) return conversation

      const messages = Array.isArray(conversation.messages)
        ? conversation.messages.filter(
            (message) =>
              (!hasCutoff || messageTimestamp(message) > cutoff) &&
              !hiddenMessageIds.has(message.id),
          )
        : []

      if (messages.length === conversation.messages?.length) {
        return conversation
      }

      return { ...conversation, messages }
    })
  }, [clearedChats, conversations, hiddenMessageIds])

  useLayoutEffect(() => {
    const theme = getThemeById(themeId)
    const root = document.documentElement

    root.style.setProperty('--ui-h', String(theme.hue))
    root.style.setProperty(
      '--ui-header-scrim',
      String(theme.headerScrim ?? 0),
    )
    root.style.setProperty(
      '--ui-strong-scrim',
      String(theme.strongScrim ?? 0),
    )
    root.style.setProperty(
      '--ui-panel-scrim',
      String(theme.panelScrim ?? 0),
    )

    applyColorMode(darkMode)

    const themeColorMeta = document.querySelector('meta[name="theme-color"]')
    themeColorMeta?.setAttribute(
      'content',
      darkMode
        ? `hsl(${theme.hue}, 30%, 12%)`
        : `hsl(${theme.hue}, 90%, 38%)`,
    )

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme.id)
    } catch {
      // El almacenamiento puede no estar disponible.
    }
  }, [darkMode, themeId])

  useEffect(() => {
    currentNavigationRef.current = normalizeNavigation({
      activeTab,
      activeConversationId,
      selectedStoreId,
      panel,
      searchOpen,
      quickStatusId,
    })
  }, [
    activeTab,
    activeConversationId,
    selectedStoreId,
    panel,
    searchOpen,
    quickStatusId,
  ])

  const applyNavigation = useCallback((snapshot) => {
    const next = normalizeNavigation(snapshot)

    currentNavigationRef.current = next
    setActiveTab(next.activeTab)
    setActiveConversationId(next.activeConversationId)
    setSelectedStoreId(next.selectedStoreId)
    setPanel(next.panel)
    setSearchOpen(next.searchOpen)
    setQuickStatusId(next.quickStatusId)
  }, [])

  const navigateTo = useCallback(
    (snapshot, { replace = false } = {}) => {
      const next = normalizeNavigation(snapshot)
      const depth = Number(window.history.state?.fiun?.depth ?? 0)
      const nextDepth = replace ? depth : depth + 1

      window.history[replace ? 'replaceState' : 'pushState'](
        { fiun: { depth: nextDepth, snapshot: next } },
        '',
      )

      const stack = navigationStackRef.current
      stack.length = nextDepth + 1
      stack[nextDepth] = next
      currentNavigationRef.current = next
      applyNavigation(next)
    },
    [applyNavigation],
  )

  const goBack = useCallback(() => {
    const depth = Number(window.history.state?.fiun?.depth ?? 0)

    if (depth > 0) {
      const stack = navigationStackRef.current
      const previous = stack[depth - 1]

      if (previous) {
        stack.length = depth
        applyNavigation(previous)
      }

      markProgrammaticHistoryBack()
      window.history.back()
      return
    }

    const next = normalizeNavigation(BASE_NAVIGATION)
    navigationStackRef.current = [next]
    currentNavigationRef.current = next
    applyNavigation(next)

    try {
      const currentState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {}
      window.history.replaceState(
        {
          ...currentState,
          fiun: { depth: 0, snapshot: next },
        },
        '',
      )
    } catch {
      // Si el historial no está disponible, la vista ya volvió igualmente.
    }
  }, [applyNavigation])

  useEffect(() => {
    // La app siempre arranca en la pantalla principal: si el historial conserva
    // una pestaña o panel de antes de recargar, se limpia para que el primer
    // toque en la barra inferior no recupere una vista antigua por error.
    const currentState =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {}

    window.history.replaceState(
      {
        ...currentState,
        fiun: { depth: 0, snapshot: currentNavigationRef.current },
      },
      '',
    )

    function handlePopState(event) {
      if (handleOverlayPopState(event)) return

      const snapshot = normalizeNavigation(
        event.state?.fiun?.snapshot ?? BASE_NAVIGATION,
      )
      const depth = Number(event.state?.fiun?.depth ?? 0)
      const stack = navigationStackRef.current
      stack.length = depth + 1
      stack[depth] = snapshot
      applyNavigation(snapshot)

      const pendingTab = pendingTabRef.current
      if (!pendingTab) return

      if (depth > 0) {
        markProgrammaticHistoryBack()
        window.history.go(-depth)
        return
      }

      pendingTabRef.current = null
      const next = normalizeNavigation({ activeTab: pendingTab })
      window.history.replaceState({ fiun: { depth: 0, snapshot: next } }, '')
      navigationStackRef.current = [next]
      currentNavigationRef.current = next
      applyNavigation(next)
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [applyNavigation])

  const showToast = useCallback((message) => {
    setToast({ id: createId('toast'), message })
  }, [])

  const dismissToast = useCallback(() => {
    setToast(null)
  }, [])

  const dismissNudgeNotice = useCallback(() => {
    setNudgeNotice(null)
    window.clearTimeout(nudgeBannerTimerRef.current)
  }, [])

  const ackChatFocus = useCallback((focusId) => {
    setChatFocus((previous) =>
      previous && (!focusId || previous.id === focusId) ? null : previous,
    )
  }, [])

  /** Reemplaza la cola local de mensajes pendientes y la persiste. */
  const replacePendingQueue = useCallback(
    (nextQueue) => {
      const next = Array.isArray(nextQueue) ? nextQueue : []
      pendingMessagesRef.current = next
      setPendingMessages(next)

      if (cacheUserId) writePendingMessages(cacheUserId, next)
    },
    [cacheUserId],
  )

  /** Quita un mensaje de la cola pendiente (por ejemplo, al llegar del servidor). */
  const forgetPendingMessage = useCallback(
    (messageId, { keepAttachment = false } = {}) => {
      if (!messageId) return
      const current = pendingMessagesRef.current
      const item = current.find((message) => message.id === messageId)
      const next = current.filter((message) => message.id !== messageId)

      if (next.length === current.length) return

      if (item?.attachmentId) {
        pendingFilesRef.current.delete(item.attachmentId)
        pendingAttachmentWritesRef.current.delete(item.attachmentId)
        if (cacheUserId) deletePendingAttachment(cacheUserId, item.attachmentId)

        if (!keepAttachment) {
          const url = pendingObjectUrlsRef.current.get(item.attachmentId)
          if (url) {
            URL.revokeObjectURL(url)
            pendingObjectUrlsRef.current.delete(item.attachmentId)
          }
        }
      }

      replacePendingQueue(next)
    },
    [cacheUserId, replacePendingQueue],
  )

  /**
   * Recrea las URL temporales de los adjuntos pendientes guardados en
   * IndexedDB para que se sigan viendo tras recargar o reabrir la app.
   */
  const hydratePendingAttachments = useCallback(
    async (items) => {
      if (!cacheUserId || !Array.isArray(items) || items.length === 0) {
        return items
      }

      let changed = false
      const next = []

      for (const item of items) {
        if (!item?.attachmentId) {
          next.push(item)
          continue
        }

        let url = pendingObjectUrlsRef.current.get(item.attachmentId)

        if (!url) {
          let blob = pendingFilesRef.current.get(item.attachmentId) ?? null

          if (!blob) {
            const write = pendingAttachmentWritesRef.current.get(
              item.attachmentId,
            )
            if (write) await write
            blob =
              pendingFilesRef.current.get(item.attachmentId) ??
              (await readPendingAttachment(
                cacheUserId,
                item.attachmentId,
              ).catch(() => null))
          }

          if (blob) {
            try {
              url = URL.createObjectURL(blob)
              pendingObjectUrlsRef.current.set(item.attachmentId, url)
            } catch {
              url = ''
            }
          }
        }

        if (url && item.attachmentUrl !== url) {
          next.push({ ...item, attachmentUrl: url })
          changed = true
        } else {
          next.push(item)
        }
      }

      if (!changed) return items

      const updatedById = new Map(next.map((item) => [item.id, item]))
      pendingMessagesRef.current = next
      setPendingMessages(next)
      setConversations((previous) =>
        previous.map((conversation) => {
          let touched = false
          const messages = conversation.messages.map((message) => {
            const updated = updatedById.get(message.id)
            if (!updated) return message
            touched = true
            return updated
          })

          return touched ? { ...conversation, messages } : conversation
        }),
      )

      return next
    },
    [cacheUserId],
  )

  /** Cambia la burbuja pendiente por el mensaje real devuelto por Supabase. */
  const replacePendingWithServerMessage = useCallback(
    (conversationId, pendingId, message) => {
      if (!conversationId || !pendingId || !message?.id) return

      setConversations((previous) =>
        previous.map((conversation) => {
          if (conversation.id !== conversationId) return conversation

          if (
            conversation.messages.some(
              (existingMessage) => existingMessage.id === message.id,
            )
          ) {
            return {
              ...conversation,
              messages: conversation.messages.filter(
                (existingMessage) => existingMessage.id !== pendingId,
              ),
            }
          }

          let replaced = false
          const messages = conversation.messages.map((existingMessage) => {
            if (existingMessage.id !== pendingId) return existingMessage
            replaced = true
            return message
          })

          return {
            ...conversation,
            messages: sortMessages(
              replaced ? messages : [...conversation.messages, message],
            ),
          }
        }),
      )
    },
    [],
  )

  /** Aplica una «foto» guardada sin esperar a Supabase. */
  const applyCachedSnapshot = useCallback((snapshot) => {
    if (!snapshot) return

    if (Array.isArray(snapshot.contacts)) {
      const mergedStores = mergeCachedStores(storesRef.current, snapshot.contacts)
      storesRef.current = mergedStores
      setStores(mergedStores)
    }

    if (Array.isArray(snapshot.conversations)) {
      const mergedConversations = mergeCachedConversations(
        conversationsRef.current,
        snapshot.conversations,
      )
      conversationsRef.current = mergedConversations
      remoteConversationIdsRef.current = new Set(
        mergedConversations.map((conversation) => conversation.id),
      )
      setConversations(
        attachPendingToConversations(
          mergedConversations,
          pendingMessagesRef.current,
        ),
      )
    }

    if (Array.isArray(snapshot.statuses)) {
      setStatuses(snapshot.statuses)
    }

    const follow = snapshot.follow

    if (follow) {
      if (Array.isArray(follow.states)) {
        setFollowStates(new Map(follow.states))
      }

      if (Array.isArray(follow.requests)) {
        setFollowRequests(follow.requests)
      }

      if (Array.isArray(follow.contacts)) {
        setFollowContacts(follow.contacts)
      }

      if (Array.isArray(follow.blocked)) {
        setBlockedUsers(normalizeCachedBlockedUsers(follow.blocked))
      }
    }
  }, [])

  // Hidratación completa desde IndexedDB. La copia sincrónica de localStorage
  // ya pintó la interfaz; esto añade el historial más largo si existe.
  useEffect(() => {
    beginOfflineSession(cacheUserId)
  }, [cacheUserId])

  useEffect(() => {
    let active = true

    if (!cacheUserId) return undefined

    async function hydrate() {
      try {
        const [snapshot, pending] = await Promise.all([
          readCachedSnapshot(cacheUserId),
          readPendingMessages(cacheUserId),
        ])

        if (!active) return

        // La «foto» se aplica antes de hidratar los adjuntos pendientes: así
        // las URL temporales de los archivos de la cola no se sobrescriben
        // con la copia del snapshot (que no guarda URL blob:).
        if (snapshot && !networkFetchedRef.current) {
          const isNewer =
            (snapshot.savedAt ?? 0) >= (cachedSnapshot?.savedAt ?? 0)

          if (isNewer) applyCachedSnapshot(snapshot)
        }

        if (pending.length > 0) {
          replacePendingQueue(pending)
          await hydratePendingAttachments(pending)
        }
      } catch {
        // Sin IndexedDB seguimos con la copia de localStorage.
      } finally {
        if (active) setCacheReady(true)
      }
    }

    // La copia sincrónica de localStorage ya pintó la interfaz; IndexedDB se
    // abre después del primer frame para no retrasar el toque inicial.
    const cancel = afterPaint(hydrate, { timeout: 700 })

    return () => {
      active = false
      cancel()
    }
  }, [
    applyCachedSnapshot,
    cacheUserId,
    cachedSnapshot,
    hydratePendingAttachments,
    replacePendingQueue,
  ])

  // Guarda contactos, conversaciones, estados y seguimientos con un pequeño
  // retardo para no escribir en cada render. Al ocultar o cerrar la app se
  // escribe de inmediato para no perder los últimos mensajes si el teléfono
  // mata el WebView en segundo plano.
  useEffect(() => {
    if (!cacheUserId || !cacheReady) return undefined

    const immediate = flushCacheNowRef.current
    flushCacheNowRef.current = false

    function persistSnapshot() {
      const snapshot = buildOfflineSnapshot({
        userId: cacheUserId,
        contacts: stores,
        conversations,
        statuses,
        followStates,
        followRequests,
        followContacts,
        blockedUsers,
      })

      writeCachedSnapshot(cacheUserId, snapshot, {
        normalized: true,
      }).catch(() => {})
    }

    function handlePageHide() {
      persistSnapshot()
    }

    function handleVisibility() {
      if (document.visibilityState === 'hidden') persistSnapshot()
    }

    let cancelIdle = null
    const timer = window.setTimeout(
      () => {
        // Construir la «foto» y serializarla puede recorrer muchos mensajes:
        // se hace en tiempo libre para no congelar la lista al arrancar.
        cancelIdle = scheduleIdle(
          () => {
            persistSnapshot()

            // Descarga en segundo plano, de una en una, las fotos y notas de
            // voz recientes para que el chat esté disponible sin conexión.
            if (remoteUserId) {
              prefetchChatMedia(chatMediaPrefetchCandidates(conversations))
            }
          },
          { timeout: 1600 },
        )
      },
      immediate ? 0 : 750,
    )

    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      window.clearTimeout(timer)
      cancelIdle?.()
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [
    blockedUsers,
    cacheReady,
    cacheUserId,
    conversations,
    followContacts,
    followRequests,
    followStates,
    remoteUserId,
    statuses,
    stores,
  ])

  /** Construye la lista de contactos remotos combinando chats y seguimientos. */
  const mergeRemoteStores = useCallback(
    (chatProfiles, graph) => {
      const byId = new Map()
      const previousById = new Map(
        (storesRef.current ?? []).map((store) => [store.id, store]),
      )
      const hasGraphStates = graph?.stateByUserId instanceof Map

      function addProfile(profile) {
        if (!profile?.id || profile.id === remoteUserId) return

        const contact = mapProfileToContact(profile)
        if (!contact) return

        // Si el grafo de seguimiento falló o no vino en esta respuesta no se
        // inventa una relación «none»: se conserva la última conocida. Así un
        // fallo parcial de red no convierte chats válidos en «Vetados».
        const state = hasGraphStates
          ? graph.stateByUserId.get(profile.id)?.state
          : null
        const previousConnection = normalizeConnectionState(
          previousById.get(contact.id)?.connection,
        )
        const connection = hasGraphStates
          ? (normalizeConnectionState(state) ?? CONNECTION.none)
          : (previousConnection ?? CONNECTION.accepted)

        byId.set(contact.id, {
          ...contact,
          connection,
        })
      }

      for (const profile of chatProfiles ?? []) addProfile(profile)

      for (const edge of graph?.edges ?? []) {
        if (edge.status === 'rejected') continue
        addProfile(edge.requester)
        addProfile(edge.target)
      }

      return [...byId.values()]
    },
    [remoteUserId],
  )

  /**
   * Guarda el grafo de seguimiento y avisa si alguien nuevo quiere seguirte.
   * Se evita aplicar el mismo estado dos veces para no re-renderizar de más.
   */
  const applyFollowGraph = useCallback(
    (graph) => {
      if (!graph) return

      const blockedIds =
        graph.blockedIds instanceof Set ? graph.blockedIds : new Set()
      const blockedList = (graph.blocked ?? [])
        .filter(
          (row) =>
            typeof row?.id === 'string' &&
            row.id &&
            row.id !== remoteUserId &&
            blockedIds.has(row.id),
        )
        .map((row) => {
          const contact = row.profile ? mapProfileToContact(row.profile) : null
          const source = contact ?? { id: row.id, name: 'Contacto bloqueado' }
          return normalizeBlockedContact(
            { ...source, id: row.id },
            { confirmed: true },
          )
        })
        .filter(Boolean)

      const requests = graph.requests.filter(
        (request) => !blockedIds.has(request.profile?.id),
      )

      const signature = `${graph.edges
        .map((edge) => `${edge.id}:${edge.status}`)
        .sort()
        .join('|')}||${[...blockedIds].sort().join(',')}`

      if (signature === followSignatureRef.current) return
      followSignatureRef.current = signature

      setFollowStates(graph.stateByUserId)
      setFollowRequests(requests)
      setFollowContacts(
        graph.accepted.filter((profile) => !blockedIds.has(profile?.id)),
      )
      setBlockedUsers((previous) => {
        const byId = new Map(
          previous.map((contact) => [contact.id, contact]),
        )

        return blockedList.map((contact) => {
          if (contact.name !== 'Contacto bloqueado') return contact
          return byId.get(contact.id) ?? contact
        })
      })

      const unseen = requests.find(
        (request) => !followSeenRef.current.has(request.id),
      )

      if (unseen) {
        followSeenRef.current.add(unseen.id)
        setFollowNotice(unseen)
      }
    },
    [remoteUserId],
  )

  const fetchSharedFollowGraph = useCallback((userId) => {
    if (!userId) return Promise.resolve(null)

    if (!followGraphPromiseRef.current) {
      const task = fetchFollowGraph(userId).finally(() => {
        if (followGraphPromiseRef.current === task) {
          followGraphPromiseRef.current = null
        }
      })
      followGraphPromiseRef.current = task
    }

    return followGraphPromiseRef.current
  }, [])

  const loadRemoteSnapshot = useCallback(
    (userId) => {
      if (!userId) return Promise.reject(new Error('Sin sesión activa.'))

      if (!remoteChatsPromiseRef.current) {
        const clockTask = syncServerClock().catch(() => getClockOffset())
        const task = Promise.all([
          fetchDirectConversations(userId),
          fetchSharedFollowGraph(userId).catch(() => null),
          clockTask,
        ])
          .then(([chatData, graph]) => {
            applyServerClockOffset()
            return { chatData, graph }
          })
          .finally(() => {
            if (remoteChatsPromiseRef.current === task) {
              remoteChatsPromiseRef.current = null
            }
          })

        // Si la carga de chats falla antes que el reloj, igualmente aplicamos
        // el offset cuando llegue la respuesta del servidor.
        clockTask
          .then(() => applyServerClockOffset())
          .catch(() => {})

        remoteChatsPromiseRef.current = task
      }

      return remoteChatsPromiseRef.current
    },
    [applyServerClockOffset, fetchSharedFollowGraph],
  )

  const refreshFollows = useCallback(async () => {
    if (!remoteUserId) return null

    try {
      const graph = await fetchSharedFollowGraph(remoteUserId)
      applyFollowGraph(graph)
      return graph
    } catch {
      return null
    }
  }, [applyFollowGraph, fetchSharedFollowGraph, remoteUserId])

  const dismissFollowNotice = useCallback(() => {
    setFollowNotice(null)
  }, [])

  // En Android pedimos una vez permiso de notificaciones y batería.
  useEffect(() => {
    if (!isNativeApp) return undefined

    const timer = window.setTimeout(() => {
      ensureNativePriority().catch(() => {})
    }, 2200)

    return () => window.clearTimeout(timer)
  }, [])

  // Mantiene el plugin nativo sincronizado con el interruptor de Herramientas.
  useEffect(() => {
    if (!isNativeApp) return
    setNativeNudgesEnabled(nudgesEnabled)
  }, [nudgesEnabled])

  // Precargamos en tiempo libre el zumbido por defecto y el tono de
  // notificación activo para no frenar el arranque. La notificación mantiene
  // su propia selección, independiente del zumbido.
  useEffect(() => {
    const selectedNotification = getNotificationSoundPresetId()

    if (isNativeApp) {
      setNativeNotificationSound(selectedNotification)
    }

    return scheduleIdle(
      () => {
        preloadNudgeSound()
        preloadNotificationSound(selectedNotification)
      },
      { delay: 180, timeout: 1200 },
    )
  }, [])

  const markDeliveredForConversations = useCallback(
    (list) => {
      if (!remoteUserId) return

      for (const conversation of list) {
        if (
          !conversation.messages.some(
            (message) => message.senderId !== remoteUserId,
          )
        ) {
          continue
        }

        markConversationDelivered(conversation.id).catch(() => {})
      }
    },
    [remoteUserId],
  )

  const reloadRemoteChats = useCallback(async () => {
    if (!remoteUserId) return

    try {
      const { chatData, graph } = await loadRemoteSnapshot(remoteUserId)

      if (graph) applyFollowGraph(graph)

      networkFetchedRef.current = true

      const nextStores = mergeRemoteStores(chatData.profiles, graph)
      if (!sameStoreList(nextStores, storesRef.current)) {
        storesRef.current = nextStores
        setStores(nextStores)
      }

      const nextConversations = attachPendingToConversations(
        mergeServerConversations(
          conversationsRef.current,
          chatData.conversations,
        ),
        pendingMessagesRef.current,
      )

      conversationsRef.current = nextConversations
      remoteConversationIdsRef.current = new Set(
        nextConversations.map((conversation) => conversation.id),
      )
      setConversations(nextConversations)
      flushCacheNowRef.current = true
      markDeliveredForConversations(nextConversations)
    } catch (error) {
      if (!isNetworkError(error)) {
        showToast(
          error?.message || 'No se pudieron cargar tus conversaciones.',
        )
      }
    }
  }, [
    applyFollowGraph,
    loadRemoteSnapshot,
    markDeliveredForConversations,
    mergeRemoteStores,
    remoteUserId,
    showToast,
  ])

  /** Sustituye la lista de conversaciones y la mantiene sincronizada al instante. */
  const commitConversations = useCallback(
    (nextConversations) => {
      if (!Array.isArray(nextConversations)) return
      if (conversationsRef.current === nextConversations) return

      conversationsRef.current = nextConversations
      remoteConversationIdsRef.current = new Set(
        nextConversations.map((conversation) => conversation.id),
      )
      setConversations(nextConversations)
      flushCacheNowRef.current = true
    },
    [],
  )

  /** Aplica un mensaje entrante al estado y a la caché local en el acto. */
  const commitIncomingChatMessage = useCallback(
    ({
      conversationId,
      storeId,
      storeName,
      message,
      removeMessageIds = [],
    }) => {
      const result = mergeIncomingChatMessage({
        stores: storesRef.current,
        conversations: conversationsRef.current,
        conversationId,
        storeId,
        storeName,
        message,
        removeMessageIds,
      })

      if (!result) return null

      if (result.storesChanged) {
        storesRef.current = result.stores
        setStores(result.stores)
      }

      if (result.conversationsChanged) {
        conversationsRef.current = result.conversations
        remoteConversationIdsRef.current = new Set(
          result.conversations.map((conversation) => conversation.id),
        )
        setConversations(result.conversations)
        flushCacheNowRef.current = true

        if (result.messageAdded) {
          warmIncomingMedia(message)
        }

        if (cacheUserId) {
          patchCachedSnapshot(cacheUserId, {
            conversations: [result.conversation],
            stores: result.storesChanged ? [result.store] : [],
          })
        }
      } else if (result.storesChanged && cacheUserId) {
        patchCachedSnapshot(cacheUserId, { stores: [result.store] })
      }

      return result
    },
    [cacheUserId],
  )

  /** Aplica un destino de notificación/FCM al estado y a la caché local. */
  const commitTargetToState = useCallback(
    (rawTarget) => {
      const target = normalizeNotificationTarget(rawTarget)
      if (!target) return null

      const resolved = applyNotificationTarget(
        storesRef.current,
        conversationsRef.current,
        target,
        remoteUserId ?? currentUser.id ?? null,
      )

      if (!resolved) return null

      if (resolved.message) warmIncomingMedia(resolved.message)

      if (resolved.storesChanged) {
        storesRef.current = resolved.stores
        setStores(resolved.stores)
      }

      if (resolved.conversationsChanged) {
        conversationsRef.current = resolved.conversations
        remoteConversationIdsRef.current = new Set(
          resolved.conversations.map((conversation) => conversation.id),
        )
        setConversations(resolved.conversations)
        flushCacheNowRef.current = true

        if (cacheUserId) {
          patchCachedSnapshot(cacheUserId, {
            conversations: [resolved.conversation],
            stores: resolved.storesChanged ? [resolved.store] : [],
          })
        }
      } else if (resolved.storesChanged && cacheUserId) {
        patchCachedSnapshot(cacheUserId, { stores: [resolved.store] })
      }

      return resolved
    },
    [cacheUserId, currentUser.id, remoteUserId],
  )

  const triggerNudge = useCallback((message, { live = false } = {}) => {
    if (!message?.id) return

    const senderId = message.senderId ?? message.sender_id
    const ownId = remoteUserId ?? currentUser.id
    const conversationId =
      message.conversationId ?? message.conversation_id ?? null
    const eventTs = messageAlertTime(message)

    // En vivo (Realtime) manda el ID único y el remitente válido; los flujos
    // de sincronización/FCM sí exigen timestamp reciente y marca de agua.
    if (!isValidIncomingSenderId(senderId, ownId)) return
    if (!live && !isFreshAlertMessage(message)) return
    if (
      shouldSkipByWatermark(eventTs, getLastAlertedTs(), { bypass: live })
    ) {
      return
    }
    if (nudgeSeenRef.current.has(message.id)) return
    if (blockedUserIdsRef.current.has(senderId)) return
    if (conversationId && mutedConversationIdsRef.current.has(conversationId)) {
      return
    }

    markSeenBounded(nudgeSeenRef.current, message.id)
    recordLastAlertedTs(eventTs)

    // Los zumbidos desactivados desde Herramientas no suenan ni vibran.
    if (!nudgesEnabled) return

    const sender = storesRef.current.find((item) => item.id === senderId)
    const senderName = sender?.name ?? 'Alguien'
    const appVisible = isNativeApp
      ? nativeAppActiveRef.current && document.visibilityState === 'visible'
      : document.visibilityState === 'visible'

    // Si la persona ya está dentro de este chat, el zumbido se ejecuta
    // completo (sonido/vibración + sacudida) sin banner flotante ni aviso
    // suave. Los mensajes normales conservan su filtro de chat activo.
    const viewingChat =
      appVisible &&
      isViewingChatFromSender(
        currentNavigationRef.current,
        conversationsRef.current,
        { conversationId, senderId },
      )

    if (viewingChat) {
      triggerNudgeEffect({ native: isNativeApp })
      if (isNativeApp) clearPendingNudge(message.id)
      return
    }

    if (isNativeApp && !appVisible) {
      // App minimizada o teléfono bloqueado: el aviso nativo enciende la
      // pantalla 4 s, suena y vibra sin abrir Fiun. Dejamos que el zumbido
      // pendiente se consuma al volver para mostrar el banner y la sacudida.
      nudgeSeenRef.current.delete(message.id)
      notifyNativeNudge(senderName, message.id, conversationId, senderId)
      return
    }

    // En primer plano: sonido del preset activo + vibración corta + sacudida
    // brusca + parpadeo rojo, todo simultáneo y con cooldown estricto.
    const triggered = triggerNudgeEffect({ native: isNativeApp })

    if (!isNativeApp && triggered) {
      showNudgeNotification(senderName)
      wakeScreenForNudge()
    }

    if (isNativeApp) clearPendingNudge(message.id)

    setNudgeNotice({
      id: createId('nudge'),
      senderName,
    })

    window.clearTimeout(nudgeBannerTimerRef.current)
    nudgeBannerTimerRef.current = window.setTimeout(() => {
      setNudgeNotice(null)
    }, 8000)
  }, [
    currentUser.id,
    getLastAlertedTs,
    nudgesEnabled,
    recordLastAlertedTs,
    remoteUserId,
  ])

  /**
   * Indica si la persona ya está dentro del chat del remitente, que es el
   * único caso en el que no debe mostrarse el aviso flotante.
   */
  const isViewingChatWith = useCallback(
    (target) =>
      isViewingChatFromSender(
        currentNavigationRef.current,
        conversationsRef.current,
        target,
      ),
    [],
  )

  /**
   * Aviso en primer plano cuando alguien comenta un estado propio o envía una
   * solicitud de seguimiento. Con Fiun en segundo plano el aviso llega por FCM
   * y este camino no se duplica. Las reacciones a estados, en cambio, viven
   * como mensajes dentro del chat directo con quien reaccionó.
   */
  const showStatusActivityNotice = useCallback(
    async (row) => {
      const notificationId = row?.id
      if (!notificationId) return
      if (activitySeenRef.current.has(notificationId)) return

      activitySeenRef.current.add(notificationId)
      window.clearTimeout(activityTimerRef.current)
      activityTimerRef.current = window.setTimeout(() => {
        activitySeenRef.current.clear()
      }, 120_000)

      const actorId = row.actor_id
      if (!actorId || actorId === remoteUserId) return
      if (blockedUserIdsRef.current.has(actorId)) return

      let notification = null
      try {
        notification = await fetchActivityNotification(notificationId)
      } catch {
        // Si falla la carga del perfil usamos los datos del propio aviso.
      }

      if (!notification) {
        notification = {
          id: notificationId,
          actorId,
          actorName: 'Alguien',
          actorPhoto: '',
          kind: row.kind,
          body: row.body ?? '',
          statusId: row.status_id,
          readAt: row.read_at ?? null,
          createdAt: row.created_at,
        }
      }

      if (blockedUserIdsRef.current.has(actorId)) return

      const message = activityNotificationMessage(notification)
      const appVisible = isNativeApp
        ? nativeAppActiveRef.current && document.visibilityState === 'visible'
        : document.visibilityState === 'visible' && document.hasFocus()

      // Con la app en segundo plano en Android, el aviso push nativo ya se
      // muestra, suena y vibra; la WebView no debe duplicarlo.
      if (isNativeApp && !appVisible) return

      playReceiveBeep()

      if (appVisible) {
        if (!isViewingChatWith({ senderId: actorId })) {
          showToast(message)
        }
      } else {
        showMessageNotification(
          notification.actorName,
          activityNotificationBody(notification),
          {
            tag: `fiun-activity-${actorId}`,
            onClick: () =>
              notificationOpenRef.current?.({
                senderId: actorId,
                senderName: notification.actorName,
                messageId: notificationId,
                type:
                  notification.kind === 'follow_request'
                    ? 'follow_request'
                    : 'status_activity',
                body: activityNotificationBody(notification),
                at: Date.now(),
              }),
          },
        )
      }
    },
    [isViewingChatWith, remoteUserId, showToast],
  )

  /** Aviso y bip para mensajes recibidos; nunca para los enviados. */
  const playIncomingMessageSound = useCallback(
    (message, { skipFreshnessCheck = false, live = false } = {}) => {
      if (!message || typeof message !== 'object') return

      const messageId = message.id ?? null
      const senderId = message.senderId ?? message.sender_id ?? null
      const conversationId =
        message.conversationId ?? message.conversation_id ?? null
      const ownId = remoteUserId ?? currentUser.id
      const eventTs = messageAlertTime(message)

      // Sin ID único, remitente válido distinto al propio o timestamp reciente
      // no se dispara ningún sonido ni aviso.
      if (!messageId) return
      if (!isValidIncomingSenderId(senderId, ownId)) return
      if (!skipFreshnessCheck && !isFreshAlertMessage(message)) return
      if (
        shouldSkipByWatermark(eventTs, getLastAlertedTs(), { bypass: live })
      ) {
        return
      }
      if (messageSoundRef.current.has(messageId)) return

      // Los mensajes de contactos bloqueados no generan aviso ni sonido.
      if (blockedUserIdsRef.current.has(senderId)) return

      // Los chats silenciados no suenan ni muestran avisos.
      if (
        conversationId &&
        mutedConversationIdsRef.current.has(conversationId)
      ) {
        return
      }

      markSeenBounded(messageSoundRef.current, messageId)
      recordLastAlertedTs(eventTs)

      const sender = storesRef.current.find((item) => item.id === senderId)
      const statusMeta =
        message.statusMeta && typeof message.statusMeta === 'object'
          ? message.statusMeta
          : null
      const senderName =
        sender?.name?.trim() ||
        String(statusMeta?.actorName ?? '').trim() ||
        'Alguien'
      const preview = incomingMessagePreview(message)

      const appVisible = isNativeApp
        ? nativeAppActiveRef.current && document.visibilityState === 'visible'
        : document.visibilityState === 'visible' && document.hasFocus()

      // Con Fiun en segundo plano se delega en el aviso nativo: su canal de
      // alta importancia reproduce sonido y vibración aunque la WebView no
      // esté en primer plano. FCM y esta llamada comparten el deduplicado por
      // id para no mostrar dos avisos.
      if (isNativeApp && !appVisible) {
        const reaction =
          message.kind === 'status_reaction'
            ? String(statusMeta?.reaction ?? '')
            : ''
        const dedupeId =
          reaction && messageId ? `${messageId}:${reaction}` : messageId

        notifyNativeMessage({
          senderName,
          body: preview,
          messageId,
          conversationId: conversationId || '',
          senderId: senderId || '',
          dedupeId,
          data: {
            message_kind: message.kind || 'text',
            kind: message.kind || 'text',
            attachment_url:
              message.attachmentUrl ?? message.attachment_url ?? '',
            attachment_duration_ms: String(
              Math.max(
                0,
                Number(
                  message.audioDurationMs ??
                    message.attachment_duration_ms ??
                    0,
                ) || 0,
              ),
            ),
            reply_to_id: message.replyToId ?? message.reply_to_id ?? '',
            status_meta: statusMeta ? JSON.stringify(statusMeta) : '',
            sent_at: message.sentAt ?? message.created_at ?? '',
          },
        }).catch(() => {})
        return
      }

      const viewingConversation = isViewingChatWith({
        conversationId,
        senderId,
      })

      // Dentro del chat del remitente el tono es más suave y no hay banner.
      playReceiveBeep(appVisible && viewingConversation ? 0.38 : 1)

      if (appVisible && !viewingConversation) {
        showToast(`${senderName}: ${preview}`)
      }

      if (!appVisible) {
        if (
          showMessageNotification(senderName, preview, {
            tag: conversationId
              ? `fiun-message-${conversationId}`
              : 'fiun-message',
            onClick: () =>
              notificationOpenRef.current?.({
                conversationId,
                senderId,
                senderName,
                messageId,
                type: 'message',
                kind: message.kind ?? 'text',
                attachmentUrl:
                  message.attachmentUrl ?? message.attachment_url ?? '',
                audioDurationMs:
                  message.audioDurationMs ??
                  message.attachment_duration_ms ??
                  0,
                statusMeta: message.statusMeta ?? message.status_meta ?? null,
                replyToId: message.replyToId ?? message.reply_to_id ?? null,
                sentAt: message.sentAt ?? message.created_at ?? '',
                body: preview,
                at: Date.now(),
              }),
          })
        ) {
          wakeScreenForNudge()
        }
      }
    },
    [
      currentUser.id,
      getLastAlertedTs,
      isViewingChatWith,
      recordLastAlertedTs,
      remoteUserId,
      showToast,
    ],
  )

  /**
   * Si la notificación push nativa recibió el zumbido con la app cerrada, al
   * abrir Fiun mostramos el banner y hacemos temblar la interfaz. El sonido y la
   * vibración ya los ejecutó el proceso nativo.
   */
  const showNativePendingNudge = useCallback(async () => {
    if (!isNativeApp) return

    try {
      const pending = await consumePendingNudge()
      if (!pending?.nudgeId) return

      const at = Number(pending.at) || 0
      if (at > 0 && Date.now() - at > ALERT_FRESH_MS) return

      const pendingTs = firstTimestamp(pending.sentAt)
      if (
        pendingTs > 0 &&
        (!isFreshAlertTimestamp(pendingTs) ||
          shouldSkipByWatermark(pendingTs, getLastAlertedTs()))
      ) {
        return
      }

      const ownId = remoteUserId ?? currentUser.id
      const validSender = isValidIncomingSenderId(pending.senderId, ownId)
      const alreadyPresent = conversationsRef.current.some((conversation) =>
        conversation.messages.some((message) => message.id === pending.nudgeId),
      )

      // El zumbido recibido con Fiun cerrada también queda registrado en la
      // conversación y en la caché, no solo en el banner nativo.
      if (pending.conversationId || pending.senderId) {
        const resolved = commitTargetToState({
          conversationId: pending.conversationId || '',
          senderId: pending.senderId || '',
          senderName: pending.senderName || 'Alguien',
          messageId: pending.nudgeId,
          dedupeId: pending.nudgeId,
          type: 'nudge',
          kind: 'nudge',
          body: 'Zumbido',
          sentAt: pending.sentAt || '',
          at,
        })

        if (
          resolved &&
          !alreadyPresent &&
          validSender &&
          !blockedUserIdsRef.current.has(pending.senderId)
        ) {
          publishIncomingChatMessage(
            resolved.conversationId,
            pending.senderId,
            'nudge',
          )
        }
      }

      if (!validSender) return
      if (blockedUserIdsRef.current.has(pending.senderId)) return
      if (
        pending.conversationId &&
        mutedConversationIdsRef.current.has(pending.conversationId)
      ) {
        return
      }
      if (nudgeSeenRef.current.has(pending.nudgeId)) return

      markSeenBounded(nudgeSeenRef.current, pending.nudgeId)
      recordLastAlertedTs(pendingTs)

      const viewingChat = isViewingChatFromSender(
        currentNavigationRef.current,
        conversationsRef.current,
        {
          conversationId: pending.conversationId,
          senderId: pending.senderId,
        },
      )

      if (viewingChat) {
        // El sonido y la vibración ya los ejecutó el proceso nativo; al abrir
        // directamente el chat del remitente todavía debe sacudirse la pantalla.
        shakeScreen()
        return
      }

      shakeScreen()

      setNudgeNotice({
        id: createId('nudge'),
        senderName: pending.senderName || 'Alguien',
      })

      window.clearTimeout(nudgeBannerTimerRef.current)
      nudgeBannerTimerRef.current = window.setTimeout(() => {
        setNudgeNotice(null)
      }, 8000)
    } catch {
      // El aviso nativo se reintenta al volver a la app.
    }
  }, [
    commitTargetToState,
    currentUser.id,
    getLastAlertedTs,
    recordLastAlertedTs,
    remoteUserId,
  ])

  /** Aplica al instante un mensaje/zumbido que entra por FCM con Fiun abierta. */
  const applyNativeChatEvent = useCallback(
    (rawEvent) => {
      const target = normalizeNotificationTarget(rawEvent)
      if (!target) return
      if (target.senderId && blockedUserIdsRef.current.has(target.senderId)) {
        return
      }

      const ownId = remoteUserId ?? currentUser.id
      const isOwn = Boolean(target.senderId) && target.senderId === ownId
      const validSender = isValidIncomingSenderId(target.senderId, ownId)
      const isStatusReaction =
        target.kind === 'status_reaction' ||
        target.type === 'status_reaction'
      const isChatEvent =
        target.type !== 'follow_request' && target.type !== 'status_activity'
      // Las reacciones a estados se actualizan sobre un mensaje antiguo: para
      // ese caso la frescura se mide por la recepción local del evento, no por
      // el `created_at` original del mensaje.
      const freshEvent = isStatusReaction
        ? isFreshLocalTimestamp(target.at) || isFreshAlertMessage(target)
        : isFreshAlertMessage(target)
      const ignoredByWatermark = shouldSkipByWatermark(
        messageAlertTime(target),
        getLastAlertedTs(),
        { bypass: isStatusReaction },
      )
      const alreadyPresent =
        Boolean(target.messageId) &&
        conversationsRef.current.some((conversation) =>
          conversation.messages.some(
            (message) => message.id === target.messageId,
          ),
        )
      const resolved = commitTargetToState(target)
      if (!resolved) return

      const canAlert =
        !isOwn &&
        validSender &&
        isChatEvent &&
        freshEvent &&
        !ignoredByWatermark &&
        !blockedUserIdsRef.current.has(target.senderId)

      if (
        canAlert &&
        !alreadyPresent &&
        target.messageId
      ) {
        publishIncomingChatMessage(
          resolved.conversationId,
          target.senderId,
          target.kind || (target.type === 'nudge' ? 'nudge' : 'text'),
        )
      }

      if (canAlert) {
        if (target.kind === 'nudge') {
          if (!alreadyPresent) {
            triggerNudge({
              id: target.messageId,
              senderId: target.senderId,
              conversationId: resolved.conversationId,
              kind: 'nudge',
              sentAt: target.sentAt,
              at: target.at,
            })
          }
        } else {
          const shouldAlert = isStatusReaction
            ? Boolean(target.dedupeId)
            : !alreadyPresent
          if (shouldAlert) {
            const message =
              resolved.message ||
              notificationTargetMessage(target, ownId)
            if (message) {
              playIncomingMessageSound(
                {
                  ...message,
                  id:
                    target.dedupeId && target.dedupeId !== message.id
                      ? target.dedupeId
                      : message.id,
                  conversationId: resolved.conversationId,
                  sentAt: message.sentAt || target.sentAt,
                },
                {
                  skipFreshnessCheck: isStatusReaction,
                  live: isStatusReaction,
                },
              )
            }
          }
        }

        if (remoteUserId) {
          markConversationDelivered(resolved.conversationId).catch(() => {})
        }
      }
    },
    [
      commitTargetToState,
      currentUser.id,
      getLastAlertedTs,
      playIncomingMessageSound,
      remoteUserId,
      triggerNudge,
    ],
  )

  /** Registra sin sonido los eventos que FCM guardó mientras Fiun no estaba. */
  const consumeNativePendingEvents = useCallback(async () => {
    if (!isNativeApp) return
    if (typeof consumePendingChatEvents !== 'function') return

    try {
      const result = await consumePendingChatEvents()
      const events = Array.isArray(result?.events) ? result.events : []
      if (events.length === 0) return

      const ownId = remoteUserId ?? currentUser.id
      for (const rawEvent of events) {
        const target = normalizeNotificationTarget(rawEvent)
        if (!target) continue
        if (target.senderId && blockedUserIdsRef.current.has(target.senderId)) {
          continue
        }
        const isOwn =
          Boolean(target.senderId) && target.senderId === ownId
        const validSender = isValidIncomingSenderId(target.senderId, ownId)
        const isStatusReaction =
          target.kind === 'status_reaction' ||
          target.type === 'status_reaction'
        const freshEvent = isStatusReaction
          ? isFreshLocalTimestamp(target.at) || isFreshAlertMessage(target)
          : isFreshAlertMessage(target)
        const ignoredByWatermark = shouldSkipByWatermark(
          messageAlertTime(target),
          getLastAlertedTs(),
          { bypass: isStatusReaction },
        )
        const alreadyPresent =
          Boolean(target.messageId) &&
          conversationsRef.current.some((conversation) =>
            conversation.messages.some(
              (message) => message.id === target.messageId,
            ),
          )
        const resolved = commitTargetToState(target)
        if (
          resolved &&
          !isOwn &&
          validSender &&
          freshEvent &&
          !ignoredByWatermark &&
          !alreadyPresent &&
          target.messageId &&
          target.type !== 'follow_request' &&
          target.type !== 'status_activity'
        ) {
          publishIncomingChatMessage(
            resolved.conversationId,
            target.senderId,
            target.kind || (target.type === 'nudge' ? 'nudge' : 'text'),
          )
        }
      }
    } catch {
      // El aviso se mantiene en la cola nativa para el próximo intento.
    }
  }, [
    commitTargetToState,
    currentUser.id,
    getLastAlertedTs,
    remoteUserId,
  ])

  useEffect(() => {
    if (!isNativeApp) return undefined

    const timer = window.setTimeout(() => {
      showNativePendingNudge()
    }, 350)

    return () => window.clearTimeout(timer)
  }, [showNativePendingNudge])

  useEffect(() => {
    if (!isNativeApp) return undefined

    let active = true
    let handle = null

    subscribeToNativeChatEvents((event) => {
      if (!active) return
      applyNativeChatEvent(event)
      // Limpia de la cola nativa el evento ya aplicado (y cualquiera previo
      // pendiente) sin duplicar nada gracias al deduplicado por id.
      consumeNativePendingEvents()
    })
      .then((next) => {
        if (active) handle = next
        else next?.remove?.()
      })
      .catch(() => {})

    const timer = window.setTimeout(() => {
      if (active) consumeNativePendingEvents()
    }, 0)

    return () => {
      active = false
      window.clearTimeout(timer)
      try {
        handle?.remove?.()
      } catch {
        // El listener ya no estaba activo.
      }
    }
  }, [applyNativeChatEvent, consumeNativePendingEvents])

  const refreshRemoteChats = useCallback(
    async ({ silent = true } = {}) => {
      if (!remoteUserId) return

      try {
        const { chatData, graph } = await loadRemoteSnapshot(remoteUserId)

        if (graph) applyFollowGraph(graph)

        networkFetchedRef.current = true

        const knownIds = new Set(
          conversationsRef.current.flatMap((conversation) =>
            conversation.messages.map((message) => message.id),
          ),
        )

        const nextStores = mergeRemoteStores(chatData.profiles, graph)
        const storesChanged = !sameStoreList(nextStores, storesRef.current)
        if (storesChanged) {
          storesRef.current = nextStores
          setStores(nextStores)
        }

        const incomingAlerts = []
        const ownId = remoteUserId ?? currentUser.id
        const alertNow = getServerNow()
        const lastAlertedTs = getLastAlertedTs()

        for (const conversation of chatData.conversations) {
          for (const message of conversation.messages) {
            if (
              !message?.id ||
              knownIds.has(message.id) ||
              !isValidIncomingSenderId(message.senderId, ownId) ||
              blockedUserIdsRef.current.has(message.senderId) ||
              !isFreshAlertMessage(message, alertNow) ||
              shouldSkipByWatermark(
                messageAlertTime(message),
                lastAlertedTs,
              )
            ) {
              continue
            }

            // `mapMessage` no incluye la conversación; la añadimos para que
            // el aviso pueda saber si ese chat ya está abierto.
            incomingAlerts.push({
              nudge: message.kind === 'nudge',
              message: {
                ...message,
                conversationId: conversation.id,
              },
            })
          }
        }

        // Procesar en orden cronológico evita que un evento más nuevo suba la
        // marca de agua antes de alertar de otro evento reciente anterior.
        incomingAlerts.sort(
          (first, second) =>
            messageAlertTime(first.message) -
            messageAlertTime(second.message),
        )

        const previousConversations = conversationsRef.current
        const byId = new Map(
          previousConversations.map((conversation) => [
            conversation.id,
            conversation,
          ]),
        )
        let changed = false
        const changedConversations = []

        for (const incoming of chatData.conversations) {
          const existing = byId.get(incoming.id)

          if (!existing) {
            byId.set(incoming.id, incoming)
            changed = true
            changedConversations.push(incoming)
            continue
          }

          const existingIds = new Set(
            existing.messages.map((message) => message.id),
          )
          const incomingById = new Map(
            incoming.messages.map((message) => [message.id, message]),
          )
          let hasUpdatedMessage = false
          const refreshedMessages = existing.messages.map((message) => {
            const fresh = incomingById.get(message.id)
            if (!fresh) return message

            const metaChanged =
              JSON.stringify(message.statusMeta ?? null) !==
              JSON.stringify(fresh.statusMeta ?? null)

            if (
              message.text === fresh.text &&
              message.kind === fresh.kind &&
              message.attachmentUrl === fresh.attachmentUrl &&
              message.audioDurationMs === fresh.audioDurationMs &&
              message.status === fresh.status &&
              !metaChanged
            ) {
              return message
            }

            hasUpdatedMessage = true
            return { ...message, ...fresh }
          })
          const added = incoming.messages.filter(
            (message) => !existingIds.has(message.id),
          )

          if (added.length > 0 || hasUpdatedMessage) {
            const ownBodies = new Set(
              added
                .filter((message) => message.senderId === remoteUserId)
                .map((message) => message.text),
            )
            const mergedMessages = [...refreshedMessages, ...added]
              .filter(
                (message) =>
                  !(
                    message.pending &&
                    message.senderId === remoteUserId &&
                    ownBodies.has(message.text)
                  ),
              )
              .sort(
                (first, second) =>
                  messageTimestamp(first) - messageTimestamp(second),
              )

            const mergedConversation = {
              ...existing,
              ...incoming,
              messages: mergedMessages,
            }
            byId.set(incoming.id, mergedConversation)
            changed = true
            changedConversations.push(mergedConversation)
          }
        }

        if (changed) {
          const next = attachPendingToConversations(
            [...byId.values()],
            pendingMessagesRef.current,
          )
          commitConversations(next)

          if (cacheUserId) {
            patchCachedSnapshot(cacheUserId, {
              conversations: changedConversations,
              stores: storesChanged ? nextStores : [],
            })
          }
        } else if (storesChanged && cacheUserId) {
          patchCachedSnapshot(cacheUserId, { stores: nextStores })
        }

        for (const entry of incomingAlerts) {
          const message = entry.message
          if (entry.nudge) triggerNudge(message)
          else playIncomingMessageSound(message)

          if (isFreshAlertMessage(message)) {
            publishIncomingChatMessage(
              message.conversationId,
              message.senderId,
              entry.nudge ? 'nudge' : message.kind,
            )
          }
        }
      } catch (error) {
        if (!silent && !isNetworkError(error)) {
          showToast(
            error?.message || 'No se pudieron actualizar tus conversaciones.',
          )
        }
      }
    },
    [
      applyFollowGraph,
      cacheUserId,
      commitConversations,
      currentUser.id,
      getLastAlertedTs,
      loadRemoteSnapshot,
      mergeRemoteStores,
      playIncomingMessageSound,
      remoteUserId,
      showToast,
      triggerNudge,
    ],
  )

  /**
   * Abre al instante el chat de una notificación pulsada usando la caché
   * local y los datos del propio aviso. La red solo se consulta después, en
   * segundo plano, para incorporar perfiles y mensajes nuevos.
   */
  const handleNotificationTarget = useCallback(
    (rawTarget) => {
      const target = normalizeNotificationTarget(rawTarget)
      if (!target) return false

      const key = notificationTargetKey(target)
      if (key && lastNotificationKeyRef.current === key) return false
      if (key) lastNotificationKeyRef.current = key

      const resolved = commitTargetToState(target)

      if (!resolved) return false

      chatOriginRef.current = null
      navigateTo(
        {
          ...BASE_NAVIGATION,
          activeTab: 'chats',
          activeConversationId: resolved.conversationId,
        },
        { replace: true },
      )

      setChatFocus({
        id: `${resolved.conversationId}:${target.messageId || ''}:${Date.now()}`,
        conversationId: resolved.conversationId,
        messageId: resolved.message?.id ?? target.messageId ?? null,
      })

      if (isNativeApp) {
        clearNativeChatNotifications(
          resolved.conversationId,
          resolved.storeId,
        )
      }

      const placeholderId = resolved.conversation.id.startsWith('notif-')
        ? resolved.conversation.id
        : null

      if (remoteUserId) {
        if (placeholderId && resolved.storeId) {
          startDirectConversation(resolved.storeId)
            .then((realConversationId) => {
              if (!realConversationId) return

              const current = conversationsRef.current
              const placeholder = current.find(
                (item) => item.id === placeholderId,
              )
              if (!placeholder) return

              const existing = current.find(
                (item) =>
                  item.id === realConversationId &&
                  item.id !== placeholderId,
              )

              let next

              if (existing) {
                const knownIds = new Set(
                  existing.messages.map((message) => message.id),
                )
                const merged = {
                  ...existing,
                  ...placeholder,
                  id: realConversationId,
                  messages: sortMessages([
                    ...existing.messages,
                    ...placeholder.messages.filter(
                      (message) => !knownIds.has(message.id),
                    ),
                  ]),
                }
                next = current
                  .filter((item) => item.id !== placeholderId)
                  .map((item) =>
                    item.id === realConversationId ? merged : item,
                  )
              } else {
                next = current.map((item) =>
                  item.id === placeholderId
                    ? { ...item, id: realConversationId }
                    : item,
                )
              }

              commitConversations(next)

              const updated = next.find(
                (item) => item.id === realConversationId,
              )
              if (updated && cacheUserId) {
                patchCachedSnapshot(cacheUserId, {
                  conversations: [updated],
                })
              }

              if (
                currentNavigationRef.current.activeConversationId ===
                placeholderId
              ) {
                navigateTo(
                  {
                    ...currentNavigationRef.current,
                    activeConversationId: realConversationId,
                  },
                  { replace: true },
                )
                setChatFocus((previous) =>
                  previous && previous.conversationId === placeholderId
                    ? {
                        ...previous,
                        id: `${realConversationId}:${
                          previous.messageId || ''
                        }:${Date.now()}`,
                        conversationId: realConversationId,
                      }
                    : previous,
                )
              }
            })
            .catch(() => {})
        }

        // Sincroniza en segundo plano sin bloquear el primer frame del chat.
        scheduleIdle(
          () => {
            refreshRemoteChats({ silent: true })
          },
          { delay: 0, timeout: 450 },
        )
      }

      scheduleIdle(
        () => {
          consumeNativePendingEvents()
        },
        { delay: 0, timeout: 300 },
      )

      return true
    },
    [
      cacheUserId,
      commitConversations,
      commitTargetToState,
      consumeNativePendingEvents,
      navigateTo,
      refreshRemoteChats,
      remoteUserId,
    ],
  )

  useEffect(() => {
    notificationOpenRef.current = handleNotificationTarget

    return () => {
      if (notificationOpenRef.current === handleNotificationTarget) {
        notificationOpenRef.current = null
      }
    }
  }, [handleNotificationTarget])

  useEffect(() => {
    if (!isNativeApp) return undefined

    return subscribeToNotificationOpenTargets((target) => {
      handleNotificationTarget(target)
    })
  }, [handleNotificationTarget])

  useEffect(() => {
    if (!bootNotification || !remoteUserId) return undefined

    return scheduleIdle(
      () => {
        refreshRemoteChats({ silent: true })
      },
      { delay: 0, timeout: 450 },
    )
  }, [bootNotification, refreshRemoteChats, remoteUserId])

  const activeChatConversation = useMemo(
    () =>
      conversations.find(
        (conversation) => conversation.id === activeConversationId,
      ) ?? null,
    [activeConversationId, conversations],
  )
  const activeChatStoreId = activeChatConversation?.storeId ?? ''

  // Mantiene a Android informado del chat visible y retira sus avisos
  // pendientes en cuanto se abre la conversación.
  useEffect(() => {
    if (!isNativeApp) return undefined

    const chatVisible = Boolean(
      activeConversationId &&
        activeTab === 'chats' &&
        !panel &&
        !searchOpen &&
        !quickStatusId,
    )

    if (!chatVisible) {
      setNativeActiveChat('', '')
      return undefined
    }

    setNativeActiveChat(activeConversationId, activeChatStoreId)
    clearNativeChatNotifications(activeConversationId, activeChatStoreId)

    return () => {
      setNativeActiveChat('', '')
    }
  }, [
    activeChatStoreId,
    activeConversationId,
    activeTab,
    panel,
    quickStatusId,
    searchOpen,
  ])

  const refreshStatuses = useCallback(async () => {
    if (!remoteUserId) return

    if (!statusesPromiseRef.current) {
      const task = (async () => {
        try {
          const rows = await fetchStatuses()
          setStatuses((previous) =>
            sameStatusList(rows, previous) ? previous : rows,
          )

          // La UI ya está pintada: descargar los archivos en segundo plano y
          // limpiar lo que ya no está publicado (o ha caducado).
          prefetchStatusMedia(rows)
          prefetchStatusVideoPosters(rows)
          pruneStatusMedia(new Set(rows.map((row) => row.id))).catch(() => {})
        } catch {
          // Se reintenta al recuperar el foco o en el siguiente sondeo.
        }
      })().finally(() => {
        if (statusesPromiseRef.current === task) {
          statusesPromiseRef.current = null
        }
      })

      statusesPromiseRef.current = task
    }

    return statusesPromiseRef.current
  }, [remoteUserId])

  // Arranque único de datos remotos: una consulta de chats/seguimientos, una
  // de estados y un solo canal de Realtime para estados. Los ciclos de sondeo
  // y foco esperan a que termine para no duplicar peticiones.
  useEffect(() => {
    if (!remoteUserId) return undefined

    let active = true
    let channel = null
    initialSyncDoneRef.current = false

    const cancel = scheduleIdle(
      () => {
        if (!active) return

        Promise.allSettled([
          reloadRemoteChats(),
          refreshStatuses(),
        ]).finally(() => {
          if (active) initialSyncDoneRef.current = true
        })

        subscribeToStatuses(() => {
          if (active) refreshStatuses()
        })
          .then((next) => {
            if (active) channel = next
            else if (next) unsubscribeFromStatuses(next)
          })
          .catch(() => {})
      },
      { delay: 450, timeout: 1600 },
    )

    return () => {
      active = false
      initialSyncDoneRef.current = false
      cancel()
      unsubscribeFromStatuses(channel)
    }
  }, [refreshStatuses, reloadRemoteChats, remoteUserId])

  useEffect(() => {
    if (!remoteUserId) return undefined

    let active = true
    let appListener = null
    let timer = 0
    let ticking = false

    function tick() {
      if (!active || ticking || document.visibilityState !== 'visible') {
        return
      }

      // El primer arranque ya está en marcha: no lanzamos otra ronda en
      // paralelo si el foco o appStateChange llegan durante la carga inicial.
      if (!initialSyncDoneRef.current) return

      ticking = true
      Promise.allSettled([
        refreshRemoteChats({ silent: true }),
        refreshStatuses(),
        refreshFollows(),
        showNativePendingNudge(),
        consumeNativePendingEvents(),
      ]).finally(() => {
        ticking = false
      })
    }

    function handleVisible() {
      if (!active || document.visibilityState !== 'visible') return

      try {
        getSupabaseSync()?.realtime?.connect?.()
      } catch {
        // El canal se recrea solo si Realtime lo necesita.
      }

      consumeNativePendingEvents()
      tick()
    }

    const cancel = scheduleIdle(
      () => {
        if (!active) return

        timer = window.setInterval(tick, 6000)

        document.addEventListener('visibilitychange', handleVisible)
        window.addEventListener('focus', handleVisible)

        if (Capacitor.isNativePlatform()) {
          CapacitorApp.addListener('appStateChange', ({ isActive }) => {
            nativeAppActiveRef.current = Boolean(isActive)
            if (isActive) handleVisible()
          }).then((handle) => {
            if (active) appListener = handle
            else handle.remove()
          })
        }
      },
      { delay: 700, timeout: 1800 },
    )

    return () => {
      active = false
      cancel()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisible)
      window.removeEventListener('focus', handleVisible)
      appListener?.remove()
      window.clearTimeout(nudgeBannerTimerRef.current)
      window.clearTimeout(activityTimerRef.current)
    }
  }, [
    consumeNativePendingEvents,
    refreshFollows,
    refreshRemoteChats,
    refreshStatuses,
    remoteUserId,
    showNativePendingNudge,
  ])

  // Solicitudes y aceptaciones llegan al instante. Al aceptar se refrescan los
  // estados porque desde ese momento la otra persona ya puede verlos.
  useEffect(() => {
    if (!remoteUserId) return undefined

    let timer = 0
    let active = true
    let channel = null

    const cancel = scheduleIdle(
      () => {
        if (!active) return

        subscribeToFollows(remoteUserId, {
          onChange: () => {
            window.clearTimeout(timer)
            timer = window.setTimeout(() => {
              if (!active) return
              refreshFollows()
              reloadRemoteChats()
              refreshStatuses()
            }, 300)
          },
          onStatus: (status) => {
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              window.setTimeout(() => {
                setRealtimeKey((previous) => previous + 1)
              }, 2500)
            }
          },
        })
          .then((next) => {
            if (active) channel = next
            else if (next) unsubscribeFromFollows(next)
          })
          .catch(() => {})
      },
      { delay: 600, timeout: 1600 },
    )

    return () => {
      active = false
      cancel()
      window.clearTimeout(timer)
      unsubscribeFromFollows(channel)
    }
  }, [refreshFollows, refreshStatuses, reloadRemoteChats, remoteUserId])

  useEffect(() => {
    if (!remoteUserId) return undefined

    let active = true
    let channel = null
    let cancel = null

    cancel = scheduleIdle(
      () => {
        if (!active) return

        subscribeToMessages(remoteUserId, {
      onInsert: (row) => {
        if (!row?.id || !row?.conversation_id) return
        // Un contacto bloqueado no puede reactivar la conversación con avisos.
        if (blockedUserIdsRef.current.has(row.sender_id)) return

        const ownId = remoteUserId ?? currentUser.id
        const isOwn = row.sender_id === ownId
        const validSender = isValidIncomingSenderId(row.sender_id, ownId)
        const message = mapMessage(row)
        const existingConversation = conversationsRef.current.find(
          (conversation) => conversation.id === row.conversation_id,
        )

        const pendingMatch = isOwn
          ? (existingConversation?.messages.find(
              (existingMessage) =>
                existingMessage.pending &&
                existingMessage.senderId === row.sender_id &&
                (existingMessage.kind ?? 'text') ===
                  (row.kind ?? 'text') &&
                existingMessage.text === row.body &&
                (existingMessage.replyToId ?? null) ===
                  (row.reply_to_id ?? null),
            ) ?? null)
          : null

        if (pendingMatch) forgetPendingMessage(pendingMatch.id)

        if (isOwn && !existingConversation) {
          // Mensaje propio enviado desde otro dispositivo en un chat que aún no
          // está en caché: la sincronización lo incorpora en segundo plano.
          scheduleIdle(
            () => {
              refreshRemoteChats({ silent: true })
            },
            { delay: 0, timeout: 500 },
          )
          return
        }

        const storeId =
          existingConversation?.storeId || (isOwn ? null : row.sender_id)
        const receiverStore = storeId
          ? storesRef.current.find((store) => store.id === storeId)
          : null
        const storeName =
          receiverStore?.name || message.statusMeta?.actorName || 'Alguien'

        const committed = commitIncomingChatMessage({
          conversationId: row.conversation_id,
          storeId,
          storeName,
          message,
          removeMessageIds: pendingMatch ? [pendingMatch.id] : [],
        })

        if (!existingConversation && committed) {
          scheduleIdle(
            () => {
              refreshRemoteChats({ silent: true })
            },
            { delay: 0, timeout: 600 },
          )
        }

        if (!isOwn) {
          // Flujo en vivo: el ID nuevo (messageAdded) y un remitente válido
          // bastan para avisar; no se descarta por desfase de reloj.
          const isNewIncoming = Boolean(
            committed?.messageAdded && validSender,
          )

          if (isNewIncoming) {
            publishIncomingChatMessage(
              row.conversation_id,
              row.sender_id,
              row.kind,
            )
          }

          markConversationDelivered(row.conversation_id).catch(() => {})

          if (isNewIncoming) {
            if (row.kind === 'nudge') triggerNudge(row, { live: true })
            else {
              playIncomingMessageSound(
                {
                  ...row,
                  conversationId: row.conversation_id,
                },
                { skipFreshnessCheck: true, live: true },
              )
            }
          }
        }
      },
      onUpdate: (row) => {
        if (!row?.id || !row?.conversation_id) return
        if (blockedUserIdsRef.current.has(row.sender_id)) return
        const updatedMessage = mapMessage(row)
        const currentConversations = conversationsRef.current
        const existingConversation = currentConversations.find(
          (conversation) => conversation.id === row.conversation_id,
        )
        const previousMessage =
          existingConversation?.messages.find(
            (message) => message.id === row.id,
          ) ??
          currentConversations
            .flatMap((conversation) => conversation.messages)
            .find((message) => message.id === row.id)
        const previousReaction = previousMessage?.statusMeta?.reaction ?? null
        const nextReaction = updatedMessage.statusMeta?.reaction ?? null

        if (row.deleted_at || updatedMessage.deletedAt) {
          if (
            !existingConversation ||
            !existingConversation.messages.some(
              (message) => message.id === row.id,
            )
          ) {
            return
          }

          const nextConversation = {
            ...existingConversation,
            messages: existingConversation.messages.filter(
              (message) => message.id !== row.id,
            ),
          }
          commitConversations(
            currentConversations.map((conversation) =>
              conversation.id === nextConversation.id
                ? nextConversation
                : conversation,
            ),
          )
          if (cacheUserId) {
            patchCachedSnapshot(cacheUserId, {
              conversations: [nextConversation],
            })
          }
          return
        }

        if (!existingConversation) {
          if (row.sender_id !== remoteUserId) {
            const committed = commitIncomingChatMessage({
              conversationId: row.conversation_id,
              storeId: row.sender_id,
              storeName: updatedMessage.statusMeta?.actorName || 'Alguien',
              message: updatedMessage,
            })
            if (committed) {
              scheduleIdle(
                () => {
                  refreshRemoteChats({ silent: true })
                },
                { delay: 0, timeout: 600 },
              )
            }
          }
        } else {
          let nextConversation = existingConversation

          if (
            existingConversation.messages.some(
              (message) => message.id === row.id,
            )
          ) {
            nextConversation = {
              ...existingConversation,
              messages: existingConversation.messages.map((message) =>
                message.id === row.id
                  ? mergeChatMessage(message, updatedMessage)
                  : message,
              ),
            }
          } else if (row.sender_id !== remoteUserId) {
            nextConversation = upsertConversationMessage(
              existingConversation,
              updatedMessage,
            )
          }

          if (nextConversation !== existingConversation) {
            commitConversations(
              currentConversations.map((conversation) =>
                conversation.id === nextConversation.id
                  ? nextConversation
                  : conversation,
              ),
            )
            if (cacheUserId) {
              patchCachedSnapshot(cacheUserId, {
                conversations: [nextConversation],
              })
            }
          }
        }

        // Si el contacto cambia su reacción a un estado, avisamos también con
        // la app abierta (con Fiun en segundo plano lo hace el push nativo).
        if (
          row.kind === 'status_reaction' &&
          isValidIncomingSenderId(
            row.sender_id,
            remoteUserId ?? currentUser.id,
          ) &&
          nextReaction &&
          previousReaction !== nextReaction
        ) {
          playIncomingMessageSound(
            {
              ...updatedMessage,
              conversationId: row.conversation_id,
              id: `${row.id}:${nextReaction}:${row.edited_at ?? ''}`,
            },
            { skipFreshnessCheck: true, live: true },
          )
        }
      },
      onReaction: ({ type, row }) => {
        if (!row?.message_id || !row?.profile_id) return

        const messageId = row.message_id
        const profileId = row.profile_id
        const nextEmoji = type === 'DELETE' ? null : (row.emoji ?? null)
        const currentConversations = conversationsRef.current
        let touchedConversation = null

        const next = currentConversations.map((conversation) => {
          if (
            !conversation.messages.some((message) => message.id === messageId)
          ) {
            return conversation
          }

          let changed = false
          const messages = conversation.messages.map((message) => {
            if (message.id !== messageId) return message

            const current = message.reactions ?? []
            const existing = current.find(
              (reaction) => reaction.userId === profileId,
            )

            if (nextEmoji) {
              if (existing?.emoji === nextEmoji) return message
              changed = true
              return {
                ...message,
                reactions: [
                  ...current.filter(
                    (reaction) => reaction.userId !== profileId,
                  ),
                  { userId: profileId, emoji: nextEmoji },
                ],
              }
            }

            if (!existing) return message
            changed = true
            return {
              ...message,
              reactions: current.filter(
                (reaction) => reaction.userId !== profileId,
              ),
            }
          })

          if (!changed) return conversation
          touchedConversation = { ...conversation, messages }
          return touchedConversation
        })

        if (!touchedConversation) return
        commitConversations(next)
        if (cacheUserId) {
          patchCachedSnapshot(cacheUserId, {
            conversations: [touchedConversation],
          })
        }
      },
      onStatus: (status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          window.setTimeout(() => {
            setRealtimeKey((previous) => previous + 1)
          }, 2500)
        }
      },
    })
          .then((next) => {
            if (active) channel = next
            else if (next) unsubscribeFromMessages(next)
          })
          .catch(() => {})
      },
      { delay: 0, timeout: 700 },
    )

    return () => {
      active = false
      cancel?.()
      unsubscribeFromMessages(channel)
    }
  }, [
    cacheUserId,
    commitConversations,
    commitIncomingChatMessage,
    currentUser.id,
    forgetPendingMessage,
    playIncomingMessageSound,
    realtimeKey,
    refreshRemoteChats,
    remoteUserId,
    triggerNudge,
  ])

  // Reacciones y respuestas a estados propios: aviso al instante si Fiun está
  // abierto (Android en segundo plano lo recibe por FCM).
  useEffect(() => {
    if (!remoteUserId) return undefined

    let active = true
    let channel = null
    const cancel = scheduleIdle(
      () => {
        if (!active) return

        subscribeToActivityNotifications(remoteUserId, {
          onInsert: (row) => {
            showStatusActivityNotice(row)
          },
          onStatus: (status) => {
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              window.setTimeout(() => {
                setRealtimeKey((previous) => previous + 1)
              }, 2500)
            }
          },
        })
          .then((next) => {
            if (active) channel = next
            else if (next) unsubscribeFromActivityNotifications(next)
          })
          .catch(() => {})
      },
      { delay: 650, timeout: 1700 },
    )

    return () => {
      active = false
      cancel()
      unsubscribeFromActivityNotifications(channel)
    }
  }, [realtimeKey, remoteUserId, showStatusActivityNotice])

  const selectTab = useCallback(
    (tab) => {
      const nextTab =
        tab === 'stores'
          ? 'stores'
          : tab === 'status'
            ? 'status'
            : tab === 'tools'
              ? 'tools'
              : 'chats'
      const current = currentNavigationRef.current
      const isSameRoot =
        nextTab === current.activeTab &&
        !current.activeConversationId &&
        !current.selectedStoreId &&
        !current.panel &&
        !current.searchOpen &&
        !current.quickStatusId

      if (isSameRoot) return

      const depth = Number(window.history.state?.fiun?.depth ?? 0)

      if (depth > 0) {
        pendingTabRef.current = nextTab
        markProgrammaticHistoryBack()
        window.history.go(-depth)
        return
      }

      navigateTo({ activeTab: nextTab }, { replace: true })
    },
    [navigateTo],
  )

  // Herramientas es una pantalla secundaria (no está en la barra inferior), así
  // que se abre encima del chat para que el botón Atrás y el gesto del sistema
  // devuelvan a la pantalla anterior en lugar de quedarse atrapados.
  const openTools = useCallback(() => {
    const current = currentNavigationRef.current
    const alreadyOpen =
      current.activeTab === 'tools' &&
      !current.activeConversationId &&
      !current.selectedStoreId &&
      !current.panel &&
      !current.searchOpen &&
      !current.quickStatusId

    if (alreadyOpen) return

    navigateTo({
      ...BASE_NAVIGATION,
      activeTab: 'tools',
    })
  }, [navigateTo])

  const selectConversation = useCallback(
    (conversationId) => {
      setChatFocus(null)
      if (!conversationId) {
        // Si el chat se abrió desde la lista de contactos o el buscador, al
        // volver dejamos abierta esa misma vista con la búsqueda intacta.
        if (
          chatOriginRef.current === 'contacts' ||
          chatOriginRef.current === 'search'
        ) {
          const origin = chatOriginRef.current
          chatOriginRef.current = null

          navigateTo(
            {
              ...BASE_NAVIGATION,
              panel: origin === 'contacts' ? 'contacts' : null,
              searchOpen: origin === 'search',
            },
            { replace: true },
          )
          return
        }

        goBack()
        return
      }

      navigateTo({
        ...currentNavigationRef.current,
        activeConversationId: conversationId,
        panel: null,
        searchOpen: false,
        quickStatusId: null,
      })
    },
    [goBack, navigateTo],
  )

  /**
   * Abre el chat de un contacto destinatario tras compartir contenido. Usa
   * reemplazo de historial para que Atrás no vuelva al chat anterior.
   */
  const openSharedConversation = useCallback(
    (storeId, conversationId) => {
      const targetConversationId =
        conversationId ||
        (storeId
          ? conversationsRef.current.find(
              (conversation) => conversation.storeId === storeId,
            )?.id
          : null)

      if (!targetConversationId) return

      chatOriginRef.current = null
      setChatFocus(null)

      navigateTo(
        {
          ...currentNavigationRef.current,
          activeTab: 'chats',
          activeConversationId: targetConversationId,
          selectedStoreId: null,
          panel: null,
          searchOpen: false,
          quickStatusId: null,
        },
        { replace: true },
      )
    },
    [navigateTo],
  )

  const openPanel = useCallback(
    (panelName) => {
      const current = currentNavigationRef.current
      if (current.panel === panelName) return

      navigateTo({
        ...current,
        panel: panelName,
        searchOpen: false,
        quickStatusId: null,
      })
    },
    [navigateTo],
  )

  const closePanel = useCallback(() => {
    if (currentNavigationRef.current.panel) goBack()
  }, [goBack])

  const openSearch = useCallback(() => {
    const current = currentNavigationRef.current
    if (current.searchOpen) return

    navigateTo({ ...current, searchOpen: true })
  }, [navigateTo])

  const closeSearch = useCallback(() => {
    if (currentNavigationRef.current.searchOpen) goBack()
  }, [goBack])

  const markStatusSeen = useCallback((statusIds) => {
    const ids = [...new Set(statusIds ?? [])].filter(Boolean)
    if (!ids.length) return

    setSeenStatusIds((previous) => {
      if (ids.every((id) => previous.has(id))) return previous

      const next = new Set(previous)
      ids.forEach((id) => next.add(id))
      return next
    })
  }, [])

  const openQuickStatus = useCallback(
    (status) => {
      const statusId = typeof status === 'string' ? status : status?.id
      if (!statusId) return

      navigateTo({
        ...currentNavigationRef.current,
        quickStatusId: statusId,
      })
    },
    [navigateTo],
  )

  const closeQuickStatus = useCallback(() => {
    if (currentNavigationRef.current.quickStatusId) goBack()
  }, [goBack])

  /** Suma una vista real al estado (una por persona) y refresca el contador. */
  const markStatusViewed = useCallback(
    (statusId) => {
      if (!statusId) return
      if (viewedStatusIdsRef.current.has(statusId)) return

      const record = statuses.find((item) => item.id === statusId)
      if (!record) return

      const authorId = getStatusAuthorId(record)
      const currentUserId = remoteUserId ?? currentUser.id

      // Las vistas propias no cuentan.
      if (authorId === currentUserId) {
        viewedStatusIdsRef.current.add(statusId)
        return
      }

      viewedStatusIdsRef.current.add(statusId)

      if (!remoteUserId) {
        setStatuses((previous) =>
          previous.map((item) =>
            item.id === statusId
              ? { ...item, views: Math.max(0, Number(item.views) || 0) + 1 }
              : item,
          ),
        )

        const viewer = {
          id: currentUser.id,
          name: currentUser.nombre,
          username: currentUser.username ?? '',
          photo: currentUser.photo ?? '',
          viewedAt: new Date().toISOString(),
        }
        const nextViewers = {
          ...localStatusViewersRef.current,
          [statusId]: [
            viewer,
            ...(localStatusViewersRef.current[statusId] ?? []).filter(
              (item) => item.id !== viewer.id,
            ),
          ],
        }

        localStatusViewersRef.current = nextViewers
        setLocalStatusViewers(nextViewers)
        return
      }

      registerStatusView(statusId)
        .then((count) => {
          if (typeof count !== 'number') return

          setStatuses((previous) => {
            let changed = false
            const next = previous.map((item) => {
              if (item.id !== statusId) return item
              if ((item.views ?? 0) >= count) return item

              changed = true
              return { ...item, views: count }
            })

            return changed ? next : previous
          })
        })
        .catch(() => {
          // Si falla la red, permitimos volver a intentarlo al reabrir.
          viewedStatusIdsRef.current.delete(statusId)
        })
    },
    [currentUser, remoteUserId, statuses],
  )

  const emitStatusReactions = useCallback((statusId) => {
    const listeners = statusReactionListenersRef.current.get(statusId)
    if (!listeners || listeners.size === 0) return
    const snapshot = {
      ...EMPTY_STATUS_REACTIONS,
      ...(localStatusReactionsRef.current[statusId] ?? {}),
    }
    for (const listener of [...listeners]) {
      try {
        listener(snapshot)
      } catch {
        // Un oyente desmontado no debe afectar al resto.
      }
    }
  }, [])

  const setStatusReactionCache = useCallback(
    (statusId, next) => {
      const map = { ...localStatusReactionsRef.current }
      if (next) map[statusId] = next
      else delete map[statusId]
      localStatusReactionsRef.current = map
      emitStatusReactions(statusId)
    },
    [emitStatusReactions],
  )

  /** Suscribe el visor de un estado a sus contadores sin repintar el resto. */
  const subscribeStatusReactions = useCallback((statusId, listener) => {
    if (!statusId || typeof listener !== 'function') return () => {}
    let listeners = statusReactionListenersRef.current.get(statusId)
    if (!listeners) {
      listeners = new Set()
      statusReactionListenersRef.current.set(statusId, listeners)
    }
    listeners.add(listener)
    listener({
      ...EMPTY_STATUS_REACTIONS,
      ...(localStatusReactionsRef.current[statusId] ?? {}),
    })
    return () => {
      const current = statusReactionListenersRef.current.get(statusId)
      if (!current) return
      current.delete(listener)
      if (current.size === 0) {
        statusReactionListenersRef.current.delete(statusId)
      }
    }
  }, [])

  /** Contadores de «me gusta» / «me divierte» y la reacción de esta cuenta. */
  const getStatusReactions = useCallback(
    async (statusId, { force = false } = {}) => {
      if (!statusId) return { ...EMPTY_STATUS_REACTIONS }
      const cached = localStatusReactionsRef.current[statusId] ?? null

      if (!remoteUserId) {
        return { ...EMPTY_STATUS_REACTIONS, ...(cached ?? {}) }
      }

      if (cached && !force) return { ...cached }

      const versionAtStart =
        statusReactionVersionRef.current.get(statusId) ?? 0
      try {
        const fresh = await fetchStatusReactions(statusId, remoteUserId)
        // Si el usuario reaccionó mientras llegaba la respuesta, la acción
        // optimista manda y no se pisa con datos antiguos.
        if (
          versionAtStart !==
            (statusReactionVersionRef.current.get(statusId) ?? 0) ||
          statusReactionSyncRef.current.has(statusId)
        ) {
          return {
            ...EMPTY_STATUS_REACTIONS,
            ...(localStatusReactionsRef.current[statusId] ?? fresh ?? {}),
          }
        }
        const normalized = { ...EMPTY_STATUS_REACTIONS, ...fresh }
        statusReactionConfirmedRef.current.set(statusId, normalized)
        setStatusReactionCache(statusId, normalized)
        return normalized
      } catch {
        return {
          ...EMPTY_STATUS_REACTIONS,
          ...(localStatusReactionsRef.current[statusId] ?? {}),
        }
      }
    },
    [remoteUserId, setStatusReactionCache],
  )

  /**
   * Actualiza la reacción en pantalla al instante (optimista) y sincroniza con
   * Supabase en segundo plano. Si la petición falla se revierte el estado y se
   * muestra un aviso discreto. No recarga la lista de estados ni miniaturas.
   */
  const reactToStatus = useCallback(
    (statusId, reaction) => {
      if (!statusId || !reaction) return null

      const current = localStatusReactionsRef.current[statusId] ?? {
        ...EMPTY_STATUS_REACTIONS,
      }
      const previous = { ...EMPTY_STATUS_REACTIONS, ...current }
      if (previous.mine === reaction) return previous

      const next = applyStatusReactionOptimistic(previous, reaction)
      const nextVersion =
        (statusReactionVersionRef.current.get(statusId) ?? 0) + 1
      statusReactionVersionRef.current.set(statusId, nextVersion)
      setStatusReactionCache(statusId, next)

      const status = statuses.find((item) => item.id === statusId) ?? null
      const authorId = getStatusAuthorId(status)
      const actorName = currentUser.nombre || 'Alguien'
      const meta = buildStatusMessageMeta(status, {
        actorId: currentUser.id,
        actorName,
        reaction,
      })

      if (!remoteUserId) {
        if (!status || !authorId || authorId === currentUser.id || !meta) {
          return next
        }

        const reactionText = `Reaccionaste a la publicación de ${
          status.author || 'tu contacto'
        } con ${meta.emoji} ${meta.label}`

        setConversations((previousConversations) => {
          const existingConversation = previousConversations.find(
            (conversation) => conversation.storeId === authorId,
          )

          function applyReactionMessage(conversation) {
            const existingMessage = conversation.messages.find(
              (message) =>
                message.kind === 'status_reaction' &&
                message.senderId === currentUser.id &&
                (message.statusMeta?.statusId ??
                  message.status_meta?.statusId) === statusId,
            )
            const nextMessage = existingMessage
              ? {
                  ...existingMessage,
                  text: reactionText,
                  statusMeta: meta,
                }
              : {
                  id: createId('status_reaction'),
                  senderId: currentUser.id,
                  text: reactionText,
                  kind: 'status_reaction',
                  statusMeta: meta,
                  sentAt: new Date().toISOString(),
                  status: 'sent',
                  reactions: [],
                }

            return {
              ...conversation,
              messages: existingMessage
                ? conversation.messages.map((message) =>
                    message.id === existingMessage.id ? nextMessage : message,
                  )
                : sortMessages([...conversation.messages, nextMessage]),
            }
          }

          if (existingConversation) {
            return previousConversations.map((conversation) =>
              conversation.id === existingConversation.id
                ? applyReactionMessage(conversation)
                : conversation,
            )
          }

          return [
            applyReactionMessage({
              id: createId('conv'),
              storeId: authorId,
              messages: [],
            }),
            ...previousConversations,
          ]
        })

        return next
      }

      if (!statusReactionConfirmedRef.current.has(statusId)) {
        statusReactionConfirmedRef.current.set(statusId, previous)
      }

      const existingSync = statusReactionSyncRef.current.get(statusId)
      if (existingSync) {
        existingSync.reaction = reaction
        existingSync.version += 1
        return next
      }

      const syncEntry = { reaction, version: 1 }
      statusReactionSyncRef.current.set(statusId, syncEntry)

      ;(async () => {
        let desired = reaction
        let desiredVersion = syncEntry.version

        while (desired) {
          const latestBefore = statusReactionSyncRef.current.get(statusId)
          if (latestBefore !== syncEntry) return
          if (
            latestBefore.reaction !== desired ||
            latestBefore.version !== desiredVersion
          ) {
            desired = latestBefore.reaction
            desiredVersion = latestBefore.version
            continue
          }

          try {
            // Un solo upsert por cambio; el trigger del servidor actualiza el
            // mensaje del chat sin bloquear la UI del visor.
            await saveStatusReaction(statusId, remoteUserId, desired)
          } catch (error) {
            const latest = statusReactionSyncRef.current.get(statusId)
            if (latest !== syncEntry) return
            if (latest.version !== desiredVersion) {
              // Llegó una reacción más nueva mientras fallaba la anterior: se
              // descarta la intermedia y solo se intenta la última.
              desired = latest.reaction
              desiredVersion = latest.version
              continue
            }

            statusReactionSyncRef.current.delete(statusId)
            const confirmed =
              statusReactionConfirmedRef.current.get(statusId) ??
              EMPTY_STATUS_REACTIONS
            statusReactionVersionRef.current.set(
              statusId,
              (statusReactionVersionRef.current.get(statusId) ?? 0) + 1,
            )
            setStatusReactionCache(statusId, {
              ...EMPTY_STATUS_REACTIONS,
              ...confirmed,
            })
            showToast(error?.message || 'No se pudo guardar tu reacción.')
            return
          }

          const latest = statusReactionSyncRef.current.get(statusId)
          if (latest !== syncEntry) return
          if (latest.version !== desiredVersion) {
            // La petición vieja terminó, pero ya hay una reacción más nueva en
            // cola: no se confirma ni se pisa el estado optimista actual.
            desired = latest.reaction
            desiredVersion = latest.version
            continue
          }

          statusReactionSyncRef.current.delete(statusId)
          const displayed =
            localStatusReactionsRef.current[statusId] ?? next
          statusReactionConfirmedRef.current.set(statusId, {
            ...EMPTY_STATUS_REACTIONS,
            ...displayed,
          })
          statusReactionVersionRef.current.set(
            statusId,
            (statusReactionVersionRef.current.get(statusId) ?? 0) + 1,
          )
          scheduleIdle(
            () => {
              refreshRemoteChats({ silent: true }).catch(() => {})
            },
            { delay: 0, timeout: 600 },
          )
          return
        }
      })()

      return next
    },
    [
      currentUser.id,
      currentUser.nombre,
      refreshRemoteChats,
      remoteUserId,
      setStatusReactionCache,
      showToast,
      statuses,
    ],
  )

  /**
   * Envía la respuesta/comentario del visor de estados como mensaje privado al
   * contacto autor. Se pinta de inmediato (optimista) y se sincroniza en
   * segundo plano; si falla se quita el mensaje y se restaura el borrador.
   */
  const replyToStatus = useCallback(
    (statusOrId, rawText, { onRevert } = {}) => {
      const status =
        typeof statusOrId === 'string'
          ? statuses.find((item) => item.id === statusOrId) ?? null
          : statusOrId
      const statusId = status?.id
      const body = String(rawText ?? '').trim()

      if (!statusId || !body) return null

      if (body.length > 280) {
        showToast('La respuesta no puede superar los 280 caracteres.')
        return null
      }

      const authorId = getStatusAuthorId(status)
      const selfId = remoteUserId ?? currentUser.id

      if (!authorId) {
        showToast('No se encontró el contacto de este estado.')
        return null
      }

      if (authorId === selfId) {
        showToast('No puedes responder tu propio estado.')
        return null
      }

      if (remoteUserId && !isBrowserOnline()) {
        showToast(
          'Sin conexión. Conéctate para responder al estado por chat.',
        )
        return null
      }

      const statusMeta = buildStatusMessageMeta(status, {
        actorId: currentUser.id,
        actorName: currentUser.nombre || 'Alguien',
      })
      const sentAt = new Date().toISOString()
      const optimisticMessage = {
        id: createId('msg'),
        senderId: currentUser.id,
        text: body,
        kind: 'status_reply',
        statusMeta,
        sentAt,
        status: 'sent',
        reactions: [],
        ...(remoteUserId ? { pending: true } : {}),
      }

      const existingConversation =
        conversationsRef.current.find(
          (conversation) => conversation.storeId === authorId,
        ) ?? null
      const tempConversationId = existingConversation?.id ?? createId('conv')

      setConversations((previous) => {
        const existing =
          previous.find((conversation) => conversation.id === tempConversationId) ??
          previous.find((conversation) => conversation.storeId === authorId)
        if (existing) {
          if (
            existing.messages?.some(
              (message) => message.id === optimisticMessage.id,
            )
          ) {
            return previous
          }
          return previous.map((conversation) =>
            conversation.id === existing.id
              ? {
                  ...conversation,
                  messages: sortMessages([
                    ...(conversation.messages ?? []),
                    optimisticMessage,
                  ]),
                }
              : conversation,
          )
        }
        return [
          {
            id: tempConversationId,
            storeId: authorId,
            ...(remoteUserId
              ? { createdBy: remoteUserId, localOnly: true }
              : {}),
            messages: [optimisticMessage],
          },
          ...previous,
        ]
      })

      if (!remoteUserId) return optimisticMessage

      setStores((previous) => {
        if (previous.some((store) => store.id === authorId)) return previous

        return [
          {
            id: authorId,
            name: status.author || 'Contacto',
            photo: status.photo ?? '',
            photoFraming: status.photoFraming ?? null,
            emoji:
              String(status.author ?? '')
                .trim()
                .charAt(0)
                .toUpperCase() || '?',
            accent: status.accent ?? '#0b6fd1',
            presenceState: PRESENCE_OFFLINE,
            online: false,
            presenceNote: presenceStateLabel(PRESENCE_OFFLINE),
            lastSeen: sentAt,
            connection:
              followStates.get(authorId)?.state ?? CONNECTION.accepted,
          },
          ...previous,
        ]
      })

      const removeOptimisticReply = () => {
        setConversations((previous) =>
          previous.flatMap((conversation) => {
            const messages = conversation.messages ?? []
            if (
              !messages.some(
                (message) => message.id === optimisticMessage.id,
              )
            ) {
              return [conversation]
            }
            const nextMessages = messages.filter(
              (message) => message.id !== optimisticMessage.id,
            )
            if (
              conversation.localOnly &&
              conversation.storeId === authorId &&
              nextMessages.length === 0
            ) {
              return []
            }
            return [{ ...conversation, messages: nextMessages }]
          }),
        )
      }

      const applySavedReply = (saved, conversationId) => {
        setConversations((previous) => {
          const withoutOptimistic = previous.map((conversation) => ({
            ...conversation,
            messages: (conversation.messages ?? []).filter(
              (message) => message.id !== optimisticMessage.id,
            ),
          }))
          const target = withoutOptimistic.find(
            (conversation) => conversation.id === conversationId,
          )

          if (target) {
            const messages = target.messages.some(
              (message) => message.id === saved.id,
            )
              ? target.messages.map((message) =>
                  message.id === saved.id
                    ? mergeChatMessage(message, saved)
                    : message,
                )
              : [...target.messages, saved]

            return withoutOptimistic
              .filter(
                (conversation) =>
                  !(
                    conversation.localOnly &&
                    conversation.storeId === authorId &&
                    conversation.id !== conversationId &&
                    (conversation.messages?.length ?? 0) === 0
                  ),
              )
              .map((conversation) =>
                conversation.id === conversationId
                  ? {
                      ...conversation,
                      localOnly: false,
                      messages: sortMessages(messages),
                    }
                  : conversation,
              )
          }

          const temp = withoutOptimistic.find(
            (conversation) => conversation.id === tempConversationId,
          )
          if (temp) {
            return withoutOptimistic.map((conversation) =>
              conversation.id === tempConversationId
                ? {
                    ...conversation,
                    id: conversationId,
                    localOnly: false,
                    messages: sortMessages([
                      ...(conversation.messages ?? []),
                      saved,
                    ]),
                  }
                : conversation,
            )
          }

          return [
            {
              id: conversationId,
              storeId: authorId,
              createdBy: remoteUserId,
              messages: [saved],
            },
            ...withoutOptimistic.filter(
              (conversation) =>
                !(
                  conversation.localOnly &&
                  conversation.storeId === authorId &&
                  (conversation.messages?.length ?? 0) === 0
                ),
            ),
          ]
        })
      }

      ;(async () => {
        try {
          let conversationId =
            existingConversation && !existingConversation.localOnly
              ? existingConversation.id
              : null
          if (!conversationId) {
            conversationId = await startDirectConversation(authorId)
          }
          const row = await createStatusReplyMessage(
            conversationId,
            remoteUserId,
            body,
            statusMeta,
          )
          const saved = mapMessage(row)
          applySavedReply(saved, conversationId)
        } catch (error) {
          removeOptimisticReply()
          onRevert?.(body)
          showToast(error?.message || 'No se pudo enviar tu respuesta.')
        }
      })()

      return optimisticMessage
    },
    [
      currentUser.id,
      currentUser.nombre,
      followStates,
      remoteUserId,
      showToast,
      statuses,
    ],
  )

  const getStatusViewers = useCallback(
    async (statusId) => {
      if (!statusId) return []

      if (remoteUserId) {
        try {
          return await fetchStatusViewers(statusId)
        } catch {
          return []
        }
      }

      return localStatusViewersRef.current[statusId] ?? []
    },
    [remoteUserId],
  )

  const deleteStatus = useCallback(
    async (statusId) => {
      const record = statuses.find((item) => item.id === statusId)
      if (!record) return false

      if (getStatusAuthorId(record) !== currentUser.id) {
        showToast('Solo puedes eliminar tus propios estados.')
        return false
      }

      if (remoteUserId) {
        try {
          await deleteStatusRow(statusId)
        } catch (error) {
          showToast(error?.message || 'No se pudo eliminar el estado.')
          return false
        }
      }

      setStatuses((previous) =>
        previous.filter((item) => item.id !== statusId),
      )
      setLocalStatusViewers((previous) => {
        const next = { ...previous }
        delete next[statusId]
        return next
      })

      const reactions = { ...localStatusReactionsRef.current }
      const viewers = { ...localStatusViewersRef.current }
      delete reactions[statusId]
      delete viewers[statusId]
      localStatusReactionsRef.current = reactions
      localStatusViewersRef.current = viewers
      statusReactionConfirmedRef.current.delete(statusId)
      statusReactionSyncRef.current.delete(statusId)
      statusReactionVersionRef.current.delete(statusId)
      emitStatusReactions(statusId)

      deleteStatusMedia(statusId).catch(() => {})
      showToast('Tu estado se eliminó.')
      return true
    },
    [currentUser.id, emitStatusReactions, remoteUserId, showToast, statuses],
  )

  const toggleStatusSlider = useCallback(() => {
    const next = !showStatusSlider
    setShowStatusSlider(next)
    showToast(
      next ? 'Slider de estados activado' : 'Slider de estados desactivado',
    )
  }, [showStatusSlider, showToast])

  const selectTheme = useCallback(
    (nextThemeId) => {
      const theme = THEME_PRESETS.find((item) => item.id === nextThemeId)

      if (!theme) return

      setThemeId(theme.id)
      showToast(`Color de la interfaz: ${theme.label}`)

      if (!remoteUserId) return

      // El cambio se ve al instante en este dispositivo y se comparte con los
      // demás para que el círculo del contacto use siempre su color actual.
      patchAuthProfile?.({ interface_theme: theme.id })
      applyContactTheme(remoteUserId, theme.id)
      pushProfileTheme(remoteUserId, theme.id)
      broadcastTheme(remoteUserId, theme.id)
    },
    [
      applyContactTheme,
      broadcastTheme,
      patchAuthProfile,
      pushProfileTheme,
      remoteUserId,
      showToast,
    ],
  )

  const toggleDarkMode = useCallback(() => {
    const next = !darkMode

    setDarkMode(next)
    applyColorMode(next)

    try {
      window.localStorage.setItem(DARK_MODE_STORAGE_KEY, next ? '1' : '0')
    } catch {
      // El almacenamiento puede no estar disponible.
    }

    showToast(next ? 'Modo oscuro activado' : 'Modo claro activado')
  }, [darkMode, showToast])

  const saveSignature = useCallback(
    (nextSignature) => {
      const normalized = normalizeSignature(nextSignature)

      if (!normalized.text) {
        showToast('Escribe tu nombre antes de guardar la firma.')
        return false
      }

      setSignature(normalized)

      try {
        window.localStorage.setItem(
          SIGNATURE_STORAGE_KEY,
          JSON.stringify(normalized),
        )
      } catch {
        // El almacenamiento puede no estar disponible.
      }

      showToast('Tu firma se guardó correctamente.')
      return true
    },
    [showToast],
  )

  const removeSignature = useCallback(() => {
    setSignature(DEFAULT_SIGNATURE)

    try {
      window.localStorage.removeItem(SIGNATURE_STORAGE_KEY)
    } catch {
      // El almacenamiento puede no estar disponible.
    }

    showToast('Tu firma se eliminó.')
  }, [showToast])

  const updateProfile = useCallback(
    (rawProfile) => {
      const profile = normalizeProfile(rawProfile, authUser)

      if (!profile.nombre) {
        showToast('Escribe tu nombre antes de guardar el perfil.')
        return false
      }

      setLocalCurrentUser(profile)

      try {
        window.localStorage.setItem(
          getProfileStorageKey(profile.id),
          JSON.stringify(profile),
        )
      } catch {
        // El almacenamiento puede no estar disponible.
      }

      showToast('Tu perfil se actualizó correctamente.')
      return true
    },
    [authUser, showToast],
  )

  const toggleActiveUsers = useCallback(() => {
    const next = !showActiveUsers
    setShowActiveUsers(next)
    showToast(
      next ? 'Pantalla Activos visible' : 'Pantalla Activos oculta',
    )
  }, [showActiveUsers, showToast])

  const toggleShareStatuses = useCallback(() => {
    const next = !shareStatusesInCarousels
    setShareStatusesInCarousels(next)
    showToast(
      next
        ? 'Estados compartidos en otros carruseles'
        : 'Estados ocultos en otros carruseles',
    )
  }, [shareStatusesInCarousels, showToast])

  const toggleNudges = useCallback(() => {
    const next = !nudgesEnabled

    setNudgesEnabled(next)

    try {
      window.localStorage.setItem(NUDGE_STORAGE_KEY, next ? '1' : '0')
    } catch {
      // El almacenamiento puede no estar disponible.
    }

    if (isNativeApp) setNativeNudgesEnabled(next)

    showToast(
      next
        ? 'Zumbidos activados: sonarán fuerte y vibrarán'
        : 'Zumbidos desactivados',
    )
  }, [nudgesEnabled, showToast])

  const toggleCarouselRestriction = useCallback(
    (authorId) => {
      const isRestricted = restrictedCarouselAuthorIds.has(authorId)

      setRestrictedCarouselAuthorIds((previous) => {
        const next = new Set(previous)

        if (isRestricted) next.delete(authorId)
        else next.add(authorId)

        return next
      })

      showToast(
        isRestricted
          ? 'Estados habilitados en el carrusel'
          : 'Estados restringidos del carrusel',
      )
    },
    [restrictedCarouselAuthorIds, showToast],
  )

  const openStoreProfile = useCallback(
    (storeId) => {
      const current = currentNavigationRef.current

      if (
        current.activeTab === 'stores' &&
        current.selectedStoreId === storeId
      ) {
        return
      }

      navigateTo({
        ...current,
        activeTab: 'stores',
        selectedStoreId: storeId,
        panel: null,
        searchOpen: false,
        quickStatusId: null,
      })
    },
    [navigateTo],
  )

  const closeStoreProfile = useCallback(() => {
    if (currentNavigationRef.current.selectedStoreId) goBack()
  }, [goBack])

  const openChatForStore = useCallback(
    async (storeOrId) => {
      const storeId =
        typeof storeOrId === 'string' ? storeOrId : storeOrId?.id ?? null
      if (!storeId) return

      const navigation = currentNavigationRef.current
      chatOriginRef.current = navigation.panel === 'contacts'
        ? 'contacts'
        : navigation.searchOpen
          ? 'search'
          : null

      const inlineContact =
        typeof storeOrId === 'string' ? null : storeOrId

      if (inlineContact?.name) {
        const connectionState = remoteUserId
          ? followStates.get(storeId)?.state ?? CONNECTION.none
          : CONNECTION.accepted

        setStores((previous) =>
          previous.some((contact) => contact.id === storeId)
            ? previous
            : [{ ...inlineContact, connection: connectionState }, ...previous],
        )
      }

      function openConversation(conversationId) {
        setChatFocus(null)
        const current = currentNavigationRef.current
        const hasOverlay = Boolean(
          current.panel || current.searchOpen || current.quickStatusId,
        )
        const replace =
          hasOverlay ||
          (current.activeTab === 'chats' &&
            Boolean(current.activeConversationId))

        navigateTo(
          {
            ...current,
            activeTab: 'chats',
            activeConversationId: conversationId,
            selectedStoreId: null,
            panel: null,
            searchOpen: false,
            quickStatusId: null,
          },
          { replace },
        )
      }

      if (remoteUserId) {
        try {
          let conversation = conversations.find(
            (item) => item.storeId === storeId,
          )

          if (!conversation) {
            const conversationId = await startDirectConversation(storeId)
            conversation =
              conversations.find((item) => item.id === conversationId) ?? {
                id: conversationId,
                storeId,
                createdBy: remoteUserId,
                messages: [],
              }

            setConversations((previous) =>
              previous.some((item) => item.id === conversation.id)
                ? previous
                : [conversation, ...previous],
            )
          }

          openConversation(conversation.id)
        } catch (error) {
          showToast(conversationErrorMessage(error))
        }

        return
      }

      const existingConversation = conversations.find(
        (conversation) => conversation.storeId === storeId,
      )

      let conversationId = existingConversation?.id

      if (!conversationId) {
        const newConversation = {
          id: createId('conv'),
          storeId,
          messages: [],
        }

        setConversations((previous) => [newConversation, ...previous])
        conversationId = newConversation.id
      }

      openConversation(conversationId)
    },
    [conversations, followStates, navigateTo, remoteUserId, showToast],
  )

  const createContactChat = useCallback(
    (rawName) => {
      const name = rawName.trim().replace(/\s+/g, ' ')

      if (!name) return null

      const normalizedName = normalizeText(name)
      const existingStore = stores.find(
        (store) => normalizeText(store.name) === normalizedName,
      )

      if (existingStore) return existingStore.id

      const contact = {
        id: createId('contact'),
        name,
        city: 'Contacto nuevo',
        category: 'Contacto',
        emoji: name.charAt(0).toUpperCase(),
        accent: '#0b6fd1',
        presenceState: PRESENCE_OFFLINE,
        online: false,
        lastSeen: new Date().toISOString(),
        presenceNote: 'Nuevo contacto',
        description: 'Contacto agregado desde el botón CHAT.',
        address: '',
        hours: '',
        tags: [],
        isCustomContact: true,
      }

      setStores((previous) => [contact, ...previous])
      showToast(`Contacto ${name} creado`)

      return contact.id
    },
    [showToast, stores],
  )

  /** Guarda un texto en la cola local y lo pinta como pendiente. */
  const queuePendingMessage = useCallback(
    (conversationId, text, options = {}) => {
      if (!conversationId || !text || !remoteUserId) return null

      const message = {
        id: createId('pending'),
        conversationId,
        senderId: remoteUserId,
        text,
        kind: 'text',
        replyToId: options.replyToId ?? null,
        forwarded: Boolean(options.forwarded),
        sentAt: new Date().toISOString(),
        status: 'pending',
        pending: true,
      }

      replacePendingQueue([...pendingMessagesRef.current, message])

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? {
                ...conversation,
                messages: sortMessages([...conversation.messages, message]),
              }
            : conversation,
        ),
      )

      return message
    },
    [remoteUserId, replacePendingQueue],
  )

  /**
   * Guarda un audio, foto, vídeo o archivo en la cola local y lo pinta como
   * pendiente al instante. El archivo se persiste en IndexedDB sin bloquear
   * la interfaz; solo se sube cuando vuelve la conexión.
   */
  const queuePendingAttachment = useCallback(
    (conversationId, file, spec = {}) => {
      if (!conversationId || !file || !remoteUserId) return null

      const attachmentId = createId('att')
      let localUrl = ''

      try {
        localUrl = URL.createObjectURL(file)
      } catch {
        localUrl = ''
      }

      if (localUrl) {
        pendingFilesRef.current.set(attachmentId, file)
        pendingObjectUrlsRef.current.set(attachmentId, localUrl)
      }

      const message = {
        id: createId('pending'),
        conversationId,
        senderId: remoteUserId,
        text: spec.text ?? 'Archivo',
        kind: spec.kind ?? 'file',
        attachmentId,
        attachmentUrl: localUrl,
        audioDurationMs: Math.max(
          0,
          Math.round(Number(spec.audioDurationMs) || 0),
        ),
        statusMeta: spec.statusMeta ?? null,
        mediaQuality: normalizeMediaQuality(spec.mediaQuality),
        replyToId: spec.replyToId ?? null,
        forwarded: Boolean(spec.forwarded),
        forwardQuote: spec.forwardQuote ?? null,
        sentAt: new Date().toISOString(),
        status: 'pending',
        pending: true,
      }

      replacePendingQueue([...pendingMessagesRef.current, message])

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? {
                ...conversation,
                messages: sortMessages([...conversation.messages, message]),
              }
            : conversation,
        ),
      )

      if (cacheUserId) {
        const write = pendingAttachmentWriteQueueRef.current
          .catch(() => false)
          .then(() =>
            savePendingAttachment(cacheUserId, attachmentId, file).catch(
              () => false,
            ),
          )
        pendingAttachmentWriteQueueRef.current = write
        pendingAttachmentWritesRef.current.set(attachmentId, write)
      }

      return message
    },
    [cacheUserId, remoteUserId, replacePendingQueue],
  )

  /**
   * Envía en orden los mensajes que quedaron en espera. Si la red vuelve a
   * fallar se detiene y conserva el resto de la cola para el próximo intento.
   * Los adjuntos se leen y suben de uno en uno para no saturar la memoria.
   */
  const flushPendingMessages = useCallback(async () => {
    if (!remoteUserId || flushingPendingRef.current) return 0
    if (!isBrowserOnline()) return 0
    if (pendingMessagesRef.current.length === 0) return 0

    flushingPendingRef.current = true
    let sent = 0

    try {
      const queue = [...pendingMessagesRef.current]

      for (const item of queue) {
        try {
          let file = null

          if (item.attachmentId) {
            file = pendingFilesRef.current.get(item.attachmentId) ?? null

            if (!file) {
              const write = pendingAttachmentWritesRef.current.get(
                item.attachmentId,
              )
              if (write) await write
              file =
                pendingFilesRef.current.get(item.attachmentId) ??
                (cacheUserId
                  ? await readPendingAttachment(
                      cacheUserId,
                      item.attachmentId,
                    ).catch(() => null)
                  : null)
            }
          }

          const result = await submitQueuedMessage(
            item,
            file,
            remoteUserId,
          )
          const row = result?.row ?? result
          const sentFile = result?.file ?? file
          const message = mapMessage(row)

          // Antes de borrar la copia de la cola, el archivo se guarda en la
          // caché multimedia del chat con la versión realmente subida: el
          // mensaje enviado sigue disponible sin conexión y la burbuja no
          // parpadea al pasar a «Enviado».
          if (sentFile && message.attachmentUrl) {
            await cacheSentChatMedia(message, sentFile)
          }

          replacePendingWithServerMessage(
            item.conversationId,
            item.id,
            message,
          )
          forgetPendingMessage(item.id)
          sent += 1
        } catch (error) {
          if (isNetworkError(error)) break

          // Error real (archivo inválido o rechazo del servidor): se muestra
          // una vez y deja de reintentarse. El adjunto local sigue visible.
          forgetPendingMessage(item.id, { keepAttachment: true })
          setConversations((previous) =>
            previous.map((conversation) =>
              conversation.id === item.conversationId
                ? {
                    ...conversation,
                    messages: conversation.messages.map((message) =>
                      message.id === item.id
                        ? {
                            ...message,
                            status: 'failed',
                            pending: false,
                            failed: true,
                          }
                        : message,
                    ),
                  }
                : conversation,
            ),
          )
          showToast(
            error?.message || 'No se pudo enviar un mensaje pendiente.',
          )
        }
      }
    } finally {
      flushingPendingRef.current = false
    }

    if (sent > 0) {
      showToast(
        sent === 1
          ? 'Mensaje enviado al recuperar la conexión.'
          : `${sent} mensajes enviados al recuperar la conexión.`,
      )
      refreshRemoteChats({ silent: true })
    }

    return sent
  }, [
    cacheUserId,
    forgetPendingMessage,
    refreshRemoteChats,
    remoteUserId,
    replacePendingWithServerMessage,
    showToast,
  ])

  // Al volver la conexión se envía la cola pendiente y se refrescan los datos.
  useEffect(() => {
    if (!remoteUserId) return undefined

    function handleOnline() {
      flushPendingMessages()
      refreshRemoteChats({ silent: true })
      refreshStatuses()
      refreshFollows()
    }

    function handleVisible() {
      if (document.visibilityState !== 'visible') return
      if (pendingMessagesRef.current.length > 0) flushPendingMessages()
    }

    const timer = window.setInterval(handleVisible, 8000)

    window.addEventListener('online', handleOnline)
    document.addEventListener('visibilitychange', handleVisible)

    if (cacheReady && isBrowserOnline()) flushPendingMessages()

    return () => {
      window.removeEventListener('online', handleOnline)
      document.removeEventListener('visibilitychange', handleVisible)
      window.clearInterval(timer)
    }
  }, [
    cacheReady,
    flushPendingMessages,
    refreshFollows,
    refreshRemoteChats,
    refreshStatuses,
    remoteUserId,
  ])

  const sendMessage = useCallback(
    async (conversationId, rawText, options = {}) => {
      const text = rawText.trim()
      if (!conversationId || !text) return false

      const replyToId = options.replyToId ?? null
      const forwarded = Boolean(options.forwarded)

      if (remoteUserId) {
        const enqueuePending = () => {
          queuePendingMessage(conversationId, text, { replyToId, forwarded })
          showToast(
            isBrowserOnline()
              ? 'No se pudo enviar el mensaje. Quedó en espera y se reintentará.'
              : 'Sin conexión. Tu mensaje quedó en espera y se enviará al reconectar.',
          )
        }

        if (!isBrowserOnline()) {
          enqueuePending()
          return true
        }

        try {
          const row = await sendTextMessage(
            conversationId,
            remoteUserId,
            text,
            { replyToId, forwarded },
          )
          const message = mapMessage(row)

          setConversations((previous) =>
            previous.map((conversation) => {
              if (conversation.id !== conversationId) return conversation
              if (
                conversation.messages.some(
                  (existingMessage) => existingMessage.id === message.id,
                )
              ) {
                return conversation
              }

              return {
                ...conversation,
                messages: sortMessages([
                  ...conversation.messages,
                  message,
                ]),
              }
            }),
          )

          return true
        } catch (error) {
          if (isNetworkError(error)) {
            enqueuePending()
            return true
          }

          showToast(
            error?.message || 'No se pudo enviar el mensaje. Inténtalo de nuevo.',
          )
          return false
        }
      }

      const message = {
        id: createId('msg'),
        senderId: currentUser.id,
        text,
        replyToId,
        forwarded,
        sentAt: new Date().toISOString(),
        status: 'sent',
      }

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? {
                ...conversation,
                messages: sortMessages([
                  ...conversation.messages,
                  message,
                ]),
              }
            : conversation,
        ),
      )

      return true
    },
    [currentUser.id, queuePendingMessage, remoteUserId, showToast],
  )

  const sendAudioMessage = useCallback(
    async (conversationId, { file, durationMs = 0, replyToId = null } = {}) => {
      if (!conversationId || !file) return false

      const audioDurationMs = Math.max(0, Math.round(Number(durationMs) || 0))

      if (remoteUserId) {
        const queueAudio = () => {
          queuePendingAttachment(conversationId, file, {
            kind: 'audio',
            text: 'Nota de voz',
            audioDurationMs,
            replyToId,
          })
        }

        if (!isBrowserOnline()) {
          queueAudio()
          showToast(
            'Sin conexión. Tu nota de voz quedó pendiente y se enviará al reconectar.',
          )
          return true
        }

        try {
          const audioUrl = await uploadChatAudio(
            remoteUserId,
            conversationId,
            file,
          )
          const row = await createAudioMessage(conversationId, remoteUserId, {
            audioUrl,
            durationMs: audioDurationMs,
            mimeType: file.type || 'audio/webm',
            replyToId,
          })
          const message = mapMessage(row)
          cacheSentChatMedia(message, file)

          setConversations((previous) =>
            previous.map((conversation) => {
              if (conversation.id !== conversationId) return conversation
              if (
                conversation.messages.some(
                  (existingMessage) => existingMessage.id === message.id,
                )
              ) {
                return conversation
              }

              return {
                ...conversation,
                messages: [...conversation.messages, message],
              }
            }),
          )

          return true
        } catch (error) {
          if (isNetworkError(error)) {
            queueAudio()
            showToast(
              'No se pudo enviar la nota de voz. Quedó pendiente y se reintentará.',
            )
            return true
          }

          showToast(
            error?.message ||
              'No se pudo enviar la nota de voz. Inténtalo de nuevo.',
          )
          return false
        }
      }

      const message = normalizeChatMessage({
        id: createId('msg'),
        senderId: currentUser.id,
        text: 'Nota de voz',
        kind: 'audio',
        attachmentUrl: URL.createObjectURL(file),
        audioDurationMs,
        mimeType: file.type || 'audio/webm',
        replyToId,
        sentAt: new Date().toISOString(),
        status: 'sent',
      })

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, messages: [...conversation.messages, message] }
            : conversation,
        ),
      )

      return true
    },
    [currentUser.id, queuePendingAttachment, remoteUserId, showToast],
  )

  const sendImageMessage = useCallback(
    async (
      conversationId,
      file,
      {
        replyToId = null,
        caption = '',
        silent = false,
        album = null,
        stickerMeta = null,
        quality = MEDIA_QUALITY_OPTIMIZED,
        signal = null,
      } = {},
    ) => {
      if (!conversationId || !file) return false
      if (signal?.aborted) return false

      const isSticker = Boolean(stickerMeta)
      const qualityMode = isSticker
        ? MEDIA_QUALITY_ORIGINAL
        : normalizeMediaQuality(quality)
      const captionText = String(caption ?? '').trim().slice(0, 1000)
      const body = isSticker ? 'Sticker' : captionText || 'Foto'
      const statusMeta = isSticker
        ? {
            mediaType: 'sticker',
            sticker: true,
            stickerId: String(stickerMeta.id ?? '').slice(0, 120),
            stickerLabel: String(stickerMeta.label ?? 'Sticker')
              .trim()
              .slice(0, 60) || 'Sticker',
          }
        : albumStatusMeta(album)
      const noun = isSticker ? 'sticker' : 'foto'

      if (remoteUserId) {
        const queueImage = () => {
          queuePendingAttachment(conversationId, file, {
            kind: 'image',
            text: body,
            statusMeta,
            replyToId,
            mediaQuality: qualityMode,
          })
        }

        if (!isBrowserOnline()) {
          queueImage()
          if (!silent) {
            showToast(
              isSticker
                ? 'Sin conexión. El sticker quedó pendiente y se enviará al reconectar.'
                : 'Sin conexión. La foto quedó pendiente y se enviará al reconectar.',
            )
          }
          return true
        }

        try {
          // «Calidad original» sube el archivo tal cual, sin conversiones
          // pesadas en memoria. «Optimizada» redimensiona/comprime un poco.
          const prepared =
            isSticker || qualityMode === MEDIA_QUALITY_ORIGINAL
              ? file
              : await prepareChatImageForUpload(file)
          if (signal?.aborted) return false
          const imageUrl = await uploadChatImage(
            remoteUserId,
            conversationId,
            prepared,
            { signal },
          )
          if (signal?.aborted) return false
          const row = await createImageMessage(conversationId, remoteUserId, {
            imageUrl,
            body,
            replyToId,
            statusMeta,
          })
          const message = mapMessage(row)
          cacheSentChatMedia(message, prepared)

          setConversations((previous) =>
            previous.map((conversation) => {
              if (conversation.id !== conversationId) return conversation
              if (
                conversation.messages.some(
                  (existingMessage) => existingMessage.id === message.id,
                )
              ) {
                return conversation
              }

              return {
                ...conversation,
                messages: [...conversation.messages, message],
              }
            }),
          )

          return true
        } catch (error) {
          if (isAbortError(error) || signal?.aborted) return false

          if (isNetworkError(error)) {
            queueImage()
            if (!silent) {
              showToast(
                `No se pudo enviar el ${noun}. Quedó pendiente y se reintentará.`,
              )
            }
            return true
          }

          if (!silent) {
            showToast(
              error?.message || `No se pudo enviar el ${noun}. Inténtalo de nuevo.`,
            )
          }
          return false
        }
      }

      let localFile = file
      if (!isSticker && qualityMode !== MEDIA_QUALITY_ORIGINAL) {
        localFile = await prepareChatImageForUpload(file).catch(() => file)
      }
      if (signal?.aborted) return false

      const message = {
        id: createId('msg'),
        senderId: currentUser.id,
        text: body,
        kind: 'image',
        attachmentUrl: URL.createObjectURL(localFile),
        statusMeta,
        replyToId,
        sentAt: new Date().toISOString(),
        status: 'sent',
      }

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, messages: [...conversation.messages, message] }
            : conversation,
        ),
      )

      return true
    },
    [currentUser.id, queuePendingAttachment, remoteUserId, showToast],
  )

  const sendStickerMessage = useCallback(
    async (
      conversationId,
      file,
      { replyToId = null, stickerId = '', label = 'Sticker' } = {},
    ) =>
      sendImageMessage(conversationId, file, {
        replyToId,
        stickerMeta: { id: stickerId, label },
      }),
    [sendImageMessage],
  )

  const sendVideoMessage = useCallback(
    async (
      conversationId,
      file,
      {
        replyToId = null,
        caption = '',
        silent = false,
        album = null,
        quality = MEDIA_QUALITY_OPTIMIZED,
        signal = null,
      } = {},
    ) => {
      if (!conversationId || !file) return false
      if (signal?.aborted) return false

      const qualityMode = normalizeMediaQuality(quality)
      const originalName = file.name || 'video.mp4'
      const originalMime = file.type || 'video/mp4'
      const captionText = String(caption ?? '').trim().slice(0, 1000)
      const body = captionText || 'Vídeo'
      const albumFields = albumStatusMeta(album)
      const statusMeta = {
        mediaType: 'video',
        fileName: originalName,
        mimeType: originalMime,
        ...(albumFields ?? {}),
      }

      if (remoteUserId) {
        const queueVideo = () => {
          queuePendingAttachment(conversationId, file, {
            kind: 'file',
            text: body,
            statusMeta,
            replyToId,
            mediaQuality: qualityMode,
          })
        }

        if (!isBrowserOnline()) {
          queueVideo()
          if (!silent) {
            showToast(
              'Sin conexión. El vídeo quedó pendiente y se enviará al reconectar.',
            )
          }
          return true
        }

        try {
          // «Calidad original» sube el Blob original directamente. «Optimizada»
          // recodifica solo si el vídeo es pesado y el dispositivo lo permite.
          const prepared =
            qualityMode === MEDIA_QUALITY_ORIGINAL
              ? file
              : await prepareChatVideoForUpload(file)
          if (signal?.aborted) return false
          const fileName = prepared.name || originalName
          const mimeType = prepared.type || originalMime
          const videoUrl = await uploadChatVideo(
            remoteUserId,
            conversationId,
            prepared,
            { signal },
          )
          if (signal?.aborted) return false
          const row = await createFileMessage(conversationId, remoteUserId, {
            attachmentUrl: videoUrl,
            body,
            fileName,
            mimeType,
            mediaType: 'video',
            replyToId,
            album,
          })
          const message = mapMessage(row)
          cacheSentChatMedia(message, prepared)

          setConversations((previous) =>
            previous.map((conversation) => {
              if (conversation.id !== conversationId) return conversation
              if (
                conversation.messages.some(
                  (existingMessage) => existingMessage.id === message.id,
                )
              ) {
                return conversation
              }

              return {
                ...conversation,
                messages: [...conversation.messages, message],
              }
            }),
          )

          return true
        } catch (error) {
          if (isAbortError(error) || signal?.aborted) return false

          if (isNetworkError(error)) {
            queueVideo()
            if (!silent) {
              showToast(
                'No se pudo enviar el vídeo. Quedó pendiente y se reintentará.',
              )
            }
            return true
          }

          if (!silent) {
            showToast(
              error?.message ||
                'No se pudo enviar el vídeo. Inténtalo de nuevo.',
            )
          }
          return false
        }
      }

      const localFile =
        qualityMode === MEDIA_QUALITY_ORIGINAL
          ? file
          : await prepareChatVideoForUpload(file).catch(() => file)
      if (signal?.aborted) return false
      const localStatusMeta = {
        ...statusMeta,
        fileName: localFile.name || statusMeta.fileName,
        mimeType: localFile.type || statusMeta.mimeType,
      }

      const message = {
        id: createId('msg'),
        senderId: currentUser.id,
        text: body,
        kind: 'file',
        attachmentUrl: URL.createObjectURL(localFile),
        statusMeta: localStatusMeta,
        replyToId,
        sentAt: new Date().toISOString(),
        status: 'sent',
      }

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, messages: [...conversation.messages, message] }
            : conversation,
        ),
      )

      return true
    },
    [currentUser.id, queuePendingAttachment, remoteUserId, showToast],
  )

  const sendFileMessage = useCallback(
    async (conversationId, file, { replyToId = null, caption = '' } = {}) => {
      if (!conversationId || !file) return false

      const fileName = String(file.name || 'archivo').trim() || 'archivo'
      const mimeType = file.type || 'application/octet-stream'
      const captionText = String(caption ?? '').trim().slice(0, 1000)
      const body = captionText || 'Archivo'
      const statusMeta = { mediaType: 'file', fileName, mimeType }

      if (remoteUserId) {
        const queueFile = () => {
          queuePendingAttachment(conversationId, file, {
            kind: 'file',
            text: body,
            statusMeta,
            replyToId,
          })
        }

        if (!isBrowserOnline()) {
          queueFile()
          showToast(
            'Sin conexión. El archivo quedó pendiente y se enviará al reconectar.',
          )
          return true
        }

        try {
          const fileUrl = await uploadChatFile(remoteUserId, conversationId, file)
          const row = await createFileMessage(conversationId, remoteUserId, {
            attachmentUrl: fileUrl,
            body,
            fileName,
            mimeType,
            mediaType: 'file',
            replyToId,
          })
          const message = mapMessage(row)
          cacheSentChatMedia(message, file)

          setConversations((previous) =>
            previous.map((conversation) => {
              if (conversation.id !== conversationId) return conversation
              if (
                conversation.messages.some(
                  (existingMessage) => existingMessage.id === message.id,
                )
              ) {
                return conversation
              }

              return {
                ...conversation,
                messages: [...conversation.messages, message],
              }
            }),
          )

          return true
        } catch (error) {
          if (isNetworkError(error)) {
            queueFile()
            showToast(
              'No se pudo enviar el archivo. Quedó pendiente y se reintentará.',
            )
            return true
          }

          showToast(
            error?.message ||
              'No se pudo enviar el archivo. Inténtalo de nuevo.',
          )
          return false
        }
      }

      const message = {
        id: createId('msg'),
        senderId: currentUser.id,
        text: body,
        kind: 'file',
        attachmentUrl: URL.createObjectURL(file),
        statusMeta,
        replyToId,
        sentAt: new Date().toISOString(),
        status: 'sent',
      }

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, messages: [...conversation.messages, message] }
            : conversation,
        ),
      )

      return true
    },
    [currentUser.id, queuePendingAttachment, remoteUserId, showToast],
  )

  const sendNudge = useCallback(
    async (conversationId) => {
      if (!conversationId) return false

      if (Date.now() - lastNudgeSentAtRef.current < 5000) {
        showToast('Espera unos segundos antes de enviar otro zumbido.')
        return false
      }

      if (remoteUserId) {
        if (!isBrowserOnline()) {
          showToast('Sin conexión. El zumbido se enviará cuando vuelvas a tener internet.')
          return false
        }

        try {
          const row = await sendNudgeMessage(conversationId, remoteUserId)
          lastNudgeSentAtRef.current = Date.now()
          const message = mapMessage(row)

          setConversations((previous) =>
            previous.map((conversation) => {
              if (conversation.id !== conversationId) return conversation
              if (
                conversation.messages.some(
                  (existingMessage) => existingMessage.id === message.id,
                )
              ) {
                return conversation
              }

              return {
                ...conversation,
                messages: [...conversation.messages, message],
              }
            }),
          )

          showToast('Zumbido enviado.')
          return true
        } catch (error) {
          showToast(error?.message || 'No se pudo enviar el zumbido.')
          return false
        }
      }

      const message = {
        id: createId('msg'),
        senderId: currentUser.id,
        text: 'Zumbido',
        kind: 'nudge',
        sentAt: new Date().toISOString(),
        status: 'sent',
      }

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, messages: [...conversation.messages, message] }
            : conversation,
        ),
      )
      lastNudgeSentAtRef.current = Date.now()
      showToast('Zumbido enviado.')
      return true
    },
    [currentUser.id, remoteUserId, showToast],
  )

  /**
   * Envía un zumbido a la persona autora de un estado. Si aún no existe una
   * conversación con ella, se crea el chat directo en el momento.
   */
  const sendNudgeToStore = useCallback(
    async (storeOrId) => {
      const storeId =
        typeof storeOrId === 'string' ? storeOrId : storeOrId?.id ?? null
      if (!storeId) {
        showToast('Este estado no tiene un chat disponible.')
        return false
      }

      if (storeId === (remoteUserId ?? currentUser.id)) {
        showToast('No puedes enviarte un zumbido a ti mismo.')
        return false
      }

      let conversationId =
        conversationsRef.current.find((item) => item.storeId === storeId)?.id ??
        null

      if (!conversationId) {
        if (remoteUserId) {
          if (!isBrowserOnline()) {
            showToast(
              'Sin conexión. El zumbido se enviará cuando vuelvas a tener internet.',
            )
            return false
          }

          try {
            conversationId = await startDirectConversation(storeId)
          } catch (error) {
            showToast(conversationErrorMessage(error))
            return false
          }
        } else {
          conversationId = createId('conv')
        }

        const conversation = {
          id: conversationId,
          storeId,
          ...(remoteUserId ? { createdBy: remoteUserId } : {}),
          messages: [],
        }

        setConversations((previous) =>
          previous.some((item) => item.id === conversation.id)
            ? previous
            : [conversation, ...previous],
        )
      }

      return sendNudge(conversationId)
    },
    [currentUser.id, remoteUserId, sendNudge, showToast],
  )

  /**
   * Guarda, cambia o quita la reacción de la cuenta actual a un mensaje.
   * Repetir el mismo emoji quita la reacción.
   */
  const reactToMessage = useCallback(
    async (conversationId, messageId, emoji) => {
      if (!conversationId || !messageId || !emoji) return { ok: false }

      const conversation = conversationsRef.current.find(
        (item) => item.id === conversationId,
      )
      const message = conversation?.messages.find(
        (item) => item.id === messageId,
      )

      if (!message) {
        return { ok: false, message: 'El mensaje ya no está disponible.' }
      }

      if (message.pending || message.failed) {
        showToast('Espera a que el mensaje se envíe antes de reaccionar.')
        return { ok: false }
      }

      const current = Array.isArray(message.reactions) ? message.reactions : []
      const mine = current.find((reaction) => reaction.userId === currentUser.id)
      const removing = mine?.emoji === emoji
      const nextReactions = removing
        ? current.filter((reaction) => reaction.userId !== currentUser.id)
        : [
            ...current.filter((reaction) => reaction.userId !== currentUser.id),
            { userId: currentUser.id, emoji },
          ]

      const applyLocal = (reactions) => {
        setConversations((previous) =>
          previous.map((item) =>
            item.id === conversationId
              ? {
                  ...item,
                  messages: item.messages.map((existingMessage) =>
                    existingMessage.id === messageId
                      ? { ...existingMessage, reactions }
                      : existingMessage,
                  ),
                }
              : item,
          ),
        )
      }

      if (remoteUserId) {
        if (!isBrowserOnline()) {
          showToast('Sin conexión. No puedes reaccionar hasta reconectar.')
          return { ok: false }
        }

        applyLocal(nextReactions)

        try {
          await saveMessageReaction(messageId, remoteUserId, removing ? null : emoji)
        } catch (error) {
          applyLocal(current)
          showToast(error?.message || 'No se pudo guardar la reacción.')
          return { ok: false }
        }
      } else {
        applyLocal(nextReactions)
      }

      return { ok: true, emoji, active: !removing, removed: removing }
    },
    [currentUser.id, remoteUserId, showToast],
  )

  /**
   * Reenvía un mensaje a otra persona de Fiun. Si todavía no existe la
   * conversación directa, se crea antes de copiar el mensaje.
   */
  const forwardMessage = useCallback(
    async (storeId, message) => {
      if (!storeId || !message) return false

      if (message.kind === 'nudge') {
        showToast('Los zumbidos no se pueden reenviar.')
        return false
      }

      if (blockedUserIdsRef.current.has(storeId)) {
        showToast('No puedes reenviar mensajes a un contacto bloqueado.')
        return false
      }

      const targetStore = stores.find((store) => store.id === storeId)
      const targetName = targetStore?.name?.trim() || 'tu contacto'
      const body =
        String(message.text ?? '').trim() || messagePreview(message)
      const forwardQuote = sanitizeForwardQuote(message.forwardQuote)

      if (remoteUserId) {
        if (!isBrowserOnline()) {
          showToast(
            'Sin conexión. Podrás reenviar el mensaje cuando vuelvas a tener internet.',
          )
          return false
        }

        try {
          let conversation = conversationsRef.current.find(
            (item) => item.storeId === storeId,
          )

          if (!conversation) {
            const conversationId = await startDirectConversation(storeId)
            conversation =
              conversationsRef.current.find(
                (item) => item.id === conversationId,
              ) ?? {
                id: conversationId,
                storeId,
                createdBy: remoteUserId,
                messages: [],
              }

            setConversations((previous) =>
              previous.some((item) => item.id === conversation.id)
                ? previous
                : [conversation, ...previous],
            )
          }

          let row

          if (message.kind === 'image' && message.attachmentUrl) {
            const isSticker = message.statusMeta?.mediaType === 'sticker'
            row = await createImageMessage(conversation.id, remoteUserId, {
              imageUrl: message.attachmentUrl,
              body: isSticker ? 'Sticker' : body,
              statusMeta: isSticker ? message.statusMeta : null,
              forwarded: true,
              forwardQuote,
            })
          } else if (isVideoMessage(message)) {
            row = await createFileMessage(conversation.id, remoteUserId, {
              attachmentUrl: message.attachmentUrl,
              body: body || 'Vídeo',
              fileName: message.statusMeta?.fileName || 'video.mp4',
              mimeType: message.statusMeta?.mimeType || 'video/mp4',
              mediaType: 'video',
              forwarded: true,
              forwardQuote,
            })
          } else if (message.kind === 'audio' && message.attachmentUrl) {
            row = await createAudioMessage(conversation.id, remoteUserId, {
              audioUrl: message.attachmentUrl,
              durationMs: message.audioDurationMs,
              mimeType: message.statusMeta?.mimeType || '',
              forwarded: true,
              forwardQuote,
            })
          } else {
            row = await sendTextMessage(conversation.id, remoteUserId, body, {
              forwarded: true,
              forwardQuote,
            })
          }

          const forwardedMessage = mapMessage(row)

          setConversations((previous) =>
            previous.map((item) => {
              if (item.id !== conversation.id) return item
              if (
                item.messages.some(
                  (existingMessage) =>
                    existingMessage.id === forwardedMessage.id,
                )
              ) {
                return item
              }

              return {
                ...item,
                messages: [...item.messages, forwardedMessage],
              }
            }),
          )

          showToast(`Mensaje reenviado a ${targetName}.`)
          return true
        } catch (error) {
          showToast(
            error?.message || 'No se pudo reenviar el mensaje. Inténtalo de nuevo.',
          )
          return false
        }
      }

      let conversationId = conversationsRef.current.find(
        (item) => item.storeId === storeId,
      )?.id

      if (!conversationId) {
        const newConversation = {
          id: createId('conv'),
          storeId,
          messages: [],
        }

        setConversations((previous) => [newConversation, ...previous])
        conversationId = newConversation.id
      }

      const forwardedMessage = {
        id: createId('msg'),
        senderId: currentUser.id,
        text: body,
        kind: message.kind ?? 'text',
        attachmentUrl: message.attachmentUrl ?? '',
        audioDurationMs: message.audioDurationMs ?? 0,
        statusMeta: message.statusMeta ?? null,
        forwarded: true,
        forwardQuote,
        sentAt: new Date().toISOString(),
        status: 'sent',
      }

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? {
                ...conversation,
                messages: [...conversation.messages, forwardedMessage],
              }
            : conversation,
        ),
      )

      showToast(`Mensaje reenviado a ${targetName}.`)
      return true
    },
    [currentUser.id, remoteUserId, showToast, stores],
  )

  /**
   * Envía el contenido recibido desde el menú "Compartir" de Android o desde
   * el Share Target de la PWA a uno o varios contactos. Si no existe el chat
   * directo, lo crea antes de enviar; los enlaces van como texto y las fotos o
   * vídeos como adjuntos.
   */
  const shareWithContacts = useCallback(
    async (storeIds, share) => {
      const targets = [...new Set(Array.isArray(storeIds) ? storeIds : [])]
        .map((storeId) =>
          storesRef.current.find((store) => store.id === storeId),
        )
        .filter(Boolean)
        .filter((store) => !blockedUserIdsRef.current.has(store.id))

      if (targets.length === 0) {
        return { ok: false, sentCount: 0, failedCount: 0 }
      }

      const body = composeShareBody(share).trim()
      const conversionCard = isCurrencyConversionShare(share)
      const files = Array.isArray(share?.files) ? share.files : []
      const imageFiles = files.filter((file) =>
        String(file.type ?? '').toLowerCase().startsWith('image/'),
      )
      const videoFiles = files.filter((file) =>
        String(file.type ?? '').toLowerCase().startsWith('video/'),
      )
      const captionOnImage = conversionCard && imageFiles.length > 0

      if (!body && imageFiles.length === 0 && videoFiles.length === 0) {
        return { ok: false, sentCount: 0, failedCount: 0 }
      }

      if (remoteUserId && !isBrowserOnline()) {
        showToast('Sin conexión. Conéctate para compartir contenido.')
        return { ok: false, sentCount: 0, failedCount: targets.length }
      }

      async function ensureConversation(storeId) {
        let conversation = conversationsRef.current.find(
          (item) => item.storeId === storeId,
        )

        if (!conversation) {
          const conversationId = remoteUserId
            ? await startDirectConversation(storeId)
            : createId('conv')
          const existing = conversationsRef.current.find(
            (item) => item.id === conversationId,
          )

          conversation = existing ?? {
            id: conversationId,
            storeId,
            ...(remoteUserId ? { createdBy: remoteUserId } : {}),
            messages: [],
          }

          if (!existing) {
            conversationsRef.current = [conversation, ...conversationsRef.current]
            setConversations((previous) =>
              previous.some((item) => item.id === conversation.id)
                ? previous
                : [conversation, ...previous],
            )
          }
        }

        return conversation
      }

      let sentCount = 0
      let failedCount = 0
      let firstSentTarget = null

      for (const store of targets) {
        let targetOk = true
        let targetConversationId = null

        try {
          const conversation = await ensureConversation(store.id)
          targetConversationId = conversation.id

          if (body && !captionOnImage) {
            const sent = await sendMessage(conversation.id, body)
            if (!sent) targetOk = false
          }

          let pendingCaption = captionOnImage ? body : ''

          for (const file of imageFiles) {
            let sent
            if (conversionCard) {
              // La tarjeta del conversor se envía siempre como foto y la
              // leyenda queda pegada como pie de foto debajo de la imagen.
              const caption = pendingCaption
              pendingCaption = ''
              sent = await sendImageMessage(
                conversation.id,
                file,
                caption ? { caption } : undefined,
              )
            } else if (isStickerFile(file)) {
              const label = cleanStickerLabel(file.name, 'Sticker')
              let stickerFile = file
              try {
                stickerFile = await prepareStickerFile(file, { label })
              } catch {
                // Si no se puede optimizar, se envía el archivo original.
              }
              sent = await sendStickerMessage(conversation.id, stickerFile, {
                stickerId: '',
                label,
              })
            } else {
              sent = await sendImageMessage(conversation.id, file)
            }
            if (!sent) targetOk = false
          }

          for (const file of videoFiles) {
            const sent = await sendVideoMessage(conversation.id, file)
            if (!sent) targetOk = false
          }
        } catch (error) {
          targetOk = false
          if (error?.message) showToast(error.message)
        }

        if (targetOk) {
          sentCount += 1
          if (!firstSentTarget && targetConversationId) {
            firstSentTarget = {
              storeId: store.id,
              conversationId: targetConversationId,
            }
          }
        } else {
          failedCount += 1
        }
      }

      if (sentCount > 0) {
        // Guarda la caché local de inmediato y confirma los mensajes nuevos
        // contra Supabase sin bloquear la apertura del chat destinatario.
        flushCacheNowRef.current = true
        refreshRemoteChats({ silent: true })

        if (targets.length === 1 && sentCount === 1) {
          const name = targets[0].name?.trim() || 'tu contacto'
          showToast(`Compartido con ${name}.`)
        } else {
          showToast(
            `Compartido con ${sentCount} ${
              sentCount === 1 ? 'contacto' : 'contactos'
            }.`,
          )
        }
      } else if (failedCount > 0) {
        showToast('No se pudo compartir el contenido. Inténtalo de nuevo.')
      }

      return {
        ok: sentCount > 0,
        sentCount,
        failedCount,
        storeId: firstSentTarget?.storeId ?? null,
        conversationId: firstSentTarget?.conversationId ?? null,
      }
    },
    [
      refreshRemoteChats,
      remoteUserId,
      sendImageMessage,
      sendMessage,
      sendStickerMessage,
      sendVideoMessage,
      showToast,
    ],
  )

  const markChatRead = useCallback(
    (conversationId) => {
      if (!conversationId) return

      if (isNativeApp) {
        const conversation = conversationsRef.current.find(
          (item) => item.id === conversationId,
        )
        clearNativeChatNotifications(
          conversationId,
          conversation?.storeId ?? '',
        )
      }

      setConversations((previous) => {
        let anyChanged = false
        const next = previous.map((conversation) => {
          if (conversation.id !== conversationId) return conversation

          let changed = false
          const messages = conversation.messages.map((message) => {
            if (
              message.senderId === currentUser.id ||
              message.status === 'read'
            ) {
              return message
            }

            changed = true
            return { ...message, status: 'read' }
          })

          if (!changed) return conversation

          anyChanged = true
          return { ...conversation, messages }
        })

        return anyChanged ? next : previous
      })

      if (!remoteUserId) return
      markConversationRead(conversationId).catch(() => {})
    },
    [currentUser.id, remoteUserId],
  )

  /** Marca como leídos todos los mensajes de chat pendientes. */
  const markAllChatsRead = useCallback(() => {
    const pendingConversationIds = []

    for (const conversation of conversationsRef.current) {
      const hasUnread = conversation.messages.some(
        (message) =>
          message.senderId !== currentUser.id && message.status !== 'read',
      )
      if (hasUnread) pendingConversationIds.push(conversation.id)
    }

    if (pendingConversationIds.length === 0) {
      showToast('No tienes mensajes pendientes por leer.')
      return
    }

    setConversations((previous) => {
      let anyChanged = false
      const next = previous.map((conversation) => {
        let changed = false
        const messages = conversation.messages.map((message) => {
          if (
            message.senderId === currentUser.id ||
            message.status === 'read'
          ) {
            return message
          }

          changed = true
          return { ...message, status: 'read' }
        })

        if (!changed) return conversation

        anyChanged = true
        return { ...conversation, messages }
      })

      return anyChanged ? next : previous
    })

    if (isNativeApp) {
      for (const conversationId of pendingConversationIds) {
        const conversation = conversationsRef.current.find(
          (item) => item.id === conversationId,
        )
        clearNativeChatNotifications(
          conversationId,
          conversation?.storeId ?? '',
        )
      }
    }

    if (remoteUserId) {
      for (const conversationId of pendingConversationIds) {
        markConversationRead(conversationId).catch(() => {})
      }
    }

    showToast('Todo marcado como leído')
  }, [currentUser.id, remoteUserId, showToast])

  /**
   * Oculta mensajes concretos de un chat en este dispositivo. El historial del
   * servidor no se modifica y los mensajes nuevos siguen apareciendo.
   */
  const deleteMessages = useCallback(
    (conversationId, messageIds) => {
      const ids = [...new Set(messageIds ?? [])].filter(Boolean)
      if (!conversationId || ids.length === 0) return false

      const conversation = conversationsRef.current.find(
        (item) => item.id === conversationId,
      )

      if (!conversation) return false

      const existingIds = new Set(
        conversation.messages.map((message) => message.id),
      )
      const removable = ids.filter((id) => existingIds.has(id))
      if (removable.length === 0) return false

      setHiddenMessageIds((previous) => {
        const next = new Set(previous)
        removable.forEach((id) => next.add(id))
        writeHiddenMessageIds(currentUser.id, next)
        return next
      })

      showToast(
        removable.length === 1
          ? 'Mensaje eliminado'
          : `${removable.length} mensajes eliminados`,
      )
      return true
    },
    [currentUser.id, showToast],
  )

  /**
   * Elimina mensajes propios para todos los participantes del chat. Solo está
   * disponible con sesión real y para mensajes ya sincronizados del usuario.
   */
  const deleteMessagesForEveryoneAction = useCallback(
    async (conversationId, messageIds) => {
      const ids = [...new Set(messageIds ?? [])].filter(Boolean)
      if (!conversationId || ids.length === 0) return false

      if (!remoteUserId) {
        showToast(
          'Eliminar para todos solo está disponible en chats sincronizados.',
        )
        return false
      }

      const conversation = conversationsRef.current.find(
        (item) => item.id === conversationId,
      )
      if (!conversation) return false

      const selected = conversation.messages.filter((message) =>
        ids.includes(message.id),
      )
      const eligible = selected.filter(
        (message) =>
          message.senderId === remoteUserId &&
          !message.pending &&
          !message.failed,
      )

      if (eligible.length === 0 || eligible.length !== selected.length) {
        showToast(
          'Solo puedes eliminar para todos tus propios mensajes ya enviados.',
        )
        return false
      }

      try {
        const deletedIds = await deleteMessagesForEveryone(
          remoteUserId,
          eligible.map((message) => message.id),
        )

        if (deletedIds.length === 0) {
          showToast('No se pudieron eliminar los mensajes seleccionados.')
          return false
        }

        const deletedSet = new Set(deletedIds)
        setHiddenMessageIds((previous) => {
          const next = new Set(previous)
          deletedIds.forEach((id) => next.add(id))
          writeHiddenMessageIds(currentUser.id, next)
          return next
        })
        setConversations((previous) =>
          previous.map((item) =>
            item.id === conversationId
              ? {
                  ...item,
                  messages: item.messages.filter(
                    (message) => !deletedSet.has(message.id),
                  ),
                }
              : item,
          ),
        )

        showToast(
          deletedIds.length === 1
            ? 'Mensaje eliminado para todos'
            : `${deletedIds.length} mensajes eliminados para todos`,
        )
        return true
      } catch (error) {
        showToast(
          error?.message || 'No se pudieron eliminar los mensajes para todos.',
        )
        return false
      }
    },
    [currentUser.id, remoteUserId, showToast],
  )

  const deleteConversation = useCallback(
    async (conversationId) => {
      const conversation = conversations.find(
        (item) => item.id === conversationId,
      )

      if (!conversation) return

      if (remoteUserId) {
        if (
          conversation.createdBy &&
          conversation.createdBy !== remoteUserId
        ) {
          showToast('Solo quien inició el chat puede eliminar la conversación.')
          return
        }

        try {
          await deleteConversationRow(conversationId)
        } catch (error) {
          showToast(
            error?.message || 'No se pudo eliminar la conversación.',
          )
          return
        }
      }

      const store = stores.find((item) => item.id === conversation.storeId)

      setConversations((previous) =>
        previous.filter((item) => item.id !== conversationId),
      )

      if (
        currentNavigationRef.current.activeConversationId === conversationId
      ) {
        goBack()
      }

      showToast(
        store
          ? `Conversación con ${store.name} eliminada`
          : 'Conversación eliminada',
      )
    },
    [conversations, goBack, remoteUserId, showToast, stores],
  )

  const followUser = useCallback(
    async (targetId) => {
      if (!targetId) return null

      const store = storesRef.current.find((item) => item.id === targetId)
      const name = store?.name ?? 'ese usuario'

      if (!remoteUserId) {
        showToast('En modo de prueba las solicitudes no se envían.')
        return CONNECTION.accepted
      }

      try {
        const state = await requestFollow(targetId)

        setStores((previous) =>
          previous.map((item) =>
            item.id === targetId ? { ...item, connection: state } : item,
          ),
        )

        await refreshFollows()
        reloadRemoteChats()

        if (state === CONNECTION.accepted) {
          refreshStatuses()
          showToast(`Ahora sigues a ${name}.`)
        } else {
          showToast(`Solicitud enviada a ${name}. Esperando que acepte.`)
        }

        return state
      } catch (error) {
        showToast(error?.message || 'No se pudo enviar la solicitud.')
        return null
      }
    },
    [
      refreshFollows,
      refreshStatuses,
      reloadRemoteChats,
      remoteUserId,
      showToast,
    ],
  )

  const acceptFollowRequest = useCallback(
    async (requestId) => {
      const request = followRequests.find((item) => item.id === requestId)
      const profile = request?.profile
      const name =
        profile?.full_name?.trim() ||
        (profile?.username ? `@${profile.username}` : 'Esa persona')

      if (!remoteUserId) {
        const stateEntry = [...followStates.entries()].find(
          ([, value]) => value?.requestId === requestId,
        )
        const profileId = request?.profile?.id ?? stateEntry?.[0]
        if (!profileId) return

        const store = stores.find((item) => item.id === profileId)
        const resolvedName =
          name === 'Esa persona' && store?.name ? store.name : name

        setFollowNotice(null)
        setFollowRequests((previous) =>
          previous.filter((item) => item.id !== requestId),
        )
        setFollowStates((previous) => {
          const next = new Map(previous)
          const current = next.get(profileId)

          next.set(profileId, {
            ...(current ?? {}),
            state: CONNECTION.accepted,
            requestId: null,
            direction: 'in',
          })
          return next
        })
        setStores((previous) =>
          previous.map((item) =>
            item.id === profileId
              ? { ...item, connection: CONNECTION.accepted }
              : item,
          ),
        )
        showToast(
          `Ahora ${resolvedName} y tú pueden chatear, enviarse zumbidos y ver sus estados.`,
        )
        return
      }

      try {
        await respondFollowRequest(requestId, true)
        setFollowNotice(null)
        setFollowRequests((previous) =>
          previous.filter((item) => item.id !== requestId),
        )
        await refreshFollows()
        reloadRemoteChats()
        refreshStatuses()
        showToast(
          `Ahora ${name} y tú pueden chatear, enviarse zumbidos y ver sus estados.`,
        )
      } catch (error) {
        showToast(error?.message || 'No se pudo aceptar la solicitud.')
      }
    },
    [
      followRequests,
      followStates,
      refreshFollows,
      refreshStatuses,
      reloadRemoteChats,
      remoteUserId,
      showToast,
      stores,
    ],
  )

  /**
   * Acepta una relación vetada desde su ficha, incluso si antes se rechazó.
   * Se usa en «Vetados» y en el hilo para poder arrepentirse.
   */
  const acceptFollowFromStore = useCallback(
    async (storeId) => {
      if (!storeId || storeId === currentUser.id) return false

      const store = storesRef.current.find((item) => item.id === storeId)
      const profile = followStates.get(storeId)?.profile ?? null
      const name =
        store?.name ||
        profile?.full_name?.trim() ||
        (profile?.username ? `@${profile.username}` : 'Esa persona')

      if (!remoteUserId) {
        setFollowNotice(null)
        setFollowRequests((previous) =>
          previous.filter((item) => item.profile?.id !== storeId),
        )
        setFollowStates((previous) => {
          const next = new Map(previous)
          const current = next.get(storeId)

          next.set(storeId, {
            ...(current ?? {}),
            state: CONNECTION.accepted,
            requestId: null,
            direction: 'in',
          })
          return next
        })
        setStores((previous) =>
          previous.map((item) =>
            item.id === storeId
              ? { ...item, connection: CONNECTION.accepted }
              : item,
          ),
        )
        showToast(
          `Ahora ${name} y tú pueden chatear, enviarse zumbidos y ver sus estados.`,
        )
        return true
      }

      try {
        await acceptFollowAgain(storeId)
        setFollowNotice(null)
        await refreshFollows()
        reloadRemoteChats()
        refreshStatuses()
        showToast(
          `Ahora ${name} y tú pueden chatear, enviarse zumbidos y ver sus estados.`,
        )
        return true
      } catch (error) {
        showToast(error?.message || 'No se pudo aceptar la solicitud.')
        return false
      }
    },
    [
      currentUser.id,
      followStates,
      refreshFollows,
      refreshStatuses,
      reloadRemoteChats,
      remoteUserId,
      showToast,
    ],
  )

  const rejectFollowRequest = useCallback(
    async (requestId) => {
      const request = followRequests.find((item) => item.id === requestId)
      const profile = request?.profile
      const name =
        profile?.full_name?.trim() ||
        (profile?.username ? `@${profile.username}` : 'Esa persona')

      if (!remoteUserId) {
        if (!request) return

        setFollowNotice(null)
        setFollowRequests((previous) =>
          previous.filter((item) => item.id !== requestId),
        )
        setFollowStates((previous) => {
          const next = new Map(previous)
          const current = next.get(profile.id)

          next.set(profile.id, {
            ...(current ?? {}),
            state: CONNECTION.rejected,
            requestId: current?.requestId ?? requestId,
            direction: 'in',
          })
          return next
        })
        setStores((previous) =>
          previous.map((item) =>
            item.id === profile.id
              ? { ...item, connection: CONNECTION.rejected }
              : item,
          ),
        )
        showToast(`Solicitud de ${name} eliminada.`)
        return
      }

      try {
        await respondFollowRequest(requestId, false)
        setFollowNotice(null)
        setFollowRequests((previous) =>
          previous.filter((item) => item.id !== requestId),
        )
        await refreshFollows()
        reloadRemoteChats()
        showToast(`Rechazaste la solicitud de ${name}.`)
      } catch (error) {
        showToast(error?.message || 'No se pudo rechazar la solicitud.')
      }
    },
    [followRequests, refreshFollows, reloadRemoteChats, remoteUserId, showToast],
  )

  /**
   * Elimina una relación vetada para siempre. Se usa en «Vetados» cuando ya no
   * se quiere recuperar una solicitud rechazada.
   */
  const deleteFollowPermanently = useCallback(
    async (storeId) => {
      if (!storeId || storeId === currentUser.id) return false

      const store = storesRef.current.find((item) => item.id === storeId)
      const profile = followStates.get(storeId)?.profile ?? null
      const name =
        store?.name ||
        profile?.full_name?.trim() ||
        (profile?.username ? `@${profile.username}` : 'Esa persona')

      if (!remoteUserId) {
        setFollowNotice(null)
        setFollowRequests((previous) =>
          previous.filter((item) => item.profile?.id !== storeId),
        )
        setFollowStates((previous) => {
          const next = new Map(previous)
          next.delete(storeId)
          return next
        })
        setStores((previous) =>
          previous.map((item) =>
            item.id === storeId
              ? { ...item, connection: CONNECTION.none }
              : item,
          ),
        )
        showToast(`Solicitud de ${name} eliminada definitivamente.`)
        return true
      }

      try {
        await deleteFollowForever(storeId)
        setFollowNotice(null)
        await refreshFollows()
        reloadRemoteChats()
        showToast(`Solicitud de ${name} eliminada definitivamente.`)
        return true
      } catch (error) {
        showToast(
          error?.message || 'No se pudo eliminar la solicitud definitivamente.',
        )
        return false
      }
    },
    [
      currentUser.id,
      followStates,
      refreshFollows,
      reloadRemoteChats,
      remoteUserId,
      showToast,
    ],
  )

  const unfollowConnection = useCallback(
    async (targetId) => {
      if (!targetId) return

      const store = storesRef.current.find((item) => item.id === targetId)
      const name = store?.name ?? 'esa persona'

      if (!remoteUserId) {
        showToast('En modo de prueba no se cambian los seguimientos.')
        return
      }

      try {
        await unfollowUser(targetId)
        await refreshFollows()
        reloadRemoteChats()
        refreshStatuses()
        showToast(`Dejaste de seguir a ${name}.`)
      } catch (error) {
        showToast(error?.message || 'No se pudo dejar de seguir.')
      }
    },
    [
      refreshFollows,
      refreshStatuses,
      reloadRemoteChats,
      remoteUserId,
      showToast,
    ],
  )

  const connectionFor = useCallback(
    (userId) => {
      if (!userId) return CONNECTION.none
      if (!remoteUserId) return CONNECTION.accepted

      return followStates.get(userId)?.state ?? CONNECTION.none
    },
    [followStates, remoteUserId],
  )

  const isBlocked = useCallback(
    (userId) => Boolean(userId) && blockedUserIds.has(userId),
    [blockedUserIds],
  )

  /** Bloquea a un contacto: corta la conexión y le impide volver a solicitar. */
  const blockContact = useCallback(
    async (contactOrId) => {
      const storeId =
        typeof contactOrId === 'string' ? contactOrId : contactOrId?.id
      if (!storeId || storeId === currentUser.id) return false

      const known = storesRef.current.find((item) => item.id === storeId)
      const source =
        known ?? (typeof contactOrId === 'object' ? contactOrId : null)
      const contact = normalizeBlockedContact(source ?? { id: storeId }, {
        confirmed: true,
      })
      const name = contact?.name ?? 'Este contacto'

      if (blockedUserIdsRef.current.has(storeId)) {
        showToast(`${name} ya está bloqueado.`)
        return true
      }

      if (remoteUserId) {
        try {
          await blockUser(storeId)
        } catch (error) {
          showToast(
            error?.message || 'No se pudo bloquear a este contacto.',
          )
          return false
        }
      }

      setBlockedUsers((previous) => {
        const next = previous.some((item) => item.id === storeId)
          ? previous
          : [...previous, contact]
        blockedUserIdsRef.current = new Set(next.map((item) => item.id))
        saveBlockedUsers(currentUser.id, next)
        return next
      })
      setFollowRequests((previous) =>
        previous.filter((request) => request.profile?.id !== storeId),
      )
      setFollowStates((previous) => {
        if (!previous.has(storeId)) return previous
        const next = new Map(previous)
        next.delete(storeId)
        return next
      })

      if (remoteUserId) {
        await refreshFollows()
        reloadRemoteChats()
        refreshStatuses()
      }

      showToast(
        `${name} fue bloqueado. Ya no podrá enviarte solicitudes de seguimiento.`,
      )
      return true
    },
    [
      currentUser.id,
      refreshFollows,
      refreshStatuses,
      reloadRemoteChats,
      remoteUserId,
      showToast,
    ],
  )

  const unblockContact = useCallback(
    async (contactOrId) => {
      const storeId =
        typeof contactOrId === 'string' ? contactOrId : contactOrId?.id
      if (!storeId) return false

      const known = blockedUsers.find((item) => item.id === storeId)
      const name = known?.name ?? 'Este contacto'
      let restored = false

      if (remoteUserId) {
        try {
          restored = await unblockUser(storeId)
        } catch (error) {
          showToast(
            error?.message || 'No se pudo desbloquear a este contacto.',
          )
          return false
        }
      }

      setBlockedUsers((previous) => {
        const next = previous.filter((item) => item.id !== storeId)
        blockedUserIdsRef.current = new Set(next.map((item) => item.id))
        saveBlockedUsers(currentUser.id, next)
        return next
      })

      if (remoteUserId) {
        await refreshFollows()
        reloadRemoteChats()
        refreshStatuses()
      }

      showToast(
        restored
          ? `${name} fue desbloqueado. Sigue siendo tu contacto.`
          : `${name} fue desbloqueado. Ya puede volver a enviarte una solicitud.`,
      )
      return true
    },
    [
      blockedUsers,
      currentUser.id,
      refreshFollows,
      refreshStatuses,
      reloadRemoteChats,
      remoteUserId,
      showToast,
    ],
  )

  /** Color o cinta de un chat concreto, guardado en este dispositivo. */
  const decorateChat = useCallback(
    (storeId, patch) => {
      if (!storeId) return

      setChatDecorations((previous) => {
        const current = previous[storeId] ?? {
          colorId: 'original',
          stickerId: null,
        }
        const decoration = normalizeChatDecoration({ ...current, ...patch })
        const next = { ...previous }

        if (decoration) next[storeId] = decoration
        else delete next[storeId]

        writeChatDecorations(currentUser.id, next)
        return next
      })
    },
    [currentUser.id],
  )

  const clearChatDecoration = useCallback(
    (storeId) => {
      if (!storeId) return

      setChatDecorations((previous) => {
        if (!previous[storeId]) return previous

        const next = { ...previous }
        delete next[storeId]
        writeChatDecorations(currentUser.id, next)
        return next
      })
    },
    [currentUser.id],
  )

  /** Silencia o reactiva los avisos de una conversación concreta. */
  const toggleConversationMute = useCallback(
    (conversationId) => {
      if (!conversationId) return false

      const conversation = conversationsRef.current.find(
        (item) => item.id === conversationId,
      )
      const contact = storesRef.current.find(
        (item) => item.id === conversation?.storeId,
      )
      const name = contact?.name ?? 'este chat'
      const willMute = !mutedConversationIds.has(conversationId)

      setMutedConversationIds((previous) => {
        const next = new Set(previous)
        if (willMute) next.add(conversationId)
        else next.delete(conversationId)

        mutedConversationIdsRef.current = next
        writeMutedConversationIds(currentUser.id, next)
        return next
      })

      showToast(
        willMute
          ? `Notificaciones de ${name} silenciadas`
          : `Notificaciones de ${name} activadas`,
      )
      return willMute
    },
    [currentUser.id, mutedConversationIds, showToast],
  )

  /**
   * Vacía el historial visible de un chat sin eliminarlo. Los mensajes
   * anteriores quedan ocultos en este dispositivo; los nuevos se muestran.
   */
  const clearConversationMessages = useCallback(
    (conversationId) => {
      if (!conversationId) return false

      const conversation = conversationsRef.current.find(
        (item) => item.id === conversationId,
      )

      if (!conversation?.messages?.length) {
        showToast('Esta conversación ya está vacía.')
        return false
      }

      const clearedAt = new Date().toISOString()
      setClearedChats((previous) => {
        const next = { ...previous, [conversationId]: clearedAt }
        writeClearedChats(currentUser.id, next)
        return next
      })

      showToast('Conversación vaciada')
      return true
    },
    [currentUser.id, showToast],
  )

  const toggleFollow = useCallback(
    (storeId) => {
      const wasFollowing = followedStoreIds.has(storeId)
      const store = stores.find((item) => item.id === storeId)

      setFollowedStoreIds((previous) => {
        const next = new Set(previous)

        if (wasFollowing) next.delete(storeId)
        else next.add(storeId)

        return next
      })

      showToast(
        wasFollowing
          ? `Dejaste de seguir a ${store?.name ?? 'la tienda'}`
          : `Ahora sigues a ${store?.name ?? 'la tienda'}`,
      )
    },
    [followedStoreIds, showToast, stores],
  )

  const hasChattedWithStore = useCallback(
    (storeId) =>
      conversations.some(
        (conversation) =>
          conversation.storeId === storeId &&
          conversation.messages.some(
            (message) => message.senderId === currentUser.id,
          ),
      ),
    [conversations, currentUser.id],
  )

  const hasReviewedStore = useCallback(
    (storeId) =>
      (reviewsByStore[storeId] ?? []).some(
        (review) => review.userId === currentUser.id,
      ),
    [reviewsByStore, currentUser.id],
  )

  const addReview = useCallback(
    (storeId, rating, rawComment) => {
      if (!hasChattedWithStore(storeId)) {
        showToast('Envía al menos un mensaje a la tienda para poder reseñar.')
        return false
      }

      const comment = rawComment.trim()
      if (!comment) {
        showToast('Escribe un comentario antes de publicar.')
        return false
      }

      const review = {
        id: createId('rev'),
        userId: currentUser.id,
        author: currentUser.nombre,
        rating: Number(rating),
        comment,
        createdAt: new Date().toISOString(),
      }

      setReviewsByStore((previous) => ({
        ...previous,
        [storeId]: [review, ...(previous[storeId] ?? [])],
      }))
      showToast('Tu reseña se publicó correctamente.')
      return true
    },
    [currentUser, hasChattedWithStore, showToast],
  )

  const addStatus = useCallback(
    async (payload) => {
      const draft =
        typeof payload === 'string' ? { text: payload } : payload ?? {}
      const text = String(draft.text ?? '').trim()
      const mediaFile = draft.mediaFile ?? null
      const mediaType =
        draft.mediaType === 'video'
          ? 'video'
          : draft.mediaType === 'image'
            ? 'image'
            : mediaFile
              ? String(mediaFile.type).startsWith('video/')
                ? 'video'
                : 'image'
              : 'text'
      const videoDurationMs =
        Number.isFinite(Number(draft.videoDurationMs)) &&
        Number(draft.videoDurationMs) > 0
          ? Number(draft.videoDurationMs)
          : null
      const bgColor = normalizeStatusBackground(
        draft.bgColor ?? DEFAULT_STATUS_BG_COLOR,
      )
      const accent = /^#[0-9a-fA-F]{6}$/.test(String(draft.accent ?? ''))
        ? String(draft.accent)
        : '#0b6fd1'
      const location = String(draft.location ?? '').trim().slice(0, 80)
      const music = String(draft.music ?? '').trim().slice(0, 120)
      const allowDownload = statusAllowsDownload({
        allowDownload: draft.allowDownload,
        allow_download: draft.allow_download,
      })
      const framing =
        mediaType === 'image'
          ? normalizeFraming(draft.framing, STATUS_DEFAULT_FRAMING)
          : null

      if (mediaType === 'text' && !text) {
        showToast('Escribe algo antes de publicar tu estado.')
        return false
      }

      if (mediaType !== 'text' && !mediaFile) {
        showToast('Adjunta la foto o el vídeo de tu estado.')
        return false
      }

      if (remoteUserId) {
        try {
          const mediaUrl = mediaFile
            ? await uploadStatusMedia(remoteUserId, mediaFile)
            : ''
          const status = await createStatus(remoteUserId, {
            text,
            mediaUrl,
            mediaType,
            videoDurationMs,
            bgColor,
            accent,
            location,
            music,
            allowDownload,
            framing,
          })

          if (status) {
            if (mediaFile) {
              // El archivo que acaba de elegir la persona se guarda ya en la
              // caché multimedia: se reproduce al instante y sin conexión.
              try {
                await cacheStatusMedia(status, mediaFile, {
                  sourceUrl: mediaUrl,
                })
              } catch {
                // La publicación sigue siendo válida aunque falle la caché.
              }
            }

            setStatuses((previous) =>
              previous.some((item) => item.id === status.id)
                ? previous
                : [status, ...previous],
            )
          }

          showToast('Tu estado se publicó correctamente.')
          return true
        } catch (error) {
          const message = String(error?.message ?? '')
          const networkError =
            /failed to fetch|fetch failed|load failed|network request failed/i.test(
              message,
            )

          showToast(
            networkError
              ? 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'
              : message || 'No se pudo publicar tu estado.',
          )
          return false
        }
      }

      const localUrl = mediaFile ? URL.createObjectURL(mediaFile) : ''
      const status = {
        id: createId('status'),
        userId: currentUser.id,
        author: currentUser.nombre,
        name: currentUser.nombre,
        photo: currentUser.photo ?? '',
        photoOriginal: currentUser.photoOriginal || currentUser.photo || '',
        photoFraming: currentUser.photoFraming ?? null,
        emoji: '🙂',
        accent,
        bgColor,
        mediaType,
        framing,
        image: mediaType === 'image' ? localUrl : null,
        video: mediaType === 'video' ? localUrl : null,
        videoDurationMs,
        text,
        location,
        music,
        allowDownload,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + STATUS_TTL_MS).toISOString(),
      }

      if (mediaFile) {
        // También se cachea al publicar sin conexión, para que el archivo siga
        // disponible tras cerrar y volver a abrir la app.
        try {
          await cacheStatusMedia(status, mediaFile, { sourceUrl: localUrl })
        } catch {
          // El estado local se mantiene aunque no se pueda persistir el archivo.
        }
      }

      setStatuses((previous) => [status, ...previous])
      showToast('Tu estado se publicó correctamente.')
      return true
    },
    [currentUser, remoteUserId, showToast],
  )

  const value = {
    ackChatFocus,
    acceptFollowFromStore,
    acceptFollowRequest,
    activeConversationId,
    activeTab,
    addReview,
    addStatus,
    blockedUserIds,
    blockedUsers,
    blockContact,
    chatDecorations,
    chatFocus,
    clearChatDecoration,
    clearConversationMessages,
    closePanel,
    closeQuickStatus,
    closeSearch,
    closeStoreProfile,
    connectionFor,
    conversations: visibleConversations,
    createContactChat,
    currentUser,
    darkMode,
    decorateChat,
    deleteConversation,
    deleteMessages,
    deleteMessagesForEveryone: deleteMessagesForEveryoneAction,
    deleteFollowPermanently,
    deleteStatus,
    dismissFollowNotice,
    dismissNudgeNotice,
    dismissToast,
    followContacts,
    followedStoreIds,
    followNotice,
    followRequests,
    followStates,
    followUser,
    forwardMessage,
    getStatusReactions,
    getStatusViewers,
    goBack,
    hasChattedWithStore,
    hasReviewedStore,
    isBlocked,
    markAllChatsRead,
    markChatRead,
    markStatusSeen,
    markStatusViewed,
    mutedConversationIds,
    nudgeNotice,
    nudgesEnabled,
    openChatForStore,
    openPanel,
    openQuickStatus,
    openSearch,
    openSharedConversation,
    openStoreProfile,
    openTools,
    ownPresenceState,
    panel,
    pendingMessageCount: pendingMessages.length,
    quickStatusId,
    reactToMessage,
    reactToStatus,
    refreshFollows,
    rejectFollowRequest,
    replyToStatus,
    remoteChatsEnabled: isRemoteChat,
    reviewsByStore,
    removeSignature,
    restrictedCarouselAuthorIds,
    saveSignature,
    searchOpen,
    seenStatusIds,
    selectConversation,
    selectTab,
    selectTheme,
    selectedStoreId,
    sendAudioMessage,
    sendFileMessage,
    sendImageMessage,
    sendMessage,
    sendNudge,
    sendNudgeToStore,
    sendStickerMessage,
    sendVideoMessage,
    shareStatusesInCarousels,
    shareWithContacts,
    showActiveUsers,
    showStatusSlider,
    showToast,
    signature,
    statuses,
    stores,
    subscribeStatusReactions,
    themeId,
    toast,
    toggleActiveUsers,
    toggleCarouselRestriction,
    toggleConversationMute,
    toggleDarkMode,
    toggleFollow,
    toggleNudges,
    toggleShareStatuses,
    toggleStatusSlider,
    unblockContact,
    unfollowConnection,
    updateProfile,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
