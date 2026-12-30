import { isBrowserOnline } from '../utils/network'

/**
 * Caché local persistente de fotos, notas de voz, vídeos y archivos del chat.
 *
 * La copia principal del Blob vive en Cache Storage (`fiun-chat-media-v1`);
 * si el WebView no lo permite se usa IndexedDB (`fiun-chat-media-v1`). Los
 * metadatos ligeros (tipo, tamaño y último uso) van a IndexedDB y un índice
 * compacto de URLs se guarda en localStorage para saber de forma sincrónica
 * si un archivo ya está en el teléfono sin abrir la base de datos al arrancar.
 *
 * Pensado para teléfonos de gama baja:
 * - nunca se leen todos los Blobs al iniciar, solo el que se va a mostrar;
 * - las descargas automáticas van en cola, con concurrencia 2 y en tiempo libre;
 * - solo se precargan fotos y audios recientes; vídeos y archivos se guardan
 *   cuando el usuario los abre (o cuando acaba de enviarlos);
 * - el espacio se limita con un tope LRU y los blobs recientes en memoria se
 *   acotan por entradas y por bytes.
 */

const CACHE_NAME = 'fiun-chat-media-v1'
const DB_NAME = 'fiun-chat-media-v1'
const DB_VERSION = 1
const META_STORE = 'meta'
const BLOB_STORE = 'blobs'
const CACHE_KEY_PREFIX = '/__fiun-chat-media__/'
const SYNC_INDEX_KEY = 'fiun-chat-media-index-v1'

export const CHAT_MEDIA_CACHE_MAX_BYTES = 96 * 1024 * 1024
const CACHE_TARGET_RATIO = 0.85
// Límite para la descarga automática (fotos hasta 15 MB y audios hasta 20 MB).
const AUTO_CACHE_MAX_BYTES = 22 * 1024 * 1024
// Límite cuando el usuario abre o envía un vídeo/archivo (hasta 50 MB).
const FORCE_CACHE_MAX_BYTES = 52 * 1024 * 1024
const MEMORY_FALLBACK_MAX_BYTES = 12 * 1024 * 1024
const RECENT_BLOB_MAX_ENTRIES = 6
const RECENT_BLOB_MAX_BYTES = 24 * 1024 * 1024
const SYNC_INDEX_MAX_ENTRIES = 360
const PREFETCH_CONCURRENCY = 2
const PREFETCH_QUEUE_LIMIT = 120
const PREFETCH_IDLE_TIMEOUT_MS = 1400
const TOUCH_INTERVAL_MS = 60 * 1000
const PRUNE_DELAY_MS = 900

let databasePromise = null
let cacheStorageUnavailable = false
let syncIndexLoaded = false
let pruneTimer = 0

const memoizedMeta = new Map()
// Blobs que se están escribiendo ahora mismo (o ya en memoria reciente).
const pendingBlobs = new Map()
const inFlight = new Map()
const memoryBlobs = new Map()
const recentBlobs = new Map()
const liveObjectUrls = new Map()
const syncIndex = new Set()
const prefetchQueue = []
const queuedPrefetch = new Set()
let prefetchScheduled = false
let activePrefetchers = 0

function now() {
  return Date.now()
}

export function isRemoteChatMediaUrl(url) {
  return /^https?:\/\//i.test(String(url ?? '').trim())
}

function normalizeKind(kind) {
  const value = String(kind ?? '').trim().toLowerCase()
  if (value === 'image' || value === 'audio' || value === 'video') {
    return value
  }
  return 'file'
}

function cacheKeyUrl(url) {
  const origin =
    typeof location !== 'undefined' && location.origin
      ? location.origin
      : 'https://fiun.local'

  return `${origin}${CACHE_KEY_PREFIX}${encodeURIComponent(url)}`
}

function urlFromCacheKey(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    if (!parsed.pathname.startsWith(CACHE_KEY_PREFIX)) return null

    return decodeURIComponent(parsed.pathname.slice(CACHE_KEY_PREFIX.length))
  } catch {
    return null
  }
}

