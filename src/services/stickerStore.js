import {
  CUSTOM_PACK_META,
  MAX_CUSTOM_STICKERS,
  MAX_INSTALLED_PACKS,
  MAX_SAVED_STICKERS,
  SAVED_PACK_META,
  STORE_PACK_SUGGESTIONS,
} from '../config/stickers'
import { isBrowserOnline } from '../utils/network'
import {
  cleanStickerLabel,
  extractWastickersWebpFiles,
  isAnimatedStickerFile,
  isImageFile,
  isWastickersFile,
  normalizeImageFile,
} from '../utils/stickerImport'

/**
 * Stickers de Fiun: tienda gratuita KLIPY, packs instalados y stickers propios.
 *
 * Pensado para teléfonos de gama baja:
 * - los packs base son WebP locales empaquetados con la app;
 * - los packs instalados guardan cada WebP en IndexedDB y solo su índice
 *   ligero en localStorage, así se usan sin conexión sin llenar localStorage;
 * - las imágenes se piden en tamaño `sm` (y vista previa `xs`) para gastar
 *   pocos datos y poca memoria;
 * - las descargas de un pack van en cola con concurrencia 2.
 */

const STATE_KEY = 'fiun-stickers-state-v1'
const CUSTOMER_KEY = 'fiun-klipy-customer-v1'
const DB_NAME = 'fiun-stickers-v1'
const DB_VERSION = 1
const BLOB_STORE = 'blobs'

const KLIPY_API_BASE = 'https://api.klipy.com/api/v1'
// La app key de KLIPY es pública por diseño (viaja en la ruta de la API).
// Se puede sobreescribir con VITE_KLIPY_APP_KEY en el archivo .env.
const KLIPY_FALLBACK_APP_KEY =
  'Y9qk261ZOzIZMj6Y8OYOMsDcK6we3rHfYOvgZX8rfAIHorqidaM5RjTD0gQfvdnY'
const KLIPY_APP_KEY = String(
  import.meta.env.VITE_KLIPY_APP_KEY ??
    import.meta.env.VITE_KLIPY_API_KEY ??
    '',
).trim() || KLIPY_FALLBACK_APP_KEY
const KLIPY_TIMEOUT_MS = 9000
const KLIPY_BLOB_TIMEOUT_MS = 14000
const API_CACHE_TTL_MS = 5 * 60 * 1000
const API_CACHE_MAX_ENTRIES = 24
const PACK_DOWNLOAD_CONCURRENCY = 2
const CUSTOM_STICKER_SIZE = 256
const SAVED_STICKER_MAX_SIDE = 256
const SAVED_STICKER_QUALITY = 0.84
const CUSTOM_FILE_MAX_BYTES = 20 * 1024 * 1024

let stateCache = null
let databasePromise = null
let persistRequested = false
const memoryBlobs = new Map()
const apiCache = new Map()

/**
 * Pide al sistema almacenamiento persistente (best-effort) para que Android
 * no borre los stickers guardados cuando el teléfono tenga poco espacio.
 */
function requestPersistentStickerStorage() {
  if (persistRequested) return
  persistRequested = true
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      Promise.resolve(navigator.storage.persist()).catch(() => {})
    }
  } catch {
    // Sin Storage API: IndexedDB sigue siendo local y persistente.
  }
}

function now() {
  return Date.now()
}

function clampText(value, max = 80) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

