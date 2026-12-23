import { memo, useEffect, useId, useRef, useState } from 'react'
import { useBackOverlay } from '../hooks/useBackOverlay'

import {
  AlertCircle,
  Camera,
  Images,
  Loader2,
  Send,
  Trash2,
  Type,
  Video,
  X,
} from 'lucide-react'
import {
  MEDIA_QUALITY_OPTIMIZED,
  MEDIA_QUALITY_ORIGINAL,
  estimateOptimizedSize,
  formatMediaSize,
  isHeavyMedia,
} from '../utils/chatMediaQuality'
import {
  createLightweightThumbnail,
  yieldToMainThread,
} from '../utils/mediaGallery'
import SafeVideo from './SafeVideo'

const CAPTION_MAX = 1000

// Solo para mostrar en el visor: las fotos gigantes se decodifican en un
// tamaño acotado y nunca se toca el File/Blob original que se enviará.
const PREVIEW_IMAGE_MAX_SIDE = 1280
const PREVIEW_IMAGE_JPEG_QUALITY = 0.82
const PREVIEW_IMAGE_MIN_BYTES = 1024 * 1024
const PREVIEW_IMAGE_MIN_PIXELS = 4 * 1024 * 1024

function resolutionPixels(value) {
  const match = String(value ?? '').match(/(\d{3,5})\s*[x×*]\s*(\d{3,5})/i)
  if (!match) return 0
  return Number(match[1]) * Number(match[2])
}

function isLargePreviewImage(item) {
  if (!item || item.kind === 'video') return false
  const hasSource = Boolean(
    item.file || String(item.sourceUrl ?? '').trim(),
  )
  if (!hasSource) return false

  const bytes = Math.max(0, Number(item.file?.size ?? item.size) || 0)
  if (bytes >= PREVIEW_IMAGE_MIN_BYTES) return true
  return resolutionPixels(item.resolution) >= PREVIEW_IMAGE_MIN_PIXELS
}

function readExifOrientation(bytes, view, start, end) {
  if (start + 14 > end) return 0
  if (
    bytes[start] !== 0x45 ||
    bytes[start + 1] !== 0x78 ||
    bytes[start + 2] !== 0x69 ||
    bytes[start + 3] !== 0x66
  ) {
    return 0
  }
  const tiff = start + 6
  const little =
    bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49
  const big =
    bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d
  if (!little && !big) return 0

  const ifd = tiff + view.getUint32(tiff + 4, little)
  if (ifd + 2 > end) return 0
  const entries = view.getUint16(ifd, little)
  for (let index = 0; index < entries; index += 1) {
    const entry = ifd + 2 + index * 12
    if (entry + 12 > end) break
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little)
      return value >= 1 && value <= 8 ? value : 0
    }
  }
  return 0
}

function parseJpegDimensions(bytes, view) {
  let offset = 2
  let orientation = 1
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1
      continue
    }
    let marker = bytes[offset + 1]
    while (marker === 0xff && offset + 2 < bytes.length) {
      offset += 1
      marker = bytes[offset + 1]
    }
    offset += 2
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      continue
    }
    if (marker === 0xda || marker === 0xd9) break
    if (offset + 2 > bytes.length) break
    const length = view.getUint16(offset, false)
    if (length < 2) break
    if (marker === 0xe1 && offset + length <= bytes.length) {
      const exif = readExifOrientation(
        bytes,
        view,
        offset + 2,
        offset + length,
      )
      if (exif) orientation = exif
    }
    const isSof =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    if (isSof && offset + 7 <= bytes.length) {
      let width = view.getUint16(offset + 5, false)
      let height = view.getUint16(offset + 3, false)
      if (orientation >= 5 && orientation <= 8) {
        ;[width, height] = [height, width]
      }
      if (width && height) return { width, height }
    }
    offset += length
  }
  return null
}

