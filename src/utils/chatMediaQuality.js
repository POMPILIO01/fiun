/**
 * Calidad de envío para fotos y vídeos del chat.
 *
 * - `optimized` (por defecto): redimensiona y comprime ligeramente antes de
 *   subir para ahorrar datos y memoria en teléfonos de gama baja.
 * - `original`: envía el archivo/Blob tal cual, sin recomprimir ni bajar la
 *   resolución.
 */

export const MEDIA_QUALITY_OPTIMIZED = 'optimized'
export const MEDIA_QUALITY_ORIGINAL = 'original'

// Umbrales para avisar de archivos pesados en conexión móvil.
const HEAVY_IMAGE_BYTES = 8 * 1024 * 1024
const HEAVY_VIDEO_BYTES = 20 * 1024 * 1024

export function normalizeMediaQuality(value) {
  return value === MEDIA_QUALITY_ORIGINAL
    ? MEDIA_QUALITY_ORIGINAL
    : MEDIA_QUALITY_OPTIMIZED
}

/** Tamaño legible aproximado, por ejemplo «4.2 MB» o «780 KB». */
export function formatMediaSize(bytes) {
  const size = Number(bytes)
  if (!Number.isFinite(size) || size <= 0) return ''

  const mb = size / (1024 * 1024)
  if (mb >= 1) {
    const digits = mb >= 10 ? 0 : 1
    return `${mb.toFixed(digits)} MB`
  }

  const kb = size / 1024
  if (kb >= 1) return `${Math.max(1, Math.round(kb))} KB`
  return `${Math.max(1, Math.round(size))} B`
}

/**
 * Estimación ligera (sin decodificar el archivo) del peso que tendrá el
 * archivo al aplicar la optimización del chat.
 */
export function estimateOptimizedSize(bytes, kind = 'image') {
  const size = Number(bytes)
  if (!Number.isFinite(size) || size <= 0) return 0

  if (kind === 'video') {
    // Los vídeos ya ligeros se dejan tal cual; los pesados se recodifican a un
    // perfil moderado (sin pasar de 15 MB).
    if (size <= 8 * 1024 * 1024) return size
    return Math.min(
      15 * 1024 * 1024,
      Math.max(1024 * 1024, Math.round(size * 0.55)),
    )
  }

  // Las fotos pequeñas se conservan; las grandes bajan a ~1920 px en JPEG.
  if (size <= 900 * 1024) return size
  return Math.min(size, 1100 * 1024)
}

/** ¿El archivo elegido es muy pesado para una conexión móvil? */
export function isHeavyMedia(bytes, kind = 'image') {
  const size = Number(bytes)
  if (!Number.isFinite(size) || size <= 0) return false
  const limit = kind === 'video' ? HEAVY_VIDEO_BYTES : HEAVY_IMAGE_BYTES
  return size >= limit
}

/** Detecta una conexión móvil o lenta cuando el WebView expone Network Info. */
export function isMobileConnection() {
  if (typeof navigator === 'undefined') return false

  try {
    const connection =
      navigator.connection ??
      navigator.mozConnection ??
      navigator.webkitConnection

    if (!connection) return false

    const type = String(connection.type ?? '').toLowerCase()
    const effectiveType = String(connection.effectiveType ?? '').toLowerCase()

    if (connection.saveData) return true
    if (type === 'cellular') return true

    return (
      effectiveType === 'slow-2g' ||
      effectiveType === '2g' ||
      effectiveType === '3g'
    )
  } catch {
    return false
  }
}