function safeRandom() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  } catch {
    // Sin crypto seguro: se usa un identificador local aleatorio.
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function getCustomerId() {
  try {
    const stored = window.localStorage.getItem(CUSTOMER_KEY)
    if (stored) return stored
    const created = `fiun_${safeRandom()}`
    window.localStorage.setItem(CUSTOMER_KEY, created)
    return created
  } catch {
    return 'fiun_local'
  }
}

/* -------------------------------------------------------------------------- */
/* Almacenamiento local (índice ligero + blobs WebP)                          */
/* -------------------------------------------------------------------------- */

function emptyState() {
  return { version: 1, packs: [], custom: [], saved: [] }
}

function sanitizeSticker(raw, packId) {
  if (!raw || typeof raw !== 'object') return null
  const blobKey = String(raw.blobKey ?? '').trim()
  const label = clampText(raw.label || 'Sticker')
  if (!blobKey) return null
  const slug = clampText(raw.slug || blobKey.replace(/^store:[^:]+:/, ''), 120)
  return {
    id: String(raw.id || `store:${packId}:${slug}`),
    blobKey,
    slug,
    label,
    width: Number(raw.width) || 0,
    height: Number(raw.height) || 0,
    source: 'klipy',
  }
}

function sanitizeCustom(raw) {
  if (!raw || typeof raw !== 'object') return null
  const blobKey = String(raw.blobKey ?? '').trim()
  if (!blobKey) return null
  return {
    id: String(raw.id || blobKey),
    blobKey,
    label: clampText(raw.label || 'Mi sticker'),
    addedAt: Number(raw.addedAt) || 0,
    width: CUSTOM_STICKER_SIZE,
    height: CUSTOM_STICKER_SIZE,
    source: 'custom',
  }
}

function sanitizeSaved(raw) {
  if (!raw || typeof raw !== 'object') return null
  const blobKey = String(raw.blobKey ?? '').trim()
  if (!blobKey) return null
  const source =
    raw.source === 'chat' || raw.source === 'import' || raw.source === 'share'
      ? raw.source
      : 'saved'
  return {
    id: String(raw.id || blobKey),
    blobKey,
    label: clampText(raw.label || 'Sticker guardado'),
    addedAt: Number(raw.addedAt) || 0,
    width: Number(raw.width) || SAVED_STICKER_MAX_SIDE,
    height: Number(raw.height) || SAVED_STICKER_MAX_SIDE,
    source,
  }
}

function sanitizeState(raw) {
  if (!raw || typeof raw !== 'object') return emptyState()
  const packs = []

  for (const pack of Array.isArray(raw.packs) ? raw.packs : []) {
    if (!pack || typeof pack !== 'object') continue
    const id = String(pack.id ?? '').trim()
    if (!id) continue
    const stickers = (Array.isArray(pack.stickers) ? pack.stickers : [])
      .map((sticker) => sanitizeSticker(sticker, id))
      .filter(Boolean)
      .slice(0, 36)
    if (stickers.length === 0) continue
    packs.push({
      id,
      title: clampText(pack.title || 'Pack', 40),
      icon: String(pack.icon || '🧩').slice(0, 8),
      source: 'store',
      query: clampText(pack.query || '', 60),
      addedAt: Number(pack.addedAt) || 0,
      stickers,
    })
  }

  const custom = (Array.isArray(raw.custom) ? raw.custom : [])
    .map(sanitizeCustom)
    .filter(Boolean)
    .slice(0, MAX_CUSTOM_STICKERS)

  const saved = (Array.isArray(raw.saved) ? raw.saved : [])
    .map(sanitizeSaved)
    .filter(Boolean)
    .slice(0, MAX_SAVED_STICKERS)

  return {
    version: 1,
    packs: packs.slice(0, MAX_INSTALLED_PACKS),
    custom,
    saved,
  }
}

export function getStickerState() {
  if (stateCache) return stateCache

  try {
    const raw = window.localStorage.getItem(STATE_KEY)
    stateCache = sanitizeState(raw ? JSON.parse(raw) : null)
  } catch {
    stateCache = emptyState()
  }

  return stateCache
}

function persistState(nextState) {
  stateCache = sanitizeState(nextState)
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(stateCache))
  } catch {
    // Si localStorage está lleno, el índice sigue vivo en memoria.
  }
  return stateCache
}

function openDatabase() {
  if (databasePromise) return databasePromise

  if (typeof indexedDB === 'undefined') {
    databasePromise = Promise.resolve(null)
    return databasePromise
  }

  databasePromise = new Promise((resolve) => {
    let request
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      resolve(null)
      return
    }

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })

  return databasePromise
}

async function idbGet(key) {
  const db = await openDatabase()
  if (!db) return memoryBlobs.get(key) ?? null

  try {
    return await new Promise((resolve) => {
      const tx = db.transaction(BLOB_STORE, 'readonly')
      const request = tx.objectStore(BLOB_STORE).get(key)
      request.onsuccess = () => resolve(request.result ?? null)
      request.onerror = () => resolve(null)
    })
  } catch {
    return memoryBlobs.get(key) ?? null
  }
}

async function idbPut(key, blob) {
  const db = await openDatabase()
  if (!db) {
    memoryBlobs.set(key, blob)
    return true
  }

  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(BLOB_STORE, 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
      tx.objectStore(BLOB_STORE).put(blob, key)
    })
    return true
  } catch {
    memoryBlobs.set(key, blob)
    return false
  }
}