async function readImageDimensions(blob) {
  if (!blob || typeof blob.slice !== 'function') return null
  try {
    const head = await blob.slice(0, 512 * 1024).arrayBuffer()
    const bytes = new Uint8Array(head)
    const view = new DataView(head)
    if (bytes.length < 24) return null

    // PNG
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return {
        width: view.getUint32(16, false),
        height: view.getUint32(20, false),
      }
    }

    // GIF
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
      return {
        width: view.getUint16(6, true),
        height: view.getUint16(8, true),
      }
    }

    // WebP
    if (
      bytes.length >= 30 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15])
      if (chunk === 'VP8X') {
        const width =
          1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16))
        const height =
          1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16))
        return { width, height }
      }
      if (chunk === 'VP8 ') {
        return {
          width: view.getUint16(26, true) & 0x3fff,
          height: view.getUint16(28, true) & 0x3fff,
        }
      }
      if (chunk === 'VP8L' && bytes[20] === 0x2f) {
        const b0 = bytes[21]
        const b1 = bytes[22]
        const b2 = bytes[23]
        const b3 = bytes[24]
        return {
          width: 1 + (b0 | ((b1 & 0x3f) << 8)),
          height: 1 + (((b1 >> 6) & 0x03) | (b2 << 2) | ((b3 & 0x0f) << 10)),
        }
      }
    }

    // BMP
    if (bytes[0] === 0x42 && bytes[1] === 0x4d && bytes.length >= 26) {
      const width = Math.abs(view.getInt32(18, true))
      const height = Math.abs(view.getInt32(22, true))
      if (width && height) return { width, height }
    }

    // JPEG
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      return parseJpegDimensions(bytes, view)
    }
  } catch {
    // Sin cabecera legible: se usa el decodificador sin tamaño previo.
  }
  return null
}