function loadSyncIndex() {
  if (syncIndexLoaded || typeof window === 'undefined') return
  syncIndexLoaded = true

  try {
    const raw = window.localStorage.getItem(SYNC_INDEX_KEY)
    if (!raw) return

    const stored = JSON.parse(raw)
    if (!Array.isArray(stored)) return

    for (const url of stored) {
      if (isRemoteChatMediaUrl(url)) syncIndex.add(url)
    }
  } catch {
    // Sin almacenamiento o índice corrupto: se reconstruye al guardar.
  }
}

function persistSyncIndex() {
  if (typeof window === 'undefined') return

  try {
    if (syncIndex.size === 0) {
      window.localStorage.removeItem(SYNC_INDEX_KEY)
      return
    }

    window.localStorage.setItem(SYNC_INDEX_KEY, JSON.stringify([...syncIndex]))
  } catch {
    // Cuota llena: el índice es solo una optimización, la caché sigue en IDB.
  }
}

function markSyncCached(url) {
  if (!isRemoteChatMediaUrl(url)) return

  loadSyncIndex()
  syncIndex.delete(url)
  syncIndex.add(url)

  while (syncIndex.size > SYNC_INDEX_MAX_ENTRIES) {
    const oldest = syncIndex.values().next().value
    syncIndex.delete(oldest)
  }

  persistSyncIndex()
}

function unmarkSyncCached(url) {
  loadSyncIndex()
  if (!syncIndex.delete(url)) return
  persistSyncIndex()
}

/**
 * True si el archivo probablemente ya está en el teléfono (según el índice
 * sincrónico o porque se está guardando ahora mismo). Permite pintar desde
 * la caché sin lanzar primero una petición de red.
 */
export function isChatMediaCachedSync(url) {
  if (!isRemoteChatMediaUrl(url)) return false
  loadSyncIndex()

  return (
    syncIndex.has(url) ||
    inFlight.has(url) ||
    pendingBlobs.has(url) ||
    recentBlobs.has(url) ||
    memoizedMeta.has(url)
  )
}

export function isChatMediaPendingSync(url) {
  return Boolean(url && inFlight.has(url))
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
          database.createObjectStore(META_STORE, { keyPath: 'url' })
        }

        if (!database.objectStoreNames.contains(BLOB_STORE)) {
          database.createObjectStore(BLOB_STORE, { keyPath: 'url' })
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

async function writeBlobToCache(url, blob, mime) {
  const cache = await openMediaCache()
  if (!cache) return false

  try {
    const response = new Response(blob, {
      headers: {
        'Content-Type': mime || 'application/octet-stream',
        'Content-Length': String(blob.size),
      },
    })

    await cache.put(cacheKeyUrl(url), response)
    return true
  } catch {
    return false
  }
}

async function readBlobFromCache(url) {
  const cache = await openMediaCache()
  if (!cache) return null

  try {
    const response = await cache.match(cacheKeyUrl(url))
    if (!response) return null

    return await response.blob()
  } catch {
    return null
  }
}

async function removeBlobFromCache(url) {
  const cache = await openMediaCache()
  if (!cache) return

  try {
    await cache.delete(cacheKeyUrl(url))
  } catch {
    // La entrada ya no existe.
  }
}

async function writeMeta(record) {
  memoizedMeta.set(record.url, record)
  await runStore(META_STORE, 'readwrite', (store) => store.put(record))
}

async function readMeta(url) {
  const stored = await runStore(META_STORE, 'readonly', (store) =>
    store.get(url),
  )

  if (stored?.url) {
    memoizedMeta.set(url, stored)
    return stored
  }

  return memoizedMeta.get(url) ?? null
}

async function readAllMeta() {
  const stored = await runStore(META_STORE, 'readonly', (store) =>
    store.getAll(),
  )
  const records = new Map()

  for (const record of Array.isArray(stored) ? stored : []) {
    if (record?.url) records.set(record.url, record)
  }

  memoizedMeta.forEach((record, url) => {
    if (!records.has(url)) records.set(url, record)
  })

  return [...records.values()]
}

function forgetRecentBlob(url) {
  const blob = recentBlobs.get(url)
  if (!blob) return

  recentBlobs.delete(url)
}

function rememberRecentBlob(url, blob) {
  if (!url || !(blob instanceof Blob) || blob.size <= 0) return

  if (recentBlobs.has(url)) recentBlobs.delete(url)
  recentBlobs.set(url, blob)

  let total = 0
  recentBlobs.forEach((item) => {
    total += item.size
  })

  while (
    recentBlobs.size > RECENT_BLOB_MAX_ENTRIES ||
    (total > RECENT_BLOB_MAX_BYTES && recentBlobs.size > 1)
  ) {
    const oldestKey = recentBlobs.keys().next().value
    const oldest = recentBlobs.get(oldestKey)
    total -= oldest?.size ?? 0
    recentBlobs.delete(oldestKey)
  }
}

function keepInMemory(url, blob) {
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
    memoryBlobs.set(url, { blob, size: blob.size })
  }
}

