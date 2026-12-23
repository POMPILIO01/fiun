import { isStatusActive, statusAllowsDownload } from '../utils/status'

/**
 * Caché local persistente de Fiun.
 *
 * Los datos viven en IndexedDB (con almacenes separados para la «foto» de la
 * interfaz y para la cola de mensajes pendientes). Además se guarda una copia
 * compacta en localStorage para poder hidratar la UI de forma sincrónica en el
 * primer render, antes de que IndexedDB termine de abrirse. Si IndexedDB no
 * está disponible, localStorage sigue funcionando como respaldo seguro.
 *
 * Todo está aislado por `userId`: cada cuenta tiene su propia clave y al cerrar
 * sesión se borran únicamente sus datos.
 */

const DB_NAME = 'fiun-offline-v1'
const DB_VERSION = 2
const SNAPSHOT_STORE = 'snapshots'
const OUTBOX_STORE = 'outbox'
const ATTACHMENTS_STORE = 'outbox_attachments'

const LS_SNAPSHOT_PREFIX = 'fiun-offline-snapshot'
const LS_OUTBOX_PREFIX = 'fiun-offline-outbox'
const SNAPSHOT_VERSION = 1

export const MAX_CACHED_MESSAGES = 120
const MAX_CACHED_CONVERSATIONS = 80
const MAX_CACHED_STATUSES = 80

const LS_LIMITS = [
  { messages: 45, conversations: 60, statuses: 40 },
  { messages: 24, conversations: 40, statuses: 30 },
  { messages: 10, conversations: 24, statuses: 20 },
]

let databasePromise = null
// Mientras una cuenta está cerrada, cualquier escritura tardía de su caché se
// ignora. Se vuelve a habilitar al iniciar una nueva sesión de esa cuenta.
const clearedUsers = new Set()
// Respaldo mínimo si IndexedDB no está disponible (solo dura la sesión).
const attachmentMemory = new Map()
let persistenceRequested = false

/**
 * Pide al WebView/navegador que no borre IndexedDB ni Cache Storage cuando al
 * teléfono le quede poco espacio. Es una mejoría silenciosa: si el dispositivo
 * no lo admite, la caché sigue funcionando igual.
 */
function requestPersistentStorage() {
  if (persistenceRequested || typeof navigator === 'undefined') return
  persistenceRequested = true

  try {
    navigator.storage?.persist?.().catch(() => {})
  } catch {
    // Sin API de almacenamiento persistente.
  }
}

/** Habilita las escrituras de caché para una cuenta al iniciar sesión. */
export function beginOfflineSession(userId) {
  if (userId) clearedUsers.delete(userId)
  requestPersistentStorage()
}

function getStorage() {
  if (typeof window === 'undefined') return null

  try {
    return window.localStorage
  } catch {
    return null
  }
}

function snapshotKey(userId) {
  return `${LS_SNAPSHOT_PREFIX}:${userId}`
}

function outboxKey(userId) {
  return `${LS_OUTBOX_PREFIX}:${userId}`
}

