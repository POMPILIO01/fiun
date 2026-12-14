/**
 * Preferencias del chat que se guardan solo en este dispositivo.
 *
 * - `muted`: conversaciones cuyas notificaciones están silenciadas.
 * - `cleared`: instante desde el que se ocultan los mensajes de un chat que la
 *   persona decidió vaciar. Los mensajes nuevos siguen apareciendo con
 *   normalidad.
 */

export const CHAT_MUTED_STORAGE_PREFIX = 'fiun-chat-muted'
export const CHAT_CLEARED_STORAGE_PREFIX = 'fiun-chat-cleared'
export const CHAT_HIDDEN_MESSAGES_STORAGE_PREFIX = 'fiun-chat-hidden-messages'

function normalizeIdList(raw) {
  if (!Array.isArray(raw)) return new Set()

  return new Set(
    raw.filter((id) => typeof id === 'string' && id.trim().length > 0),
  )
}

function normalizeClearedMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}

  const next = {}
  for (const [conversationId, value] of Object.entries(raw)) {
    if (typeof conversationId !== 'string' || !conversationId) continue
    if (typeof value !== 'string') continue
    if (!Number.isFinite(new Date(value).getTime())) continue
    next[conversationId] = value
  }

  return next
}

export function readMutedConversationIds(userId) {
  if (!userId) return new Set()

  try {
    const raw = window.localStorage.getItem(
      `${CHAT_MUTED_STORAGE_PREFIX}-${userId}`,
    )
    return normalizeIdList(JSON.parse(raw ?? '[]'))
  } catch {
    return new Set()
  }
}

export function writeMutedConversationIds(userId, ids) {
  if (!userId) return

  try {
    window.localStorage.setItem(
      `${CHAT_MUTED_STORAGE_PREFIX}-${userId}`,
      JSON.stringify([...ids]),
    )
  } catch {
    // El almacenamiento puede no estar disponible.
  }
}

export function readClearedChats(userId) {
  if (!userId) return {}

  try {
    const raw = window.localStorage.getItem(
      `${CHAT_CLEARED_STORAGE_PREFIX}-${userId}`,
    )
    return normalizeClearedMap(JSON.parse(raw ?? '{}'))
  } catch {
    return {}
  }
}

export function writeClearedChats(userId, cleared) {
  if (!userId) return

  try {
    window.localStorage.setItem(
      `${CHAT_CLEARED_STORAGE_PREFIX}-${userId}`,
      JSON.stringify(cleared),
    )
  } catch {
    // El almacenamiento puede no estar disponible.
  }
}

export function readHiddenMessageIds(userId) {
  if (!userId) return new Set()

  try {
    const raw = window.localStorage.getItem(
      `${CHAT_HIDDEN_MESSAGES_STORAGE_PREFIX}-${userId}`,
    )
    return normalizeIdList(JSON.parse(raw ?? '[]'))
  } catch {
    return new Set()
  }
}

export function writeHiddenMessageIds(userId, ids) {
  if (!userId) return

  try {
    window.localStorage.setItem(
      `${CHAT_HIDDEN_MESSAGES_STORAGE_PREFIX}-${userId}`,
      JSON.stringify([...ids].slice(-4000)),
    )
  } catch {
    // El almacenamiento puede no estar disponible.
  }
}