async function touchRecord(record) {
  if (!record?.url) return
  if (now() - Number(record.lastAccess || 0) < TOUCH_INTERVAL_MS) return

  const next = { ...record, lastAccess: now() }
  memoizedMeta.set(next.url, next)
  await runStore(META_STORE, 'readwrite', (store) => store.put(next))
}

async function removeStoredMedia(url) {
  if (!url) return

  pendingBlobs.delete(url)
  memoizedMeta.delete(url)
  memoryBlobs.delete(url)
  forgetRecentBlob(url)
  unmarkSyncCached(url)

  await Promise.all([
    removeBlobFromCache(url),
    runStore(META_STORE, 'readwrite', (store) => store.delete(url)),
    runStore(BLOB_STORE, 'readwrite', (store) => store.delete(url)),
  ])
}

/**
 * Guarda el Blob/File de un mensaje (foto, audio, vídeo o archivo) en la
 * caché local. Se llama al enviar un archivo o al abrir uno recibido.
 */
export async function cacheChatMediaFromBlob(
  url,
  blob,
  { kind = 'file', mime = '', fileName = '', sourceUrl = '' } = {},
) {
  if (!isRemoteChatMediaUrl(url)) return false
  if (!(blob instanceof Blob) || blob.size <= 0) return false
  if (blob.size > FORCE_CACHE_MAX_BYTES) return false

  const existing = inFlight.get(url)
  if (existing) return existing

  const normalizedKind = normalizeKind(kind)

  // El índice sincrónico se actualiza antes de abrir IndexedDB para que la
  // burbuja que se acaba de enviar espere esta escritura y pinte el archivo
  // local en vez de descargarlo de nuevo.
  markSyncCached(url)

  const job = storeBlobRecord(url, blob, {
    kind: normalizedKind,
    mime,
    fileName,
    sourceUrl,
  })

  inFlight.set(url, job)
  job.finally(() => {
    if (inFlight.get(url) === job) inFlight.delete(url)
  })

  return job
}

/**
 * Descarga y guarda un archivo remoto en la caché local.
 *
 * - `mode: 'auto'` solo precarga fotos y audios (con un tope de 22 MB).
 * - `mode: 'force'` guarda también vídeos y archivos (hasta 52 MB) porque el
 *   usuario los abrió o los acaba de enviar.
 */
export function ensureChatMediaCached(
  url,
  { kind = 'file', mode = 'auto', mime = '', fileName = '' } = {},
) {
  if (!isRemoteChatMediaUrl(url)) return Promise.resolve(false)
  if (mode === 'none') return Promise.resolve(false)

  const existing = inFlight.get(url)
  if (existing) return existing

  const normalizedKind = normalizeKind(kind)
  if (mode !== 'force' && normalizedKind !== 'image' && normalizedKind !== 'audio') {
    return Promise.resolve(false)
  }

  if (!isBrowserOnline()) return Promise.resolve(false)

  const maxBytes =
    mode === 'force' ? FORCE_CACHE_MAX_BYTES : AUTO_CACHE_MAX_BYTES

  const job = (async () => {
    try {
      const meta = await readMeta(url)
      if (meta) {
        markSyncCached(url)
        return true
      }

      if (!isBrowserOnline()) return false

      const response = await fetch(url, {
        mode: 'cors',
        credentials: 'omit',
        cache: 'default',
      })

      if (!response?.ok) return false

      const blob = await response.blob()
      if (!blob.size || blob.size > maxBytes) return false

      const stored = await storeBlobRecord(url, blob, {
        kind: normalizedKind,
        mime: mime || blob.type,
        fileName,
      })
      return stored
    } catch {
      return false
    }
  })()

  inFlight.set(url, job)
  job.finally(() => {
    if (inFlight.get(url) === job) inFlight.delete(url)
  })

  return job
}

