import { isBrowserOnline } from '../utils/network'

/**
 * Caché local ligera de imágenes remotas de la interfaz (avatares, banners y
 * miniaturas). Guarda los archivos en Cache Storage y un índice compacto en
 * localStorage para saber de forma síncrona qué imágenes ya están en el
 * teléfono. La segunda vez que se pinta un avatar se lee del teléfono sin
 * volver a depender de la red.
 *
 * Pensado para gama baja: cola con concurrencia 2, límite de tamaño por
 * archivo y número máximo de entradas; si Cache Storage no está disponible
 * se mantiene solo el mapa de ObjectURL en memoria.
 */

const CACHE_NAME = 'fiun-images-v1'
const CACHE_KEY_PREFIX = '/__fiun-image__/'
const INDEX_KEY = 'fiun-images-index-v1'
const MAX_INDEX_ENTRIES = 300
const MEMORY_URL_LIMIT = 80
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const PREFETCH_CONCURRENCY = 2
const PREFETCH_IDLE_TIMEOUT_MS = 1400

let cacheUnavailable = false
let indexLoaded = false
const cachedIndex = new Set()
const memoryObjectUrls = new Map()
const inFlight = new Map()
const queue = []
const queuedUrls = new Set()
let activePrefetchers = 0
let prefetchScheduled = false

function isRemoteImageUrl(url) {
  return /^https?:\/\//i.test(String(url ?? '').trim())
}

function cacheKeyUrl(url) {
  const origin =
    typeof location !== 'undefined' && location.origin
      ? location.origin
      : 'https://fiun.local'

  return `${origin}${CACHE_KEY_PREFIX}${encodeURIComponent(url)}`
}

function loadIndex() {
  if (indexLoaded || typeof window === 'undefined') return
  indexLoaded = true

  try {
    const raw = window.localStorage.getItem(INDEX_KEY)
    if (!raw) return

    const stored = JSON.parse(raw)
    if (!Array.isArray(stored)) return

    for (const url of stored) {
      if (isRemoteImageUrl(url)) cachedIndex.add(url)
    }
  } catch {
    // Sin almacenamiento o índice corrupto: la caché sigue funcionando.
  }
}

function persistIndex() {
  if (typeof window === 'undefined') return

  try {
    if (cachedIndex.size === 0) {
      window.localStorage.removeItem(INDEX_KEY)
      return
    }

    window.localStorage.setItem(INDEX_KEY, JSON.stringify([...cachedIndex]))
  } catch {
    // Cuota llena: el índice es solo una optimización.
  }
}

function markCached(url) {
  loadIndex()
  cachedIndex.delete(url)
  cachedIndex.add(url)

  while (cachedIndex.size > MAX_INDEX_ENTRIES) {
    const oldest = cachedIndex.values().next().value
    cachedIndex.delete(oldest)
    deleteFromCacheStorage(oldest).catch(() => {})
  }

  persistIndex()
}

function unmarkCached(url) {
  loadIndex()
  if (!cachedIndex.delete(url)) return
  persistIndex()
}

async function openImageCache() {
  if (cacheUnavailable) return null
  if (typeof caches === 'undefined') {
    cacheUnavailable = true
    return null
  }

  try {
    return await caches.open(CACHE_NAME)
  } catch {
    cacheUnavailable = true
    return null
  }
}

async function deleteFromCacheStorage(url) {
  const cache = await openImageCache()
  if (!cache) return
  try {
    await cache.delete(cacheKeyUrl(url))
  } catch {
    // La entrada ya no existe.
  }
}

function rememberObjectUrl(url, blob) {
  if (!url || !(blob instanceof Blob)) return ''

  const existing = memoryObjectUrls.get(url)
  if (existing) {
    memoryObjectUrls.delete(url)
    memoryObjectUrls.set(url, existing)
    return existing
  }

  let objectUrl = ''
  try {
    objectUrl = URL.createObjectURL(blob)
  } catch {
    return ''
  }

  memoryObjectUrls.set(url, objectUrl)

  while (memoryObjectUrls.size > MEMORY_URL_LIMIT) {
    const oldestKey = memoryObjectUrls.keys().next().value
    const oldestUrl = memoryObjectUrls.get(oldestKey)
    memoryObjectUrls.delete(oldestKey)
    if (oldestUrl) {
      try {
        URL.revokeObjectURL(oldestUrl)
      } catch {
        // La URL ya estaba liberada.
      }
    }
  }

  return objectUrl
}

/** ObjectURL en memoria ya resuelto para una imagen, si existe. */
export function getCachedImageUrlSync(url) {
  if (!isRemoteImageUrl(url)) return ''
  loadIndex()
  return memoryObjectUrls.get(url) || ''
}