async function idbDelete(key) {
  memoryBlobs.delete(key)
  const db = await openDatabase()
  if (!db) return

  try {
    await new Promise((resolve) => {
      const tx = db.transaction(BLOB_STORE, 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.objectStore(BLOB_STORE).delete(key)
    })
  } catch {
    // Borrar un blob es best-effort; el índice ya no lo referencia.
  }
}

/* -------------------------------------------------------------------------- */
/* Cliente KLIPY Sticker API                                                   */
/* -------------------------------------------------------------------------- */

function withTimeout(signal, timeoutMs) {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)

  const forwardAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', forwardAbort, { once: true })
  }

  return {
    signal: controller.signal,
    cleanup() {
      window.clearTimeout(timer)
      signal?.removeEventListener('abort', forwardAbort)
    },
  }
}

function pickKlipyFile(item) {
  const file = item?.file && typeof item.file === 'object' ? item.file : {}

  // Vista previa ligera: primero `xs` (unos pocos KB) y luego `sm`.
  const preview =
    file.xs?.webp ??
    file.sm?.webp ??
    file.xs?.png ??
    file.sm?.png ??
    file.md?.webp ??
    file.hd?.webp ??
    null

  // Envío / instalación: `sm` mantiene buena calidad con poco peso.
  const full =
    file.sm?.webp ??
    file.sm?.png ??
    file.md?.webp ??
    file.hd?.webp ??
    file.xs?.webp ??
    file.xs?.png ??
    null

  return { preview, full }
}

function mapKlipyItem(item) {
  if (!item || typeof item !== 'object') return null
  const { preview, full } = pickKlipyFile(item)
  if (!full?.url) return null

  const slug = clampText(item.slug || item.id || '', 120)
  if (!slug) return null
  const label = clampText(item.title || item.content_description || 'Sticker')

  return {
    id: `klipy:${slug}`,
    slug,
    label,
    source: 'klipy',
    url: full.url,
    previewUrl: preview?.url || full.url,
    width: Number(full.width) || 128,
    height: Number(full.height) || 128,
  }
}

function klipyUrl(resource, params) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const query = search.toString()
  return `${KLIPY_API_BASE}/${encodeURIComponent(KLIPY_APP_KEY)}/stickers/${resource}${query ? `?${query}` : ''}`
}

async function fetchKlipyJson(resource, params, { signal } = {}) {
  const url = klipyUrl(resource, {
    customer_id: getCustomerId(),
    locale: 'es',
    content_filter: 'high',
    format_filter: 'webp',
    ...params,
  })

  const cached = apiCache.get(url)
  if (cached && now() - cached.at < API_CACHE_TTL_MS) {
    return cached.items
  }

  if (!isBrowserOnline()) {
    throw new Error('Sin conexión a internet.')
  }

  const timeout = withTimeout(signal, KLIPY_TIMEOUT_MS)
  let payload

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: timeout.signal,
      cache: 'no-store',
    })

    if (!response.ok) {
      throw new Error(
        response.status === 429
          ? 'La tienda gratuita está recibiendo muchas solicitudes. Inténtalo en un momento.'
          : 'No se pudo conectar con la tienda KLIPY.',
      )
    }

    payload = await response.json()
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('La tienda KLIPY tardó demasiado en responder.')
    }
    throw error instanceof Error
      ? error
      : new Error('No se pudo conectar con la tienda KLIPY.')
  } finally {
    timeout.cleanup()
  }

  const rows = Array.isArray(payload?.data?.data) ? payload.data.data : []
  const items = rows.map(mapKlipyItem).filter(Boolean)

  if (apiCache.size >= API_CACHE_MAX_ENTRIES) {
    const oldestKey = apiCache.keys().next().value
    if (oldestKey) apiCache.delete(oldestKey)
  }
  apiCache.set(url, { at: now(), items })

  return items
}

/**
 * Página de stickers de KLIPY. Sin texto devuelve tendencias; con texto busca.
 * Devuelve elementos ya normalizados y con URLs `webp` ligeras.
 */
export async function fetchKlipyStickers({
  query = '',
  page = 1,
  perPage = 24,
  signal,
} = {}) {
  const cleanQuery = clampText(query, 60)
  const safePerPage = Math.min(Math.max(Number(perPage) || 24, 8), 30)
  const resource = cleanQuery ? 'search' : 'trending'
  const items = await fetchKlipyJson(
    resource,
    {
      page: Math.max(1, Number(page) || 1),
      per_page: safePerPage,
      q: cleanQuery || undefined,
    },
    { signal },
  )

  return {
    items,
    hasMore: items.length >= safePerPage,
  }
}

