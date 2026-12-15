import { STATUS_TTL_MS } from '../config/statusConfig'

/**
 * Caché de archivos multimedia de los estados.
 *
 * Los vídeos e imágenes se guardan completos para que un estado ya cargado se
 * pueda reproducir sin conexión. La copia principal vive en Cache Storage
 * (`fiun-status-media-v1`); si el WebView no lo permite, el Blob se guarda en
 * IndexedDB. Los metadatos (tamaño, caducidad y último uso) también van a
 * IndexedDB para poder limpiar estados expirados y aplicar un tope LRU.
 *
 * Nada de esto bloquea la interfaz: la precarga se hace en segundo plano y el
 * visor solo espera a resolver su propio archivo.
 */

const CACHE_NAME = 'fiun-status-media-v1'
const DB_NAME = 'fiun-status-media-v1'
const DB_VERSION = 1
const META_STORE = 'meta'
const BLOB_STORE = 'blobs'
const CACHE_KEY_PREFIX = '/__fiun-status-media__/'

export const STATUS_MEDIA_CACHE_MAX_BYTES = 100 * 1024 * 1024
const CACHE_TARGET_RATIO = 0.9
const MEMORY_FALLBACK_MAX_BYTES = 24 * 1024 * 1024
const RECENT_BLOB_MAX_ENTRIES = 8
const PREFETCH_CONCURRENCY = 2
const TOUCH_INTERVAL_MS = 60 * 1000

let databasePromise = null
let cacheStorageUnavailable = false
const memoizedMeta = new Map()
// Blobs que se están escribiendo ahora mismo: permiten que el visor los lea
// al instante aunque la escritura en disco aún no haya terminado.
const pendingBlobs = new Map()
// Último recurso si ni Cache Storage ni IndexedDB funcionan.
const memoryBlobs = new Map()
// Copia en memoria de los últimos Blobs usados: el visor abre al instante sin
// esperar a Cache Storage/IndexedDB. Se limita por entradas para no retener
// memoria en teléfonos de gama baja.
const recentBlobs = new Map()
const recentUrls = new Map()
const liveObjectUrls = new Map()
const prefetchQueue = []
const prefetching = new Map()
const queuedPrefetchIds = new Set()
let prefetchScheduled = false
let activePrefetchers = 0

function now() {
  return Date.now()
}

function mediaKind(status) {
  if (!status) return null
  if (status.video || status.mediaType === 'video') return 'video'
  if (status.image || status.mediaType === 'image') return 'image'
  return null
}

function mediaUrl(status, kind) {
  if (!status) return ''
  if (kind === 'video') return status.video || ''
  if (kind === 'image') return status.image || ''
  return status.video || status.image || ''
}

function statusExpiresAt(status) {
  const fromRow = new Date(status?.expiresAt ?? 0).getTime()
  if (Number.isFinite(fromRow) && fromRow > 0) return fromRow

  const createdAt = new Date(status?.createdAt ?? 0).getTime()
  if (Number.isFinite(createdAt) && createdAt > 0) {
    return createdAt + STATUS_TTL_MS
  }

  return now() + STATUS_TTL_MS
}

function cacheKeyUrl(statusId) {
  const origin =
    typeof location !== 'undefined' && location.origin
      ? location.origin
      : 'https://fiun.local'

  return `${origin}${CACHE_KEY_PREFIX}${encodeURIComponent(statusId)}`
}

