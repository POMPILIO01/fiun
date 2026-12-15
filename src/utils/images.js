export const PROFILE_PHOTO_SIZE = 360
export const BANNER_IMAGE_WIDTH = 1200
export const BANNER_IMAGE_HEIGHT = 400
const ORIGINAL_IMAGE_MAX_SIZE = 2048

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image()

    image.onload = () => resolve(image)
    image.onerror = () =>
      reject(new Error('La imagen seleccionada no es válida.'))
    image.src = source
  })
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')

  if (!context) throw new Error('No se pudo procesar la imagen.')

  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'

  return { canvas, context }
}

/**
 * Genera la imagen original completa (sin recortar) para el visor a pantalla
 * completa. Solo limita el lado mayor para que el archivo siga siendo ligero.
 */
/**
 * Límites por defecto para subir la foto de perfil o el banner originales.
 * `social.js` intenta leer el límite real del bucket y, si el servidor rechaza
 * el archivo por tamaño, vuelve a preparar la imagen con un objetivo menor.
 */
export const PROFILE_UPLOAD_MAX_BYTES = 15 * 1024 * 1024
export const PROFILE_IMAGE_MIME_TYPES = Object.freeze([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
])

const PROFILE_UPLOAD_MIN_BYTES = 48 * 1024
const PROFILE_UPLOAD_MAX_SIDE = 6000
const PROFILE_UPLOAD_MAX_ROUNDS = 16
const PROFILE_UPLOAD_QUALITY_MAX = 0.94
const PROFILE_UPLOAD_QUALITY_MIN = 0.4

function mimeExtension(type) {
  if (type === 'image/png') return 'png'
  if (type === 'image/webp') return 'webp'
  if (type === 'image/gif') return 'gif'
  return 'jpg'
}

function normalizeMimeList(list) {
  const values = Array.isArray(list)
    ? list.map((value) => String(value || '').toLowerCase()).filter(Boolean)
    : []

  return values.length ? values : [...PROFILE_IMAGE_MIME_TYPES]
}

function chooseUploadMimeType(allowed) {
  if (allowed.includes('image/jpeg')) return 'image/jpeg'
  if (allowed.includes('image/webp')) return 'image/webp'
  if (allowed.includes('image/png')) return 'image/png'
  return allowed[0] || 'image/jpeg'
}

export function createOriginalDataUrl(image) {
  const naturalWidth = image.naturalWidth || image.width
  const naturalHeight = image.naturalHeight || image.height
  const scale = Math.min(
    1,
    ORIGINAL_IMAGE_MAX_SIZE / Math.max(naturalWidth, naturalHeight),
  )
  const width = Math.max(1, Math.round(naturalWidth * scale))
  const height = Math.max(1, Math.round(naturalHeight * scale))
  const { canvas, context } = createCanvas(width, height)

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(image, 0, 0, width, height)

  return canvas.toDataURL('image/jpeg', 0.92)
}

function drawCover(context, image, width, height) {
  const scale = Math.max(
    width / image.naturalWidth,
    height / image.naturalHeight,
  )
  const drawWidth = image.naturalWidth * scale
  const drawHeight = image.naturalHeight * scale

  context.drawImage(
    image,
    (width - drawWidth) / 2,
    (height - drawHeight) / 2,
    drawWidth,
    drawHeight,
  )
}

/**
 * Lee el archivo original sin pasar por canvas ni recomprimirlo. Devuelve una
 * URL temporal (para la vista previa del encuadre) y las dimensiones reales.
 * Quien recibe la fuente debe llamar a `releaseImageSource` al terminar.
 */
export async function readImageFile(file) {
  if (!file?.type?.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido.')
  }

  const objectUrl = URL.createObjectURL(file)

  try {
    const image = await loadImage(objectUrl)
    const width = image.naturalWidth || image.width
    const height = image.naturalHeight || image.height

    if (!width || !height) {
      throw new Error('La imagen seleccionada no es válida.')
    }

    return {
      dataUrl: objectUrl,
      objectUrl,
      file,
      image,
      width,
      height,
    }
  } catch (error) {
    URL.revokeObjectURL(objectUrl)
    throw error
  }
}