/** True si la imagen ya está en memoria o marcada en la caché local. */
export function isImageCachedSync(url) {
  if (!isRemoteImageUrl(url)) return false
  loadIndex()
  return cachedIndex.has(url) || memoryObjectUrls.has(url)
}

/**
 * Guarda una imagen remota en la caché persistente. Se usa desde la cola de
 * precarga y nunca bloquea la interfaz.
 */
export async function cacheRemoteImage(url) {
  const cleanUrl = String(url ?? '').trim()
  if (!isRemoteImageUrl(cleanUrl)) return false

  loadIndex()
  if (cachedIndex.has(cleanUrl) || memoryObjectUrls.has(cleanUrl)) return true

  const existing = inFlight.get(cleanUrl)
  if (existing) return existing

  const job = (async () => {
    try {
      const response = await fetch(cleanUrl, {
        mode: 'cors',
        credentials: 'omit',
        cache: 'default',
      })

      if (!response?.ok) return false

      const type = String(response.headers.get('content-type') ?? '')
        .toLowerCase()
        .split(';')[0]
        .trim()

      if (type && !type.startsWith('image/')) return false

      const blob = await response.blob()
      if (!blob.size || blob.size > MAX_IMAGE_BYTES) return false

      const cache = await openImageCache()
      if (cache) {
        const mime = blob.type || type || 'image/jpeg'
        await cache.put(
          cacheKeyUrl(cleanUrl),
          new Response(blob, {
            headers: {
              'Content-Type': mime,
              'Content-Length': String(blob.size),
            },
          }),
        )
      }

      markCached(cleanUrl)
      return true
    } catch {
      return false
    } finally {
      inFlight.delete(cleanUrl)
      queuedUrls.delete(cleanUrl)
    }
  })()

  inFlight.set(cleanUrl, job)
  return job
}

/** Devuelve una URL local (ObjectURL) para una imagen cacheada, o ''. */
export async function readCachedImageUrl(url) {
  const cleanUrl = String(url ?? '').trim()
  if (!isRemoteImageUrl(cleanUrl)) return ''

  const memoryUrl = memoryObjectUrls.get(cleanUrl)
  if (memoryUrl) return memoryUrl

  const cache = await openImageCache()
  if (!cache) return ''

  try {
    const response = await cache.match(cacheKeyUrl(cleanUrl))
    if (!response) {
      unmarkCached(cleanUrl)
      return ''
    }

    const blob = await response.blob()
    if (!blob?.size) return ''
    return rememberObjectUrl(cleanUrl, blob)
  } catch {
    return ''
  }
}

function schedulePrefetch() {
  if (prefetchScheduled || typeof window === 'undefined') return
  prefetchScheduled = true

  const run = () => {
    prefetchScheduled = false

    while (activePrefetchers < PREFETCH_CONCURRENCY && queue.length > 0) {
      const url = queue.shift()
      if (!url) continue

      activePrefetchers += 1
      cacheRemoteImage(url)
        .catch(() => {})
        .finally(() => {
          activePrefetchers -= 1
          schedulePrefetch()
        })
    }
  }

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: PREFETCH_IDLE_TIMEOUT_MS })
    return
  }

  window.setTimeout(run, 0)
}

/** Encola la descarga silenciosa de una imagen para tenerla lista después. */
export function prefetchRemoteImage(url) {
  const cleanUrl = String(url ?? '').trim()
  if (!isRemoteImageUrl(cleanUrl)) return
  if (!isBrowserOnline()) return

  const connection =
    typeof navigator !== 'undefined' ? navigator.connection : null
  if (connection?.saveData) return

  loadIndex()
  if (
    cachedIndex.has(cleanUrl) ||
    memoryObjectUrls.has(cleanUrl) ||
    inFlight.has(cleanUrl) ||
    queuedUrls.has(cleanUrl)
  ) {
    return
  }

  queuedUrls.add(cleanUrl)
  queue.push(cleanUrl)
  schedulePrefetch()
}

/** Borra las imágenes locales al cerrar sesión. */
export async function clearImageCache() {
  indexLoaded = true
  cachedIndex.clear()
  inFlight.clear()
  queue.length = 0
  queuedUrls.clear()

  memoryObjectUrls.forEach((objectUrl) => {
    try {
      URL.revokeObjectURL(objectUrl)
    } catch {
      // La URL ya estaba liberada.
    }
  })
  memoryObjectUrls.clear()

  persistIndex()

  if (typeof caches !== 'undefined') {
    await caches.delete(CACHE_NAME).catch(() => false)
  }
}