async function storeBlobRecord(
  url,
  blob,
  { kind, mime = '', fileName = '', sourceUrl = '' },
) {
  const mimeType =
    blob.type ||
    mime ||
    (kind === 'image'
      ? 'image/jpeg'
      : kind === 'audio'
        ? 'audio/webm'
        : kind === 'video'
          ? 'video/mp4'
          : 'application/octet-stream')
  const record = {
    url,
    kind,
    mime: mimeType,
    fileName: String(fileName ?? ''),
    size: blob.size,
    savedAt: now(),
    lastAccess: now(),
    sourceUrl: sourceUrl || url,
    storage: 'cache',
  }

  markSyncCached(url)
  pendingBlobs.set(url, blob)
  rememberRecentBlob(url, blob)
  memoizedMeta.set(url, record)

  try {
    const storedInCache = await writeBlobToCache(url, blob, mimeType)

    if (storedInCache) {
      record.storage = 'cache'
      await runStore(BLOB_STORE, 'readwrite', (store) => store.delete(url))
    } else {
      record.storage = 'idb'
      const storedInDb = await runStore(BLOB_STORE, 'readwrite', (store) =>
        store.put({ url, blob, mime: mimeType }),
      )

      if (!storedInDb) keepInMemory(url, blob)
      else memoryBlobs.delete(url)
    }

    await writeMeta(record)
    memoizedMeta.set(url, record)
    markSyncCached(url)
    schedulePrune()
    return true
  } catch {
    keepInMemory(url, blob)
    if (!memoryBlobs.has(url) && !recentBlobs.has(url)) {
      unmarkSyncCached(url)
    }
    return false
  } finally {
    pendingBlobs.delete(url)
  }
}

/** Recupera el Blob/archivo completo desde la caché local del teléfono. */
export async function readChatMediaBlob(url) {
  if (!isRemoteChatMediaUrl(url)) return null

  const job = inFlight.get(url)
  if (job) {
    try {
      await job
    } catch {
      // Se intenta leer igualmente lo que haya guardado.
    }
  }

  const pending = pendingBlobs.get(url)
  if (pending) return pending

  const recent = recentBlobs.get(url)
  if (recent) {
    recentBlobs.delete(url)
    recentBlobs.set(url, recent)
    return recent
  }

  const cached = await readBlobFromCache(url)
  if (cached) {
    rememberRecentBlob(url, cached)
    markSyncCached(url)
    touchRecord(await readMeta(url)).catch(() => {})
    return cached
  }

  const stored = await runStore(BLOB_STORE, 'readonly', (store) =>
    store.get(url),
  )
  if (stored?.blob instanceof Blob) {
    rememberRecentBlob(url, stored.blob)
    markSyncCached(url)
    touchRecord(await readMeta(url)).catch(() => {})
    return stored.blob
  }

  const fallback = memoryBlobs.get(url)?.blob
  if (fallback) rememberRecentBlob(url, fallback)
  return fallback ?? null
}

/** True si el archivo ya está en la caché local (consulta IndexedDB). */
export async function hasChatMedia(url) {
  if (!isRemoteChatMediaUrl(url)) return false
  if (inFlight.has(url) || pendingBlobs.has(url) || recentBlobs.has(url)) {
    return true
  }
  if (memoryBlobs.has(url)) return true
  if (await readMeta(url)) return true

  const cache = await openMediaCache()
  if (cache) {
    try {
      const response = await cache.match(cacheKeyUrl(url))
      if (response) return true
    } catch {
      // Se comprueba IndexedDB como respaldo.
    }
  }

  const stored = await runStore(BLOB_STORE, 'readonly', (store) =>
    store.getKey(url),
  )
  return Boolean(stored)
}

function syncBlobForUrl(url) {
  return (
    pendingBlobs.get(url) ??
    recentBlobs.get(url) ??
    memoryBlobs.get(url)?.blob ??
    null
  )
}

