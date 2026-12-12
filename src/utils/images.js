export const PROFILE_PHOTO_SIZE = 360
export const BANNER_IMAGE_WIDTH = 1200
export const BANNER_IMAGE_HEIGHT = 400
const PREVIEW_IMAGE_MAX_SIZE = 1600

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

function createPreviewDataUrl(image) {
  const naturalWidth = image.naturalWidth || image.width
  const naturalHeight = image.naturalHeight || image.height
  const scale = Math.min(
    1,
    PREVIEW_IMAGE_MAX_SIZE / Math.max(naturalWidth, naturalHeight),
  )
  const width = Math.max(1, Math.round(naturalWidth * scale))
  const height = Math.max(1, Math.round(naturalHeight * scale))
  const { canvas, context } = createCanvas(width, height)

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(image, 0, 0, width, height)

  return canvas.toDataURL('image/jpeg', 0.9)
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
 * Lee el archivo y devuelve la imagen decodificada junto con una vista previa
 * optimizada. No se rechazan archivos grandes: la app reduce y comprime la
 * imagen automáticamente al generar el banner o la foto de perfil.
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
      dataUrl: createPreviewDataUrl(image),
      image,
      width,
      height,
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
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
 * Recorta el área elegida por el usuario y la deja en un cuadrado optimizado.
 */
export function cropProfilePhoto(
  image,
  crop,
  { size = PROFILE_PHOTO_SIZE, quality = 0.88 } = {},
) {
  const { canvas, context } = createCanvas(size, size)

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, size, size)
  context.drawImage(
    image,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    size,
    size,
  )

  return canvas.toDataURL('image/jpeg', quality)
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
