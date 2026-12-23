/**
 * Preparación de vídeos para los estados de Fiun.
 *
 * En el cliente (WebView de Android o navegador) recortamos a 60 segundos y,
 * si el archivo pesa más de 15 MB, lo volvemos a codificar con canvas +
 * MediaRecorder bajando resolución y bitrate. Así el vídeo llega ligero a
 * Supabase Storage sin depender de un servidor de transcodificación.
 */

export const STATUS_VIDEO_MAX_SECONDS = 60
export const STATUS_VIDEO_MAX_BYTES = 15 * 1024 * 1024
export const STATUS_VIDEO_SOURCE_MAX_BYTES = 250 * 1024 * 1024
/** Tamaño máximo para subir el original si no se puede recodificar. */
export const STATUS_VIDEO_DIRECT_MAX_BYTES = 50 * 1024 * 1024

const AUDIO_BITS_PER_SECOND = 96_000
const FRAME_RATE = 30
const MIN_VIDEO_BITS = 420_000
const MAX_VIDEO_BITS = 2_400_000

const MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
]

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function even(value) {
  const rounded = Math.max(2, Math.round(value))
  return rounded % 2 === 0 ? rounded : rounded - 1
}

/** ¿Este WebView puede recodificar vídeo en el cliente? */
export function canPrepareStatusVideo() {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  )
}

export function pickVideoMimeType() {
  if (typeof MediaRecorder === 'undefined') return ''
  if (typeof MediaRecorder.isTypeSupported !== 'function') return ''

  return (
    MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
  )
}

/** Lee duración y tamaño en píxeles de un vídeo local. */
export function readVideoInfo(url) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    let settled = false
    let timer = 0

    function cleanup() {
      window.clearTimeout(timer)
      video.onloadedmetadata = null
      video.ondurationchange = null
      video.onloadeddata = null
      video.ontimeupdate = null
      video.onerror = null
      video.removeAttribute('src')
      try {
        video.load()
      } catch {
        // Liberación best-effort.
      }
      video.remove()
    }

    function finish(info) {
      if (settled) return
      settled = true
      cleanup()
      resolve(info)
    }

    function readKnownDuration() {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        finish({
          duration: video.duration,
          width: video.videoWidth || 0,
          height: video.videoHeight || 0,
        })
        return true
      }

      return false
    }

    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    // Algunos WebView de Android solo calculan la duración si el vídeo está
    // en el documento. Lo mantenemos oculto y fuera del flujo.
    video.setAttribute('aria-hidden', 'true')
    video.style.position = 'fixed'
    video.style.left = '-9999px'
    video.style.top = '0'
    video.style.width = '1px'
    video.style.height = '1px'
    video.style.opacity = '0'
    video.style.pointerEvents = 'none'

    video.onloadedmetadata = () => {
      if (readKnownDuration()) return

      // Duración infinita o desconocida: solo saltamos al final si hay un
      // rango buscable finito. Un salto ciego a 1e7 falla en Android WebView
      // con los WebM de MediaRecorder.
      try {
        const seekable = video.seekable
        if (seekable?.length) {
          const end = seekable.end(seekable.length - 1)
          if (Number.isFinite(end) && end > 0 && end < 1e6) {
            video.currentTime = end
          }
        }
      } catch {
        // Si no se puede buscar, esperamos al tiempo límite.
      }
    }

    video.ondurationchange = readKnownDuration
    video.onloadeddata = readKnownDuration
    video.ontimeupdate = readKnownDuration
    video.onerror = () =>
      finish({ duration: 0, width: 0, height: 0 })

    // Nunca bloqueamos la publicación para siempre: si el WebView no expone
    // metadatos, devolvemos duración 0 y el compositor sube el original.
    timer = window.setTimeout(
      () => finish({ duration: 0, width: 0, height: 0 }),
      7000,
    )

    document.body.appendChild(video)
    video.src = url
    video.load()
  })
}

function loadVideoElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')

    video.preload = 'auto'
    video.playsInline = true
    video.muted = false

    function cleanup() {
      video.onloadedmetadata = null
      video.onerror = null
    }

    video.onloadedmetadata = () => {
      if (!video.videoWidth || !video.videoHeight) {
        cleanup()
        URL.revokeObjectURL(url)
        reject(new Error('El vídeo no tiene una imagen que se pueda procesar.'))
        return
      }

      cleanup()
      resolve({ video, url })
    }

    video.onerror = () => {
      cleanup()
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo leer el vídeo. Prueba con otro archivo.'))
    }

    video.src = url
  })
}

function dimensionsFor(width, height, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return {
    width: even(width * scale),
    height: even(height * scale),
  }
}