/**
 * Devuelve (o crea sin retener) un ObjectURL síncrono si el Blob ya está en
 * memoria. Sirve para pintar el primer frame; el efecto del hook lo adopta
 * con su conteo de referencias y lo libera al desmontar.
 */
export function peekChatMediaUrlSync(url) {
  if (!isRemoteChatMediaUrl(url)) return ''
  const live = liveObjectUrls.get(url)
  if (live) return live.url

  const blob = syncBlobForUrl(url)
  if (!(blob instanceof Blob)) return ''

  try {
    const entry = { url: URL.createObjectURL(blob), refs: 0 }
    liveObjectUrls.set(url, entry)
    return entry.url
  } catch {
    return ''
  }
}

/**
 * Adquiere un ObjectURL de forma síncrona si el Blob ya está en memoria
 * (pendiente de escritura, recién leído o conservado como respaldo). Permite
 * pintar la imagen en el primer frame sin esperar a IndexedDB.
 */
export function acquireChatMediaUrlSync(url) {
  if (!isRemoteChatMediaUrl(url)) return null

  const blob = syncBlobForUrl(url)
  if (!(blob instanceof Blob)) return null
  return acquireChatMediaUrl(url, blob)
}

/**
 * Comparte un único ObjectURL entre todos los componentes que muestran el
 * mismo archivo. Se revoca automáticamente cuando el último consumidor lo
 * libera, para no retener medios pesados en memoria en gama baja.
 */
export function acquireChatMediaUrl(url, blob) {
  if (!url || !(blob instanceof Blob)) return null

  let entry = liveObjectUrls.get(url)

  if (!entry) {
    try {
      entry = { url: URL.createObjectURL(blob), refs: 0 }
    } catch {
      return null
    }

    liveObjectUrls.set(url, entry)
  }

  entry.refs += 1
  let released = false
  const liveUrl = entry.url

  return {
    url: liveUrl,
    release() {
      if (released) return
      released = true

      const current = liveObjectUrls.get(url)
      if (!current) return

      current.refs = Math.max(0, current.refs - 1)
      if (current.refs > 0) return

      URL.revokeObjectURL(current.url)
      liveObjectUrls.delete(url)
    },
  }
}

function schedulePrune() {
  if (pruneTimer || typeof window === 'undefined') return

  pruneTimer = window.setTimeout(() => {
    pruneTimer = 0
    pruneChatMedia().catch(() => {})
  }, PRUNE_DELAY_MS)
}

/**
 * Borra los archivos que ya no están en la caché y aplica el tope de espacio
 * con LRU (los usados hace más tiempo se eliminan primero).
 */
export async function pruneChatMedia({ limit } = {}) {
  const records = await readAllMeta()
  const cache = await openMediaCache()
  const cachedIds = new Set()

  if (cache) {
    try {
      const keys = await cache.keys()
      keys.forEach((key) => {
        const url = urlFromCacheKey(key.url)
        if (url) cachedIds.add(url)
      })
    } catch {
      // No se pudieron listar las entradas; se limpia solo lo conocido.
    }
  }

  const metaByUrl = new Map(records.map((record) => [record.url, record]))
  const knownUrls = new Set([...metaByUrl.keys(), ...cachedIds])
  const maxBytes = Number.isFinite(limit)
    ? limit
    : CHAT_MEDIA_CACHE_MAX_BYTES
  let totalBytes = 0
  const kept = []

  for (const url of knownUrls) {
    const record = metaByUrl.get(url) ?? null
    // Un archivo escribiéndose ahora mismo no se toca.
    if (inFlight.has(url) || pendingBlobs.has(url)) {
      totalBytes += Math.max(0, Number(record?.size) || 0)
      kept.push(record ?? { url, size: 0, lastAccess: now() })
      continue
    }

    if (!record) {
      // Entrada en Cache Storage sin metadatos: se descarta.
      await removeBlobFromCache(url)
      continue
    }

    totalBytes += Math.max(0, Number(record.size) || 0)
    kept.push(record)
  }

  // Quita del índice sincrónico lo que ya no existe.
  loadSyncIndex()
  for (const url of [...syncIndex]) {
    if (!knownUrls.has(url) && !inFlight.has(url) && !recentBlobs.has(url)) {
      unmarkSyncCached(url)
    }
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
    if (inFlight.has(record.url) || pendingBlobs.has(record.url)) continue

    totalBytes -= Math.max(0, Number(record.size) || 0)
    await removeStoredMedia(record.url)
  }
}

