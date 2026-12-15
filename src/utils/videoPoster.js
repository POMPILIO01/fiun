/**
 * Miniaturas reales para los vídeos de los estados.
 *
 * En el WebView de Android un `<video>` sin póster muestra el póster nativo
 * gris con un triángulo de play mientras decodifica el primer fotograma. Para
 * evitarlo extraemos un fotograma real con canvas (normalmente desde el
 * archivo ya cacheado) y lo devolvemos como imagen JPEG en data URL. La
 * miniatura se guarda en memoria y en localStorage para que aparezca al
 * instante incluso después de cerrar y volver a abrir la app.
 */

const POSTER_CACHE_LIMIT = 80
const STORED_POSTER_LIMIT = 24
const STORED_POSTER_MAX_CHARS = 1_800_000
const POSTER_STORAGE_KEY = 'fiun-video-posters-v1'
const CAPTURE_TIMEOUT_MS = 6000
const CAPTURE_CONCURRENCY = 2
const POSTER_MAX_SIDE = 400

/** Póster oscuro mínimo: sustituye al póster nativo gris de Android. */
export const VIDEO_PLACEHOLDER_POSTER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#12324e"/><stop offset="1" stop-color="#04101c"/></linearGradient></defs><rect width="16" height="9" fill="url(#g)"/></svg>',
)}`

const posters = new Map()
const pendingCaptures = new Map()
const captureQueue = []
let activeCaptures = 0
let storageLoaded = false

function shouldPersistPoster(key) {
  return Boolean(
    key && !String(key).startsWith('composer:') && !String(key).startsWith('local:'),
  )
}

function loadStoredPosters() {
  if (storageLoaded || typeof window === 'undefined') return
  storageLoaded = true

  try {
    const raw = window.localStorage.getItem(POSTER_STORAGE_KEY)
    if (!raw) return

    const stored = JSON.parse(raw)
    if (!Array.isArray(stored)) return

    for (const item of stored) {
      if (
        item &&
        typeof item.key === 'string' &&
        typeof item.poster === 'string' &&
        item.poster.startsWith('data:image/')
      ) {
        posters.set(item.key, item.poster)
      }
    }
  } catch {
    // Sin almacenamiento o con datos corruptos: se regenera la miniatura.
  }
}

function persistPosters() {
  if (typeof window === 'undefined') return

  try {
    const entries = [...posters.entries()].filter(([key]) =>
      shouldPersistPoster(key),
    )
    const kept = []
    let total = 0

    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const [key, poster] = entries[index]
      if (kept.length >= STORED_POSTER_LIMIT) break
      if (total + poster.length > STORED_POSTER_MAX_CHARS && kept.length > 0) {
        continue
      }

      kept.unshift([key, poster])
      total += poster.length
    }

    window.localStorage.setItem(
      POSTER_STORAGE_KEY,
      JSON.stringify(kept.map(([key, poster]) => ({ key, poster }))),
    )
  } catch {
    // Cuota llena o almacenamiento restringido: la miniatura sigue en memoria.
  }
}

function rememberPoster(key, poster) {
  if (!key || !poster) return

  posters.delete(key)
  posters.set(key, poster)

  while (posters.size > POSTER_CACHE_LIMIT) {
    const oldestKey = posters.keys().next().value
    posters.delete(oldestKey)
  }

  if (shouldPersistPoster(key)) persistPosters()
}

/** Devuelve la miniatura ya generada para un estado, si existe. */
export function getCachedVideoPoster(key) {
  loadStoredPosters()
  return (key && posters.get(key)) || ''
}

function captureVideoPoster(src) {
  return new Promise((resolve) => {
    if (!src || typeof document === 'undefined') {
      resolve('')
      return
    }

    const video = document.createElement('video')
    let settled = false
    let frameCallback = 0
    let started = false
    let timeoutTimer = 0

    function cleanup() {
      window.clearTimeout(timeoutTimer)

      if (frameCallback && typeof video.cancelVideoFrameCallback === 'function') {
        try {
          video.cancelVideoFrameCallback(frameCallback)
        } catch {
          // El callback ya no estaba activo.
        }
      }

      video.onloadedmetadata = null
      video.onloadeddata = null
      video.onseeked = null
      video.onplaying = null
      video.onerror = null

      try {
        video.pause()
      } catch {
        // El vídeo aún no tenía fuente.
      }

      video.removeAttribute('src')
      try {
        video.load()
      } catch {
        // Liberación best-effort.
      }
      video.remove()
    }

    function finish(poster) {
      if (settled) return
      settled = true
      cleanup()
      resolve(poster || '')
    }

    function drawFrame() {
      if (settled) return

      const width = video.videoWidth
      const height = video.videoHeight
      if (!width || !height) return

      try {
        const scale = Math.min(1, POSTER_MAX_SIDE / Math.max(width, height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(width * scale))
        canvas.height = Math.max(1, Math.round(height * scale))

        const context = canvas.getContext('2d')
        if (!context) {
          finish('')
          return
        }

        context.drawImage(video, 0, 0, canvas.width, canvas.height)
        const poster = canvas.toDataURL('image/jpeg', 0.82)

        if (!poster || poster === 'data:,') {
          finish('')
          return
        }

        finish(poster)
      } catch {
        // Lienzo contaminado (CORS) o sin soporte de canvas.
        finish('')
      }
    }

    function drawIfReady() {
      if (settled) return
      if (video.readyState < 2 || !video.videoWidth) return

      try {
        video.pause()
      } catch {
        // Sin efecto si ya estaba pausado.
      }
      drawFrame()
    }

    function begin() {
      if (started || settled) return
      started = true

      const duration =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : 0
      const target = duration > 0 ? Math.min(0.25, duration * 0.2) : 0.1

      try {
        video.currentTime = target
      } catch {
        // Algunos formatos no permiten buscar; se usa el primer fotograma.
      }

      // Reproducir silenciado un instante obliga al WebView a decodificar y
      // pintar un fotograma aunque el vídeo esté oculto.
      if (typeof video.requestVideoFrameCallback === 'function') {
        const onFrame = () => {
          frameCallback = 0
          if (settled) return

          if (video.readyState >= 2 && video.videoWidth) {
            try {
              video.pause()
            } catch {
              // Sin efecto.
            }
            drawFrame()
            return
          }

          frameCallback = video.requestVideoFrameCallback(onFrame)
        }
        frameCallback = video.requestVideoFrameCallback(onFrame)
      } else {
        window.setTimeout(drawIfReady, 180)
      }

      const attempt = video.play?.()
      if (attempt?.catch) {
        attempt.catch(() => {
          window.setTimeout(drawIfReady, 80)
        })
      }
    }

    video.onloadedmetadata = begin
    video.onloadeddata = () => {
      if (!started) begin()
      else window.setTimeout(drawIfReady, 120)
    }
    video.onseeked = () => window.setTimeout(drawIfReady, 60)
    video.onplaying = () => {
      if (typeof video.requestVideoFrameCallback === 'function') return
      window.setTimeout(drawIfReady, 80)
    }
    video.onerror = () => finish('')

    if (
      /^https?:/i.test(src) &&
      typeof location !== 'undefined' &&
      !src.startsWith(location.origin)
    ) {
      video.crossOrigin = 'anonymous'
    }

    video.muted = true
    video.defaultMuted = true
    video.playsInline = true
    video.preload = 'auto'
    video.setAttribute('aria-hidden', 'true')
    video.tabIndex = -1
    // Algunos WebView de Android solo decodifican si el elemento está en el DOM.
    video.style.position = 'fixed'
    video.style.left = '-9999px'
    video.style.top = '0'
    video.style.width = '1px'
    video.style.height = '1px'
    video.style.opacity = '0'
    video.style.pointerEvents = 'none'

    timeoutTimer = window.setTimeout(() => finish(''), CAPTURE_TIMEOUT_MS)

    document.body.appendChild(video)
    video.src = src
    video.load()
  })
}

function drainCaptureQueue() {
  while (activeCaptures < CAPTURE_CONCURRENCY && captureQueue.length > 0) {
    const task = captureQueue.shift()
    activeCaptures += 1

    captureVideoPoster(task.src)
      .catch(() => '')
      .then((poster) => task.resolve(poster))
      .finally(() => {
        activeCaptures -= 1
        drainCaptureQueue()
      })
  }
}

function scheduleCapture(src) {
  return new Promise((resolve) => {
    captureQueue.push({ src, resolve })
    drainCaptureQueue()
  })
}

/**
 * Obtiene (o genera una sola vez) la miniatura de un vídeo de estado.
 * `key` debe identificar al estado para poder reutilizarla al volver a pintar.
 */
export function getStatusVideoPoster(key, src) {
  if (!key || !src) return Promise.resolve('')

  const cached = getCachedVideoPoster(key)
  if (cached) return Promise.resolve(cached)

  const captureKey = `${key}|${src}`
  const inFlight = pendingCaptures.get(captureKey)
  if (inFlight) return inFlight

  const job = scheduleCapture(src)
    .then((poster) => {
      if (poster) rememberPoster(key, poster)
      return poster
    })
    .catch(() => '')
    .finally(() => {
      pendingCaptures.delete(captureKey)
    })

  pendingCaptures.set(captureKey, job)
  return job
}

/**
 * Genera en segundo plano las miniaturas de todos los estados de vídeo para
 * que, al abrir la app o el visor, el primer fotograma ya esté disponible.
 */
export function prefetchStatusVideoPosters(statuses = []) {
  for (const status of statuses ?? []) {
    if (!status?.id || !status.video) continue
    if (getCachedVideoPoster(status.id)) continue
    getStatusVideoPoster(status.id, status.video).catch(() => {})
  }
}