function profileFor(clipSeconds, ratio, maxBytes = STATUS_VIDEO_MAX_BYTES) {
  const availableBits =
    (maxBytes * 8 * ratio) / Math.max(0.5, clipSeconds)
  const videoBits = clamp(
    availableBits - AUDIO_BITS_PER_SECOND,
    MIN_VIDEO_BITS,
    MAX_VIDEO_BITS,
  )

  let maxSide = 640
  if (videoBits >= 1_900_000) maxSide = 1280
  else if (videoBits >= 1_150_000) maxSide = 960
  else if (videoBits >= 720_000) maxSide = 854

  return { videoBits, maxSide }
}

function waitForSeek(video, time) {
  return new Promise((resolve) => {
    let settled = false

    function finish() {
      if (settled) return
      settled = true
      video.removeEventListener('seeked', finish)
      resolve()
    }

    video.addEventListener('seeked', finish, { once: true })
    try {
      video.currentTime = time
    } catch {
      finish()
    }

    // Algunos WebView no disparan `seeked` si ya estaban en ese instante.
    window.setTimeout(finish, 1200)
  })
}

async function recordClip({
  file,
  startSeconds,
  clipSeconds,
  maxSide,
  videoBitsPerSecond,
  mimeType,
  onProgress,
}) {
  const { video, url } = await loadVideoElement(file)
  const { width, height } = dimensionsFor(
    video.videoWidth,
    video.videoHeight,
    maxSide,
  )

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const context = canvas.getContext('2d', { alpha: false })
  if (!context) {
    URL.revokeObjectURL(url)
    throw new Error('No se pudo preparar el lienzo del vídeo.')
  }

  const stream = canvas.captureStream(FRAME_RATE)
  let closeAudio = null
  let audioTrack = null

  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext
    if (!AudioCtor) {
      throw new Error('Este dispositivo no puede conservar el audio del vídeo.')
    }

    const audioContext = new AudioCtor()
    if (audioContext.state === 'suspended') {
      await audioContext.resume().catch(() => {})
    }

    const sourceNode = audioContext.createMediaElementSource(video)
    const destination = audioContext.createMediaStreamDestination()
    sourceNode.connect(destination)
    audioTrack = destination.stream.getAudioTracks()[0] ?? null

    if (!audioTrack) {
      throw new Error('El vídeo no tiene una pista de audio que se pueda conservar.')
    }

    stream.addTrack(audioTrack)

    // El audio se captura pero no se reproduce por el altavoz.
    closeAudio = () => {
      try {
        sourceNode.disconnect()
      } catch {
        // Ya estaba desconectado.
      }
      try {
        destination.disconnect()
      } catch {
        // Ya estaba desconectado.
      }
      audioContext.close().catch(() => {})
    }
  } catch {
    stream.getTracks().forEach((track) => track.stop())
    closeAudio?.()
    URL.revokeObjectURL(url)
    throw new Error(
      'No se pudo conservar el audio al comprimir el vídeo. Se intentará subir el original.',
    )
  }

  const recorderOptions = {
    videoBitsPerSecond,
    audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
  }
  if (mimeType) recorderOptions.mimeType = mimeType

  let recorder
  try {
    recorder = new MediaRecorder(stream, recorderOptions)
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop())
    closeAudio?.()
    URL.revokeObjectURL(url)
    throw error
  }

  const chunks = []

  const stopped = new Promise((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunks.push(event.data)
    }
    recorder.onerror = (event) => {
      reject(event?.error ?? new Error('La compresión del vídeo falló.'))
    }
    recorder.onstop = () => resolve()
  })

  const start = Number.isFinite(video.duration) && video.duration > 0
    ? clamp(startSeconds, 0, Math.max(0, video.duration - 0.1))
    : 0
  // Si el WebView no expone la duración, grabamos hasta el máximo permitido
  // (o hasta que el vídeo termine). Así nunca subimos un original enorme.
  const clip =
    Number.isFinite(video.duration) && video.duration > 0
      ? Math.min(clipSeconds, Math.max(0.5, video.duration - start))
      : clipSeconds
  const end = start + clip

  if (start > 0.05) await waitForSeek(video, start)

  context.drawImage(video, 0, 0, width, height)
  recorder.start(250)

  try {
    await video.play()
  } catch {
    recorder.stop()
    await stopped.catch(() => {})
    stream.getTracks().forEach((track) => track.stop())
    closeAudio?.()
    URL.revokeObjectURL(url)
    throw new Error(
      'No se pudo reproducir el vídeo con audio para recortarlo. Se intentará subir el original.',
    )
  }

  await new Promise((resolve) => {
    let finished = false
    let frame = 0
    let watchdog = 0

    function finish() {
      if (finished) return
      finished = true
      window.cancelAnimationFrame(frame)
      window.clearTimeout(watchdog)
      resolve()
    }

    function draw() {
      if (finished) return

      try {
        context.drawImage(video, 0, 0, width, height)
      } catch {
        // Un fotograma suelto puede fallar; seguimos con el siguiente.
      }

      const progress = clamp((video.currentTime - start) / clip, 0, 1)
      onProgress?.(progress)

      if (video.ended || video.currentTime >= end - 0.02) {
        finish()
        return
      }

      frame = window.requestAnimationFrame(draw)
    }

    // Respaldo por si el WebView pausa requestAnimationFrame.
    watchdog = window.setTimeout(finish, (clip + 3) * 1000)
    frame = window.requestAnimationFrame(draw)
  })

  try {
    video.pause()
  } catch {
    // El vídeo ya había terminado.
  }

  if (recorder.state !== 'inactive') recorder.stop()
  await stopped

  stream.getTracks().forEach((track) => track.stop())
  closeAudio?.()
  URL.revokeObjectURL(url)
  video.removeAttribute('src')
  try {
    video.load()
  } catch {
    // Liberación best-effort.
  }

  const blobType = recorder.mimeType || mimeType || 'video/webm'
  const blob = new Blob(chunks, { type: blobType })

  if (!blob.size) {
    throw new Error('La compresión no generó un vídeo válido.')
  }

  return { blob, width, height, duration: clip }
}

