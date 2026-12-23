import { dateKey, formatChatDay } from './format'
import {
  PRESENCE_ACTIVE,
  PRESENCE_BACKGROUND,
  PRESENCE_OFFLINE,
  PRESENCE_STATE_LABELS,
  resolveContactPresence,
} from './presence'

export const PRESENCE_LABELS = PRESENCE_STATE_LABELS

/**
 * Normaliza la presencia de un contacto a uno de los tres estados del ciclo de
 * vida: activo, en segundo plano o desconectado.
 */
export function resolvePresence(store) {
  const state = resolveContactPresence(store)
  if (state === PRESENCE_ACTIVE) return PRESENCE_ACTIVE
  if (state === PRESENCE_BACKGROUND) return PRESENCE_BACKGROUND
  return PRESENCE_OFFLINE
}

export function getLastMessage(conversation) {
  return conversation?.messages?.[conversation.messages.length - 1] ?? null
}

export function getLastMessageAt(conversation) {
  const lastMessage = getLastMessage(conversation)
  return lastMessage ? new Date(lastMessage.sentAt).getTime() : 0
}

export function sortConversationsByRecent(conversations) {
  return [...conversations].sort(
    (first, second) => getLastMessageAt(second) - getLastMessageAt(first),
  )
}

export const LOCATION_PREFIX = '📍 Ubicación compartida'

/** Enlace al mapa de un mensaje de ubicación compartida. */
export function locationUrlFromText(text) {
  const value = String(text ?? '')

  if (!value.startsWith(LOCATION_PREFIX)) return null

  const match = value.match(/https?:\/\/[^\s]+/)
  return match?.[0] ?? null
}

/** Indica si un mensaje adjunta un vídeo (se guarda con kind = 'file'). */
export function isVideoMessage(message) {
  if (!message?.attachmentUrl && !message?.attachmentId) return false
  if (message.kind === 'video') return true
  if (message.kind !== 'file') return false

  const meta = message.statusMeta ?? {}
  const mimeType = String(meta.mimeType ?? '').toLowerCase()

  if (meta.mediaType === 'video' || mimeType.startsWith('video/')) return true

  const cleanUrl = String(message.attachmentUrl).split('?')[0].toLowerCase()
  return /\.(mp4|m4v|webm|mov|ogv|ogg|3gp|mkv)$/.test(cleanUrl)
}

/**
 * Campos que identifican a un archivo dentro de un álbum enviado en grupo.
 * Se guardan en `status_meta` para que el chat pueda agruparlos aunque cada
 * archivo viaje y se encole por separado.
 */
export function albumStatusMeta(album) {
  const albumId = String(album?.id ?? album?.albumId ?? '').trim()
  if (!albumId) return null

  const total = Math.max(1, Math.round(Number(album?.total ?? album?.albumTotal) || 1))
  const rawIndex = Number(album?.index ?? album?.albumIndex)
  const index = Number.isFinite(rawIndex)
    ? Math.min(Math.max(Math.round(rawIndex), 0), total - 1)
    : 0

  return { albumId, albumIndex: index, albumTotal: total }
}

/** Recupera la información de álbum desde un `statusMeta` ya guardado. */
export function albumFromStatusMeta(meta) {
  const fields = albumStatusMeta({
    id: meta?.albumId,
    index: meta?.albumIndex,
    total: meta?.albumTotal,
  })
  if (!fields) return null
  return {
    id: fields.albumId,
    index: fields.albumIndex,
    total: fields.albumTotal,
  }
}

export function albumIdFromMessage(message) {
  if (!message) return ''
  if (message.kind !== 'image' && !isVideoMessage(message)) return ''
  return String(message.statusMeta?.albumId ?? '').trim()
}

function albumIndexFromMessage(message) {
  const index = Number(message?.statusMeta?.albumIndex)
  return Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0
}

function pickAlbumStatus(items) {
  const statuses = items.map((item) => item.status)
  if (statuses.includes('pending')) return 'pending'
  if (statuses.includes('failed')) return 'failed'
  if (statuses.includes('sent')) return 'sent'
  if (statuses.includes('delivered')) return 'delivered'
  return statuses[statuses.length - 1] ?? 'sent'
}

/**
 * Colapsa mensajes consecutivos del mismo álbum en una sola entrada visual.
 * Cada archivo sigue existiendo como mensaje real (y en la cola offline), pero
 * el hilo los pinta juntos en un único bloque con su contador y sus pies.
 */
