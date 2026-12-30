import { Capacitor, registerPlugin } from '@capacitor/core'

const NativeFiunShare = registerPlugin('FiunShare')

/** Comparte una imagen con URI FileProvider generada en Android. */
export function shareImageWithNativePlugin(payload) {
  return NativeFiunShare.shareImage(payload)
}

const WEB_SHARE_CACHE = 'fiun-share-v1'
const WEB_SHARE_PREFIX = '__fiun_share__/'

const MIME_BY_EXTENSION = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  qt: 'video/quicktime',
  ogv: 'video/ogg',
  ogg: 'video/ogg',
  '3gp': 'video/3gpp',
  mkv: 'video/x-matroska',
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function extensionFromName(name) {
  const clean = String(name ?? '').trim()
  const dot = clean.lastIndexOf('.')
  if (dot < 0 || dot === clean.length - 1) return ''
  return clean.slice(dot + 1).toLowerCase()
}

function guessMimeFromName(name) {
  return MIME_BY_EXTENSION[extensionFromName(name)] ?? ''
}

function normalizeFile(file) {
  if (!file) return null

  let type = cleanText(file.type).toLowerCase().split(';')[0].trim()
  if (!type || type === '*/*' || type === 'application/octet-stream') {
    type = guessMimeFromName(file.name) || type
  }

  const name = cleanText(file.name) || `archivo-${Date.now()}`

  if (type && type !== file.type) {
    try {
      return new File([file], name, {
        type,
        lastModified: file.lastModified ?? Date.now(),
      })
    } catch {
      return file
    }
  }

  return file
}

function isSupportedFile(file) {
  const type = String(file?.type ?? '').toLowerCase()
  return type.startsWith('image/') || type.startsWith('video/')
}

/**
 * Texto final que se envía en el chat: conserva el texto original y añade el
 * enlace solo cuando no viene ya incluido.
 */
export function composeShareBody(share) {
  const text = cleanText(share?.text)
  const url = cleanText(share?.url)

  if (!url) return text
  if (!text) return url
  if (text.includes(url)) return text

  return `${text}\n${url}`
}

const CONVERSION_CARD_NAME = /^fiun-cambio\./i
const CONVERSION_CARD_VALUE = /(?:→|->)\s*Bs\.\s*[\d.,]+/i
const CONVERSION_CARD_RATE = /Tasa:\s*1\s+(?:USD|EUR|USDT)\s*=\s*Bs\./i

/**
 * Detecta la tarjeta PNG del conversor de divisas compartida desde Fiun.
 * Debe enviarse como imagen con pie de foto, nunca como sticker.
 */
export function isCurrencyConversionShare(share) {
  const files = Array.isArray(share?.files) ? share.files : []
  if (files.length === 0) return false

  const allImages = files.every((file) =>
    String(file?.type ?? '').toLowerCase().startsWith('image/'),
  )
  if (!allImages) return false

  const hasCardName = files.some((file) =>
    CONVERSION_CARD_NAME.test(String(file?.name ?? '').trim()),
  )
  const body = composeShareBody(share)
  const hasLegend =
    CONVERSION_CARD_VALUE.test(body) && CONVERSION_CARD_RATE.test(body)

  return hasCardName || hasLegend
}