function statusIdFromCacheUrl(rawUrl) {
  try {
    const url = new URL(rawUrl)
    if (!url.pathname.startsWith(CACHE_KEY_PREFIX)) return null

    return decodeURIComponent(url.pathname.slice(CACHE_KEY_PREFIX.length))
  } catch {
    return null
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

        if (!database.objectStoreNames.contains(META_STORE)) {
          database.createObjectStore(META_STORE, { keyPath: 'statusId' })
        }

        if (!database.objectStoreNames.contains(BLOB_STORE)) {
          database.createObjectStore(BLOB_STORE, { keyPath: 'statusId' })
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

async function openMediaCache() {
  if (cacheStorageUnavailable) return null
  if (typeof caches === 'undefined') {
    cacheStorageUnavailable = true
    return null
  }

  try {
    return await caches.open(CACHE_NAME)
  } catch {
    cacheStorageUnavailable = true
    return null
  }
}

async function writeBlobToCache(statusId, blob, mime) {
  const cache = await openMediaCache()
  if (!cache) return false

  try {
    const response = new Response(blob, {
      headers: {
        'Content-Type': mime || 'application/octet-stream',
        'Content-Length': String(blob.size),
      },
    })

    await cache.put(cacheKeyUrl(statusId), response)
    return true
  } catch {
    return false
  }
}

async function readBlobFromCache(statusId) {
  const cache = await openMediaCache()
  if (!cache) return null

  try {
    const response = await cache.match(cacheKeyUrl(statusId))
    if (!response) return null

    return await response.blob()
  } catch {
    return null
  }
}

async function removeBlobFromCache(statusId) {
  const cache = await openMediaCache()
  if (!cache) return

  try {
    await cache.delete(cacheKeyUrl(statusId))
  } catch {
    // La entrada ya no existe.
  }
}

async function writeMeta(record) {
  memoizedMeta.set(record.statusId, record)
  await runStore(META_STORE, 'readwrite', (store) => store.put(record))
}

async function readMeta(statusId) {
  const stored = await runStore(META_STORE, 'readonly', (store) =>
    store.get(statusId),
  )

  if (stored?.statusId) {
    memoizedMeta.set(statusId, stored)
    return stored
  }

  return memoizedMeta.get(statusId) ?? null
}

async function readAllMeta() {
  const stored = await runStore(META_STORE, 'readonly', (store) =>
    store.getAll(),
  )
  const records = new Map()

  for (const record of Array.isArray(stored) ? stored : []) {
    if (record?.statusId) records.set(record.statusId, record)
  }

  memoizedMeta.forEach((record, statusId) => {
    if (!records.has(statusId)) records.set(statusId, record)
  })

  return [...records.values()]
}

function forgetRecentUrl(statusId) {
  const url = recentUrls.get(statusId)
  if (!url) return

  recentUrls.delete(statusId)
  try {
    URL.revokeObjectURL(url)
  } catch {
    // La URL ya estaba liberada.
  }
}

function rememberRecentBlob(statusId, blob) {
  if (!statusId || !(blob instanceof Blob) || blob.size <= 0) return

  if (recentBlobs.get(statusId) !== blob) {
    forgetRecentUrl(statusId)
  }
  if (recentBlobs.has(statusId)) recentBlobs.delete(statusId)
  recentBlobs.set(statusId, blob)

  while (recentBlobs.size > RECENT_BLOB_MAX_ENTRIES) {
    const oldestKey = recentBlobs.keys().next().value
    recentBlobs.delete(oldestKey)
    forgetRecentUrl(oldestKey)
  }
}

/**
 * URL de objeto ya disponible en memoria para un estado (o cadena vacía).
 * Permite que el visor pinte la imagen cacheada en el primer render.
 */
export function getRecentStatusMediaUrl(statusId) {
  if (!statusId) return ''

  const blob = pendingBlobs.get(statusId) || recentBlobs.get(statusId)
  if (!blob) return ''

  if (recentBlobs.has(statusId)) {
    recentBlobs.delete(statusId)
    recentBlobs.set(statusId, blob)
  }

  let url = recentUrls.get(statusId)

  if (!url) {
    try {
      url = URL.createObjectURL(blob)
    } catch {
      return ''
    }
    recentUrls.set(statusId, url)
  }

  return url
}

function keepInMemory(statusId, blob) {
  let total = blob.size
  memoryBlobs.forEach((entry) => {
    total += entry.size
  })

  while (total > MEMORY_FALLBACK_MAX_BYTES && memoryBlobs.size > 0) {
    const oldestKey = memoryBlobs.keys().next().value
    total -= memoryBlobs.get(oldestKey)?.size ?? 0
    memoryBlobs.delete(oldestKey)
  }

  if (blob.size <= MEMORY_FALLBACK_MAX_BYTES) {
    memoryBlobs.set(statusId, { blob, size: blob.size })
  }
}

async function touchRecord(record) {
  if (!record?.statusId) return
  if (now() - Number(record.lastAccess || 0) < TOUCH_INTERVAL_MS) return

  const next = { ...record, lastAccess: now() }
  memoizedMeta.set(next.statusId, next)
  await runStore(META_STORE, 'readwrite', (store) => store.put(next))
}

async function removeStoredMedia(statusId) {
  if (!statusId) return

  pendingBlobs.delete(statusId)
  memoizedMeta.delete(statusId)
  memoryBlobs.delete(statusId)
  recentBlobs.delete(statusId)
  forgetRecentUrl(statusId)

  await Promise.all([
    removeBlobFromCache(statusId),
    runStore(META_STORE, 'readwrite', (store) => store.delete(statusId)),
    runStore(BLOB_STORE, 'readwrite', (store) => store.delete(statusId)),
  ])

  const live = liveObjectUrls.get(statusId)
  if (live && live.refs === 0) {
    URL.revokeObjectURL(live.url)
    liveObjectUrls.delete(statusId)
  }
}

/** Guarda el Blob/File completo de un estado en la caché multimedia. */
export async function cacheStatusMedia(status, blob, { sourceUrl = '' } = {}) {
  if (!status?.id || !(blob instanceof Blob) || blob.size <= 0) return false

  const kind =
    mediaKind(status) ||
    (String(blob.type).startsWith('video/') ? 'video' : 'image')
  const mime =
    blob.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg')
  const record = {
    statusId: status.id,
    kind,
    mime,
    size: blob.size,
    savedAt: now(),
    lastAccess: now(),
    expiresAt: statusExpiresAt(status),
    sourceUrl: sourceUrl || mediaUrl(status, kind),
    storage: 'cache',
  }

  pendingBlobs.set(status.id, blob)
  rememberRecentBlob(status.id, blob)
  memoizedMeta.set(status.id, record)

  try {
    const storedInCache = await writeBlobToCache(status.id, blob, mime)

    if (storedInCache) {
      record.storage = 'cache'
      await runStore(BLOB_STORE, 'readwrite', (store) =>
        store.delete(status.id),
      )
    } else {
      record.storage = 'idb'
      const storedInDb = await runStore(BLOB_STORE, 'readwrite', (store) =>
        store.put({ statusId: status.id, blob }),
      )

      if (!storedInDb) keepInMemory(status.id, blob)
    }

    await writeMeta(record)
    if (record.storage === 'idb') memoryBlobs.delete(status.id)

    return true
  } finally {
    pendingBlobs.delete(status.id)
    enforceStatusMediaLimit().catch(() => {})
  }
}

/** Recupera el archivo completo de un estado desde la caché local. */
export async function readStatusMedia(statusId) {
  if (!statusId) return null

  const pending = pendingBlobs.get(statusId)
  if (pending) return pending

  const recent = recentBlobs.get(statusId)
  if (recent) {
    recentBlobs.delete(statusId)
    recentBlobs.set(statusId, recent)
    return recent
  }

  const cached = await readBlobFromCache(statusId)
  if (cached) {
    rememberRecentBlob(statusId, cached)
    touchRecord(await readMeta(statusId)).catch(() => {})
    return cached
  }

  const stored = await runStore(BLOB_STORE, 'readonly', (store) =>
    store.get(statusId),
  )
  if (stored?.blob instanceof Blob) {
    rememberRecentBlob(statusId, stored.blob)
    touchRecord(await readMeta(statusId)).catch(() => {})
    return stored.blob
  }

  const fallback = memoryBlobs.get(statusId)
  if (fallback?.blob) rememberRecentBlob(statusId, fallback.blob)
  return fallback?.blob ?? null
}

/** True si el archivo del estado ya está en la caché local. */
export async function hasStatusMedia(statusId) {
  if (!statusId) return false
  if (pendingBlobs.has(statusId)) return true
  if (memoryBlobs.has(statusId)) return true

  const record = await readMeta(statusId)
  if (record && Number(record.expiresAt) <= now()) return false

  if (record?.storage === 'idb') {
    const stored = await runStore(BLOB_STORE, 'readonly', (store) =>
      store.getKey(statusId),
    )
    return Boolean(stored)
  }

  const cache = await openMediaCache()

  if (cache) {
    try {
      const response = await cache.match(cacheKeyUrl(statusId))
      if (response) return true
    } catch {
      // Se comprueba IndexedDB como respaldo.
    }
  }

  const stored = await runStore(BLOB_STORE, 'readonly', (store) =>
    store.getKey(statusId),
  )
  return Boolean(stored)
}

/** Elimina el archivo de un estado (por ejemplo, al borrarlo). */
export async function deleteStatusMedia(statusId) {
  await removeStoredMedia(statusId)
}

/**
 * Comparte un único ObjectURL entre todos los componentes que muestran el
 * mismo estado. Se revoca cuando el último consumidor lo libera.
 */
export function acquireStatusMediaUrl(statusId, blob) {
  if (!statusId || !blob) return ''

  let entry = liveObjectUrls.get(statusId)

  if (!entry) {
    try {
      entry = { url: URL.createObjectURL(blob), refs: 0 }
    } catch {
      return ''
    }

    liveObjectUrls.set(statusId, entry)
  }

  entry.refs += 1
  let released = false
  const url = entry.url

  return {
    url,
    release() {
      if (released) return
      released = true

      const current = liveObjectUrls.get(statusId)
      if (!current) return

      current.refs = Math.max(0, current.refs - 1)
      if (current.refs > 0) return

      URL.revokeObjectURL(current.url)
      liveObjectUrls.delete(statusId)
    },
  }
}

/**
 * Precarga en segundo plano los archivos de los estados activos. Es idempotente
 * y silenciosa: si la red falla, el estado se podrá intentar de nuevo más tarde.
 */
export function prefetchStatusMedia(statuses) {
  const list = Array.isArray(statuses) ? statuses : []

  for (const status of list) {
    if (!status?.id) continue

    const kind = mediaKind(status)
    if (!kind) continue

    const url = mediaUrl(status, kind)
    if (!url) continue
    if (statusExpiresAt(status) <= now()) continue
    if (prefetching.has(status.id) || queuedPrefetchIds.has(status.id)) {
      continue
    }

    queuedPrefetchIds.add(status.id)
    prefetchQueue.push({ status, url })
  }

  schedulePrefetch()
}

function schedulePrefetch() {
  if (prefetchScheduled) return
  prefetchScheduled = true

  const run = () => {
    prefetchScheduled = false

    while (
      activePrefetchers < PREFETCH_CONCURRENCY &&
      prefetchQueue.length > 0
    ) {
      const task = prefetchQueue.shift()
      activePrefetchers += 1

      prefetchOne(task)
        .catch(() => {})
        .finally(() => {
          activePrefetchers -= 1
          schedulePrefetch()
        })
    }
  }

  if (typeof window !== 'undefined' && window.requestIdleCallback) {
    window.requestIdleCallback(run, { timeout: 1200 })
    return
  }

  window.setTimeout(run, 0)
}

async function prefetchOne({ status, url }) {
  if (!status?.id) return false

  // Un estado puede aparecer en varios refrescos seguidos.
  if (prefetching.has(status.id)) return prefetching.get(status.id)

  const cached = await hasStatusMedia(status.id)
  if (cached) {
    queuedPrefetchIds.delete(status.id)
    return true
  }

  const job = (async () => {
    try {
      const response = await fetch(url, {
        mode: 'cors',
        credentials: 'omit',
        cache: 'default',
      })

      if (!response?.ok) return false

      const blob = await response.blob()
      if (!blob.size || blob.size > STATUS_MEDIA_CACHE_MAX_BYTES) return false

      return await cacheStatusMedia(status, blob, { sourceUrl: url })
    } catch {
      // Sin red o sin permiso CORS: se reintentará en el siguiente refresco.
      return false
    } finally {
      prefetching.delete(status.id)
      queuedPrefetchIds.delete(status.id)
    }
  })()

  prefetching.set(status.id, job)
  return job
}

/**
 * Borra estados expirados y, cuando se indica `activeStatusIds`, también los
 * que ya no están publicados. Después aplica el tope de espacio con LRU.
 */
export async function pruneStatusMedia(activeStatusIds = null, { limit } = {}) {
  const records = await readAllMeta()
  const cache = await openMediaCache()
  const cachedIds = new Set()
  const maxBytes = Number.isFinite(limit)
    ? limit
    : STATUS_MEDIA_CACHE_MAX_BYTES

  if (cache) {
    try {
      const keys = await cache.keys()
      keys.forEach((key) => {
        const statusId = statusIdFromCacheUrl(key.url)
        if (statusId) cachedIds.add(statusId)
      })
    } catch {
      // No se pudieron listar las entradas; se limpia solo lo que conocemos.
    }
  }

  const metaById = new Map(records.map((record) => [record.statusId, record]))
  const knownIds = new Set([...metaById.keys(), ...cachedIds])
  const active =
    activeStatusIds === null || activeStatusIds === undefined
      ? null
      : activeStatusIds instanceof Set
        ? activeStatusIds
        : new Set(activeStatusIds)
  const currentTime = now()
  let totalBytes = 0
  const kept = []

  for (const statusId of knownIds) {
    const record = metaById.get(statusId) ?? null
    const expired = record ? Number(record.expiresAt) <= currentTime : false
    const removed = active ? !active.has(statusId) : false

    if (expired || removed) {
      await removeStoredMedia(statusId)
      continue
    }

    totalBytes += Math.max(0, Number(record?.size) || 0)
    kept.push(record ?? { statusId, size: 0, lastAccess: 0 })
  }

  if (totalBytes <= maxBytes) return

  kept.sort(
    (first, second) =>
      Number(first.lastAccess ?? first.savedAt ?? 0) -
      Number(second.lastAccess ?? second.savedAt ?? 0),
  )

  const target = Math.floor(maxBytes * CACHE_TARGET_RATIO)

  for (const record of kept) {
    if (totalBytes <= target) break

    totalBytes -= Math.max(0, Number(record.size) || 0)
    await removeStoredMedia(record.statusId)
  }
}

async function enforceStatusMediaLimit() {
  await pruneStatusMedia(null)
}