export function collapseAlbumMessages(messages) {
  const entries = []

  for (const message of messages ?? []) {
    const albumId = albumIdFromMessage(message)
    const last = entries[entries.length - 1]

    if (
      albumId &&
      last?.type === 'album' &&
      last.albumId === albumId &&
      last.senderId === message.senderId
    ) {
      last.items.push(message)
      continue
    }

    if (albumId) {
      entries.push({
        type: 'album',
        albumId,
        senderId: message.senderId,
        items: [message],
      })
      continue
    }

    entries.push({ type: 'message', message })
  }

  return entries.map((entry) => {
    if (entry.type === 'message') return entry.message
    if (entry.items.length === 1) return entry.items[0]

    const items = [...entry.items].sort(
      (first, second) =>
        albumIndexFromMessage(first) - albumIndexFromMessage(second),
    )
    const first = items[0]
    const last = items[items.length - 1]

    return {
      ...first,
      sentAt: last.sentAt ?? first.sentAt,
      status: pickAlbumStatus(items),
      pending: items.some((item) => item.pending),
      failed: items.some((item) => item.failed),
      albumItems: items,
    }
  })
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

const AUDIO_KINDS = new Set([
  'audio',
  'voice',
  'voice_note',
  'voice-note',
  'voice_note_audio',
  'audio_note',
  'audio-note',
  'nota_voz',
  'nota-de-voz',
  'nota de voz',
])

const AUDIO_URL_PATTERN = /\.(webm|ogg|oga|opus|m4a|mp3|mpeg|aac|wav|3gp)(?:$|[?#])/i
const AUDIO_MIME_PATTERN = /^audio\//i

function cleanMessageField(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function firstMessageField(values) {
  for (const value of values) {
    const clean = cleanMessageField(value)
    if (clean) return clean
  }
  return ''
}

function normalizeMimeType(value) {
  const base = cleanMessageField(value).toLowerCase().split(';')[0].trim()
  return base
}

function audioMimeFromUrl(url) {
  const clean = cleanMessageField(url)
  if (!clean || clean.startsWith('blob:') || clean.startsWith('data:')) return ''

  const match = clean.match(/\.([a-z0-9]+)(?:$|[?#])/i)
  const extension = match?.[1]?.toLowerCase() ?? ''

  if (extension === 'webm') return 'audio/webm'
  if (extension === 'ogg' || extension === 'oga' || extension === 'opus') {
    return 'audio/ogg'
  }
  if (extension === 'm4a' || extension === 'mp4') return 'audio/mp4'
  if (extension === 'mp3' || extension === 'mpeg') return 'audio/mpeg'
  if (extension === 'aac') return 'audio/aac'
  if (extension === 'wav') return 'audio/wav'
  if (extension === '3gp') return 'audio/3gpp'
  return ''
}

function normalizeDurationMs(message, statusMeta, keys) {
  for (const key of keys) {
    const value = key.startsWith('meta.')
      ? statusMeta?.[key.slice(5)]
      : message?.[key]
    if (value === null || value === undefined || value === '') continue

    const number = Number(value)
    if (Number.isFinite(number) && number > 0) return Math.round(number)
  }

  return 0
}

function normalizeAudioDurationMs(message, statusMeta) {
  const direct = normalizeDurationMs(message, statusMeta, [
    'audioDurationMs',
    'audio_duration_ms',
    'attachment_duration_ms',
    'attachmentDurationMs',
    'durationMs',
    'duration_ms',
    'meta.audioDurationMs',
    'meta.audio_duration_ms',
    'meta.attachment_duration_ms',
    'meta.durationMs',
    'meta.duration_ms',
  ])

  if (direct > 0) return direct

  const seconds = normalizeDurationMs(message, statusMeta, [
    'durationSeconds',
    'audioDurationSeconds',
    'duration_seconds',
    'audio_duration_seconds',
    'meta.durationSeconds',
    'meta.audioDurationSeconds',
    'meta.duration_seconds',
    'meta.audio_duration_seconds',
  ])

  return seconds > 0 ? Math.round(seconds * 1000) : 0
}

function normalizedMessageKind(value) {
  const kind = cleanMessageField(value).toLowerCase()
  if (!kind) return ''
  if (AUDIO_KINDS.has(kind)) return 'audio'
  if (kind === 'video') return 'file'
  if (kind === 'photo' || kind === 'picture') return 'image'
  if (CHAT_MESSAGE_KINDS.has(kind)) return kind
  return ''
}

function looksLikeAudioBody(text) {
  const value = cleanMessageField(text).toLowerCase()
  if (!value) return false
  return value.startsWith('🎤') || value === 'nota de voz'
}

/**
 * Normaliza los campos que definen una burbuja del chat y, en especial, las
 * notas de voz: URL, duración y tipo pueden llegar con nombres distintos desde
 * el envío optimista, Realtime, la caché local o una notificación.
 */
export function normalizeChatMessage(rawMessage) {
  if (!rawMessage || typeof rawMessage !== 'object') return rawMessage

  const rawStatusMeta =
    rawMessage.statusMeta && typeof rawMessage.statusMeta === 'object'
      ? rawMessage.statusMeta
      : rawMessage.status_meta && typeof rawMessage.status_meta === 'object'
        ? rawMessage.status_meta
        : null

  const rawKind = firstMessageField([
    rawMessage.kind,
    rawMessage.messageKind,
    rawMessage.message_kind,
    rawMessage.notificationKind,
    rawMessage.notification_kind,
  ])
  const explicitKind = normalizedMessageKind(rawKind)
  const metaMediaType = firstMessageField([
    rawStatusMeta?.mediaType,
    rawStatusMeta?.media_type,
  ]).toLowerCase()
  const mimeType =
    normalizeMimeType(
      firstMessageField([
        rawMessage.mimeType,
        rawMessage.mime_type,
        rawMessage.audioMimeType,
        rawMessage.audio_mime_type,
        rawMessage.contentType,
        rawMessage.content_type,
        rawStatusMeta?.mimeType,
        rawStatusMeta?.mime_type,
        rawStatusMeta?.audioMimeType,
        rawStatusMeta?.audio_mime_type,
      ]),
    ) ||
    (typeof rawMessage.type === 'string' && rawMessage.type.includes('/')
      ? normalizeMimeType(rawMessage.type)
      : '')

  const attachmentUrl = firstMessageField([
    rawMessage.attachmentUrl,
    rawMessage.attachment_url,
    rawMessage.audioUrl,
    rawMessage.audio_url,
    rawMessage.mediaUrl,
    rawMessage.media_url,
    rawMessage.fileUrl,
    rawMessage.file_url,
  ])

  const body = firstMessageField([
    rawMessage.text,
    rawMessage.body,
    rawMessage.preview,
    rawStatusMeta?.body,
  ])
  const audioDurationMs = normalizeAudioDurationMs(rawMessage, rawStatusMeta)
  const hasAudioMime =
    AUDIO_MIME_PATTERN.test(mimeType) ||
    AUDIO_MIME_PATTERN.test(
      normalizeMimeType(rawStatusMeta?.mimeType ?? rawStatusMeta?.mime_type),
    )
  const hasVideoHint =
    metaMediaType === 'video' ||
    mimeType.startsWith('video/') ||
    normalizeMimeType(rawStatusMeta?.mimeType).startsWith('video/')
  const hasAudioUrl = AUDIO_URL_PATTERN.test(attachmentUrl)
  const audioBody = looksLikeAudioBody(body)
  const explicitAudio =
    AUDIO_KINDS.has(rawKind.toLowerCase()) ||
    AUDIO_KINDS.has(cleanMessageField(rawMessage.type).toLowerCase()) ||
    explicitKind === 'audio'
  const inferredAudio =
    !hasVideoHint &&
    (explicitAudio ||
      metaMediaType === 'audio' ||
      metaMediaType === 'voice' ||
      hasAudioMime ||
      ((!explicitKind || explicitKind === 'text') &&
        (hasAudioUrl ||
          (audioBody && Boolean(attachmentUrl || audioDurationMs)))) ||
      (explicitKind === 'file' &&
        audioBody &&
        Boolean(attachmentUrl || audioDurationMs)))

  let kind = explicitKind
  if (inferredAudio) kind = 'audio'
  else if (!kind) kind = 'text'

  const audioMimeType =
    inferredAudio && hasAudioMime
      ? mimeType
      : inferredAudio
        ? audioMimeFromUrl(attachmentUrl)
        : ''

  let statusMeta = rawStatusMeta
  if (inferredAudio && (rawStatusMeta || audioMimeType)) {
    statusMeta = {
      ...(rawStatusMeta ?? {}),
      mediaType: 'audio',
      ...(audioMimeType ? { mimeType: audioMimeType } : {}),
    }
  }

  return {
    ...rawMessage,
    kind,
    attachmentUrl: attachmentUrl || cleanMessageField(rawMessage.attachmentUrl),
    audioDurationMs,
    statusMeta,
  }
}

/**
 * Texto corto que representa un mensaje en citas, reenvíos y vistas previas.
 */
export function messagePreview(message) {
  if (!message) return ''

  if (message.kind === 'audio') return 'Nota de voz'
  if (message.kind === 'image') {
    return message.statusMeta?.mediaType === 'sticker' ? 'Sticker' : 'Foto'
  }
  if (message.kind === 'nudge') return 'Zumbido'
  if (isVideoMessage(message)) return 'Vídeo'
  if (message.kind === 'file') return 'Archivo'

  const text = String(message.text ?? '').trim()
  if (text.startsWith(LOCATION_PREFIX)) return 'Ubicación compartida'

  return text || 'Mensaje'
}

const INCOMING_PREVIEW_MAX = 68

function collapsePreviewText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function truncatePreviewText(text, max = INCOMING_PREVIEW_MAX) {
  if (text.length <= max) return text
  return `${text.slice(0, max - 1).trimEnd()}…`
}

/**
 * Texto breve del aviso flotante cuando llega un mensaje.
 *
 * Los adjuntos se anuncian por su tipo y los textos largos se recortan para
 * que el banner quepa siempre en una sola línea, también en móviles pequeños.
 * Acepta tanto mensajes ya mapeados como filas crudas de Supabase.
 */
export function incomingMessagePreview(message) {
  if (!message) return 'Nuevo mensaje'

  const kind = message.kind ?? 'text'
  const meta =
    message.statusMeta && typeof message.statusMeta === 'object'
      ? message.statusMeta
      : message.status_meta && typeof message.status_meta === 'object'
        ? message.status_meta
        : {}
  const text = collapsePreviewText(message.text ?? message.body)

  if (kind === 'audio') return 'Nota de voz'
  if (kind === 'image') {
    return meta.mediaType === 'sticker' ? 'Sticker' : 'Foto'
  }
  if (kind === 'nudge') return 'Zumbido'
  if (
    kind === 'video' ||
    isVideoMessage({
      ...message,
      attachmentUrl: message.attachmentUrl ?? message.attachment_url ?? '',
      statusMeta: meta,
    })
  ) {
    return 'Vídeo'
  }
  if (kind === 'file') return 'Archivo'
  if (kind === 'status_reaction') {
    const emoji = collapsePreviewText(meta.emoji)
    const label = collapsePreviewText(meta.label)
    if (emoji || label) {
      return `Reaccionó a tu estado${emoji ? ` con ${emoji}` : ''}${
        label ? ` ${label}` : ''
      }`
    }
    return truncatePreviewText(text || 'Reaccionó a tu estado')
  }
  if (kind === 'status_reply') {
    return truncatePreviewText(
      text ? `Respondió a tu estado: ${text}` : 'Respondió a tu estado',
    )
  }
  if (text.startsWith(LOCATION_PREFIX)) return 'Ubicación compartida'

  return truncatePreviewText(text) || 'Nuevo mensaje'
}

/**
 * Indica si la persona está viendo ahora mismo el chat del remitente.
 *
 * Se compara por conversación y, como respaldo, por contacto para cubrir los
 * avisos que llegan desde el sondeo sin `conversationId`.
 */
export function isViewingChatFromSender(
  navigation,
  conversations,
  { conversationId, senderId } = {},
) {
  const openConversationId = navigation?.activeConversationId

  if (!openConversationId) return false
  if (navigation.activeTab && navigation.activeTab !== 'chats') return false
  if (navigation.panel || navigation.searchOpen || navigation.quickStatusId) {
    return false
  }

  if (conversationId && openConversationId === conversationId) return true
  if (!senderId || !Array.isArray(conversations)) return false

  const openConversation = conversations.find(
    (conversation) => conversation.id === openConversationId,
  )
  return openConversation?.storeId === senderId
}

/** Agrupa una lista ordenada de mensajes por día local. */
export function groupMessagesByDay(messages) {
  const groups = []

  for (const message of messages ?? []) {
    const key = dateKey(message?.sentAt)

    if (groups.length === 0 || groups[groups.length - 1].key !== key) {
      groups.push({
        key,
        label: formatChatDay(message?.sentAt),
        messages: [message],
      })
      continue
    }

    groups[groups.length - 1].messages.push(message)
  }

  return groups
}

const CONNECTION_VALUES = new Set([
  'accepted',
  'pending_out',
  'pending_in',
  'rejected',
  'none',
])

/**
 * Estado de conexión de un contacto. El grafo de seguimiento (`followStates`)
 * es la fuente autoritativa; la copia guardada en el contacto solo se usa si
 * el grafo aún no tiene una entrada válida. Los contactos sin relación
 * explícita (por ejemplo los del modo de prueba) se consideran aceptados.
 */
export function connectionForStore(store, followStates) {
  const state = followStates?.get(store?.id)?.state
  if (typeof state === 'string' && CONNECTION_VALUES.has(state)) return state

  const saved = store?.connection
  if (typeof saved === 'string' && CONNECTION_VALUES.has(saved)) return saved

  return 'accepted'
}

/** Una conexión vetada es cualquier relación que todavía no fue aceptada. */
export function isVetoedConnection(connection) {
  return connection !== 'accepted'
}