async function downloadBlob(url, { signal } = {}) {
  if (!url) throw new Error('El sticker no tiene archivo.')
  const timeout = withTimeout(signal, KLIPY_BLOB_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      signal: timeout.signal,
    })
    if (!response.ok) throw new Error('No se pudo descargar el sticker.')
    const blob = await response.blob()
    if (!blob || blob.size === 0) throw new Error('El sticker llegó vacío.')
    if (!blob.type || !blob.type.startsWith('image/')) {
      return new Blob([blob], { type: 'image/webp' })
    }
    return blob
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('La descarga del sticker tardó demasiado.')
    }
    throw error instanceof Error
      ? error
      : new Error('No se pudo descargar el sticker.')
  } finally {
    timeout.cleanup()
  }
}

/* -------------------------------------------------------------------------- */
/* Packs instalados y stickers propios                                        */
/* -------------------------------------------------------------------------- */

export function findStorePack(packId) {
  return getStickerState().packs.find((pack) => pack.id === packId) ?? null
}

export function isStorePackInstalled(packId) {
  return Boolean(findStorePack(packId))
}

export async function installStorePack(suggestion, { onProgress, signal } = {}) {
  const meta =
    STORE_PACK_SUGGESTIONS.find((item) => item.id === suggestion?.id) ??
    suggestion
  if (!meta?.id || !meta?.query) {
    throw new Error('Pack de tienda no válido.')
  }

  const state = getStickerState()
  const existing = state.packs.find((pack) => pack.id === meta.id)
  if (existing) return existing

  if (state.packs.length >= MAX_INSTALLED_PACKS) {
    throw new Error(
      `Puedes instalar hasta ${MAX_INSTALLED_PACKS} packs. Quita uno antes de instalar otro.`,
    )
  }

  const limit = Math.min(Math.max(Number(meta.stickers) || 8, 8), 12)
  const { items } = await fetchKlipyStickers({
    query: meta.query,
    page: 1,
    perPage: limit,
    signal,
  })

  if (items.length === 0) {
    throw new Error('La tienda no devolvió stickers para este pack.')
  }

  const candidates = items.slice(0, limit)
  const downloaded = new Array(candidates.length).fill(null)
  let cursor = 0
  let done = 0
  onProgress?.({ done: 0, total: candidates.length })

  async function worker() {
    while (cursor < candidates.length) {
      const index = cursor
      cursor += 1
      const item = candidates[index]
      try {
        const blob = await downloadBlob(item.url, { signal })
        const blobKey = `store:${meta.id}:${item.slug}`
        await idbPut(blobKey, blob)
        downloaded[index] = {
          id: `store:${meta.id}:${item.slug}`,
          blobKey,
          slug: item.slug,
          label: item.label,
          width: item.width,
          height: item.height,
          source: 'klipy',
        }
      } catch {
        downloaded[index] = null
      }
      done += 1
      onProgress?.({ done, total: candidates.length })
    }
  }

  const workers = []
  for (let index = 0; index < PACK_DOWNLOAD_CONCURRENCY; index += 1) {
    workers.push(worker())
  }
  await Promise.all(workers)

  const stickers = downloaded.filter(Boolean)
  if (stickers.length === 0) {
    throw new Error('No se pudo descargar el pack. Revisa tu conexión.')
  }

  const pack = {
    id: meta.id,
    title: clampText(meta.title || 'Pack', 40),
    icon: String(meta.icon || '🧩').slice(0, 8),
    source: 'store',
    query: meta.query,
    addedAt: now(),
    stickers,
  }

  const latest = getStickerState()
  const next = {
    version: 1,
    packs: [pack, ...latest.packs.filter((item) => item.id !== pack.id)].slice(
      0,
      MAX_INSTALLED_PACKS,
    ),
    custom: latest.custom,
    saved: latest.saved,
  }
  persistState(next)
  return pack
}

export async function uninstallStorePack(packId) {
  const state = getStickerState()
  const pack = state.packs.find((item) => item.id === packId)
  if (!pack) return state

  const next = persistState({
    ...state,
    packs: state.packs.filter((item) => item.id !== packId),
  })

  for (const sticker of pack.stickers) {
    await idbDelete(sticker.blobKey)
  }
  return next
}

function stickerMimeForFile(file) {
  const type = String(file?.type ?? '').toLowerCase().split(';')[0].trim()
  if (type === 'image/gif' || type === 'image/webp' || type === 'image/png') {
    return type
  }
  const name = String(file?.name ?? '').toLowerCase()
  if (name.endsWith('.gif')) return 'image/gif'
  if (name.endsWith('.png')) return 'image/png'
  if (name.endsWith('.webp')) return 'image/webp'
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg'
  return type || 'image/webp'
}

