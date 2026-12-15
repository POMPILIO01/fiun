/**
 * Utilidades ligeras para la selección múltiple de la galería.
 *
 * En teléfonos de gama baja no conviene leer ni decodificar varios archivos
 * pesados a la vez. Las miniaturas se generan de una en una, en tiempo libre
 * del hilo principal, y los envíos/encolados se ceden entre archivo y archivo.
 */

export const MAX_GALLERY_SELECTION = 10

const THUMB_SIZE = 160
const THUMB_QUALITY = 0.62

/** Cede el hilo principal para que la interfaz siga respondiendo. */
export function yieldToMainThread(timeout = 120) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve()
      return
    }

    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => resolve(), { timeout })
      return
    }

    window.setTimeout(resolve, 0)
  })
}

function drawSquareCover(context, source, size) {
  const sourceWidth = source.width || source.naturalWidth || 0
  const sourceHeight = source.height || source.naturalHeight || 0
  if (!sourceWidth || !sourceHeight) return false

  const scale = Math.max(size / sourceWidth, size / sourceHeight)
  const drawWidth = sourceWidth * scale
  const drawHeight = sourceHeight * scale
  context.drawImage(
    source,
    (size - drawWidth) / 2,
    (size - drawHeight) / 2,
    drawWidth,
    drawHeight,
  )
  return true
}

function thumbnailFromSource(source) {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = THUMB_SIZE
    canvas.height = THUMB_SIZE
    const context = canvas.getContext('2d')
    if (!context) return ''

    context.fillStyle = '#0a1c31'
    context.fillRect(0, 0, THUMB_SIZE, THUMB_SIZE)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'low'

    if (!drawSquareCover(context, source, THUMB_SIZE)) return ''
    return canvas.toDataURL('image/jpeg', THUMB_QUALITY)
  } catch {
    return ''
  }
}

function loadImageElement(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve({ image, url })
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo leer la miniatura.'))
    }
    image.src = url
  })
}

async function thumbnailFromBlob(blob) {
  if (!blob) return ''

  if (typeof createImageBitmap === 'function') {
    try {
      // Solo se reduce el ancho: la altura conserva la proporción original.
      const bitmap = await createImageBitmap(blob, {
        resizeWidth: THUMB_SIZE,
        resizeQuality: 'low',
      })
      try {
        return thumbnailFromSource(bitmap)
      } finally {
        bitmap?.close?.()
      }
    } catch {
      // WebView antiguo sin createImageBitmap con opciones: se usa <img>.
    }
  }

  const { image, url } = await loadImageElement(blob)
  try {
    return thumbnailFromSource(image)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Genera una miniatura cuadrada y muy ligera de una foto seleccionada.
 * Los vídeos no se decodifican aquí: usan su icono o la miniatura nativa.
 */
export async function createLightweightThumbnail(item) {
  if (!item || item.kind !== 'image') return ''
  if (item.thumbnailUrl) return item.thumbnailUrl

  let blob = item.file ?? null

  if (!blob) {
    const source = String(item.sourceUrl ?? '').trim()
    if (!source) return ''
    const response = await fetch(source)
    if (!response.ok) throw new Error('No se pudo leer la miniatura.')
    blob = await response.blob()
  }

  return thumbnailFromBlob(blob)
}
