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