function extensionForStickerMime(mime, fallbackName = '') {
  const type = String(mime ?? '').toLowerCase()
  if (type.includes('gif')) return 'gif'
  if (type.includes('png')) return 'png'
  if (type.includes('jpeg') || type.includes('jpg')) return 'jpg'
  if (type.includes('webp')) return 'webp'
  const name = String(fallbackName ?? '')
  const dot = name.lastIndexOf('.')
  if (dot > 0 && dot < name.length - 1) {
    const ext = name.slice(dot + 1).toLowerCase()
    if (/^[a-z0-9]{2,5}$/.test(ext)) return ext
  }
  return 'webp'
}

/**
 * Conserva intacto un GIF o WebP animado: mismos bytes, mismo content-type.
 * Se envuelve en un File para que el nombre y el MIME real viajen al backend.
 */
function preserveAnimatedStickerFile(file, fallbackName = 'sticker') {
  const mime = stickerMimeForFile(file)
  const extension = extensionForStickerMime(mime, file?.name || fallbackName)
  const base =
    cleanStickerLabel(file?.name || fallbackName, fallbackName) || fallbackName
  const name = String(file?.name ?? '').trim() || `${base}.${extension}`
  try {
    return new File([file], name, {
      type: mime,
      lastModified: file?.lastModified ?? Date.now(),
    })
  } catch {
    try {
      file.type = mime
      file.name = name
    } catch {
      // Blob sin propiedades mutables: se devuelve tal cual.
    }
    return file
  }
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo leer la imagen elegida.'))
    }
    image.src = url
  })
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality)
  })
}

async function renderCustomStickerBlob(file) {
  if (!file || !String(file.type ?? '').startsWith('image/')) {
    throw new Error('Elige una foto o una imagen compatible.')
  }
  if (file.size > CUSTOM_FILE_MAX_BYTES) {
    throw new Error('La imagen es demasiado grande. Elige una más ligera.')
  }

  // Un GIF o WebP animado se guarda intacto para no perder la animación.
  if (await isAnimatedStickerFile(file)) {
    return preserveAnimatedStickerFile(file, 'sticker')
  }

  const image = await loadImageElement(file)
  const sourceWidth = image.naturalWidth || image.width
  const sourceHeight = image.naturalHeight || image.height
  if (!sourceWidth || !sourceHeight) {
    throw new Error('La imagen elegida no es válida.')
  }

  const side = Math.min(sourceWidth, sourceHeight)
  const sx = Math.floor((sourceWidth - side) / 2)
  const sy = Math.floor((sourceHeight - side) / 2)
  const canvas = document.createElement('canvas')
  canvas.width = CUSTOM_STICKER_SIZE
  canvas.height = CUSTOM_STICKER_SIZE
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Este dispositivo no puede crear stickers.')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.clearRect(0, 0, CUSTOM_STICKER_SIZE, CUSTOM_STICKER_SIZE)
  context.drawImage(
    image,
    sx,
    sy,
    side,
    side,
    0,
    0,
    CUSTOM_STICKER_SIZE,
    CUSTOM_STICKER_SIZE,
  )

  let blob = await canvasToBlob(canvas, 'image/webp', 0.84)
  if (!blob) blob = await canvasToBlob(canvas, 'image/png')
  if (!blob) throw new Error('No se pudo crear el sticker.')
  return blob
}

export async function saveCustomSticker(file, { label = '' } = {}) {
  const state = getStickerState()
  if (state.custom.length >= MAX_CUSTOM_STICKERS) {
    throw new Error(
      `Puedes guardar hasta ${MAX_CUSTOM_STICKERS} stickers propios. Borra alguno para añadir otro.`,
    )
  }

  const blob = await renderCustomStickerBlob(file)
  const id = `custom_${safeRandom()}`
  const blobKey = `custom:${id}`
  await idbPut(blobKey, blob)

  const sticker = {
    id,
    blobKey,
    label: clampText(label) || 'Mi sticker',
    addedAt: now(),
    width: CUSTOM_STICKER_SIZE,
    height: CUSTOM_STICKER_SIZE,
    source: 'custom',
  }

  const latest = getStickerState()
  const next = persistState({
    version: 1,
    packs: latest.packs,
    custom: [sticker, ...latest.custom].slice(0, MAX_CUSTOM_STICKERS),
    saved: latest.saved,
  })

  return { sticker, state: next }
}

