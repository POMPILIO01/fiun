import { dateKey, formatChatDay, normalizeText } from './format'

export const PRESENCE_LABELS = {
  online: 'En línea',
  away: 'Ausente',
  busy: 'Ocupado',
}

/**
 * Normaliza la presencia de un contacto a uno de los tres estados de la
 * cabecera del chat. Acepta el campo `status` de Supabase y, en el modo de
 * prueba, deduce el estado a partir de `online` y `presenceNote`.
 */
export function resolvePresence(store) {
  const explicit = normalizeText(store?.status)

  if (explicit === 'online' || explicit === 'en linea') return 'online'
  if (explicit === 'ausente' || explicit === 'away') return 'away'
  if (explicit === 'ocupado' || explicit === 'busy') return 'busy'

  const note = normalizeText(store?.presenceNote)

  if (note.includes('ocupad') || note.includes('busy')) return 'busy'
  if (
    note.includes('ausente') ||
    note.includes('trabajando') ||
    note.includes('descans') ||
    note.includes('away') ||
    note.includes('desconectad')
  ) {
    return 'away'
  }

  return store?.online ? 'online' : 'away'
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

/**
 * Estado de conexión de un contacto. Los contactos sin relación explícita
 * (por ejemplo los del modo de prueba) se consideran aceptados.
 */
export function connectionForStore(store, followStates) {
  if (store?.connection) return store.connection
  return followStates?.get(store?.id)?.state ?? 'accepted'
}

/** Una conexión vetada es cualquier relación que todavía no fue aceptada. */
export function isVetoedConnection(connection) {
  return connection !== 'accepted'
}
