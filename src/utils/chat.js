import { normalizeText } from './format'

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