export async function deleteCustomSticker(stickerId) {
  const state = getStickerState()
  const target = state.custom.find((item) => item.id === stickerId)
  if (!target) return state
  const next = persistState({
    ...state,
    custom: state.custom.filter((item) => item.id !== stickerId),
  })
  await idbDelete(target.blobKey)
  return next
}

/**
 * Convierte una imagen o sticker (de un chat, Facebook, TikTok, galería…)
 * en un WebP ligero de máximo 256 px por lado, sin recortar su proporción y
 * conservando la transparencia. Si el WebView no codifica WebP usa PNG.
 */
async function renderSavedStickerBlob(file) {
  if (!file || typeof file !== 'object' || !file.size) {
    throw new Error('Elige una imagen o sticker compatible.')
  }
  if (file.type && !String(file.type).startsWith('image/')) {
    throw new Error('Elige una imagen o sticker compatible.')
  }
  if (file.size > CUSTOM_FILE_MAX_BYTES) {
    throw new Error('La imagen es demasiado grande. Elige una más ligera.')
  }

  // GIF y WebP animados: se preservan íntegros (sin canvas ni createImageBitmap).
  if (await isAnimatedStickerFile(file)) {
    const preserved = preserveAnimatedStickerFile(file, 'sticker')
    return {
      blob: preserved,
      width: SAVED_STICKER_MAX_SIDE,
      height: SAVED_STICKER_MAX_SIDE,
    }
  }

  const image = await loadImageElement(file)
  const sourceWidth = image.naturalWidth || image.width
  const sourceHeight = image.naturalHeight || image.height
  if (!sourceWidth || !sourceHeight) {
    throw new Error('La imagen elegida no es válida.')
  }

  const scale = Math.min(
    1,
    SAVED_STICKER_MAX_SIDE / Math.max(sourceWidth, sourceHeight),
  )
  const width = Math.max(1, Math.round(sourceWidth * scale))
  const height = Math.max(1, Math.round(sourceHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Este dispositivo no puede guardar stickers.')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.clearRect(0, 0, width, height)
  context.drawImage(image, 0, 0, width, height)

  let blob = await canvasToBlob(canvas, 'image/webp', SAVED_STICKER_QUALITY)
  if (!blob) blob = await canvasToBlob(canvas, 'image/png')
  if (!blob) throw new Error('No se pudo guardar el sticker.')
  return { blob, width, height }
}

/**
 * Guarda en «Guardados» un sticker recibido en el chat o importado desde el
 * almacenamiento del teléfono. El WebP vive en IndexedDB y el índice ligero
 * en localStorage, igual que los packs instalados.
 */
export async function saveSavedSticker(file, { label = '', source = 'import' } = {}) {
  const state = getStickerState()
  if (state.saved.length >= MAX_SAVED_STICKERS) {
    throw new Error(
      `Puedes guardar hasta ${MAX_SAVED_STICKERS} stickers. Borra alguno antes de añadir otro.`,
    )
  }

  requestPersistentStickerStorage()

  const { blob, width, height } = await renderSavedStickerBlob(file)
  const id = `saved_${safeRandom()}`
  const blobKey = `saved:${id}`
  await idbPut(blobKey, blob)

  const sticker = {
    id,
    blobKey,
    label: clampText(label) || 'Sticker guardado',
    addedAt: now(),
    width,
    height,
    source:
      source === 'chat' ? 'chat' : source === 'share' ? 'share' : 'import',
    // El sticker quedó persistido en el teléfono; ya no depende de la red.
  }

  const latest = getStickerState()
  const next = persistState({
    ...latest,
    saved: [sticker, ...latest.saved].slice(0, MAX_SAVED_STICKERS),
  })

  return { sticker, state: next }
}

/**
 * Convierte una imagen pegada en un archivo WebP ligero listo para enviar
 * como sticker en el chat (máximo 256 px por lado).
 */
export async function prepareStickerFile(file, { label = 'Sticker' } = {}) {
  const { blob } = await renderSavedStickerBlob(file)
  const type = blob.type || 'image/webp'
  const extension = extensionForStickerMime(type, blob.name)
  const base =
    cleanStickerLabel(label, 'sticker').replace(/\s+/g, '-').toLowerCase() ||
    'sticker'
  const name = `${base}.${extension}`
  try {
    return new File([blob], name, { type })
  } catch {
    try {
      blob.name = name
    } catch {
      // Blob sin nombre: se envía igualmente.
    }
    return blob
  }
}

/**
 * Importa varios archivos a «Guardados»:
 * - imágenes/WebP sueltos (se optimizan a WebP ligero)
 * - packs `.wastickers` (se extrae y optimiza un `.webp` cada vez)
 *
 * Devuelve un resumen para mostrar el resultado al usuario.
 */
export async function importStickerFiles(
  files,
  { onProgress, defaultLabel = '' } = {},
) {
  const list = Array.from(files ?? [])
  const totalFiles = list.length
  let imported = 0
  let skipped = 0
  let failed = 0
  let full = false
  let lastError = ''
  let processed = 0

  const fullMessage = `Puedes guardar hasta ${MAX_SAVED_STICKERS} stickers. Borra alguno antes de añadir otro.`

  function report(extra = {}) {
    onProgress?.({
      imported,
      processed,
      total: totalFiles,
      ...extra,
    })
  }

  for (const file of list) {
    if (!file) continue

    if (isWastickersFile(file)) {
      try {
        let sawEntry = false
        for await (const entry of extractWastickersWebpFiles(file)) {
          sawEntry = true
          if (getStickerState().saved.length >= MAX_SAVED_STICKERS) {
            full = true
            lastError = fullMessage
            break
          }
          try {
            await saveSavedSticker(entry.file, {
              label:
                cleanStickerLabel(entry.name, defaultLabel || 'Sticker') ||
                'Sticker importado',
              source: 'import',
            })
            imported += 1
          } catch (error) {
            const message =
              error?.message || 'No se pudo importar un sticker del pack.'
            if (message.includes(`hasta ${MAX_SAVED_STICKERS} stickers`)) {
              full = true
              lastError = message
              break
            }
            failed += 1
            lastError = message
          }
          report({ current: entry.name, phase: 'pack' })
        }
        if (!sawEntry && !full) {
          failed += 1
          lastError = 'El pack no contiene stickers .webp compatibles.'
        }
      } catch (error) {
        failed += 1
        lastError = error?.message || 'No se pudo leer el pack .wastickers.'
      }
    } else if (isImageFile(file)) {
      const imageFile = normalizeImageFile(file)
      if (!imageFile) {
        skipped += 1
        lastError = 'Elige imágenes WebP/PNG/GIF/JPG o packs .wastickers.'
      } else if (getStickerState().saved.length >= MAX_SAVED_STICKERS) {
        full = true
        lastError = fullMessage
      } else {
        try {
          const label =
            defaultLabel ||
            cleanStickerLabel(file.name, 'Sticker importado') ||
            'Sticker importado'
          await saveSavedSticker(imageFile, { label, source: 'import' })
          imported += 1
        } catch (error) {
          const message = error?.message || 'No se pudo importar la imagen.'
          if (message.includes(`hasta ${MAX_SAVED_STICKERS} stickers`)) {
            full = true
            lastError = message
          } else {
            failed += 1
            lastError = message
          }
        }
      }
    } else {
      skipped += 1
      lastError =
        'Elige imágenes WebP/PNG/GIF/JPG o packs de WhatsApp (.wastickers).'
    }

    processed += 1
    report({ phase: 'file' })
    if (full) break
  }

  return {
    imported,
    skipped,
    failed,
    full,
    lastError,
    processed,
    total: totalFiles,
  }
}

export async function deleteSavedSticker(stickerId) {
  const state = getStickerState()
  const target = state.saved.find((item) => item.id === stickerId)
  if (!target) return state
  const next = persistState({
    ...state,
    saved: state.saved.filter((item) => item.id !== stickerId),
  })
  await idbDelete(target.blobKey)
  return next
}

/**
 * Convierte metadatos de packs/custom en stickers listos para pintar. Los que
 * ya son locales (packs base) se devuelven tal cual; los instalados leen su
 * WebP de IndexedDB y crean un object URL temporal.
 */
export async function hydrateSticker(sticker) {
  if (sticker.url) return sticker
  const blob = sticker.blobKey ? await idbGet(sticker.blobKey) : null
  if (!blob) return { ...sticker, missing: true, url: '', previewUrl: '' }

  const url = URL.createObjectURL(blob)
  return {
    ...sticker,
    url,
    previewUrl: url,
    width: sticker.width || 256,
    height: sticker.height || 256,
    hydrated: true,
  }
}

export async function hydrateStickers(stickers) {
  const list = Array.isArray(stickers) ? stickers : []
  const hydrated = []
  // De a poco para no bloquear el hilo principal en teléfonos lentos.
  for (const sticker of list) {
    hydrated.push(await hydrateSticker(sticker))
  }
  return hydrated
}

/** Devuelve un File listo para enviar/almacenar desde un sticker elegido. */
export async function getStickerFile(sticker) {
  if (!sticker) throw new Error('Sticker no válido.')
  if (sticker.file instanceof File) return sticker.file

  let blob = null
  const isFolderSticker = sticker.source === 'folder' || sticker.folder
  if (sticker.blobKey) {
    blob = await idbGet(sticker.blobKey)
  }
  if (!blob && sticker.url) {
    if (isFolderSticker) {
      // La carpeta vinculada ya entrega un archivo local con su MIME real.
      const response = await fetch(sticker.url)
      if (!response.ok) throw new Error('No se pudo leer el sticker.')
      blob = await response.blob()
    } else {
      if (!isBrowserOnline()) {
        throw new Error('Sin conexión. Este sticker aún no está guardado.')
      }
      blob = await downloadBlob(sticker.url)
    }
  }
  if (!blob) throw new Error('No se pudo preparar el sticker.')

  const blobType = String(blob.type ?? '').toLowerCase()
  const type =
    (isFolderSticker && sticker.mimeType) ||
    (blobType.startsWith('image/') ? blobType : '') ||
    sticker.mimeType ||
    'image/webp'
  const extension = extensionForStickerMime(type, sticker.name)
  const baseName =
    cleanStickerLabel(sticker.name || sticker.label, 'sticker')
      .replace(/\s+/g, '-')
      .toLowerCase() || 'sticker'
  const name = sticker.name || `${baseName}.${extension}`
  try {
    return new File([blob], name, { type })
  } catch {
    // WebViews antiguos sin constructor File: se devuelve el Blob enriquecido.
    blob.name = name
    try {
      Object.defineProperty(blob, 'type', {
        value: type,
        configurable: true,
      })
    } catch {
      // El Blob conserva su tipo original si no se puede redefinir.
    }
    return blob
  }
}

export function buildCustomPack(state = getStickerState()) {
  if (!Array.isArray(state.custom) || state.custom.length === 0) return null
  return {
    ...CUSTOM_PACK_META,
    builtIn: false,
    removable: false,
    stickers: state.custom.map((sticker) => ({
      ...sticker,
      id: sticker.id,
      packId: CUSTOM_PACK_META.id,
      local: false,
    })),
  }
}

export function buildSavedPack(state = getStickerState()) {
  return {
    ...SAVED_PACK_META,
    builtIn: false,
    removable: false,
    stickers: (Array.isArray(state.saved) ? state.saved : []).map(
      (sticker) => ({
        ...sticker,
        id: sticker.id,
        packId: SAVED_PACK_META.id,
        packTitle: SAVED_PACK_META.title,
        packIcon: SAVED_PACK_META.icon,
        local: false,
      }),
    ),
  }
}

/** Busca stickers locales (packs base, instalados y propios) por texto. */
export function searchLocalStickers(
  query,
  basePacks,
  state = getStickerState(),
) {
  const terms = normalizeSearch(query)
    .split(/\s+/)
    .filter(Boolean)
  const all = []

  for (const pack of basePacks) {
    for (const sticker of pack.stickers) {
      all.push({
        ...sticker,
        packId: pack.id,
        packTitle: pack.title,
        packIcon: pack.icon,
      })
    }
  }

  for (const pack of state.packs) {
    for (const sticker of pack.stickers) {
      all.push({
        ...sticker,
        packId: pack.id,
        packTitle: pack.title,
        packIcon: pack.icon,
      })
    }
  }

  for (const sticker of state.saved ?? []) {
    all.push({
      ...sticker,
      id: sticker.id,
      packId: SAVED_PACK_META.id,
      packTitle: SAVED_PACK_META.title,
      packIcon: SAVED_PACK_META.icon,
    })
  }

  for (const sticker of state.custom) {
    all.push({
      ...sticker,
      id: sticker.id,
      packId: CUSTOM_PACK_META.id,
      packTitle: CUSTOM_PACK_META.title,
      packIcon: CUSTOM_PACK_META.icon,
    })
  }

  if (terms.length === 0) return all

  return all.filter((sticker) => {
    const haystack = normalizeSearch(
      [
        sticker.label,
        sticker.packTitle,
        sticker.packIcon,
        ...(Array.isArray(sticker.keywords) ? sticker.keywords : []),
      ].join(' '),
    )
    return terms.every((term) => haystack.includes(term))
  })
}

function normalizeSearch(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñü\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