/** Libera la URL temporal creada por `readImageFile` (si existe). */
export function releaseImageSource(source) {
  if (!source?.objectUrl) return

  try {
    URL.revokeObjectURL(source.objectUrl)
  } catch {
    // La URL ya estaba liberada.
  }
}

/** Convierte el archivo original a data URL sin modificar su contenido. */
export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No se pudo leer la imagen.'))
      return
    }

    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () =>
      reject(new Error('No se pudo leer la imagen seleccionada.'))
    reader.readAsDataURL(file)
  })
}

/** Mide una imagen ya existente (URL remota, data URL o blob) sin procesarla. */
export async function readImageDimensions(source) {
  const image = await loadImage(source)
  const width = image.naturalWidth || image.width
  const height = image.naturalHeight || image.height

  if (!width || !height) {
    throw new Error('La imagen seleccionada no es válida.')
  }

  return { width, height }
}

/**
 * Indica si la foto necesita pasar por el cuadro de recorte: cuando supera el
 * tamaño final o cuando no es cuadrada (habría que recortarla a ciegas).
 */
export function shouldCropProfilePhoto(
  width,
  height,
  size = PROFILE_PHOTO_SIZE,
) {
  if (width > size || height > size) return true

  return Math.abs(width / height - 1) > 0.01
}

/**
 * Recorta el área elegida por el usuario y la dibuja en el tamaño indicado.
 */
export function cropImage(
  image,
  crop,
  { width, height, quality = 0.88 } = {},
) {
  const { canvas, context } = createCanvas(width, height)

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(
    image,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    width,
    height,
  )

  return canvas.toDataURL('image/jpeg', quality)
}

/**
 * Recorta el área elegida por el usuario y la deja en un cuadrado optimizado.
 */
export function cropProfilePhoto(
  image,
  crop,
  { size = PROFILE_PHOTO_SIZE, quality = 0.88 } = {},
) {
  return cropImage(image, crop, { width: size, height: size, quality })
}

/**
 * Recorta el área elegida por el usuario para el banner (proporción 3:1).
 */
export function cropBannerImage(
  image,
  crop,
  {
    width = BANNER_IMAGE_WIDTH,
    height = BANNER_IMAGE_HEIGHT,
    quality = 0.84,
  } = {},
) {
  return cropImage(image, crop, { width, height, quality })
}

/**
 * Ajusta cualquier foto al formato del banner. Si la foto es muy vertical o
 * está muy "cerrada", en lugar de recortarla en exceso se aleja y se muestra
 * completa sobre un fondo desenfocado de la misma imagen.
 */
export function createBannerImage(
  image,
  {
    width = BANNER_IMAGE_WIDTH,
    height = BANNER_IMAGE_HEIGHT,
    quality = 0.84,
  } = {},
) {
  const naturalWidth = image.naturalWidth || image.width
  const naturalHeight = image.naturalHeight || image.height
  const targetRatio = width / height
  const imageRatio = naturalWidth / naturalHeight
  const keptFraction =
    imageRatio >= 1 ? targetRatio / imageRatio : imageRatio / targetRatio

  const { canvas, context } = createCanvas(width, height)

  if (keptFraction >= 0.42) {
    // La foto entra bien en el banner: recorte centrado clásico.
    drawCover(context, image, width, height)
  } else {
    // Foto muy vertical o demasiado cerrada: fondo desenfocado + foto
    // completa, para alejarla en lugar de recortarla en exceso.
    const blurWidth = Math.ceil(width / 30)
    const blurHeight = Math.ceil(height / 30)
    const blurCanvas = createCanvas(blurWidth, blurHeight)

    drawCover(blurCanvas.context, image, blurWidth, blurHeight)
    context.drawImage(
      blurCanvas.canvas,
      0,
      0,
      blurWidth,
      blurHeight,
      0,
      0,
      width,
      height,
    )

    context.fillStyle = 'rgba(4, 20, 40, 0.32)'
    context.fillRect(0, 0, width, height)

    const scale = Math.min(width / naturalWidth, height / naturalHeight)
    const drawWidth = naturalWidth * scale
    const drawHeight = naturalHeight * scale
    const drawX = (width - drawWidth) / 2
    const drawY = (height - drawHeight) / 2

    context.save()
    context.shadowColor = 'rgba(3, 18, 38, 0.55)'
    context.shadowBlur = 34
    context.drawImage(image, drawX, drawY, drawWidth, drawHeight)
    context.restore()

    const blend = context.createLinearGradient(0, 0, width, 0)
    blend.addColorStop(0, 'rgba(3, 18, 38, 0.32)')
    blend.addColorStop(0.18, 'rgba(3, 18, 38, 0)')
    blend.addColorStop(0.82, 'rgba(3, 18, 38, 0)')
    blend.addColorStop(1, 'rgba(3, 18, 38, 0.32)')
    context.fillStyle = blend
    context.fillRect(0, 0, width, height)
  }

  return canvas.toDataURL('image/jpeg', quality)
}