function fitPreviewSize(width, height) {
  const scale = Math.min(
    1,
    PREVIEW_IMAGE_MAX_SIDE / Math.max(width, height),
  )
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

function paintPreviewCanvas(source, targetWidth, targetHeight) {
  if (!targetWidth || !targetHeight) return null
  const canvas = document.createElement('canvas')
  try {
    canvas.width = targetWidth
    canvas.height = targetHeight
    const context = canvas.getContext('2d')
    if (!context) {
      canvas.width = 0
      canvas.height = 0
      return null
    }

    context.fillStyle = '#06101c'
    context.fillRect(0, 0, targetWidth, targetHeight)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'medium'
    const sourceWidth =
      source.displayWidth || source.codedWidth || source.width || targetWidth
    const sourceHeight =
      source.displayHeight || source.codedHeight || source.height || targetHeight
    context.drawImage(
      source,
      0,
      0,
      sourceWidth,
      sourceHeight,
      0,
      0,
      targetWidth,
      targetHeight,
    )
    return canvas
  } catch {
    canvas.width = 0
    canvas.height = 0
    return null
  }
}

/**
 * Evita WebCodecs `ImageDecoder` con `desiredWidth/desiredHeight` (en Android
 * WebView no garantiza recortar la decodificación) y pide al decodificador
 * nativo de Chromium una sola dimensión redimensionada. Así Skia decodifica
 * el JPEG directamente al tamaño acotado de la vista previa.
 */
async function renderBoundedWithCreateImageBitmap(blob, targetSize) {
  if (typeof createImageBitmap !== 'function') return null

  let bitmap = null
  try {
    const useWidth = !targetSize || targetSize.width >= targetSize.height
    const options = {
      resizeQuality: 'low',
      ...(useWidth
        ? {
            resizeWidth: Math.max(
              1,
              targetSize?.width || PREVIEW_IMAGE_MAX_SIDE,
            ),
          }
        : { resizeHeight: Math.max(1, targetSize.height) }),
    }
    bitmap = await createImageBitmap(blob, options)
    if (!bitmap?.width || !bitmap?.height) return null
    const finalSize = fitPreviewSize(bitmap.width, bitmap.height)
    const canvas = paintPreviewCanvas(
      bitmap,
      finalSize.width,
      finalSize.height,
    )
    // El bitmap ya no hace falta antes de codificar el JPEG.
    try {
      bitmap.close?.()
    } catch {
      // El bitmap ya estaba liberado.
    }
    bitmap = null
    return canvas
  } catch {
    return null
  } finally {
    try {
      bitmap?.close?.()
    } catch {
      // El bitmap ya estaba liberado.
    }
  }
}

/**
 * Crea una URL temporal con una copia reducida de la foto. El bitmap y el
 * canvas se liberan en cuanto se codifica el JPEG; la URL resultante se
 * revoca al cambiar de archivo o cerrar la vista previa.
 */
async function createBoundedPreviewUrl(blob) {
  if (!blob) return ''

  let canvas = null
  try {
    const dimensions = await readImageDimensions(blob)
    const targetSize =
      dimensions?.width && dimensions?.height
        ? fitPreviewSize(dimensions.width, dimensions.height)
        : null
    canvas = await renderBoundedWithCreateImageBitmap(blob, targetSize)
    if (!canvas) return ''

    const previewBlob = await new Promise((resolve) => {
      try {
        canvas.toBlob(resolve, 'image/jpeg', PREVIEW_IMAGE_JPEG_QUALITY)
      } catch {
        resolve(null)
      }
    })
    if (!previewBlob?.size) return ''
    return URL.createObjectURL(previewBlob)
  } catch {
    return ''
  } finally {
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }
}

/**
 * Escenario del archivo activo. Se monta con `key` por elemento para que solo
 * exista una URL de objeto (la del archivo visible) y se libere al cambiar.
 * Está memorizado para que escribir el pie no vuelva a renderizar ni a tocar
 * la foto o el vídeo que se está mostrando.
 */
const MediaPreviewStage = memo(function MediaPreviewStage({
  item,
  detail,
  isVideo,
  multi,
  sending,
  index,
  total,
  onRemove,
}) {
  const sourceUrl = String(item.sourceUrl ?? '').trim()
  const optimizeImage = !isVideo && isLargePreviewImage(item)
  const [stage, setStage] = useState(() => {
    if (sourceUrl && !optimizeImage) {
      return {
        url: sourceUrl,
        loading: false,
        owned: false,
      }
    }
    if (sourceUrl && optimizeImage) {
      return { url: '', loading: true, owned: false }
    }
    if (item.file && !optimizeImage) {
      return {
        url: URL.createObjectURL(item.file),
        loading: false,
        owned: true,
      }
    }
    return { url: '', loading: true, owned: false }
  })

  // Toda URL de objeto propia se libera al reemplazarse o al desmontar.
  useEffect(() => {
    if (!stage.owned || !stage.url) return undefined
    const ownedUrl = stage.url
    return () => URL.revokeObjectURL(ownedUrl)
  }, [stage.owned, stage.url])

  useEffect(() => {
    if (!optimizeImage) return undefined

    let cancelled = false
    let preparedUrl = ''

    ;(async () => {
      try {
        let blob = item.file ?? null
        if (!blob && sourceUrl) {
          const response = await fetch(sourceUrl)
          if (!response.ok) throw new Error('No se pudo leer la foto.')
          blob = await response.blob()
        }
        if (cancelled) return

        const url = await createBoundedPreviewUrl(blob)
        if (!url) throw new Error('Sin vista previa reducida.')
        if (cancelled) {
          URL.revokeObjectURL(url)
          return
        }

        preparedUrl = url
        setStage({ url, loading: false, owned: true })
      } catch {
        if (cancelled) return
        if (sourceUrl) {
          setStage({ url: sourceUrl, loading: false, owned: false })
          return
        }
        if (item.file) {
          const fallbackUrl = URL.createObjectURL(item.file)
          if (cancelled) {
            URL.revokeObjectURL(fallbackUrl)
            return
          }
          preparedUrl = fallbackUrl
          setStage({ url: fallbackUrl, loading: false, owned: true })
        } else {
          setStage({ url: '', loading: false, owned: false })
        }
      }
    })()

    return () => {
      cancelled = true
      if (preparedUrl) {
        URL.revokeObjectURL(preparedUrl)
        preparedUrl = ''
      }
    }
  }, [item, optimizeImage, sourceUrl])

  const stageUrl = stage.url

  return (
    <div
      className={`media-preview__stage ${
        isVideo ? 'is-video' : 'is-image'
      }`.trim()}
      data-kind={isVideo ? 'video' : 'image'}
    >
      {isVideo ? (
        stageUrl ? (
          <div className="media-preview__video-wrap">
            <SafeVideo
              posterKey={`composer:${stageUrl}:${item.id}`}
              posterSrc={stageUrl}
              src={stageUrl}
              className="media-preview__media media-preview__video"
              posterClassName="media-preview__video-poster video-guard-poster"
              controls
              playsInline
              preload="auto"
              revealOn="data"
              aria-label="Vista previa del video"
            />
          </div>
        ) : (
          <span className="media-preview__stage-loading" aria-hidden="true">
            <Loader2 size={24} className="media-preview__spin" />
          </span>
        )
      ) : stageUrl ? (
        <img
          className="media-preview__media"
          src={stageUrl}
          alt="Vista previa de la foto"
          draggable={false}
          decoding="async"
        />
      ) : (
        <span className="media-preview__stage-loading" aria-hidden="true">
          <Loader2 size={24} className="media-preview__spin" />
        </span>
      )}

      {multi && !sending && (
        <button
          type="button"
          className="media-preview__remove"
          onClick={() => onRemove?.(item.id)}
          aria-label={`Quitar archivo ${index + 1} de ${total} de la selección`}
          title="Quitar de la selección"
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      )}

      <span className="media-preview__meta">{detail}</span>
    </div>
  )
})

/**
 * Miniatura memorizada: al escribir el pie solo se actualiza el editor; las
 * demás miniaturas conservan sus props y no se vuelven a renderizar.
 */
const MediaPreviewThumb = memo(function MediaPreviewThumb({
  item,
  index,
  active,
  thumb,
  sending,
  total,
  onSelect,
}) {
  const isVideo = item.kind === 'video'

  return (
    <button
      type="button"
      className={`media-preview__thumb ${active ? 'is-active' : ''}`.trim()}
      onClick={() => onSelect?.(index)}
      disabled={sending}
      aria-pressed={active}
      aria-label={`Ver archivo ${index + 1} de ${total}: ${
        isVideo ? 'video' : 'foto'
      }${active ? ' (en vista previa)' : ''}`}
      title={`${index + 1}. ${isVideo ? 'Video' : 'Foto'}`}
    >
      {isVideo ? (
        thumb ? (
          <>
            <img
              src={thumb}
              alt=""
              aria-hidden="true"
              draggable={false}
              decoding="async"
            />
            <span className="media-preview__thumb-play" aria-hidden="true">
              <Video size={13} />
            </span>
          </>
        ) : (
          <span className="media-preview__thumb-video" aria-hidden="true">
            <Video size={18} />
          </span>
        )
      ) : thumb ? (
        <img
          src={thumb}
          alt=""
          aria-hidden="true"
          draggable={false}
          decoding="async"
        />
      ) : (
        <span className="media-preview__thumb-skeleton" aria-hidden="true" />
      )}
      <span className="media-preview__thumb-order" aria-hidden="true">
        {index + 1}
      </span>
    </button>
  )
})

export default function ChatMediaPreview({
  items = [],
  activeIndex = 0,
  sending = false,
  failed = false,
  progress = null,
  onClose,
  onCancelSend,
  onSend,
  onSelect,
  onRemove,
}) {
  // Cada archivo guarda su propio pie por id (sin copiarlo a los demás).
  // Al cambiar de miniatura el campo lee directamente el pie de ese archivo.
  const [captions, setCaptions] = useState({})
  const [quality, setQuality] = useState(MEDIA_QUALITY_OPTIMIZED)
  const [thumbs, setThumbs] = useState({})
  const thumbsRef = useRef(new Map())
  const titleId = useId()
  const overlayRef = useRef(null)
  const inputRef = useRef(null)

  useBackOverlay(
    true,
    () => {
      // Salir siempre está permitido: si hay un envío activo, ChatThread aborta
      // la subida y cierra la vista previa sin dejar la pantalla bloqueada.
      onClose?.()
    },
    {
      kind: 'sheet',
      getElement: () => overlayRef.current,
      canBack: () => true,
    },
  )

  const total = items.length
  const safeIndex = total
    ? Math.min(Math.max(Number(activeIndex) || 0, 0), total - 1)
    : 0
  const activeItem = items[safeIndex] ?? null
  const activeId = activeItem?.id ?? ''
  const isVideo = activeItem?.kind === 'video'
  const multi = total > 1
  const caption = captions[activeId] ?? ''

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose?.()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  // Miniaturas ligeras en cola: una cada vez, en tiempo libre del hilo.
  // Con un solo archivo la tira de miniaturas no se muestra.
  useEffect(() => {
    if (items.length < 2) return undefined

    let cancelled = false
    const pending = items.filter(
      (item) =>
        item.kind === 'image' &&
        !item.thumbnailUrl &&
        !thumbsRef.current.has(item.id),
    )
    if (pending.length === 0) return undefined

    ;(async () => {
      for (const item of pending) {
        if (cancelled) return
        await yieldToMainThread(160)
        if (cancelled) return

        try {
          const thumb = await createLightweightThumbnail(item)
          if (cancelled || !thumb) continue
          thumbsRef.current.set(item.id, thumb)
          setThumbs((previous) =>
            previous[item.id] === thumb
              ? previous
              : { ...previous, [item.id]: thumb },
          )
        } catch {
          // Sin miniatura: la ficha mantiene su marcador ligero.
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [items])

  if (!activeItem) return null

  function handleBackdrop(event) {
    if (event.target === event.currentTarget) onClose?.()
  }

  function handleCaptionChange(event) {
    if (!activeId) return
    const value = event.target.value.slice(0, CAPTION_MAX)
    setCaptions((previous) =>
      previous[activeId] === value
        ? previous
        : { ...previous, [activeId]: value },
    )
  }

  function handleSubmit(event) {
    event.preventDefault()
    if (sending || total === 0) return
    onSend?.(
      items.map((item) => captions[item.id] ?? ''),
      quality,
    )
  }

  const resolution = String(activeItem.resolution ?? '').trim()
  const isOriginal = quality === MEDIA_QUALITY_ORIGINAL
  const qualityTag = isOriginal ? 'Original' : 'Optimizada'
  const detail = resolution
    ? `${resolution} · ${qualityTag}`
    : isVideo
      ? isOriginal
        ? 'Video original · máxima resolución'
        : 'Video optimizado'
      : isOriginal
        ? 'Original · máxima resolución'
        : 'Foto optimizada'
  const activeBytes = Math.max(
    0,
    Number(activeItem.file?.size ?? activeItem.size) || 0,
  )
  const originalSizeLabel = formatMediaSize(activeBytes)
  const optimizedBytes = estimateOptimizedSize(
    activeBytes,
    isVideo ? 'video' : 'image',
  )
  const selectedBytes = isOriginal ? activeBytes : optimizedBytes
  const selectedSizeLabel = formatMediaSize(selectedBytes)
  const heavySelected = isHeavyMedia(
    selectedBytes,
    isVideo ? 'video' : 'image',
  )
  const progressCurrent = Math.min(
    Math.max(Number(progress?.current) || 1, 1),
    total || 1,
  )
  const subtitle = sending
    ? multi
      ? `Enviando ${progressCurrent} de ${total} en orden…`
      : 'Enviando…'
    : multi
      ? `${total} archivos seleccionados · pie individual por archivo`
      : isVideo
        ? 'Video listo para enviar'
        : 'Foto lista para enviar'
  const sendLabel = sending
    ? multi
      ? `Enviando ${progressCurrent}/${total}…`
      : 'Enviando…'
    : failed
      ? multi
        ? `Reintentar ${total}`
        : 'Reintentar'
      : multi
        ? `Enviar ${total}`
        : 'Enviar'

  return (
    <div
      ref={overlayRef}
      className="media-preview-overlay"
      role="presentation"
      onMouseDown={handleBackdrop}
    >
      <form
        className="media-preview"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={handleSubmit}
      >
        <header className="media-preview__head">
          <div className="media-preview__heading">
            <span className="media-preview__badge" aria-hidden="true">
              {multi ? (
                <Images size={17} />
              ) : isVideo ? (
                <Video size={17} />
              ) : (
                <Camera size={17} />
              )}
            </span>
            <div className="media-preview__titles">
              <h2 id={titleId}>
                {multi ? 'Archivos seleccionados' : 'Vista previa'}
              </h2>
              <p>{subtitle}</p>
            </div>
          </div>
          <div className="media-preview__head-actions">
            {multi && (
              <span
                className="media-preview__selection-count"
                role="status"
                aria-live="polite"
                aria-label={`Archivo ${safeIndex + 1} de ${total}; ${total} archivos seleccionados`}
                title={`Archivo ${safeIndex + 1} de ${total}`}
              >
                {safeIndex + 1}/{total}
              </span>
            )}
            <button
              type="button"
              className="media-preview__close"
              onClick={onClose}
              aria-label="Cerrar vista previa"
              title={sending ? 'Cancelar envío y cerrar' : 'Cerrar'}
            >
              <X size={19} aria-hidden="true" />
            </button>
          </div>
        </header>

        <MediaPreviewStage
          key={activeItem.id}
          item={activeItem}
          detail={detail}
          isVideo={isVideo}
          multi={multi}
          sending={sending}
          index={safeIndex}
          total={total}
          onRemove={onRemove}
        />

        {multi && (
          <div
            className="media-preview__strip"
            role="group"
            aria-label={`Archivos seleccionados (${total})`}
          >
            {items.map((item, index) => {
              const active = index === safeIndex
              const thumb = item.thumbnailUrl || thumbs[item.id] || ''
              return (
                <MediaPreviewThumb
                  key={item.id}
                  item={item}
                  index={index}
                  total={total}
                  active={active}
                  thumb={thumb}
                  sending={sending}
                  onSelect={onSelect}
                />
              )
            })}
          </div>
        )}

        <div
          className="media-preview__quality"
          role="group"
          aria-label="Calidad de envío"
        >
          <div className="media-preview__quality-head">
            <span className="media-preview__quality-title">
              Calidad de envío
            </span>
            <span
              className="media-preview__quality-size"
              title="Tamaño aproximado del archivo"
            >
              {selectedSizeLabel ? `≈ ${selectedSizeLabel}` : 'Tamaño no disponible'}
            </span>
          </div>
          <div className="media-preview__quality-options">
            <button
              type="button"
              className={`media-preview__quality-chip ${
                !isOriginal ? 'is-active' : ''
              }`.trim()}
              onClick={() => setQuality(MEDIA_QUALITY_OPTIMIZED)}
              disabled={sending}
              aria-pressed={!isOriginal}
            >
              Optimizada
            </button>
            <button
              type="button"
              className={`media-preview__quality-chip ${
                isOriginal ? 'is-active' : ''
              }`.trim()}
              onClick={() => setQuality(MEDIA_QUALITY_ORIGINAL)}
              disabled={sending}
              aria-pressed={isOriginal}
            >
              Calidad original
            </button>
          </div>
          <p className="media-preview__quality-hint">
            {isOriginal
              ? 'Se envía tal cual, sin recomprimir ni bajar resolución.'
              : 'Se redimensiona y comprime un poco antes de enviar.'}
            {!isOriginal && originalSizeLabel
              ? ` Original: ${originalSizeLabel}.`
              : ''}
          </p>
          {heavySelected && (
            <p className="media-preview__quality-warning" role="status">
              <AlertCircle size={13} aria-hidden="true" />
              <span>
                Archivo pesado
                {selectedSizeLabel ? ` (~${selectedSizeLabel})` : ''}: en
                conexión móvil consumirá datos y puede tardar más.
              </span>
            </p>
          )}
        </div>

        <div className="media-preview__compose">
          <div className="media-preview__compose-head">
            <span className="media-preview__compose-title">
              <Type size={12} aria-hidden="true" />
              {isVideo ? 'Pie del vídeo' : 'Pie de la foto'}
              {multi ? ` ${safeIndex + 1} de ${total}` : ''}
            </span>
            <span className="media-preview__compose-note">
              {multi ? 'Solo para este archivo' : 'Opcional'}
            </span>
          </div>
          <label className="sr-only" htmlFor={`${titleId}-caption`}>
            {multi
              ? `Pie de foto o vídeo del archivo ${safeIndex + 1} de ${total}`
              : 'Añadir texto al mensaje'}
          </label>
          <div
            className="media-preview__compose-body"
            key={activeItem.id}
          >
            <textarea
              ref={inputRef}
              id={`${titleId}-caption`}
              className="media-preview__caption"
              value={caption}
              onChange={handleCaptionChange}
              placeholder={
                multi
                  ? 'Escribe un pie para este archivo (opcional)…'
                  : 'Añade un texto (opcional)…'
              }
              rows={2}
              maxLength={CAPTION_MAX}
              disabled={sending}
            />
            <span className="media-preview__count" aria-hidden="true">
              {caption.length}/{CAPTION_MAX}
            </span>
          </div>
        </div>

        {failed && !sending && (
          <p className="media-preview__error" role="status">
            <AlertCircle size={14} aria-hidden="true" />
            <span>
              No se pudo enviar. Revisa el archivo e inténtalo de nuevo.
            </span>
          </p>
        )}

        <footer className="media-preview__foot">
          <button
            type="button"
            className="media-preview__cancel"
            onClick={sending ? onCancelSend : onClose}
            title={sending ? 'Cancelar envío' : undefined}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="media-preview__send"
            disabled={sending || total === 0}
          >
            {sending ? (
              <Loader2
                size={17}
                className="media-preview__spin"
                aria-hidden="true"
              />
            ) : (
              <Send size={17} aria-hidden="true" />
            )}
            <span>{sendLabel}</span>
          </button>
        </footer>
      </form>
    </div>
  )
}
