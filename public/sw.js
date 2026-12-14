/**
 * Service worker de Fiun.
 *
 * Mantiene la «cáscara» de la app (HTML, JS, CSS, fuentes) y los archivos
 * multimedia públicos de Supabase en caché para que una recarga sin conexión
 * siga abriendo la interfaz. Las respuestas de la API (REST/Auth/Realtime) no
 * se cachean: los datos de contactos, chats y estados los guarda
 * `src/services/offlineCache.js` en IndexedDB/localStorage.
 */

const SHELL_CACHE = 'fiun-shell-v1'
const MEDIA_CACHE = 'fiun-media-v1'
const MAX_MEDIA_ENTRIES = 140

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

function isSupabaseStorage(url) {
  return (
    url.hostname.endsWith('.supabase.co') &&
    url.pathname.includes('/storage/v1/object/')
  )
}

function isCacheableAsset(request, url) {
  if (request.destination === 'image' || request.destination === 'audio') {
    return true
  }

  if (request.destination === 'video') return true

  if (url.origin !== self.location.origin) return false
  if (url.pathname.endsWith('/version.json')) return false
  if (url.pathname.endsWith('/sw.js')) return false

  return (
    request.destination === 'script' ||
    request.destination === 'style' ||
    request.destination === 'font' ||
    request.destination === 'manifest' ||
    request.destination === 'worker' ||
    /\.(?:js|css|woff2?|png|jpe?g|webp|gif|svg|ico|mp4|webm|mp3|ogg|m4a)$/i.test(
      url.pathname,
    )
  )
}

async function trimMediaCache() {
  const cache = await caches.open(MEDIA_CACHE)
  const keys = await cache.keys()

  if (keys.length <= MAX_MEDIA_ENTRIES) return

  await Promise.all(
    keys
      .slice(0, keys.length - MAX_MEDIA_ENTRIES)
      .map((key) => cache.delete(key)),
  )
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request)
  const network = fetch(request)
    .then((response) => {
      if (response && (response.ok || response.type === 'opaque')) {
        cache
          .put(request, response.clone())
          .then(trimMediaCache)
          .catch(() => {})
      }

      return response
    })
    .catch(() => null)

  return cached || network || Response.error()
}

async function handleNavigation(request) {
  const cache = await caches.open(SHELL_CACHE)

  try {
    const response = await fetch(request)

    if (response && response.ok) {
      cache.put(request, response.clone()).catch(() => {})
    }

    return response
  } catch {
    const cached =
      (await cache.match(request, { ignoreSearch: true })) ||
      (await cache.match(new URL('./index.html', self.registration.scope))) ||
      (await cache.match(new URL('./', self.registration.scope)))

    if (cached) return cached

    const keys = await cache.keys()
    const shell = keys.find((key) => key.mode === 'navigate')
    if (shell) {
      const fallback = await cache.match(shell)
      if (fallback) return fallback
    }

    return Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event

  if (request.method !== 'GET') return

  let url

  try {
    url = new URL(request.url)
  } catch {
    return
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request))
    return
  }

  if (isSupabaseStorage(url)) {
    event.respondWith(staleWhileRevalidate(request, MEDIA_CACHE))
    return
  }

  if (isCacheableAsset(request, url)) {
    event.respondWith(
      staleWhileRevalidate(
        request,
        request.destination === 'image' || request.destination === 'audio'
          ? MEDIA_CACHE
          : SHELL_CACHE,
      ),
    )
  }
})
