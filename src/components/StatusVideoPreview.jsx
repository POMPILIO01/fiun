import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Pause, Play, Scissors } from 'lucide-react'
import { readVideoInfo, STATUS_VIDEO_MAX_SECONDS } from '../utils/video'
import { VIDEO_PLACEHOLDER_POSTER } from '../utils/videoPoster'

const MAX_CLIP_MS = STATUS_VIDEO_MAX_SECONDS * 1000
const MIN_CLIP_MS = 1000
const FALLBACK_DELAY_MS = 2200
const FIRST_FRAME_TIME = 0.05
const SEEK_MIN_INTERVAL_MS = 45
const THUMB_COUNT = 6
const THUMB_WIDTH = 96
const THUMB_HEIGHT = 54
const THUMB_QUALITY = 0.55
const THUMB_LOAD_TIMEOUT_MS = 4000
const THUMB_SEEK_TIMEOUT_MS = 1500
const THUMB_FRAME_TIMEOUT_MS = 220
const NEEDLE_WIDTH_PX = 2

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/**
 * No añadimos fragmentos `#t=` a las URLs `blob:` porque Android WebView no
 * consigue cargarlas. El primer fotograma real se fuerza buscando 0.05 s en
 * `loadedmetadata`/`loadeddata` y el vídeo permanece oculto hasta pintarlo.
 */

/** Formatea milisegundos como m:ss (admite 0:00). */
function formatTrimTime(durationMs) {
  const totalSeconds = Math.max(0, Math.round(Number(durationMs) / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function initialDuration(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return 0
  return Math.round(numeric)
}

function initialRangeFor(durationMs) {
  if (!durationMs) return { startMs: 0, endMs: 0 }
  return { startMs: 0, endMs: Math.min(durationMs, MAX_CLIP_MS) }
}

function releaseScrubVideo(video) {
  if (!video) return
  try {
    video.pause()
  } catch {
    // El vídeo auxiliar aún no tenía fuente.
  }
  video.onloadedmetadata = null
  video.onloadeddata = null
  video.onerror = null
  video.removeAttribute('src')
  try {
    video.load()
  } catch {
    // Liberación best-effort.
  }
  video.remove()
}

function loadScrubVideo(url) {
  return new Promise((resolve) => {
    if (!url || typeof document === 'undefined') {
      resolve(null)
      return
    }

    const video = document.createElement('video')
    let settled = false
    let timer = 0

    function finish(ok) {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      video.onloadedmetadata = null
      video.onloadeddata = null
      video.onerror = null
      if (ok) {
        resolve(video)
      } else {
        releaseScrubVideo(video)
        resolve(null)
      }
    }

    function handleReady() {
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        finish(true)
      }
    }

    video.muted = true
    video.defaultMuted = true
    video.playsInline = true
    video.preload = 'auto'
    video.setAttribute('aria-hidden', 'true')
    video.tabIndex = -1
    video.onloadedmetadata = handleReady
    video.onloadeddata = handleReady
    video.onerror = () => finish(false)
    video.style.position = 'fixed'
    video.style.left = '-9999px'
    video.style.top = '0'
    video.style.width = '1px'
    video.style.height = '1px'
    video.style.opacity = '0'
    video.style.pointerEvents = 'none'

    timer = window.setTimeout(() => finish(false), THUMB_LOAD_TIMEOUT_MS)
    // Algunos WebView de Android solo decodifican si el elemento está en el DOM.
    document.body.appendChild(video)
    video.src = url
    video.load()
  })
}

function seekScrubVideo(video, seconds) {
  return new Promise((resolve) => {
    let settled = false
    let timer = 0

    function finish(ok) {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      video.removeEventListener('seeked', handleSeeked)
      video.removeEventListener('error', handleError)
      resolve(ok)
    }

    function handleSeeked() {
      finish(true)
    }

    function handleError() {
      finish(false)
    }

    timer = window.setTimeout(() => finish(false), THUMB_SEEK_TIMEOUT_MS)
    video.addEventListener('seeked', handleSeeked, { once: true })
    video.addEventListener('error', handleError, { once: true })
    try {
      video.currentTime = Math.max(0, seconds)
    } catch {
      finish(false)
    }
  })
}

function waitForScrubFrame(video, timeoutMs = THUMB_FRAME_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let settled = false
    let frameId = 0
    let timer = 0

    function finish() {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      if (frameId && typeof video.cancelVideoFrameCallback === 'function') {
        try {
          video.cancelVideoFrameCallback(frameId)
        } catch {
          // El callback ya no estaba activo.
        }
      }
      resolve()
    }

    timer = window.setTimeout(finish, timeoutMs)
    if (typeof video.requestVideoFrameCallback === 'function') {
      try {
        frameId = video.requestVideoFrameCallback(() => finish())
      } catch {
        frameId = 0
      }
    } else {
      window.clearTimeout(timer)
      timer = window.setTimeout(finish, 45)
    }
  })
}

function drawScrubThumb(context, video, width, height) {
  const sourceWidth = video.videoWidth
  const sourceHeight = video.videoHeight
  if (!sourceWidth || !sourceHeight || video.readyState < 2) return false

  const targetRatio = width / height
  const sourceRatio = sourceWidth / sourceHeight
  let sx = 0
  let sy = 0
  let sw = sourceWidth
  let sh = sourceHeight

  if (sourceRatio > targetRatio) {
    sw = sourceHeight * targetRatio
    sx = (sourceWidth - sw) / 2
  } else if (sourceRatio < targetRatio) {
    sh = sourceWidth / targetRatio
    sy = (sourceHeight - sh) / 2
  }

  try {
    context.drawImage(video, sx, sy, sw, sh, 0, 0, width, height)
    return true
  } catch {
    return false
  }
}