/**
 * Recorta y comprime un vídeo de estado antes de subirlo.
 * Devuelve un File listo para `uploadStatusMedia`.
 */
export async function prepareStatusVideo(
  file,
  {
    startSeconds = 0,
    endSeconds,
    maxSeconds = STATUS_VIDEO_MAX_SECONDS,
    maxBytes = STATUS_VIDEO_MAX_BYTES,
    onProgress,
  } = {},
) {
  if (!file) throw new Error('No hay vídeo para preparar.')

  const url = URL.createObjectURL(file)
  const info = await readVideoInfo(url)
  URL.revokeObjectURL(url)

  const durationUnknown = !info.duration || info.duration <= 0
  const needsShrink = file.size > maxBytes

  if (durationUnknown) {
    if (!needsShrink) {
      // Ya es ligero: se sube tal cual conservando su audio original.
      return {
        file,
        durationMs: null,
        bytes: file.size,
        processed: false,
        audioPreserved: true,
      }
    }

    if (!canPrepareStatusVideo()) {
      if (file.size <= STATUS_VIDEO_DIRECT_MAX_BYTES) {
        return {
          file,
          durationMs: null,
          bytes: file.size,
          processed: false,
          audioPreserved: true,
        }
      }

      throw new Error(
        'Este dispositivo no puede comprimir el vídeo. Elige uno de 1 minuto y menos de 15 MB.',
      )
    }
  }

  const safeStart = durationUnknown
    ? Math.max(0, Number(startSeconds) || 0)
    : clamp(Number(startSeconds) || 0, 0, Math.max(0, info.duration - 0.5))
  const requestedEnd = Number.isFinite(Number(endSeconds))
    ? Number(endSeconds)
    : durationUnknown
      ? maxSeconds
      : info.duration
  const safeEnd = durationUnknown
    ? maxSeconds
    : clamp(
        requestedEnd,
        Math.min(info.duration, safeStart + 0.5),
        Math.min(info.duration, safeStart + maxSeconds),
      )
  const clipSeconds = durationUnknown
    ? maxSeconds
    : Math.max(0.5, Math.min(maxSeconds, safeEnd - safeStart))
  const needsTrim =
    !durationUnknown &&
    (safeStart > 0.01 ||
      safeEnd < info.duration - 0.01 ||
      info.duration > maxSeconds + 0.01)
  const skipped = !durationUnknown && !needsTrim && !needsShrink

  if (skipped) {
    return {
      file,
      durationMs: Math.round(info.duration * 1000),
      processed: false,
    }
  }

  if (!canPrepareStatusVideo()) {
    throw new Error(
      'Este dispositivo no puede comprimir el vídeo. Elige uno de 1 minuto y menos de 15 MB.',
    )
  }

  const mimeType = pickVideoMimeType()
  const sourceBitsPerSecond =
    (file.size * 8) / Math.max(1, durationUnknown ? maxSeconds : info.duration)
  const attempts = [0.78, 0.52, 0.34]
  let lastResult = null

  for (let index = 0; index < attempts.length; index += 1) {
    const { videoBits, maxSide } = profileFor(clipSeconds, attempts[index])
    const cappedBits = Math.min(
      videoBits,
      Math.max(
        MIN_VIDEO_BITS,
        sourceBitsPerSecond - AUDIO_BITS_PER_SECOND,
      ),
    )

    const result = await recordClip({
      file,
      startSeconds: safeStart,
      clipSeconds,
      maxSide,
      videoBitsPerSecond: Math.round(cappedBits),
      mimeType,
      onProgress: (progress) =>
        onProgress?.(clamp(progress, 0, 1), index, attempts.length),
    })

    lastResult = result

    if (result.blob.size <= maxBytes || index === attempts.length - 1) break
  }

  const { blob, duration } = lastResult
  const baseType = (blob.type || 'video/webm').split(';')[0]
  const extension = baseType.includes('mp4') ? 'mp4' : 'webm'
  const output = new File(
    [blob],
    `estado-${Date.now()}.${extension}`,
    { type: baseType },
  )

  return {
    file: output,
    durationMs: Math.round(duration * 1000),
    bytes: output.size,
    processed: true,
  }
}