function readLocalJson(key) {
  const storage = getStorage()
  if (!storage || !key) return null

  try {
    const raw = storage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeLocalJson(key, value) {
  const storage = getStorage()
  if (!storage || !key) return false

  try {
    storage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (databasePromise) return databasePromise

  databasePromise = new Promise((resolve) => {
    let settled = false

    function finish(database) {
      if (settled) return
      settled = true
      resolve(database ?? null)
    }

    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION)

      request.onupgradeneeded = () => {
        const database = request.result

        if (!database.objectStoreNames.contains(SNAPSHOT_STORE)) {
          database.createObjectStore(SNAPSHOT_STORE, { keyPath: 'userId' })
        }

        if (!database.objectStoreNames.contains(OUTBOX_STORE)) {
          database.createObjectStore(OUTBOX_STORE, { keyPath: 'userId' })
        }

        if (!database.objectStoreNames.contains(ATTACHMENTS_STORE)) {
          database.createObjectStore(ATTACHMENTS_STORE, { keyPath: 'id' })
        }
      }

      request.onsuccess = () => {
        const database = request.result

        database.onversionchange = () => database.close()
        finish(database)
      }

      request.onerror = () => finish(null)
      request.onblocked = () => finish(null)
    } catch {
      finish(null)
    }
  })

  return databasePromise
}

async function runStore(storeName, mode, operation) {
  const database = await openDatabase()
  if (!database) return null

  return new Promise((resolve) => {
    let settled = false

    function finish(value) {
      if (settled) return
      settled = true
      resolve(value ?? null)
    }

    try {
      const transaction = database.transaction(storeName, mode)
      const store = transaction.objectStore(storeName)
      let request = null

      try {
        request = operation(store)
      } catch {
        finish(null)
        return
      }

      transaction.oncomplete = () => finish(request?.result ?? null)
      transaction.onerror = () => finish(null)
      transaction.onabort = () => finish(null)
    } catch {
      finish(null)
    }
  })
}

function cleanList(value) {
  return Array.isArray(value) ? value : []
}

function cleanContacts(value) {
  return cleanList(value).filter((contact) => contact?.id)
}

// Solo se conservan bloqueos confirmados explícitamente. Cualquier entrada
// antigua o incompleta de la caché local se descarta para que no aparezca un
// contacto falso en «Vetados».
function cleanBlockedContacts(value) {
  return cleanList(value).filter(
    (contact) => contact?.id && contact?.confirmed === true,
  )
}

function cleanFollowStates(value) {
  return cleanList(value).filter(
    (entry) =>
      Array.isArray(entry) &&
      typeof entry[0] === 'string' &&
      entry[0] &&
      entry[1] &&
      typeof entry[1] === 'object',
  )
}

function cleanRequests(value) {
  return cleanList(value).filter((request) => request?.id)
}

function cleanProfiles(value) {
  return cleanList(value).filter((profile) => profile?.id)
}

function messageTime(message) {
  const time = new Date(message?.sentAt ?? message?.createdAt ?? 0).getTime()
  return Number.isFinite(time) ? time : 0
}

function normalizeMessages(messages, limit) {
  const cleaned = cleanList(messages)
    .filter((message) => message?.id)
    .map((message) => {
      const next = { ...message }

      // Las URL blob: solo existen mientras la app está abierta: los adjuntos
      // pendientes se reconstruyen desde IndexedDB y nunca deben guardarse en
      // la «foto» persistente.
      if (String(next.attachmentUrl ?? '').startsWith('blob:')) {
        next.attachmentUrl = ''
      }

      return next
    })

  cleaned.sort((first, second) => messageTime(first) - messageTime(second))

  return cleaned.slice(-limit)
}

function normalizeConversations(conversations, messageLimit, conversationLimit) {
  const cleaned = cleanList(conversations)
    .filter((conversation) => conversation?.id && conversation.storeId)
    .map((conversation) => ({
      id: conversation.id,
      storeId: conversation.storeId,
      createdBy: conversation.createdBy ?? null,
      messages: normalizeMessages(conversation.messages, messageLimit),
    }))

  cleaned.sort((first, second) => {
    const firstTime = messageTime(first.messages[first.messages.length - 1])
    const secondTime = messageTime(second.messages[second.messages.length - 1])
    return secondTime - firstTime
  })

  return cleaned.slice(0, conversationLimit)
}

function normalizeStatuses(statuses, limit, now = Date.now()) {
  return cleanList(statuses)
    .filter((status) => status?.id && isStatusActive(status, now))
    .map((status) => ({
      ...status,
      allowDownload: statusAllowsDownload(status),
    }))
    .sort((first, second) => messageTime(second) - messageTime(first))
    .slice(0, limit)
}

function normalizeSnapshot(raw, userId, limits = {}) {
  const source = raw ?? {}
  const follow = source.follow ?? {}
  const messageLimit = limits.messages ?? MAX_CACHED_MESSAGES
  const conversationLimit = limits.conversations ?? MAX_CACHED_CONVERSATIONS
  const statusLimit = limits.statuses ?? MAX_CACHED_STATUSES

  return {
    version: SNAPSHOT_VERSION,
    userId,
    savedAt: Number(source.savedAt) || Date.now(),
    contacts: cleanContacts(source.contacts),
    follow: {
      states: cleanFollowStates(follow.states),
      requests: cleanRequests(follow.requests),
      contacts: cleanProfiles(follow.contacts),
      blocked: cleanBlockedContacts(follow.blocked),
    },
    conversations: normalizeConversations(
      source.conversations,
      messageLimit,
      conversationLimit,
    ),
    statuses: normalizeStatuses(source.statuses, statusLimit),
  }
}

function isValidSnapshot(record, userId) {
  return (
    record &&
    record.userId === userId &&
    record.version === SNAPSHOT_VERSION &&
    (Array.isArray(record.contacts) ||
      Array.isArray(record.conversations) ||
      Array.isArray(record.statuses))
  )
}

/** Construye la «foto» que se guardará a partir del estado actual de la app. */
export function buildOfflineSnapshot({
  userId,
  contacts,
  conversations,
  statuses,
  followStates,
  followRequests,
  followContacts,
  blockedUsers,
}) {
  return normalizeSnapshot(
    {
      contacts,
      conversations,
      statuses,
      follow: {
        states: followStates instanceof Map ? [...followStates.entries()] : [],
        requests: followRequests,
        contacts: followContacts,
        blocked: blockedUsers,
      },
    },
    userId,
  )
}

/** Lee la copia compacta de localStorage sin esperar a IndexedDB. */
export function readCachedSnapshotSync(userId) {
  if (!userId) return null

  const record = readLocalJson(snapshotKey(userId))
  return isValidSnapshot(record, userId) ? record : null
}

/** Lee la copia completa (IndexedDB) y cae a localStorage si hace falta. */
export async function readCachedSnapshot(userId) {
  if (!userId) return null

  const local = readCachedSnapshotSync(userId)
  const stored = await runStore(
    SNAPSHOT_STORE,
    'readonly',
    (store) => store.get(userId),
  )
  const candidates = [stored, local].filter((record) =>
    isValidSnapshot(record, userId),
  )

  if (candidates.length === 0) return null

  candidates.sort(
    (first, second) => (second.savedAt ?? 0) - (first.savedAt ?? 0),
  )

  return candidates[0]
}

/** Guarda el estado actual. IndexedDB completo + espejo compacto local. */
export async function writeCachedSnapshot(
  userId,
  snapshot,
  { normalized = false } = {},
) {
  if (!userId || !snapshot || clearedUsers.has(userId)) return

  const full = normalized ? snapshot : normalizeSnapshot(snapshot, userId)

  // La copia compacta de localStorage se escribe primero y de forma síncrona:
  // así un evento recién llegado ya está en la caché local aunque IndexedDB
  // tarde en abrir o el teléfono tenga poca CPU.
  for (const limits of LS_LIMITS) {
    const compact = normalizeSnapshot(full, userId, limits)
    if (writeLocalJson(snapshotKey(userId), compact)) break
  }

  await runStore(SNAPSHOT_STORE, 'readwrite', (store) => store.put(full))

  if (clearedUsers.has(userId)) {
    removeStoredKeys(LS_SNAPSHOT_PREFIX, userId)
    await runStore(SNAPSHOT_STORE, 'readwrite', (store) =>
      store.delete(userId),
    )
  }
}

/**
 * Actualiza al instante la copia compacta local con una o varias
 * conversaciones/contactos recién llegados (tiempo real o notificación).
 * No espera a IndexedDB ni a un render de React: el siguiente arranque lee
 * esta copia de forma síncrona. La «foto» completa de IndexedDB se reescribe
 * después en tiempo libre.
 */
export function patchCachedSnapshot(
  userId,
  { conversations = [], stores = [] } = {},
) {
  if (!userId || clearedUsers.has(userId)) return false

  const safeConversations = Array.isArray(conversations)
    ? conversations.filter((conversation) => conversation?.id && conversation.storeId)
    : []
  const safeStores = Array.isArray(stores)
    ? stores.filter((store) => store?.id)
    : []

  if (safeConversations.length === 0 && safeStores.length === 0) return false

  const existing = readCachedSnapshotSync(userId)
  const base = existing ?? {
    version: SNAPSHOT_VERSION,
    userId,
    savedAt: 0,
    contacts: [],
    follow: {
      states: [],
      requests: [],
      contacts: [],
      blocked: [],
    },
    conversations: [],
    statuses: [],
  }

  const contactMap = new Map(
    cleanContacts(base.contacts).map((contact) => [contact.id, contact]),
  )

  for (const store of safeStores) {
    const current = contactMap.get(store.id)
    contactMap.set(store.id, { ...(current ?? {}), ...store })
  }

  const list = cleanList(base.conversations).map((conversation) => ({
    ...conversation,
    messages: cleanList(conversation.messages),
  }))

  for (const conversation of safeConversations) {
    let index = list.findIndex((item) => item.id === conversation.id)
    if (
      index < 0 &&
      conversation.storeId &&
      String(conversation.id).startsWith('notif-')
    ) {
      index = list.findIndex(
        (item) =>
          item.storeId === conversation.storeId &&
          String(item.id).startsWith('notif-'),
      )
    } else if (index < 0) {
      index = list.findIndex(
        (item) =>
          item.storeId === conversation.storeId &&
          String(item.id).startsWith('notif-'),
      )
    }

    const current = index >= 0 ? list[index] : null
    const messagesById = new Map(
      cleanList(current?.messages).map((message) => [message.id, message]),
    )

    for (const message of cleanList(conversation.messages)) {
      if (message?.id) messagesById.set(message.id, message)
    }

    const merged = {
      ...(current ?? {}),
      ...conversation,
      messages: [...messagesById.values()],
    }

    if (index >= 0) list[index] = merged
    else list.unshift(merged)
  }

  const next = {
    ...base,
    savedAt: Date.now(),
    contacts: [...contactMap.values()],
    conversations: list,
    follow: base.follow ?? {
      states: [],
      requests: [],
      contacts: [],
      blocked: [],
    },
    statuses: base.statuses ?? [],
  }

  for (const limits of LS_LIMITS) {
    const compact = normalizeSnapshot(next, userId, limits)
    if (writeLocalJson(snapshotKey(userId), compact)) return true
  }

  return false
}

function normalizePendingMessages(messages) {
  return cleanList(messages)
    .filter(
      (message) =>
        message?.id &&
        message.conversationId &&
        typeof message.text === 'string',
    )
    .map((message) => {
      const next = {
        ...message,
        kind: message.kind ?? 'text',
        status: 'pending',
        pending: true,
        failed: false,
      }

      // Los adjuntos pendientes guardan el archivo en IndexedDB; la URL
      // temporal del objeto no debe persistirse entre sesiones.
      if (message.attachmentId) {
        const url = String(next.attachmentUrl ?? '')
        if (!url || url.startsWith('blob:')) next.attachmentUrl = ''
      }

      return next
    })
    .slice(-100)
}

/** Cola de mensajes pendientes que se hidrata de forma sincrónica. */
export function readPendingMessagesSync(userId) {
  if (!userId) return []

  const stored = readLocalJson(outboxKey(userId))
  const list = Array.isArray(stored) ? stored : stored?.messages
  return normalizePendingMessages(list)
}

/** Cola de mensajes pendientes, tomando la copia más reciente disponible. */
export async function readPendingMessages(userId) {
  if (!userId) return []

  const stored = await runStore(
    OUTBOX_STORE,
    'readonly',
    (store) => store.get(userId),
  )
  const local = readLocalJson(outboxKey(userId))
  const localRecord = Array.isArray(local)
    ? { savedAt: 0, messages: local }
    : local
  const candidates = [stored, localRecord].filter(
    (record) => record && Array.isArray(record.messages),
  )

  if (candidates.length === 0) return []

  candidates.sort(
    (first, second) => (second.savedAt ?? 0) - (first.savedAt ?? 0),
  )

  return normalizePendingMessages(candidates[0].messages)
}

export function writePendingMessages(userId, messages) {
  if (!userId || clearedUsers.has(userId)) return

  const normalized = normalizePendingMessages(messages)
  const record = {
    userId,
    savedAt: Date.now(),
    messages: normalized,
  }

  writeLocalJson(outboxKey(userId), record)
  runStore(OUTBOX_STORE, 'readwrite', (store) =>
    clearedUsers.has(userId) ? store.delete(userId) : store.put(record),
  ).catch(() => {})
}

function attachmentKey(userId, attachmentId) {
  return `${userId}:${attachmentId}`
}

/**
 * Guarda el archivo de un mensaje pendiente sin bloquear el hilo principal.
 * Se usa IndexedDB (Blob/File) y, si no está disponible, memoria de sesión.
 */
export async function savePendingAttachment(userId, attachmentId, file) {
  if (!userId || !attachmentId || !file || clearedUsers.has(userId)) {
    return false
  }

  const key = attachmentKey(userId, attachmentId)
  const record = {
    id: key,
    userId,
    name: file.name || '',
    type: file.type || '',
    size: Number(file.size) || 0,
    blob: file,
    savedAt: Date.now(),
  }

  const stored = await runStore(
    ATTACHMENTS_STORE,
    'readwrite',
    (store) => store.put(record),
  )

  if (stored) return true

  attachmentMemory.set(key, record)
  return true
}

/** Recupera el archivo de un mensaje pendiente (o null si ya no existe). */
export async function readPendingAttachment(userId, attachmentId) {
  if (!userId || !attachmentId) return null

  const key = attachmentKey(userId, attachmentId)
  const record = await runStore(
    ATTACHMENTS_STORE,
    'readonly',
    (store) => store.get(key),
  )
  const blob = record?.blob ?? attachmentMemory.get(key)?.blob ?? null
  return blob || null
}

/** Elimina un adjunto pendiente cuando ya se envió o se descartó. */
export function deletePendingAttachment(userId, attachmentId) {
  if (!userId || !attachmentId) return

  const key = attachmentKey(userId, attachmentId)
  attachmentMemory.delete(key)
  runStore(ATTACHMENTS_STORE, 'readwrite', (store) => store.delete(key)).catch(
    () => {},
  )
}

async function clearPendingAttachments(userId) {
  const prefix = `${userId}:`

  for (const key of [...attachmentMemory.keys()]) {
    if (key.startsWith(prefix)) attachmentMemory.delete(key)
  }

  const database = await openDatabase()
  if (!database || !database.objectStoreNames.contains(ATTACHMENTS_STORE)) {
    return
  }

  await new Promise((resolve) => {
    try {
      const transaction = database.transaction(
        ATTACHMENTS_STORE,
        'readwrite',
      )
      const request = transaction.objectStore(ATTACHMENTS_STORE).openCursor()

      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        if (cursor.value?.userId === userId) cursor.delete()
        cursor.continue()
      }

      transaction.oncomplete = () => resolve()
      transaction.onerror = () => resolve()
      transaction.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

function removeStoredKeys(prefix, userId) {
  const storage = getStorage()
  if (!storage) return

  try {
    const suffix = userId ? `:${userId}` : ''
    const keys = []

    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)

      if (key && key.startsWith(prefix) && key.endsWith(suffix)) {
        keys.push(key)
      }
    }

    keys.forEach((key) => storage.removeItem(key))
  } catch {
    // Sin almacenamiento disponible.
  }
}

/** Borra todos los datos offline de una cuenta (al cerrar sesión). */
export async function clearOfflineCache(userId) {
  if (userId) clearedUsers.add(userId)

  removeStoredKeys(LS_SNAPSHOT_PREFIX, userId)
  removeStoredKeys(LS_OUTBOX_PREFIX, userId)

  if (!userId) return

  await Promise.all([
    runStore(SNAPSHOT_STORE, 'readwrite', (store) => store.delete(userId)),
    runStore(OUTBOX_STORE, 'readwrite', (store) => store.delete(userId)),
    clearPendingAttachments(userId),
  ])
}