function canvasToThumbUrl(canvas) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve('')
      return
    }
    try {
      canvas.toBlob(
        (blob) => {
          if (!blob?.size) {
            resolve('')
            return
          }
          try {
            resolve(URL.createObjectURL(blob))
          } catch {
            resolve('')
          }
        },
        'image/jpeg',
        THUMB_QUALITY,
      )
    } catch {
      resolve('')
    }
  })
}

/**
 * Vista previa real del vídeo del estado.
 *
 * - Lee la duración directamente de los metadatos del propio <video> (sin
 *   duplicar decodificadores) y solo usa `readVideoInfo` como respaldo.
 * - Para vídeos de más de 60 s muestra dentro de la misma vista previa el
 *   selector de fragmento (inicio/fin, máximo 60 s y marcas de tiempo).
 * - El estado del recorte vive aquí: mover los controles solo vuelve a pintar
 *   este componente, nunca todo el compositor.
 */
function StatusVideoPreview({
  url,
  durationMs: durationProp,
  needsTrim = false,
  disabled = false,
  onMetadata,
  onTrimChange,
  onDurationUnknown,
}) {
  const videoRef = useRef(null)
  const timeLabelRef = useRef(null)
  const seekRafRef = useRef(0)
  const pendingSeekMsRef = useRef(null)
  const lastSeekAtRef = useRef(0)
  const frameCallbackRef = useRef(0)
  const revealTimerRef = useRef(0)
  const firstFrameTimerRef = useRef(0)
  const unknownReportedRef = useRef(false)
  const readyRef = useRef(false)
  const failedRef = useRef(false)
  const skipSeekRef = useRef(false)
  const timelineRef = useRef(null)
  const needleRef = useRef(null)
  const timelineWidthRef = useRef(0)
  const dragRef = useRef(null)
  const loopSeekRef = useRef(false)
  const thumbsUrlsRef = useRef([])
  const thumbsOwnerRef = useRef('')

  const initialDurationMs = initialDuration(durationProp)
  const [durationMs, setDurationMs] = useState(initialDurationMs)
  const durationRef = useRef(initialDurationMs)

  const [range, setRange] = useState(() => initialRangeFor(initialDurationMs))
  const rangeRef = useRef(range)

  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const [thumbs, setThumbs] = useState({ url: '', urls: [] })

  const showTrim = Boolean(needsTrim && durationMs > 0)
  const visibleThumbs =
    thumbs.url === url && !disabled ? thumbs.urls : []

  const updateTimeLabel = useCallback((currentSeconds, totalMs = durationRef.current) => {
    const label = timeLabelRef.current
    if (!label) return

    const currentMs = Math.max(0, Math.round(Number(currentSeconds || 0) * 1000))
    label.textContent = `${formatTrimTime(currentMs)} / ${
      totalMs > 0 ? formatTrimTime(totalMs) : '--:--'
    }`
  }, [])

  const updateNeedle = useCallback((currentSeconds) => {
    const needle = needleRef.current
    if (!needle) return

    const totalMs = durationRef.current
    const width = timelineWidthRef.current
    if (!(totalMs > 0) || !(width > 0)) {
      needle.style.transform = 'translateX(0px)'
      return
    }

    const currentMs = Number(currentSeconds) * 1000
    const ratio = clamp(
      Number.isFinite(currentMs) ? currentMs / totalMs : 0,
      0,
      1,
    )
    const x = ratio * Math.max(0, width - NEEDLE_WIDTH_PX)
    needle.style.transform = `translateX(${x.toFixed(2)}px)`
  }, [])

  const applyRange = useCallback(
    (nextRange) => {
      rangeRef.current = nextRange
      setRange(nextRange)
      onTrimChange?.(nextRange.startMs, nextRange.endMs)
    },
    [onTrimChange],
  )

  const applyDuration = useCallback(
    (rawDurationMs, width = 0, height = 0) => {
      const nextDuration = Math.round(Number(rawDurationMs) || 0)
      if (nextDuration <= 0) return

      const previousDuration = durationRef.current
      const previousRange = rangeRef.current
      const alreadyKnown =
        previousDuration > 0 &&
        Math.abs(previousDuration - nextDuration) < 80

      if (alreadyKnown) {
        // La duración ya era válida: solo avisamos al compositor de las
        // dimensiones si acaban de llegar (sin tocar el rango elegido).
        if (width || height) {
          onMetadata?.(url, nextDuration / 1000, width, height)
        }
        if (failedRef.current) {
          failedRef.current = false
          setFailed(false)
        }
        return
      }

      durationRef.current = nextDuration
      setDurationMs(nextDuration)

      const startMs =
        previousDuration > 0
          ? clamp(
              Number(previousRange.startMs) || 0,
              0,
              Math.max(0, nextDuration - MIN_CLIP_MS),
            )
          : 0
      const minEnd = Math.min(nextDuration, startMs + MIN_CLIP_MS)
      const maxEnd = Math.min(nextDuration, startMs + MAX_CLIP_MS)
      const endMs =
        previousDuration > 0 && previousRange.endMs > 0
          ? clamp(previousRange.endMs, minEnd, maxEnd)
          : maxEnd
      const nextRange = {
        startMs,
        endMs: Math.min(nextDuration, Math.max(minEnd, endMs)),
      }

      rangeRef.current = nextRange
      setRange(nextRange)
      onTrimChange?.(nextRange.startMs, nextRange.endMs)
      onMetadata?.(url, nextDuration / 1000, width, height)
      updateTimeLabel(0, nextDuration)
    },
    [onMetadata, onTrimChange, updateTimeLabel, url],
  )

  // Si el compositor conoce la duración (por ejemplo tras el respaldo),
  // sincronizamos el estado local sin volver a decodificar el vídeo.
  useEffect(() => {
    const next = initialDuration(durationProp)
    if (next > 0) applyDuration(next)
  }, [applyDuration, durationProp])

  const readDurationFromElement = useCallback(() => {
    const video = videoRef.current
    if (!video) return false

    const raw = Number(video.duration)
    if (!Number.isFinite(raw) || raw <= 0) return false

    applyDuration(
      Math.round(raw * 1000),
      video.videoWidth || 0,
      video.videoHeight || 0,
    )
    return true
  }, [applyDuration])

  // Respaldo si el WebView no expone la duración en el elemento visible.
  useEffect(() => {
    if (durationMs > 0 || failed) return undefined

    let cancelled = false
    const timer = window.setTimeout(async () => {
      if (cancelled || durationRef.current > 0) return

      try {
        const info = await readVideoInfo(url)
        if (cancelled) return
        if (info?.duration > 0) {
          applyDuration(
            Math.round(info.duration * 1000),
            info.width || 0,
            info.height || 0,
          )
          return
        }
      } catch {
        // El respaldo tampoco pudo leer la duración.
      }

      if (cancelled || durationRef.current > 0) return
      if (!unknownReportedRef.current) {
        unknownReportedRef.current = true
        onDurationUnknown?.(url)
      }
    }, FALLBACK_DELAY_MS)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [applyDuration, durationMs, failed, onDurationUnknown, url])

  const cancelFrameReveal = useCallback(() => {
    window.clearTimeout(revealTimerRef.current)
    revealTimerRef.current = 0

    const video = videoRef.current
    if (
      frameCallbackRef.current &&
      video &&
      typeof video.cancelVideoFrameCallback === 'function'
    ) {
      try {
        video.cancelVideoFrameCallback(frameCallbackRef.current)
      } catch {
        // El callback ya no estaba activo.
      }
    }
    frameCallbackRef.current = 0
  }, [])

  useEffect(
    () => () => {
      window.clearTimeout(firstFrameTimerRef.current)
      firstFrameTimerRef.current = 0
      cancelFrameReveal()
      if (seekRafRef.current && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(seekRafRef.current)
      }
      seekRafRef.current = 0
      pendingSeekMsRef.current = null
    },
    [cancelFrameReveal],
  )

  // Mide el ancho real del timeline una sola vez y en cambios de orientación.
  // La aguja se mueve con transform usando este ancho cacheado (sin layouts por frame).
  useEffect(() => {
    if (!showTrim) return undefined
    const timeline = timelineRef.current
    if (!timeline) return undefined

    const measure = () => {
      const width = timeline.clientWidth || 0
      timelineWidthRef.current = width
      const video = videoRef.current
      updateNeedle(video ? video.currentTime : 0)
    }

    measure()
    let observer = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure)
      observer.observe(timeline)
    }
    window.addEventListener('resize', measure)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [showTrim, updateNeedle])

  // Libera las miniaturas comprometidas al cerrar o cambiar de vídeo.
  useEffect(
    () => () => {
      const committed = thumbsUrlsRef.current
      thumbsUrlsRef.current = []
      thumbsOwnerRef.current = ''
      for (const thumbUrl of committed) URL.revokeObjectURL(thumbUrl)
    },
    [url],
  )

  // Genera como máximo 6 miniaturas JPEG de 96x54 en un vídeo auxiliar oculto.
  // Si el dispositivo no puede buscar o dibujar, se queda el degradado limpio.
  // Al empezar a publicar se cancela el auxiliar para no competir con la
  // compresión; las URLs pendientes se revocan siempre en la limpieza.
  useEffect(() => {
    if (!showTrim || disabled || !(durationMs > 0) || !url) {
      return undefined
    }
    if (
      thumbsOwnerRef.current === url &&
      thumbsUrlsRef.current.length === THUMB_COUNT
    ) {
      return undefined
    }

    let cancelled = false
    let generatorVideo = null
    let cancelPendingWait = null
    const pendingUrls = []
    const durationSec = durationMs / 1000

    function waitForTurn(ms, idle = false) {
      return new Promise((resolve) => {
        let settled = false
        let idleId = 0
        let timer = 0

        const finish = () => {
          if (settled) return
          settled = true
          cancelPendingWait = null
          resolve()
        }

        cancelPendingWait = () => {
          if (settled) return
          if (idleId && typeof window.cancelIdleCallback === 'function') {
            try {
              window.cancelIdleCallback(idleId)
            } catch {
              // El callback ya no estaba activo.
            }
          }
          if (timer) window.clearTimeout(timer)
          finish()
        }

        if (idle && typeof window.requestIdleCallback === 'function') {
          idleId = window.requestIdleCallback(finish, { timeout: ms })
        } else {
          timer = window.setTimeout(finish, ms)
        }
      })
    }

    async function generate() {
      // Deja pintar primero la vista previa visible antes de crear el auxiliar.
      await waitForTurn(180, true)
      if (cancelled) return

      generatorVideo = await loadScrubVideo(url)
      if (cancelled) {
        releaseScrubVideo(generatorVideo)
        generatorVideo = null
        return
      }
      if (!generatorVideo) return

      const canvas = document.createElement('canvas')
      canvas.width = THUMB_WIDTH
      canvas.height = THUMB_HEIGHT
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) {
        releaseScrubVideo(generatorVideo)
        generatorVideo = null
        return
      }

      const nextThumbs = []
      const limit = Math.max(0, durationSec - 0.08)

      for (let index = 0; index < THUMB_COUNT; index += 1) {
        if (cancelled) break
        const target = Math.min(
          limit,
          ((index + 0.5) / THUMB_COUNT) * durationSec,
        )
        const seeked = await seekScrubVideo(generatorVideo, target)
        if (cancelled) break
        if (!seeked || generatorVideo.readyState < 2) {
          nextThumbs.length = 0
          break
        }

        await waitForScrubFrame(generatorVideo, THUMB_FRAME_TIMEOUT_MS)
        if (cancelled) break
        if (
          !drawScrubThumb(context, generatorVideo, THUMB_WIDTH, THUMB_HEIGHT)
        ) {
          nextThumbs.length = 0
          break
        }

        const thumbUrl = await canvasToThumbUrl(canvas)
        if (cancelled) {
          if (thumbUrl) URL.revokeObjectURL(thumbUrl)
          break
        }
        if (!thumbUrl) {
          nextThumbs.length = 0
          break
        }

        pendingUrls.push(thumbUrl)
        nextThumbs.push(thumbUrl)
        await waitForTurn(0)
        if (cancelled) break
      }

      releaseScrubVideo(generatorVideo)
      generatorVideo = null
      if (cancelled) return

      if (nextThumbs.length === THUMB_COUNT) {
        pendingUrls.length = 0
        const previousUrls = thumbsUrlsRef.current
        thumbsUrlsRef.current = nextThumbs
        thumbsOwnerRef.current = url
        setThumbs({ url, urls: nextThumbs })
        for (const thumbUrl of previousUrls) URL.revokeObjectURL(thumbUrl)
      } else {
        for (const thumbUrl of pendingUrls) URL.revokeObjectURL(thumbUrl)
        pendingUrls.length = 0
      }
    }

    generate().catch(() => {
      if (generatorVideo) {
        releaseScrubVideo(generatorVideo)
        generatorVideo = null
      }
      for (const thumbUrl of pendingUrls) URL.revokeObjectURL(thumbUrl)
      pendingUrls.length = 0
    })

    return () => {
      cancelled = true
      cancelPendingWait?.()
      if (generatorVideo) {
        releaseScrubVideo(generatorVideo)
        generatorVideo = null
      }
      for (const thumbUrl of pendingUrls) URL.revokeObjectURL(thumbUrl)
      pendingUrls.length = 0
    }
  }, [disabled, durationMs, showTrim, url])

  // Mientras se reproduce, mueve la aguja y mantiene el bucle entre inicio y fin.
  useEffect(() => {
    if (!playing || !showTrim) return undefined

    let rafId = 0
    const tick = () => {
      const video = videoRef.current
      if (!video) return

      const currentSeconds = Number(video.currentTime) || 0
      updateNeedle(currentSeconds)

      if (!video.paused && !video.seeking) {
        const totalMs = durationRef.current
        const { startMs, endMs } = rangeRef.current
        if (
          totalMs > 0 &&
          endMs > 0 &&
          endMs < totalMs - 60 &&
          currentSeconds * 1000 >= endMs
        ) {
          if (!loopSeekRef.current) {
            loopSeekRef.current = true
            try {
              video.currentTime = startMs / 1000
            } catch {
              // Si no se puede reposicionar, el vídeo sigue hasta el final.
            }
            updateTimeLabel(startMs / 1000, totalMs)
            updateNeedle(startMs / 1000)
          }
        } else if (currentSeconds * 1000 <= rangeRef.current.startMs + 120) {
          loopSeekRef.current = false
        }
      }

      if (typeof requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    if (typeof requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(tick)
    }

    return () => {
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId)
      }
    }
  }, [playing, showTrim, updateNeedle, updateTimeLabel])

  const revealFrameIfReady = useCallback(
    (video) => {
      if (!video || readyRef.current) return
      if (video.readyState < 2 || !video.videoWidth) return

      readyRef.current = true
      failedRef.current = false
      setFailed(false)
      setReady(true)
      updateTimeLabel(video.currentTime)

      const pendingSeek = pendingSeekMsRef.current
      if (pendingSeek != null) {
        const totalMs = durationRef.current
        const targetSeconds = clamp(
          pendingSeek / 1000,
          0,
          totalMs > 0 ? totalMs / 1000 - 0.05 : pendingSeek / 1000,
        )
        try {
          video.currentTime = Math.max(0, targetSeconds)
        } catch {
          // El WebView aún no permite buscar.
        }
      }
    },
    [updateTimeLabel],
  )

  const scheduleFrameReveal = useCallback(
    (video) => {
      if (!video || readyRef.current) return
      if (video.readyState < 2 || !video.videoWidth) return

      const currentVideo = videoRef.current
      let canUseFrameCallback = false
      try {
        const seekable = video.seekable
        canUseFrameCallback = Boolean(
          seekable?.length &&
            Number.isFinite(seekable.end(seekable.length - 1)) &&
            seekable.end(seekable.length - 1) > 0,
        )
      } catch {
        canUseFrameCallback = false
      }
      // En WebM sin índice de búsqueda, requestVideoFrameCallback provoca un
      // fallo de demuxer en Android WebView; ahí revelamos con temporizador.
      if (
        canUseFrameCallback &&
        currentVideo &&
        typeof currentVideo.requestVideoFrameCallback === 'function'
      ) {
        if (frameCallbackRef.current) return
        try {
          frameCallbackRef.current = currentVideo.requestVideoFrameCallback(
            () => {
              frameCallbackRef.current = 0
              window.clearTimeout(revealTimerRef.current)
              revealTimerRef.current = 0
              revealFrameIfReady(currentVideo)
            },
          )
          // Algunos WebView pausados no entregan el callback de fotograma.
          revealTimerRef.current = window.setTimeout(() => {
            revealTimerRef.current = 0
            if (frameCallbackRef.current) {
              try {
                currentVideo.cancelVideoFrameCallback?.(
                  frameCallbackRef.current,
                )
              } catch {
                // Ya no estaba activo.
              }
              frameCallbackRef.current = 0
            }
            revealFrameIfReady(currentVideo)
          }, 160)
          return
        } catch {
          frameCallbackRef.current = 0
        }
      }

      window.clearTimeout(revealTimerRef.current)
      revealTimerRef.current = window.setTimeout(() => {
        revealTimerRef.current = 0
        revealFrameIfReady(videoRef.current)
      }, 70)
    },
    [revealFrameIfReady],
  )

  const primeFirstFrame = useCallback(
    (video) => {
      if (!video) return
      const rawDuration =
        Number.isFinite(video.duration) && video.duration > FIRST_FRAME_TIME
          ? video.duration
          : 0
      let canSeek = false
      try {
        const seekable = video.seekable
        canSeek = Boolean(
          seekable?.length &&
            Number.isFinite(seekable.end(seekable.length - 1)) &&
            seekable.end(seekable.length - 1) > FIRST_FRAME_TIME,
        )
      } catch {
        canSeek = false
      }
      // Los WebM sin índice de búsqueda exponen duración pero fallan al
      // buscar en Android WebView: en ese caso pintamos el fotograma 0.
      const target =
        rawDuration && canSeek && !skipSeekRef.current ? FIRST_FRAME_TIME : 0

      if (Math.abs(video.currentTime - target) > 0.015) {
        try {
          video.currentTime = target
        } catch {
          // El fotograma llegará igualmente con loadeddata.
        }
      } else if (video.readyState >= 2 && !video.seeking) {
        scheduleFrameReveal(video)
      }

      window.clearTimeout(firstFrameTimerRef.current)
      firstFrameTimerRef.current = window.setTimeout(() => {
        firstFrameTimerRef.current = 0
        const current = videoRef.current
        if (!current || readyRef.current) return
        if (current.readyState < 2) return
        if (current.seeking) {
          firstFrameTimerRef.current = window.setTimeout(() => {
            firstFrameTimerRef.current = 0
            if (videoRef.current && !readyRef.current) {
              scheduleFrameReveal(videoRef.current)
            }
          }, 180)
          return
        }
        scheduleFrameReveal(current)
      }, 200)
    },
    [scheduleFrameReveal],
  )

  const scheduleSeek = useCallback(
    (targetMs) => {
      pendingSeekMsRef.current = targetMs
      if (seekRafRef.current) return

      const applyPendingSeek = () => {
        seekRafRef.current = 0
        const pendingMs = pendingSeekMsRef.current
        if (pendingMs == null) return

        const now =
          typeof performance !== 'undefined' &&
          typeof performance.now === 'function'
            ? performance.now()
            : Date.now()

        // Limita las búsquedas a ~22 por segundo para no cargar el WebView
        // en teléfonos de gama baja mientras se arrastra el recortador.
        if (
          now - lastSeekAtRef.current < SEEK_MIN_INTERVAL_MS &&
          typeof requestAnimationFrame === 'function'
        ) {
          seekRafRef.current = window.requestAnimationFrame(applyPendingSeek)
          return
        }

        pendingSeekMsRef.current = null
        lastSeekAtRef.current = now

        const video = videoRef.current
        if (!video || video.readyState < 1) return

        const totalMs = durationRef.current
        const targetSeconds = Math.max(
          0,
          Math.min(
            pendingMs / 1000,
            totalMs > 0 ? totalMs / 1000 - 0.05 : pendingMs / 1000,
          ),
        )

        try {
          video.currentTime = targetSeconds
        } catch {
          // Si el WebView aún no permite buscar, se reintentará al soltar.
        }
        updateTimeLabel(targetSeconds)
        updateNeedle(targetSeconds)
      }

      if (typeof requestAnimationFrame === 'function') {
        seekRafRef.current = window.requestAnimationFrame(applyPendingSeek)
      } else {
        applyPendingSeek()
      }
    },
    [updateNeedle, updateTimeLabel],
  )

  function handleLoadedMetadata(event) {
    const video = event.currentTarget

    if (!readDurationFromElement()) {
      // Duración aún desconocida (típico en WebM de MediaRecorder). Solo
      // saltamos al final si el WebView expone un rango buscable finito; un
      // salto ciego a 1e7 provoca error de demuxer en Android.
      try {
        const seekable = video.seekable
        if (seekable?.length) {
          const end = seekable.end(seekable.length - 1)
          if (Number.isFinite(end) && end > 0 && end < 1e6) {
            video.currentTime = end
          }
        }
      } catch {
        // Esperamos al respaldo por tiempo.
      }
      return
    }

    // Con preload="metadata" algunos WebView no pintan el primer fotograma
    // hasta que hay una búsqueda mínima. Buscamos 0.05 s para forzar la
    // decodificación y pintado de un fotograma real (nunca el póster gris).
    primeFirstFrame(video)
  }

  function handleLoadedData(event) {
    readDurationFromElement()
    const video = event.currentTarget

    if (video.readyState < 2) return

    if (video.seeking) return
    if (video.currentTime < 0.02) {
      primeFirstFrame(video)
      return
    }
    scheduleFrameReveal(video)
  }

  function handleSeeked(event) {
    const video = event.currentTarget
    if (!video || video.readyState < 2) return
    loopSeekRef.current = false
    updateNeedle(video.currentTime)
    if (!readyRef.current) {
      scheduleFrameReveal(video)
    }
  }

  function handleCanPlay(event) {
    const video = event.currentTarget
    if (video.readyState >= 2 && !video.seeking) {
      scheduleFrameReveal(video)
    }
  }

  function handleDurationChange() {
    readDurationFromElement()
  }

  function handleVideoError() {
    window.clearTimeout(firstFrameTimerRef.current)
    firstFrameTimerRef.current = 0
    cancelFrameReveal()

    // Algunos WebM (por ejemplo los grabados con MediaRecorder) fallan al
    // buscar el primer fotograma en Android WebView. Reintentamos una sola vez
    // sin búsqueda para mostrar el fotograma 0 real.
    if (!skipSeekRef.current) {
      skipSeekRef.current = true
      readyRef.current = false
      failedRef.current = false
      setFailed(false)
      setReady(false)
      setPlaying(false)
      setRetryKey((previous) => previous + 1)
      return
    }

    failedRef.current = true
    readyRef.current = false
    setFailed(true)
    setReady(false)
    setPlaying(false)
  }

  function handlePlay() {
    setPlaying(true)
    const video = videoRef.current
    if (video && !readyRef.current && video.readyState >= 2) {
      scheduleFrameReveal(video)
    }
  }

  function handlePause() {
    setPlaying(false)
  }

  function handleEnded() {
    const video = videoRef.current
    if (!video) return

    if (needsTrim && !disabled) {
      const targetMs = rangeRef.current.startMs
      try {
        video.currentTime = targetMs / 1000
      } catch {
        // El vídeo se queda al final si no se puede reposicionar.
      }
      loopSeekRef.current = false
      updateTimeLabel(targetMs / 1000, durationRef.current)
      updateNeedle(targetMs / 1000)
      const playPromise = video.play()
      if (playPromise?.catch) {
        playPromise.catch(() => {
          setPlaying(false)
        })
      }
      setPlaying(true)
      return
    }

    setPlaying(false)
    const targetMs = needsTrim ? rangeRef.current.startMs : 0
    try {
      video.currentTime = targetMs / 1000
    } catch {
      // El vídeo se queda al final si no se puede reposicionar.
    }
    updateTimeLabel(targetMs / 1000)
    updateNeedle(targetMs / 1000)
  }

  function handleTimeUpdate() {
    const video = videoRef.current
    if (!video) return

    const currentSeconds = video.currentTime
    updateTimeLabel(currentSeconds)
    updateNeedle(currentSeconds)

    // Al arrastrar el recortador el vídeo está pausado: no debemos devolverlo
    // al inicio, solo queremos ver el fotograma exacto del punto de corte.
    if (!showTrim || video.paused) return

    const { startMs, endMs } = rangeRef.current
    const totalMs = durationRef.current
    if (!(totalMs > 0) || !(endMs > 0)) return
    if (endMs >= totalMs - 60) return

    const endSeconds = endMs / 1000
    if (currentSeconds >= endSeconds && !loopSeekRef.current) {
      loopSeekRef.current = true
      try {
        video.currentTime = startMs / 1000
      } catch {
        // Sin búsqueda disponible.
      }
      updateTimeLabel(startMs / 1000, totalMs)
      updateNeedle(startMs / 1000)
    }
  }

  function togglePlay() {
    const video = videoRef.current
    if (!video || failed || disabled) return

    if (!video.paused) {
      video.pause()
      return
    }

    const { startMs, endMs } = rangeRef.current
    const currentMs = video.currentTime * 1000
    const totalMs = durationRef.current

    if (needsTrim && (currentMs < startMs - 80 || currentMs >= endMs - 80)) {
      try {
        video.currentTime = startMs / 1000
      } catch {
        // Se reproduce desde donde esté.
      }
    } else if (!needsTrim && totalMs > 0 && currentMs >= totalMs - 120) {
      try {
        video.currentTime = 0
      } catch {
        // Se reproduce desde donde esté.
      }
    }

    loopSeekRef.current = false
    const playPromise = video.play()
    if (playPromise?.catch) {
      playPromise.catch(() => {
        setPlaying(false)
      })
    }
  }

  function handleStageClick() {
    if (failed || disabled) return
    togglePlay()
  }

  function pauseForScrub() {
    const video = videoRef.current
    if (video && !video.paused) video.pause()
  }

  function updateStartMs(valueMs) {
    if (disabled) return
    const totalMs = durationRef.current
    if (!totalMs) return

    const current = rangeRef.current
    const minStart = Math.max(0, current.endMs - MAX_CLIP_MS)
    const maxStart = Math.max(0, current.endMs - MIN_CLIP_MS)
    const startMs = clamp(Math.round(Number(valueMs) || 0), minStart, maxStart)
    if (startMs === current.startMs) return

    pauseForScrub()
    applyRange({ startMs, endMs: current.endMs })
    scheduleSeek(startMs)
  }

  function updateEndMs(valueMs) {
    if (disabled) return
    const totalMs = durationRef.current
    if (!totalMs) return

    const current = rangeRef.current
    const minEnd = Math.min(totalMs, current.startMs + MIN_CLIP_MS)
    const maxEnd = Math.min(totalMs, current.startMs + MAX_CLIP_MS)
    const endMs = clamp(Math.round(Number(valueMs) || 0), minEnd, maxEnd)
    if (endMs === current.endMs) return

    pauseForScrub()
    applyRange({ startMs: current.startMs, endMs })
    // Al mover el final se previsualiza exactamente el punto de corte elegido.
    scheduleSeek(endMs)
  }

  function handleHandlePointerDown(which, event) {
    if (disabled) return
    const timeline = timelineRef.current
    const totalMs = durationRef.current
    if (!timeline || !(totalMs > 0)) return

    event.preventDefault()
    event.stopPropagation()
    pauseForScrub()

    const rect = timeline.getBoundingClientRect()
    if (!(rect.width > 0)) return

    const current = rangeRef.current
    const currentMs = which === 'start' ? current.startMs : current.endMs
    const centerX = rect.left + (currentMs / totalMs) * rect.width
    dragRef.current = {
      which,
      left: rect.left,
      width: rect.width,
      offsetX: event.clientX - centerX,
    }

    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Sin captura, los eventos siguen llegando mientras el dedo esté encima.
    }
    event.currentTarget.focus?.({ preventScroll: true })
  }

  function handleHandlePointerMove(event) {
    const drag = dragRef.current
    if (!drag) return

    event.preventDefault()
    const totalMs = durationRef.current
    if (!(drag.width > 0) || !(totalMs > 0)) return

    const x = event.clientX - drag.offsetX - drag.left
    const ratio = clamp(x / drag.width, 0, 1)
    const valueMs = ratio * totalMs
    if (drag.which === 'start') updateStartMs(valueMs)
    else updateEndMs(valueMs)
  }

  function handleHandlePointerUp(event) {
    if (!dragRef.current) return
    dragRef.current = null
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    } catch {
      // La captura ya se había liberado.
    }
  }

  function handleHandleLostCapture() {
    dragRef.current = null
  }

  function handleHandleKeyDown(which, event) {
    if (disabled) return
    const totalMs = durationRef.current
    if (!(totalMs > 0)) return

    const current = rangeRef.current
    const step = event.shiftKey ? 5000 : 1000
    const baseMs = which === 'start' ? current.startMs : current.endMs
    let targetMs = null

    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      targetMs = baseMs - step
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      targetMs = baseMs + step
    } else if (event.key === 'PageDown') {
      targetMs = baseMs - 5000
    } else if (event.key === 'PageUp') {
      targetMs = baseMs + 5000
    } else if (event.key === 'Home') {
      targetMs = which === 'start' ? 0 : current.startMs + MIN_CLIP_MS
    } else if (event.key === 'End') {
      targetMs =
        which === 'start'
          ? Math.min(totalMs, current.endMs - MIN_CLIP_MS)
          : Math.min(totalMs, current.startMs + MAX_CLIP_MS)
    }

    if (targetMs == null) return
    event.preventDefault()
    if (which === 'start') updateStartMs(targetMs)
    else updateEndMs(targetMs)
  }

  const totalSeconds = durationMs / 1000
  const startSeconds = range.startMs / 1000
  const startPercent =
    durationMs > 0 ? clamp((range.startMs / durationMs) * 100, 0, 100) : 0
  const endPercent =
    durationMs > 0 ? clamp((range.endMs / durationMs) * 100, 0, 100) : 0
  const selectedSeconds = Math.max(
    0,
    Math.round((range.endMs - range.startMs) / 1000),
  )

  return (
    <div className="status-video-preview">
      <div
        className={`status-video-preview__stage ${
          !failed && !disabled ? 'is-interactive' : ''
        }`}
        onClick={handleStageClick}
      >
        <video
          key={`${url}-${retryKey}`}
          ref={videoRef}
          className={`status-video-preview__video ${ready ? 'is-ready' : ''}`}
          src={url}
          poster={VIDEO_PLACEHOLDER_POSTER}
          playsInline
          preload="metadata"
          controls={false}
          controlsList="nodownload nofullscreen noremoteplayback"
          disablePictureInPicture
          disableRemotePlayback
          onLoadedMetadata={handleLoadedMetadata}
          onLoadedData={handleLoadedData}
          onSeeked={handleSeeked}
          onCanPlay={handleCanPlay}
          onDurationChange={handleDurationChange}
          onError={handleVideoError}
          onPlay={handlePlay}
          onPause={handlePause}
          onEnded={handleEnded}
          onTimeUpdate={handleTimeUpdate}
        />

        {!ready && !failed && (
          <span className="status-video-preview__loading" role="status">
            <Loader2
              size={18}
              className="status-compose__spin"
              aria-hidden="true"
            />
            Cargando vista previa…
          </span>
        )}

        {failed && (
          <span className="status-video-preview__error" role="alert">
            No se pudo cargar la vista previa del vídeo.
          </span>
        )}

        {!failed && (
          <>
            <button
              type="button"
              className={`status-video-preview__play ${
                playing ? 'is-playing' : ''
              }`}
              onClick={(event) => {
                event.stopPropagation()
                togglePlay()
              }}
              disabled={disabled}
              aria-label={playing ? 'Pausar vista previa' : 'Reproducir vista previa'}
              title={playing ? 'Pausar' : 'Reproducir'}
            >
              {playing ? (
                <Pause size={20} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={20} fill="currentColor" aria-hidden="true" />
              )}
            </button>
            <span
              ref={timeLabelRef}
              className="status-video-preview__time"
              aria-hidden="true"
            >
              {`0:00 / ${durationMs > 0 ? formatTrimTime(durationMs) : '--:--'}`}
            </span>
          </>
        )}
      </div>

      {showTrim && (
        <div
          className={`status-video-trim ${disabled ? 'is-disabled' : ''}`}
          role="group"
          aria-label="Fragmento del vídeo que se va a publicar"
        >
          <div className="status-video-trim__head">
            <strong>
              <Scissors size={12} aria-hidden="true" />
              Fragmento · máx. {formatTrimTime(MAX_CLIP_MS)}
            </strong>
            <span>
              {formatTrimTime(range.startMs)} – {formatTrimTime(range.endMs)} ·{' '}
              {selectedSeconds} s
            </span>
          </div>

          <div
            ref={timelineRef}
            className="status-video-trim__timeline"
            style={{
              '--trim-start': `${startPercent}%`,
              '--trim-end': `${endPercent}%`,
            }}
          >
            <div className="status-video-trim__strip" aria-hidden="true">
              {visibleThumbs.length > 0 ? (
                visibleThumbs.map((thumbUrl) => (
                  <img
                    key={thumbUrl}
                    className="status-video-trim__thumb"
                    src={thumbUrl}
                    alt=""
                    draggable="false"
                    decoding="async"
                  />
                ))
              ) : (
                <span className="status-video-trim__fallback" />
              )}
            </div>

            <span
              className="status-video-trim__dim status-video-trim__dim--start"
              aria-hidden="true"
            />
            <span
              className="status-video-trim__dim status-video-trim__dim--end"
              aria-hidden="true"
            />
            <span className="status-video-trim__selection" aria-hidden="true" />
            <span
              ref={needleRef}
              className="status-video-trim__needle"
              aria-hidden="true"
            />

            <div
              className="status-video-trim__handle status-video-trim__handle--start"
              role="slider"
              tabIndex={disabled ? -1 : 0}
              aria-label="Inicio del fragmento del vídeo"
              aria-valuemin={0}
              aria-valuemax={Math.round(totalSeconds)}
              aria-valuenow={Math.round(startSeconds)}
              aria-valuetext={`${formatTrimTime(range.startMs)} – ${formatTrimTime(
                range.endMs,
              )} · ${selectedSeconds} s`}
              aria-disabled={disabled || undefined}
              style={{ left: `${startPercent}%` }}
              onPointerDown={(event) => handleHandlePointerDown('start', event)}
              onPointerMove={handleHandlePointerMove}
              onPointerUp={handleHandlePointerUp}
              onPointerCancel={handleHandlePointerUp}
              onLostPointerCapture={handleHandleLostCapture}
              onKeyDown={(event) => handleHandleKeyDown('start', event)}
            >
              <span
                className="status-video-trim__handle-bar"
                aria-hidden="true"
              >
                <span className="status-video-trim__handle-grip" />
              </span>
            </div>

            <div
              className="status-video-trim__handle status-video-trim__handle--end"
              role="slider"
              tabIndex={disabled ? -1 : 0}
              aria-label="Fin del fragmento del vídeo"
              aria-valuemin={0}
              aria-valuemax={Math.round(totalSeconds)}
              aria-valuenow={Math.round(range.endMs / 1000)}
              aria-valuetext={`${formatTrimTime(range.startMs)} – ${formatTrimTime(
                range.endMs,
              )} · ${selectedSeconds} s`}
              aria-disabled={disabled || undefined}
              style={{ left: `${endPercent}%` }}
              onPointerDown={(event) => handleHandlePointerDown('end', event)}
              onPointerMove={handleHandlePointerMove}
              onPointerUp={handleHandlePointerUp}
              onPointerCancel={handleHandlePointerUp}
              onLostPointerCapture={handleHandleLostCapture}
              onKeyDown={(event) => handleHandleKeyDown('end', event)}
            >
              <span
                className="status-video-trim__handle-bar"
                aria-hidden="true"
              >
                <span className="status-video-trim__handle-grip" />
              </span>
            </div>
          </div>

          <div className="status-video-trim__scale" aria-hidden="true">
            <span>{formatTrimTime(0)}</span>
            <span>{formatTrimTime(durationMs / 2)}</span>
            <span>{formatTrimTime(durationMs)}</span>
          </div>
        </div>
      )}
    </div>
  )
}

export default memo(StatusVideoPreview)