function schedulePrefetch() {
  if (prefetchScheduled) return
  prefetchScheduled = true

  const run = () => {
    prefetchScheduled = false

    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      // En segundo plano no gastamos batería ni datos; se retoma al volver.
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          if (prefetchQueue.length > 0) schedulePrefetch()
        }, 4000)
      }
      return
    }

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
          queuedPrefetch.delete(task.url)
          schedulePrefetch()
        })
    }
  }

  if (typeof window !== 'undefined' && window.requestIdleCallback) {
    window.requestIdleCallback(run, { timeout: PREFETCH_IDLE_TIMEOUT_MS })
    return
  }

  if (typeof window !== 'undefined') window.setTimeout(run, 0)
}

async function prefetchOne({ url, kind }) {
  if (queuedPrefetch.has(`active:${url}`)) return false
  queuedPrefetch.add(`active:${url}`)

  try {
    return await ensureChatMediaCached(url, { kind, mode: 'auto' })
  } finally {
    queuedPrefetch.delete(`active:${url}`)
  }
}

/**
 * Pone en cola la descarga en segundo plano de fotos y notas de voz recientes
 * para que estén disponibles sin conexión. Es idempotente y silenciosa.
 */
export function prefetchChatMedia(items) {
  if (!Array.isArray(items) || items.length === 0) return
  if (!isBrowserOnline()) return

  // Si el usuario activó el ahorro de datos, solo se cachea lo que abre.
  const connection =
    typeof navigator !== 'undefined' ? navigator.connection : null
  if (connection?.saveData) return

  loadSyncIndex()

  for (const item of items) {
    const url = String(item?.url ?? '').trim()
    if (!isRemoteChatMediaUrl(url)) continue

    const kind = normalizeKind(item?.kind)
    if (kind !== 'image' && kind !== 'audio') continue

    if (
      syncIndex.has(url) ||
      inFlight.has(url) ||
      recentBlobs.has(url) ||
      memoizedMeta.has(url) ||
      queuedPrefetch.has(url) ||
      queuedPrefetch.has(`active:${url}`)
    ) {
      continue
    }

    if (prefetchQueue.length >= PREFETCH_QUEUE_LIMIT) break

    queuedPrefetch.add(url)
    prefetchQueue.push({ url, kind })
  }

  if (prefetchQueue.length > 0) schedulePrefetch()
}

/** Borra toda la caché multimedia del chat (al cerrar sesión). */
export async function clearChatMediaCache() {
  syncIndexLoaded = true
  syncIndex.clear()
  memoizedMeta.clear()
  pendingBlobs.clear()
  inFlight.clear()
  memoryBlobs.clear()
  recentBlobs.clear()
  prefetchQueue.length = 0
  queuedPrefetch.clear()

  if (pruneTimer && typeof window !== 'undefined') {
    window.clearTimeout(pruneTimer)
    pruneTimer = 0
  }

  liveObjectUrls.forEach((entry) => {
    try {
      URL.revokeObjectURL(entry.url)
    } catch {
      // La URL ya estaba liberada.
    }
  })
  liveObjectUrls.clear()

  persistSyncIndex()

  const tasks = []

  if (typeof caches !== 'undefined') {
    tasks.push(
      caches
        .delete(CACHE_NAME)
        .catch(() => false),
    )
  }

  const database = await openDatabase()
  if (database) {
    for (const storeName of [META_STORE, BLOB_STORE]) {
      if (!database.objectStoreNames.contains(storeName)) continue

      tasks.push(
        new Promise((resolve) => {
          try {
            const transaction = database.transaction(storeName, 'readwrite')
            transaction.objectStore(storeName).clear()
            transaction.oncomplete = () => resolve(true)
            transaction.onerror = () => resolve(false)
            transaction.onabort = () => resolve(false)
          } catch {
            resolve(false)
          }
        }),
      )
    }
  }

  await Promise.allSettled(tasks)
}