export const STATUS_IMAGE_MAX_SIDE = 1920
export const STATUS_IMAGE_QUALITY = 0.86

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob?.size) resolve(blob)
        else reject(new Error('No se pudo procesar la imagen.'))
      },
      type,
      quality,
    )
  })
}

/**
 * Reduce y convierte la foto de un estado a JPEG antes de subirla. Así una
 * foto de 12 MB del teléfono viaja como ~600 KB y la publicación no se corta
 * por la red ni por el tamaño del archivo.
 */
export async function prepareStatusImage(
  file,
  { maxSide = STATUS_IMAGE_MAX_SIDE, quality = STATUS_IMAGE_QUALITY } = {},
) {
  if (!file) return file
  if (!String(file.type ?? '').startsWith('image/')) return file

  const objectUrl = URL.createObjectURL(file)

  try {
    const image = await loadImage(objectUrl).catch(() => null)
    if (!image) return file

    const naturalWidth = image.naturalWidth || image.width
    const naturalHeight = image.naturalHeight || image.height

    if (!naturalWidth || !naturalHeight) return file

    const isGif = String(file.type).includes('gif')
    // Los GIF animados se conservan tal cual para no perder la animación.
    if (isGif) return file

    const scale = Math.min(
      1,
      maxSide / Math.max(naturalWidth, naturalHeight),
    )
    const width = Math.max(1, Math.round(naturalWidth * scale))
    const height = Math.max(1, Math.round(naturalHeight * scale))

    // Si ya es pequeña y ligera, no hace falta recomprimirla.
    if (scale === 1 && file.size <= 900 * 1024) return file

    const { canvas, context } = createCanvas(width, height)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)

    const blob = await canvasToBlob(canvas, 'image/jpeg', quality).catch(
      () => null,
    )
    if (!blob?.size) return file

    // Nunca subimos algo más pesado que el original.
    if (blob.size >= file.size) return file

    const baseName = String(file.name ?? 'estado').replace(/\.[^.]+$/, '')

    return new File([blob], `${baseName || 'estado'}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    })
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/**
 * Prepara una foto de perfil o banner para subirla sin superar el límite del
 * bucket. Si el archivo original ya cabe y su formato está permitido se sube
 * intacto; si no, se recomprime manteniendo primero la resolución completa y
 * bajando solo lo imprescindible (calidad y, después, tamaño) para conservar
 * la mejor calidad posible dentro del límite permitido.
 */
export async function prepareProfileUpload(
  file,
  {
    maxBytes = PROFILE_UPLOAD_MAX_BYTES,
    allowedMimeTypes = PROFILE_IMAGE_MIME_TYPES,
    forceReencode = false,
  } = {},
) {
  if (!file?.size) throw new Error('La imagen está vacía.')

  const originalType = String(file.type || '').toLowerCase()
  const allowed = normalizeMimeList(allowedMimeTypes)
  const limit = Math.max(
    PROFILE_UPLOAD_MIN_BYTES,
    Math.floor(Number(maxBytes) || PROFILE_UPLOAD_MAX_BYTES),
  )
  // Margen de seguridad para no quedar justo en el borde del límite.
  const target = Math.max(
    PROFILE_UPLOAD_MIN_BYTES,
    Math.floor(limit * 0.97),
  )
  const typeAllowed = allowed.includes(originalType)

  if (!forceReencode && typeAllowed && file.size <= target) {
    return {
      blob: file,
      contentType: originalType,
      extension: mimeExtension(originalType),
      adapted: false,
      size: file.size,
      width: 0,
      height: 0,
      quality: null,
    }
  }

  const encodeType = chooseUploadMimeType(allowed)
  const objectUrl = URL.createObjectURL(file)

  try {
    let image
    try {
      image = await loadImage(objectUrl)
    } catch {
      throw new Error(
        'No se pudo leer la imagen. Prueba con una foto JPG, PNG o WebP.',
      )
    }

    const naturalWidth = image.naturalWidth || image.width
    const naturalHeight = image.naturalHeight || image.height
    if (!naturalWidth || !naturalHeight) {
      throw new Error('La imagen seleccionada no es válida.')
    }

    const maxSide = Math.max(naturalWidth, naturalHeight)
    const initialScale = Math.min(1, PROFILE_UPLOAD_MAX_SIDE / maxSide)
    let width = Math.max(1, Math.round(naturalWidth * initialScale))
    let height = Math.max(1, Math.round(naturalHeight * initialScale))
    let result = null

    for (let round = 0; round < PROFILE_UPLOAD_MAX_ROUNDS; round += 1) {
      const { canvas, context } = createCanvas(width, height)

      if (encodeType === 'image/jpeg') {
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, width, height)
      }
      context.drawImage(image, 0, 0, width, height)

      let candidate = null
      let smallest = null

      if (encodeType === 'image/png') {
        smallest = await canvasToBlob(canvas, encodeType)
        if (smallest.size <= target) {
          candidate = { blob: smallest, quality: null }
        }
      } else {
        const high = await canvasToBlob(
          canvas,
          encodeType,
          PROFILE_UPLOAD_QUALITY_MAX,
        )

        if (high.size <= target) {
          candidate = { blob: high, quality: PROFILE_UPLOAD_QUALITY_MAX }
        } else {
          smallest = high
          const low = await canvasToBlob(
            canvas,
            encodeType,
            PROFILE_UPLOAD_QUALITY_MIN,
          )
          if (low.size < smallest.size) smallest = low

          if (low.size <= target) {
            let lo = PROFILE_UPLOAD_QUALITY_MIN
            let hi = PROFILE_UPLOAD_QUALITY_MAX
            let best = { blob: low, quality: lo }

            for (let step = 0; step < 4; step += 1) {
              const mid = (lo + hi) / 2
              const blob = await canvasToBlob(canvas, encodeType, mid)
              if (blob.size <= target) {
                best = { blob, quality: mid }
                lo = mid
              } else {
                hi = mid
              }
            }

            candidate = best
          }
        }
      }

      if (candidate) {
        result = { ...candidate, width, height }
        break
      }

      // Ni con la calidad mínima cabe: reducimos dimensiones manteniendo la
      // proporción y volvemos a probar. Así el archivo final conserva el mayor
      // detalle posible dentro del límite del servidor.
      const overflow = smallest?.size || 1
      const factor = Math.max(
        0.45,
        Math.min(0.88, Math.sqrt(target / overflow) * 0.97),
      )
      const nextWidth = Math.max(1, Math.floor(width * factor))
      const nextHeight = Math.max(1, Math.floor(height * factor))

      if (
        nextWidth === width &&
        nextHeight === height
      ) {
        break
      }

      width = Math.max(1, nextWidth)
      height = Math.max(1, nextHeight)

      if (Math.max(width, height) <= 96) break
    }

    if (!result) {
      throw new Error('No se pudo adaptar la imagen al tamaño permitido.')
    }

    return {
      blob: result.blob,
      contentType: result.blob.type || encodeType,
      extension: mimeExtension(encodeType),
      adapted: true,
      size: result.blob.size,
      width: result.width,
      height: result.height,
      quality: result.quality,
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