export const CHAT_VIDEO_OPTIMIZE_TRIGGER_BYTES = 8 * 1024 * 1024
export const CHAT_VIDEO_OPTIMIZE_MAX_BYTES = 15 * 1024 * 1024
export const CHAT_VIDEO_OPTIMIZE_MAX_SECONDS = 300

/**
 * Optimización ligera para vídeos del chat.
 *
 * Los vídeos pequeños se envían tal cual para no gastar batería ni tiempo en
 * teléfonos de gama baja. Los pesados se recodifican a un perfil moderado. Si
 * el WebView no permite procesarlos, el vídeo dura demasiado o la recodificación
 * falla, se devuelve el archivo original para que la subida decida.
 */
export async function prepareChatVideoForUpload(
  file,
  {
    triggerBytes = CHAT_VIDEO_OPTIMIZE_TRIGGER_BYTES,
    maxBytes = CHAT_VIDEO_OPTIMIZE_MAX_BYTES,
    maxSeconds = CHAT_VIDEO_OPTIMIZE_MAX_SECONDS,
    onProgress,
  } = {},
) {
  if (!file) throw new Error('No hay vídeo para preparar.')

  const sourceType = String(file.type ?? '').toLowerCase()
  if (!sourceType.startsWith('video/')) return file
  if (!(file.size > triggerBytes)) return file

  const url = URL.createObjectURL(file)
  let info = null
  try {
    info = await readVideoInfo(url)
  } finally {
    URL.revokeObjectURL(url)
  }

  const duration = Number(info?.duration) || 0
  if (duration <= 0 || duration > maxSeconds) return file
  if (!canPrepareStatusVideo()) return file

  const mimeType = pickVideoMimeType()
  const sourceBitsPerSecond =
    (file.size * 8) / Math.max(1, duration)
  const attempts = [0.78, 0.52, 0.34]
  let lastResult = null

  try {
    for (let index = 0; index < attempts.length; index += 1) {
      const { videoBits, maxSide } = profileFor(
        duration,
        attempts[index],
        maxBytes,
      )
      const cappedBits = Math.min(
        videoBits,
        Math.max(
          MIN_VIDEO_BITS,
          sourceBitsPerSecond - AUDIO_BITS_PER_SECOND,
        ),
      )

      const result = await recordClip({
        file,
        startSeconds: 0,
        clipSeconds: duration,
        maxSide,
        videoBitsPerSecond: Math.round(cappedBits),
        mimeType,
        onProgress: (progress) =>
          onProgress?.(clamp(progress, 0, 1), index, attempts.length),
      })

      lastResult = result

      if (result.blob.size <= maxBytes || index === attempts.length - 1) {
        break
      }
    }
  } catch {
    // Sin recodificación fiable: se conserva el original para no bloquear el
    // envío; la validación de tamaño de la subida sigue aplicando.
    return file
  }

  if (!lastResult?.blob?.size) return file
  if (lastResult.blob.size >= file.size) return file

  const { blob } = lastResult
  const baseType = (blob.type || mimeType || 'video/webm').split(';')[0]
  const extension = baseType.includes('mp4') ? 'mp4' : 'webm'
  const baseName = String(file.name ?? 'video').replace(/\.[^.]+$/, '')

  try {
    return new File(
      [blob],
      `${baseName || 'video'}-optimizado.${extension}`,
      { type: baseType, lastModified: Date.now() },
    )
  } catch {
    return file
  }
}
