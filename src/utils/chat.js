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
  if (!message?.attachmentUrl) return false
  if (message.kind === 'video') return true
  if (message.kind !== 'file') return false

  const meta = message.statusMeta ?? {}
  const mimeType = String(meta.mimeType ?? '').toLowerCase()

  if (meta.mediaType === 'video' || mimeType.startsWith('video/')) return true

  const cleanUrl = String(message.attachmentUrl).split('?')[0].toLowerCase()
  return /\.(mp4|m4v|webm|mov|ogv|ogg|3gp|mkv)$/.test(cleanUrl)
}

/**
 * Texto corto que representa un mensaje en citas, reenvíos y vistas previas.
 */
export function messagePreview(message) {
  if (!message) return ''

  if (message.kind === 'audio') return 'Nota de voz'
  if (message.kind === 'image') return 'Foto'
  if (message.kind === 'nudge') return 'Zumbido'
  if (isVideoMessage(message)) return 'Vídeo'
  if (message.kind === 'file') return 'Archivo'

  const text = String(message.text ?? '').trim()
  if (text.startsWith(LOCATION_PREFIX)) return 'Ubicación compartida'

  return text || 'Mensaje'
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
