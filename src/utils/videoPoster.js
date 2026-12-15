/**
 * Miniaturas reales para los vídeos de Fiun (chat, estados, carruseles y
 * vistas previas).
 *
 * En el WebView de Android un `<video>` sin póster muestra el póster nativo
 * gris con un triángulo de play mientras decodifica el primer fotograma. Para
 * evitarlo extraemos un fotograma real con canvas (buscando un cuadro visible,
 * no gris/negro/vacío) y lo devolvemos como imagen JPEG en data URL junto con
 * la duración y el tamaño del vídeo. La miniatura se guarda en memoria y en
 * localStorage para que aparezca al instante incluso después de cerrar y
 * volver a abrir la app.
 */

const POSTER_CACHE_LIMIT = 120
const STORED_POSTER_LIMIT = 24
const STORED_POSTER_MAX_CHARS = 1_800_000
const POSTER_STORAGE_KEY = 'fiun-video-posters-v1'
const CAPTURE_TIMEOUT_MS = 9000
const CAPTURE_CONCURRENCY = 2
const POSTER_MAX_SIDE = 480

/** Póster oscuro mínimo: sustituye al póster nativo gris de Android. */
export const VIDEO_PLACEHOLDER_POSTER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#123a63"/><stop offset="0.55" stop-color="#08213d"/><stop offset="1" stop-color="#04101c"/></linearGradient><radialGradient id="s" cx="0.28" cy="0.12" r="0.8"><stop offset="0" stop-color="#8fd6ff" stop-opacity="0.35"/><stop offset="0.55" stop-color="#8fd6ff" stop-opacity="0"/></radialGradient><rect width="16" height="9" fill="url(#g)"/><rect width="16" height="9" fill="url(#s)"/></svg>',
)}`

const EMPTY_MEDIA = Object.freeze({
  poster: '',
  duration: 0,
  width: 0,
  height: 0,
})

const posters = new Map()
const infos = new Map()
const pendingCaptures = new Map()
const captureQueue = []
let activeCaptures = 0
let storageLoaded = false

function shouldPersistPoster(key) {
  if (!key) return false
  const value = String(key)
  return (
    !value.startsWith('composer:') &&
    !value.startsWith('local:') &&
    !value.startsWith('blob:')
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

        const duration = Number(item.duration)
        const width = Number(item.width)
        const height = Number(item.height)
        if (Number.isFinite(duration) && duration > 0) {
          infos.set(item.key, {
            duration,
            width: Number.isFinite(width) && width > 0 ? width : 0,
            height: Number.isFinite(height) && height > 0 ? height : 0,
          })
        }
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
      JSON.stringify(
        kept.map(([key, poster]) => {
          const info = infos.get(key)
          return {
            key,
            poster,
            duration: info?.duration || 0,
            width: info?.width || 0,
            height: info?.height || 0,
          }
        }),
      ),
    )
  } catch {
    // Cuota llena o almacenamiento restringido: la miniatura sigue en memoria.
  }
}

function rememberMedia(key, media) {
  if (!key || !media?.poster) return

  posters.delete(key)
  posters.set(key, media.poster)
  infos.set(key, {
    duration: Number(media.duration) || 0,
    width: Number(media.width) || 0,
    height: Number(media.height) || 0,
  })

  while (posters.size > POSTER_CACHE_LIMIT) {
    const oldestKey = posters.keys().next().value
    posters.delete(oldestKey)
    infos.delete(oldestKey)
  }

  if (shouldPersistPoster(key)) persistPosters()
}

/** Devuelve la miniatura ya generada para un vídeo, si existe. */
export function getCachedVideoPoster(key) {
  loadStoredPosters()
  return (key && posters.get(key)) || ''
}

/** Devuelve miniatura, duración y dimensiones ya conocidas de un vídeo. */
export function getCachedVideoInfo(key) {
  loadStoredPosters()
  if (!key || !posters.has(key)) return { ...EMPTY_MEDIA }

  const info = infos.get(key)
  return {
    poster: posters.get(key) || '',
    duration: Number(info?.duration) || 0,
    width: Number(info?.width) || 0,
    height: Number(info?.height) || 0,
  }
}

function readDuration(video) {
  if (Number.isFinite(video.duration) && video.duration > 0) {
    return video.duration
  }
  return 0
}

function buildSeekCandidates(duration) {
  if (!Number.isFinite(duration) || duration <= 0) {
    return [0.1, 0.45, 1.1, 0]
  }

  const limit = Math.max(0, duration - 0.08)
  const raw = [
    Math.min(0.6, duration * 0.12),
    Math.min(1.5, duration * 0.3),
    duration * 0.55,
    duration * 0.8,
    Math.min(0.1, duration * 0.05),
    0,
  ]
  const candidates = []

  for (const value of raw) {
    const time = Math.max(0, Math.min(limit, value))
    if (!candidates.some((existing) => Math.abs(existing - time) < 0.05)) {
      candidates.push(time)
    }
  }

  return candidates
}

/** Comprueba que el cuadro capturado no sea un fondo plano gris/negro/vacío. */
function isFrameUseful(context, width, height) {
  try {
    const data = context.getImageData(0, 0, width, height).data
    const stepX = Math.max(1, Math.floor(width / 28))
    const stepY = Math.max(1, Math.floor(height / 28))
    let min = 255
    let max = 0
    let sum = 0
    let sumSq = 0
    let count = 0

    for (let y = 0; y < height; y += stepY) {
      for (let x = 0; x < width; x += stepX) {
        const index = (y * width + x) * 4
        const luma =
          data[index] * 0.299 +
          data[index + 1] * 0.587 +
          data[index + 2] * 0.114
        if (luma < min) min = luma
        if (luma > max) max = luma
        sum += luma
        sumSq += luma * luma
        count += 1
      }
    }

    if (count === 0) return false

    const mean = sum / count
    const variance = Math.max(0, sumSq / count - mean * mean)

    // Un cuadro real tiene contraste suficiente; descartamos planos uniformes
    // (gris de Android, negro puro o blanco vacío).
    if (max - min < 9) return false
    if (variance < 10) return false
    if (mean < 2.5) return false
    if (mean > 250 && max - min < 20) return false

    return true
  } catch {
    // Sin permiso para leer píxeles: el canvas tampoco podrá exportar.
    return false
  }
}

function drawVideoFrame(video) {
  const width = video.videoWidth
  const height = video.videoHeight
  if (!width || !height || video.readyState < 2) return null

  try {
    const scale = Math.min(1, POSTER_MAX_SIDE / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))

    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null

    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const useful = isFrameUseful(context, canvas.width, canvas.height)
    const poster = canvas.toDataURL('image/jpeg', 0.82)

    if (!poster || poster === 'data:,') return null

    return { poster, useful }
  } catch {
    // Lienzo contaminado (CORS) o sin soporte de canvas.
    return null
  }
}

function waitForEvent(target, events, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false
    let timer = 0

    function finish(value) {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      for (const name of events) target.removeEventListener(name, handle)
      resolve(value)
    }

    function handle() {
      finish(true)
    }

    for (const name of events) target.addEventListener(name, handle, { once: true })
    timer = window.setTimeout(() => finish(false), timeoutMs)
  })
}

function waitForVideoFrame(video, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false
    let frameCallback = 0
    let timer = 0

    function finish() {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      if (
        frameCallback &&
        typeof video.cancelVideoFrameCallback === 'function'
      ) {
        try {
          video.cancelVideoFrameCallback(frameCallback)
        } catch {
          // El callback ya no estaba activo.
        }
      }
      resolve()
    }

    if (typeof video.requestVideoFrameCallback === 'function') {
      try {
        frameCallback = video.requestVideoFrameCallback(() =>
          window.setTimeout(finish, 25),
        )
      } catch {
        // Sin frame callback: se usa el temporizador de respaldo.
      }
    }

    timer = window.setTimeout(finish, timeoutMs)
  })
}

function captureVideoPoster(src) {
  return new Promise((resolve) => {
    if (!src || typeof document === 'undefined') {
      resolve({ ...EMPTY_MEDIA })
      return
    }

    const video = document.createElement('video')
    let settled = false
    let timeoutTimer = 0

    function cleanup() {
      window.clearTimeout(timeoutTimer)

      video.onloadedmetadata = null
      video.onloadeddata = null
      video.onseeked = null
      video.onplaying = null
      video.ondurationchange = null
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

    function finish(media) {
      if (settled) return
      settled = true
      cleanup()
      resolve({
        poster: media?.poster || '',
        duration: Number(media?.duration) || 0,
        width: Number(media?.width) || 0,
        height: Number(media?.height) || 0,
      })
    }

    function pauseVideo() {
      try {
        video.pause()
      } catch {
        // Sin efecto si ya estaba pausado.
      }
    }

    async function run() {
      const loaded = await waitForEvent(
        video,
        ['loadedmetadata', 'loadeddata', 'error'],
        4500,
      )
      if (settled) return
      if (!loaded || !video.videoWidth || !video.videoHeight) {
        finish({ ...EMPTY_MEDIA })
        return
      }

      const info = {
        duration: readDuration(video),
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
      }

      // Algunos WebM grabados con MediaRecorder exponen duración infinita
      // hasta hacer un salto lejano; así obtenemos también la duración real.
      if (!info.duration) {
        try {
          const seekable = video.seekable
          if (seekable?.length) {
            const end = seekable.end(seekable.length - 1)
            if (Number.isFinite(end) && end > 0 && end < 1e6) {
              info.duration = end
            }
          }
          if (!info.duration) {
            const durationKnown = waitForEvent(
              video,
              ['durationchange', 'seeked'],
              500,
            )
            try {
              video.currentTime = 1e7
            } catch {
              // Sin búsqueda disponible.
            }
            await durationKnown
            if (readDuration(video)) info.duration = readDuration(video)
          }
        } catch {
          // Se continúa con duración desconocida.
        }
      }

      const candidates = buildSeekCandidates(info.duration)
      let bestPoster = ''

      for (const target of candidates) {
        if (settled) return

        const seeked = waitForEvent(video, ['seeked'], 650)
        try {
          video.currentTime = target
        } catch {
          // Algunos formatos no permiten buscar; se usa el fotograma actual.
        }

        const attempt = video.play?.()
        if (attempt?.catch) attempt.catch(() => {})

        await seeked
        if (settled) return

        await waitForVideoFrame(video, 650)
        if (settled) return

        pauseVideo()
        const result = drawVideoFrame(video)

        if (result?.poster) {
          if (!bestPoster) bestPoster = result.poster
          if (result.useful) {
            finish({ ...info, poster: result.poster })
            return
          }
        }
      }

      // Si ningún cuadro pasó el filtro de contraste, usamos el mejor intento
      // válido (nunca el póster gris nativo).
      finish({ ...info, poster: bestPoster })
    }

    video.onerror = () => finish({ ...EMPTY_MEDIA })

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

    timeoutTimer = window.setTimeout(
      () => finish({ ...EMPTY_MEDIA }),
      CAPTURE_TIMEOUT_MS,
    )

    document.body.appendChild(video)
    video.src = src
    video.load()

    run().catch(() => finish({ ...EMPTY_MEDIA }))
  })
}

function drainCaptureQueue() {
  while (activeCaptures < CAPTURE_CONCURRENCY && captureQueue.length > 0) {
    const task = captureQueue.shift()
    activeCaptures += 1

    captureVideoPoster(task.src)
      .catch(() => ({ ...EMPTY_MEDIA }))
      .then((media) => task.resolve(media))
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
 * Obtiene (o genera una sola vez) la miniatura, duración y tamaño de un vídeo.
 * `key` debe identificar al vídeo para poder reutilizarlo al volver a pintar.
 */
export function getVideoMedia(key, src) {
  if (!key || !src) return Promise.resolve({ ...EMPTY_MEDIA })

  const cached = getCachedVideoInfo(key)
  if (cached.poster) return Promise.resolve(cached)

  const captureKey = `${key}|${src}`
  const inFlight = pendingCaptures.get(captureKey)
  if (inFlight) return inFlight

  const job = scheduleCapture(src)
    .then((media) => {
      if (media?.poster) rememberMedia(key, media)
      return media?.poster ? { ...media } : { ...EMPTY_MEDIA }
    })
    .catch(() => ({ ...EMPTY_MEDIA }))
    .finally(() => {
      pendingCaptures.delete(captureKey)
    })

  pendingCaptures.set(captureKey, job)
  return job
}

/** Obtiene (o genera una sola vez) la miniatura de un vídeo como data URL. */
export function getVideoPoster(key, src) {
  return getVideoMedia(key, src).then((media) => media.poster)
}

/** Alias histórico usado por los estados. */
export function getStatusVideoPoster(key, src) {
  return getVideoPoster(key, src)
}

/**
 * Genera en segundo plano las miniaturas de todos los estados de vídeo para
 * que, al abrir la app o el visor, el primer fotograma ya esté disponible.
 */
export function prefetchStatusVideoPosters(statuses = []) {
  for (const status of statuses ?? []) {
    if (!status?.id || !status.video) continue
    if (getCachedVideoPoster(status.id)) continue
    getVideoMedia(status.id, status.video).catch(() => {})
  }
}