function buildSharePayload({
  id,
  source,
  title,
  text,
  url,
  mimeType,
  files,
}) {
  const cleanedFiles = (files ?? [])
    .map(normalizeFile)
    .filter((file) => file && file.size > 0 && isSupportedFile(file))

  const cleanedTitle = cleanText(title)
  const cleanedText = cleanText(text)
  const cleanedUrl = cleanText(url)

  const fallbackText =
    !cleanedText && !cleanedUrl && cleanedFiles.length === 0
      ? cleanedTitle
      : ''

  const body = composeShareBody({
    text: cleanedText || fallbackText,
    url: cleanedUrl,
  })

  if (!body && cleanedFiles.length === 0) return null

  return {
    id: id || `share_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    source,
    title: cleanedTitle,
    text: cleanedText || fallbackText,
    url: cleanedUrl,
    body,
    mimeType:
      cleanText(mimeType) ||
      cleanedFiles[0]?.type ||
      (cleanedUrl ? 'text/uri-list' : 'text/plain'),
    files: cleanedFiles,
    createdAt: Date.now(),
  }
}

async function buildNativePayload(raw) {
  const files = []

  for (const item of Array.isArray(raw?.files) ? raw.files : []) {
    if (!item?.uri) continue

    const response = await fetch(Capacitor.convertFileSrc(item.uri))
    if (!response.ok) continue

    const blob = await response.blob()
    if (!blob.size) continue

    const sharedType = cleanText(item.mimeType)
      .toLowerCase()
      .split(';')[0]
      .trim()
    const blobType = String(blob.type ?? '')
      .toLowerCase()
      .split(';')[0]
      .trim()
    const type =
      sharedType && !sharedType.includes('*') && sharedType !== 'application/octet-stream'
        ? sharedType
        : blobType && blobType !== 'application/octet-stream'
          ? blobType
          : guessMimeFromName(item.name) || 'application/octet-stream'

    files.push(
      new File([blob], cleanText(item.name) || `archivo-${files.length + 1}`, {
        type,
        lastModified: Date.now(),
      }),
    )
  }

  return buildSharePayload({
    id: raw?.id,
    source: 'android',
    title: raw?.title,
    text: raw?.text,
    url: '',
    mimeType: raw?.mimeType,
    files,
  })
}

async function getActiveServiceWorkerRegistration() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null
  }

  try {
    const registration = await navigator.serviceWorker.getRegistration()
    return registration?.active ? registration : null
  } catch {
    return null
  }
}

async function consumeWebShare() {
  if (typeof window === 'undefined' || !('caches' in window)) return null

  const registration = await getActiveServiceWorkerRegistration()
  if (!registration) return null

  const scope = registration.scope
  const prefix = `${scope}${WEB_SHARE_PREFIX}`

  let cache

  try {
    cache = await caches.open(WEB_SHARE_CACHE)
  } catch {
    return null
  }

  const metaKey = `${prefix}meta`
  const metaResponse = await cache.match(metaKey)
  if (!metaResponse) return null

  const files = []
  let meta = null

  try {
    meta = await metaResponse.json()

    for (const fileMeta of Array.isArray(meta?.files) ? meta.files : []) {
      const response = await cache.match(fileMeta.key)
      if (!response) continue

      const blob = await response.blob()
      if (!blob.size) continue

      const type =
        cleanText(fileMeta.type) ||
        blob.type ||
        guessMimeFromName(fileMeta.name) ||
        'application/octet-stream'

      files.push(
        new File([blob], cleanText(fileMeta.name) || 'archivo', {
          type,
          lastModified: Date.now(),
        }),
      )
    }
  } catch {
    meta = null
  } finally {
    try {
      const keys = await cache.keys()
      await Promise.all(
        keys
          .filter((key) => key.url.startsWith(prefix))
          .map((key) => cache.delete(key)),
      )
    } catch {
      // Si la caché ya no está disponible, no hay nada que limpiar.
    }
  }

  if (!meta) return null

  return buildSharePayload({
    id: meta.id,
    source: 'web',
    title: meta.title,
    text: meta.text,
    url: meta.url,
    mimeType: meta.mimeType,
    files,
  })
}

function cleanupShareTargetUrl() {
  try {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('share-target')) return

    url.searchParams.delete('share-target')
    window.history.replaceState(
      window.history.state,
      '',
      `${url.pathname}${url.search}${url.hash}`,
    )
  } catch {
    // La URL puede no ser válida en entornos de prueba.
  }
}

const shareListeners = new Set()
const queuedShares = []
let shareWatcherStarted = false
let nativeHandle = null
let checkingNative = false
let nativeQueued = false
let checkingWeb = false
let webQueued = false

function deliverShare(payload) {
  if (!payload) return

  if (shareListeners.size === 0) {
    queuedShares.push(payload)
    return
  }

  for (const listener of [...shareListeners]) {
    try {
      listener(payload)
    } catch {
      // Un listener con error no debe bloquear al resto.
    }
  }
}

async function checkNativeShare() {
  if (checkingNative) {
    nativeQueued = true
    return
  }

  checkingNative = true

  try {
    do {
      nativeQueued = false

      const raw = await NativeFiunShare.getPendingShare()
      if (raw?.available) {
        const payload = await buildNativePayload(raw)
        deliverShare(payload)
      }
    } while (nativeQueued)
  } catch (error) {
    console.warn('No se pudo leer el contenido compartido.', error)
  } finally {
    checkingNative = false
  }
}

async function checkWebShare() {
  if (checkingWeb) {
    webQueued = true
    return
  }

  checkingWeb = true

  try {
    do {
      webQueued = false

      const payload = await consumeWebShare()
      deliverShare(payload)
    } while (webQueued)
  } catch {
    // Si la caché no está disponible se ignora este intento.
  } finally {
    checkingWeb = false
    cleanupShareTargetUrl()
  }
}

function handleServiceWorkerMessage(event) {
  if (event?.data?.type === 'fiun-share-target') checkWebShare()
}

function handleWebFocus() {
  checkWebShare()
}

function handleVisibilityChange() {
  if (document.visibilityState === 'visible') checkWebShare()
}

function startShareWatcher() {
  if (shareWatcherStarted || typeof window === 'undefined') return
  shareWatcherStarted = true

  if (Capacitor.isNativePlatform()) {
    try {
      Promise.resolve(
        NativeFiunShare.addListener('shareReceived', () => {
          checkNativeShare()
        }),
      )
        .then((handle) => {
          if (shareListeners.size === 0) {
            try {
              handle?.remove?.()
            } catch {
              // El listener ya no estaba activo.
            }
            shareWatcherStarted = false
            return
          }

          nativeHandle = handle
        })
        .catch(() => {})
    } catch {
      // Sin listener, la comprobación inicial sigue funcionando.
    }

    checkNativeShare()
    return
  }

  const serviceWorker =
    'serviceWorker' in navigator ? navigator.serviceWorker : null

  serviceWorker?.addEventListener('message', handleServiceWorkerMessage)
  window.addEventListener('focus', handleWebFocus)
  document.addEventListener('visibilitychange', handleVisibilityChange)

  cleanupShareTargetUrl()
  checkWebShare()
}

/**
 * Escucha contenido compartido entrante:
 * - Android: plugin nativo FiunShare (arranque en frío y onNewIntent).
 * - Web/PWA: Share Target atendido por el service worker.
 *
 * El vigilante es único para toda la app: si el componente que escucha se
 * desmonta (por ejemplo con StrictMode) el contenido no se pierde.
 */
export function subscribeToIncomingShares(onShare) {
  if (typeof window === 'undefined' || typeof onShare !== 'function') {
    return () => {}
  }

  shareListeners.add(onShare)
  startShareWatcher()

  if (queuedShares.length > 0) {
    const pending = queuedShares.splice(0)
    for (const payload of pending) {
      try {
        onShare(payload)
      } catch {
        // Se ignora un error del listener.
      }
    }
  }

  return () => {
    shareListeners.delete(onShare)
    if (shareListeners.size === 0 && nativeHandle) {
      try {
        nativeHandle.remove?.()
      } catch {
        // El listener ya no estaba activo.
      }
      nativeHandle = null
      shareWatcherStarted = false
    }
  }
}
