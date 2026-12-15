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
const SHARE_CACHE = 'fiun-share-v1'
const MAX_MEDIA_ENTRIES = 140

function shareCacheUrl(name) {
  return new URL(`./__fiun_share__/${name}`, self.registration.scope).href
}

/**
 * Share Target de la PWA (Windows y navegadores compatibles): guarda el texto
 * y los archivos que llegan por POST y redirige a Fiun. La app recoge el
 * contenido de la caché al arrancar y lo muestra en el modal "Compartir en Fiun".
 */
async function handleShareTarget(request, event) {
  try {
    const form = await request.formData()
    const title = String(form.get('title') ?? '')
    const text = String(form.get('text') ?? '')
    const url = String(form.get('url') ?? '')
    const receivedFiles = form
      .getAll('files')
      .filter(
        (entry) =>
          entry &&
          typeof entry === 'object' &&
          typeof entry.arrayBuffer === 'function' &&
          Number(entry.size) > 0,
      )

    const cache = await caches.open(SHARE_CACHE)
    const prefix = shareCacheUrl('')
    const staleKeys = await cache.keys()

    await Promise.all(
      staleKeys
        .filter((key) => key.url.startsWith(prefix))
        .map((key) => cache.delete(key)),
    )

    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const files = []

    for (let index = 0; index < receivedFiles.length; index += 1) {
      const file = receivedFiles[index]
      const type = file.type || 'application/octet-stream'
      const name = file.name || `archivo-${index + 1}`
      const key = shareCacheUrl(`file/${id}/${index}`)

      await cache.put(
        key,
        new Response(file, {
          headers: {
            'Content-Type': type,
            'Cache-Control': 'no-store',
          },
        }),
      )

      files.push({ key, name, type, size: Number(file.size) || 0 })
    }

    await cache.put(
      shareCacheUrl('meta'),
      new Response(
        JSON.stringify({
          id,
          title,
          text,
          url,
          files,
          createdAt: Date.now(),
        }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          },
        },
      ),
    )

    // En un envío real (navegación POST) la página que se está descargando
    // recogerá el contenido al arrancar. Solo avisamos por mensaje cuando el
    // POST no navega (por ejemplo una prueba o un fetch desde la propia app),
    // para que la página actual no consuma el contenido justo antes de cerrarse.
    if (!event?.resultingClientId) {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })

      for (const client of windowClients) {
        client.postMessage({ type: 'fiun-share-target', id })
      }
    }

    return Response.redirect(
      new URL('./?share-target=pending', self.registration.scope).href,
      303,
    )
  } catch {
    return Response.redirect(
      new URL('./?share-target=error', self.registration.scope).href,
      303,
    )
  }
}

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

async function handleNavigation(request, event) {
  const cache = await caches.open(SHELL_CACHE)

  // La cáscara guardada se sirve al instante (stale-while-revalidate): la PWA
  // abre sin esperar a la red y la copia nueva se guarda en segundo plano.
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cache.put(request, response.clone()).catch(() => {})
      }

      return response
    })
    .catch(() => null)

  const cached =
    (await cache.match(request, { ignoreSearch: true })) ||
    (await cache.match(new URL('./index.html', self.registration.scope))) ||
    (await cache.match(new URL('./', self.registration.scope)))

  if (cached) {
    if (event?.waitUntil) event.waitUntil(network)
    return cached
  }

  const fresh = await network
  if (fresh) return fresh

  const keys = await cache.keys()
  const shell = keys.find((key) => key.mode === 'navigate')
  if (shell) {
    const fallback = await cache.match(shell)
    if (fallback) return fallback
  }

  return Response.error()
}

self.addEventListener('fetch', (event) => {
  const { request } = event

  let url

  try {
    url = new URL(request.url)
  } catch {
    return
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return

  if (request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(handleShareTarget(request, event))
    return
  }

  if (request.method !== 'GET') return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request, event))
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
