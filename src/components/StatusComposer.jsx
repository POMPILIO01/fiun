import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Camera as CameraPlugin, MediaTypeSelection } from '@capacitor/camera'
import {
  Check,
  Download,
  EyeOff,
  Image as ImageIcon,
  Info,
  Loader2,
  LocateFixed,
  MapPin,
  Music2,
  Scan,
  Send,
  Users,
  Video,
  X,
} from 'lucide-react'
import {
  STATUS_BG_PALETTES,
  normalizeStatusBackground,
} from '../config/statusPalettes'
import { useApp } from '../context/AppContext'
import { useBackOverlay } from '../hooks/useBackOverlay'
import {
  DEFAULT_FRAMING,
  framingStyle,
  normalizeFraming,
  resolveFraming,
} from '../utils/framing'
import {
  prepareStatusImage,
  readImageFile,
  releaseImageSource,
} from '../utils/images'
import { getStatusTextFontSize } from '../utils/status'
import {
  prepareStatusVideo,
  STATUS_VIDEO_DIRECT_MAX_BYTES,
  STATUS_VIDEO_MAX_BYTES,
  STATUS_VIDEO_MAX_SECONDS,
  STATUS_VIDEO_SOURCE_MAX_BYTES,
} from '../utils/video'
import StatusVideoPreview from './StatusVideoPreview'

const ImageCropDialog = lazy(() => import('./ImageCropDialog'))

const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const STATUS_IMAGE_CROP_ASPECT = 4 / 5
const DIRECT_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
])
const GALLERY_MEDIA_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
  '3gpp': 'video/3gpp',
  mkv: 'video/x-matroska',
  m4a: 'audio/mp4',
}
const GALLERY_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'heic',
  'heif',
  'mp4',
  'm4v',
  'webm',
  'mov',
  '3gp',
  '3gpp',
  'mkv',
])

/**
 * Convierte un resultado de la galería nativa en un `File` en memoria.
 *
 * En Android el selector web entrega un `content://` que WebView deja de poder
 * leer en cuanto se cierra el selector: la vista previa queda rota y la subida
 * falla con «No se pudo conectar con el servidor». La cámara nativa copia el
 * archivo a la caché de la app y aquí se materializa en memoria para que la
 * vista previa y Supabase lo puedan leer sin depender del URI temporal.
 */
async function galleryItemToFile(item, fallbackKind = 'image') {
  const source = String(
    item?.webPath ||
      (item?.uri ? Capacitor.convertFileSrc(item.uri) : '') ||
      '',
  ).trim()
  if (!source) {
    throw new Error(
      fallbackKind === 'video'
        ? 'No se pudo leer el vídeo seleccionado.'
        : 'No se pudo leer la foto seleccionada.',
    )
  }

  let response = await fetch(source)
  if (!response.ok && item?.uri && item.uri !== source) {
    response = await fetch(Capacitor.convertFileSrc(item.uri))
  }
  if (!response.ok) {
    throw new Error(
      fallbackKind === 'video'
        ? 'No se pudo leer el vídeo seleccionado.'
        : 'No se pudo leer la foto seleccionada.',
    )
  }

  const blob = await response.blob()
  if (!blob.size) {
    throw new Error(
      fallbackKind === 'video'
        ? 'No se pudo leer el vídeo seleccionado.'
        : 'No se pudo leer la foto seleccionada.',
    )
  }

  const format = String(item?.metadata?.format ?? '')
    .toLowerCase()
    .replace(/^\./, '')
  const blobType = String(blob.type ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()
  const guessed = GALLERY_MEDIA_TYPES[format] ?? ''
  const kind = blobType.startsWith('video/')
    ? 'video'
    : blobType.startsWith('image/')
      ? 'image'
      : guessed.startsWith('video/')
        ? 'video'
        : guessed.startsWith('image/')
          ? 'image'
          : fallbackKind
  const mimeType =
    blobType.startsWith(`${kind}/`) || (kind === 'image' && DIRECT_IMAGE_TYPES.has(blobType))
      ? blobType
      : guessed.startsWith(`${kind}/`)
        ? guessed
        : kind === 'video'
          ? 'video/mp4'
          : 'image/jpeg'
  const extension =
    format && GALLERY_EXTENSIONS.has(format)
      ? format === 'jpeg'
        ? 'jpg'
        : format === '3gpp'
          ? '3gp'
          : format
      : mimeType === 'video/webm'
        ? 'webm'
        : mimeType === 'video/quicktime'
          ? 'mov'
          : mimeType === 'image/png'
            ? 'png'
            : mimeType === 'image/webp'
              ? 'webp'
              : mimeType === 'image/gif'
                ? 'gif'
                : kind === 'video'
                  ? 'mp4'
                  : 'jpg'

  return new File(
    [blob],
    `fiun-${kind === 'video' ? 'video' : 'foto'}-${Date.now()}.${extension}`,
    { type: mimeType, lastModified: Date.now() },
  )
}

function canUploadImageDirectly(file) {
  const type = String(file?.type ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()

  if (DIRECT_IMAGE_TYPES.has(type)) return true
  if (type) return false

  return /\.(png|jpe?g|webp|gif)$/i.test(String(file?.name ?? ''))
}

/** Convierte coordenadas en un nombre legible; si falla, devuelve cadena vacía. */
async function reverseGeocode(latitude, longitude) {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 4500)

  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&accept-language=es`,
      { signal: controller.signal, headers: { Accept: 'application/json' } },
    )

    if (!response.ok) return ''

    const data = await response.json()
    const address = data?.address ?? {}
    const place =
      data?.name ||
      address.tourism ||
      address.amenity ||
      address.leisure ||
      address.neighbourhood ||
      address.suburb
    const locality =
      address.city ||
      address.town ||
      address.village ||
      address.municipality ||
      address.county ||
      address.state

    if (place && locality && place !== locality) return `${place}, ${locality}`
    return place || locality || ''
  } catch {
    return ''
  } finally {
    window.clearTimeout(timer)
  }
}

export default function StatusComposer({ onClose }) {
  const {
    addStatus,
    currentUser,
    shareStatusesInCarousels,
    showToast,
  } = useApp()
  const [draft, setDraft] = useState('')
  const [media, setMedia] = useState(null)
  const [palette, setPalette] = useState(STATUS_BG_PALETTES[0])
  const [location, setLocation] = useState('')
  const [music, setMusic] = useState('')
  const [allowDownload, setAllowDownload] = useState(true)
  const [mediaNotice, setMediaNotice] = useState('')
  const [locating, setLocating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [busyLabel, setBusyLabel] = useState('')
  const [pickingPhoto, setPickingPhoto] = useState(false)
  const [pickingVideo, setPickingVideo] = useState(false)
  const [cropSource, setCropSource] = useState(null)
  const overlayRef = useRef(null)
  const photoInputRef = useRef(null)
  const videoInputRef = useRef(null)
  const textareaRef = useRef(null)
  const mediaRef = useRef(null)
  const cropSourceRef = useRef(null)
  const trimRef = useRef({ startMs: 0, endMs: 0 })

  useBackOverlay(
    true,
    () => {
      if (!busy) onClose()
    },
    {
      kind: 'sheet',
      getElement: () => overlayRef.current,
      canBack: () => !busy,
    },
  )

  // El teclado solo debe abrirse cuando la persona toca el lienzo del estado.
  // Nunca enfocamos el editor al abrir el compositor.
  useEffect(() => {
    const editor = textareaRef.current
    if (!editor) return

    editor.style.height = 'auto'
    const maxHeight = media ? 92 : 228
    editor.style.height = `${Math.min(editor.scrollHeight, maxHeight)}px`
  }, [draft, media, palette])

  useEffect(() => {
    mediaRef.current = media
  }, [media])

  useEffect(() => {
    cropSourceRef.current = cropSource
  }, [cropSource])

  useEffect(
    () => () => {
      const current = mediaRef.current
      if (current?.url) URL.revokeObjectURL(current.url)

      const crop = cropSourceRef.current
      if (crop) {
        releaseImageSource(crop.source)
        if (crop.mode === 'new' && crop.previewUrl) {
          URL.revokeObjectURL(crop.previewUrl)
        }
      }
    },
    [],
  )

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !busy) onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose])

  function resetMedia() {
    setMediaNotice('')
    trimRef.current = { startMs: 0, endMs: 0 }
    setMedia((previous) => {
      if (previous?.url) URL.revokeObjectURL(previous.url)
      return null
    })
  }

  // Los metadatos del vídeo se leen del propio <video> de la vista previa.
  // Así la duración real aparece en cuanto carga el archivo, sin duplicar
  // decodificadores ni dejar el recuadro en negro.
  const handleVideoMetadata = useCallback((url, duration, width, height) => {
    const durationMs = Math.round(Number(duration) * 1000)
    if (!url || !Number.isFinite(durationMs) || durationMs <= 0) return

    const current = mediaRef.current
    if (!current || current.url !== url || current.type !== 'video') return

    const alreadyKnown =
      Number(current.durationMs) > 0 &&
      Math.abs(Number(current.durationMs) - durationMs) < 80
    const sameSize =
      (!width || current.width === width) &&
      (!height || current.height === height)

    if (alreadyKnown && sameSize) {
      setMediaNotice((previous) => (previous ? '' : previous))
      return
    }

    const maxClipMs = STATUS_VIDEO_MAX_SECONDS * 1000
    const liveTrim = trimRef.current
    let startMs = 0
    let endMs = Math.min(durationMs, maxClipMs)

    if (alreadyKnown) {
      startMs = Math.max(
        0,
        Math.min(Number(liveTrim.startMs) || 0, Math.max(0, durationMs - 1000)),
      )
      const minEnd = Math.min(durationMs, startMs + 1000)
      const maxEnd = Math.min(durationMs, startMs + maxClipMs)
      endMs =
        liveTrim.endMs > startMs
          ? Math.max(minEnd, Math.min(maxEnd, liveTrim.endMs))
          : maxEnd
    }

    const next = {
      ...current,
      durationMs,
      width: width || current.width || 0,
      height: height || current.height || 0,
      trimStartMs: startMs,
      trimEndMs: endMs,
      durationUnknown: false,
      metadataPending: false,
    }

    mediaRef.current = next
    trimRef.current = { startMs, endMs }
    setMedia(next)
    setMediaNotice('')
  }, [])

  const handleTrimChange = useCallback((startMs, endMs) => {
    const maxClipMs = STATUS_VIDEO_MAX_SECONDS * 1000
    const totalMs = Number(mediaRef.current?.durationMs) || 0
    const safeStart = Math.max(0, Math.min(Number(startMs) || 0, Math.max(0, totalMs - 500)))
    const safeEnd = Math.min(
      totalMs > 0 ? totalMs : safeStart + maxClipMs,
      Math.max(safeStart + 500, Number(endMs) || 0),
      safeStart + maxClipMs,
    )
    trimRef.current = { startMs: safeStart, endMs: Math.max(safeStart, safeEnd) }
  }, [])

  const handleDurationUnknown = useCallback((url) => {
    const current = mediaRef.current
    if (!current || current.url !== url || current.type !== 'video') return
    if (Number(current.durationMs) > 0) return

    const next = {
      ...current,
      durationUnknown: true,
      metadataPending: false,
    }
    mediaRef.current = next
    setMedia(next)
    setMediaNotice(
      'Vídeo listo con su audio original. No se pudo calcular la duración para recortarlo.',
    )
  }, [])

  async function handleFile(file) {
    if (!file) return

    const isVideo = String(file.type).startsWith('video/')
    const isImage = String(file.type).startsWith('image/')

    if (!isVideo && !isImage) {
      showToast('Elige una foto o un vídeo para tu estado.')
      return
    }

    if (isImage && file.size > MAX_IMAGE_BYTES) {
      showToast('La foto supera los 15 MB. Elige una más ligera.')
      return
    }

    if (isVideo && file.size > STATUS_VIDEO_SOURCE_MAX_BYTES) {
      showToast(
        'El vídeo supera los 250 MB. Elige uno más ligero para poder comprimirlo.',
      )
      return
    }

    if (isVideo) {
      const url = URL.createObjectURL(file)
      resetMedia()
      // Mostramos la vista previa real de inmediato: el propio <video> lee
      // los metadatos y avisa de la duración en cuanto estén disponibles.
      setMedia({
        file,
        type: 'video',
        url,
        durationMs: null,
        width: 0,
        height: 0,
        trimStartMs: 0,
        trimEndMs: 0,
        metadataPending: true,
        durationUnknown: false,
      })
      return
    }

    resetMedia()
    setMediaNotice('')
    let imageFile = file

    // Los formatos habituales se conservan tal cual: nada de canvas ni
    // recompresiones pesadas al elegir la foto. Solo los formatos que el
    // almacenamiento no acepta se convierten como respaldo.
    if (!canUploadImageDirectly(file)) {
      try {
        imageFile = await prepareStatusImage(file)
      } catch {
        imageFile = file
      }
    }

    let source = null

    try {
      source = await readImageFile(imageFile)
    } catch {
      showToast('No se pudo leer la foto seleccionada.')
      return
    }

    const previewUrl = URL.createObjectURL(imageFile)

    setCropSource({
      mode: 'new',
      source,
      previewUrl,
      file: imageFile,
    })
  }

  function handleCropApply(framing) {
    if (!cropSource) return

    const nextFraming = normalizeFraming(framing, DEFAULT_FRAMING)

    if (cropSource.mode === 'adjust') {
      releaseImageSource(cropSource.source)
      setMedia((previous) =>
        previous ? { ...previous, framing: nextFraming } : previous,
      )
      setCropSource(null)
      return
    }

    releaseImageSource(cropSource.source)
    setMedia({
      file: cropSource.file,
      type: 'image',
      url: cropSource.previewUrl,
      framing: nextFraming,
      width: cropSource.source.width,
      height: cropSource.source.height,
      durationMs: null,
    })
    setCropSource(null)
  }

  function handleCropCancel() {
    if (!cropSource) return

    releaseImageSource(cropSource.source)

    if (cropSource.mode === 'new') {
      if (cropSource.previewUrl) URL.revokeObjectURL(cropSource.previewUrl)
    }

    setCropSource(null)
  }

  async function handleAdjustFraming() {
    if (busy || media?.type !== 'image' || !media.file) return

    try {
      const source = await readImageFile(media.file)
      setCropSource({ mode: 'adjust', source })
    } catch {
      showToast('No se pudo abrir el encuadre de la foto.')
    }
  }

  function handleFileInput(event) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    handleFile(file)
  }

  /**
   * En Android el selector web entrega un `content://` que WebView deja de
   * poder leer al cerrarse. La cámara nativa copia la foto elegida a la caché
   * de la app y la convertimos en un `File` en memoria para que la vista
   * previa y la subida funcionen igual que en escritorio.
   */
  async function handleChoosePhoto() {
    if (busy || pickingPhoto) return

    if (
      !Capacitor.isNativePlatform() ||
      typeof CameraPlugin.chooseFromGallery !== 'function'
    ) {
      photoInputRef.current?.click()
      return
    }

    setPickingPhoto(true)

    try {
      const result = await CameraPlugin.chooseFromGallery({
        mediaType: MediaTypeSelection.Photo,
        allowMultipleSelection: false,
        editable: 'no',
        quality: 100,
        includeMetadata: true,
      })
      const rawItems = Array.isArray(result?.results)
        ? result.results
        : result
          ? [result]
          : []
      const item = rawItems[0]
      if (!item) return

      const file = await galleryItemToFile(item, 'image')
      await handleFile(file)
    } catch (error) {
      const message = String(error?.message ?? error?.code ?? '')
      if (/cancel/i.test(message)) return
      if (/not implemented|unimplemented|not available/i.test(message)) {
        photoInputRef.current?.click()
        return
      }
      showToast(message || 'No se pudo abrir la galería de fotos.')
    } finally {
      setPickingPhoto(false)
    }
  }

  /**
   * En Android el selector del sistema entrega un `content://` que WebView no
   * siempre puede leer como vídeo (el `File` pierde el permiso o no es
   * seekable). La cámara nativa copia el vídeo elegido a la caché local de la
   * app y devuelve una ruta propia que sí se puede previsualizar y subir.
   */
  async function handleChooseVideo() {
    if (busy || pickingVideo) return

    if (
      !Capacitor.isNativePlatform() ||
      typeof CameraPlugin.chooseFromGallery !== 'function'
    ) {
      videoInputRef.current?.click()
      return
    }

    setPickingVideo(true)

    try {
      const result = await CameraPlugin.chooseFromGallery({
        mediaType: MediaTypeSelection.Video,
        allowMultipleSelection: false,
        editable: 'no',
        quality: 100,
        includeMetadata: true,
      })
      const rawItems = Array.isArray(result?.results)
        ? result.results
        : result
          ? [result]
          : []
      const item = rawItems[0]
      if (!item) return

      const file = await galleryItemToFile(item, 'video')
      await handleFile(file)
    } catch (error) {
      const message = String(error?.message ?? error?.code ?? '')
      if (/cancel/i.test(message)) return
      if (/not implemented|unimplemented|not available/i.test(message)) {
        videoInputRef.current?.click()
        return
      }
      showToast(message || 'No se pudo abrir la galería de vídeos.')
    } finally {
      setPickingVideo(false)
    }
  }

  function handleUseMyLocation() {
    if (locating) return

    if (!navigator.geolocation) {
      showToast('Este dispositivo no permite obtener la ubicación.')
      return
    }

    setLocating(true)

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords
        const place = await reverseGeocode(latitude, longitude)

        setLocation(
          (
            place ||
            `Ubicación actual (${latitude.toFixed(3)}, ${longitude.toFixed(3)})`
          ).slice(0, 80),
        )
        setLocating(false)
        showToast('Ubicación añadida a tu estado.')
      },
      () => {
        setLocating(false)
        showToast(
          'No se pudo obtener tu ubicación. Revisa el permiso de ubicación.',
        )
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    )
  }

  async function handleSubmit(event) {
    event.preventDefault()

    if (busy) return

    if (!draft.trim() && !media) {
      showToast('Escribe algo o adjunta una foto o un vídeo.')
      return
    }

    setBusy(true)
    setBusyLabel('')

    try {
      let mediaFile = media?.file ?? null
      let videoDurationMs = media?.durationMs ?? null
      let videoTrimStartMs = 0
      let videoTrimEndMs = null

      if (media?.type === 'video') {
        const durationMs = Number(media.durationMs)
        const maxClipMs = STATUS_VIDEO_MAX_SECONDS * 1000
        const hasKnownDuration = Number.isFinite(durationMs) && durationMs > 0
        const liveTrim = trimRef.current
        let startMs = 0
        let endMs = 0

        if (hasKnownDuration) {
          startMs = Math.max(
            0,
            Math.min(
              Number(liveTrim.startMs) || 0,
              Math.max(0, durationMs - 500),
            ),
          )
          const minEnd = Math.min(durationMs, startMs + 500)
          const maxEnd = Math.min(durationMs, startMs + maxClipMs)
          const requestedEnd =
            Number(liveTrim.endMs) > startMs
              ? Number(liveTrim.endMs)
              : maxEnd
          endMs = Math.max(minEnd, Math.min(maxEnd, requestedEnd))
          videoTrimStartMs = startMs
          videoTrimEndMs = endMs
        }

        // Se recorta siempre que el vídeo supere el minuto o que el fragmento
        // elegido no abarque el archivo completo.
        const needsTrim =
          hasKnownDuration &&
          (durationMs > maxClipMs ||
            startMs > 50 ||
            endMs < durationMs - 50)
        const needsShrink = media.file.size > STATUS_VIDEO_MAX_BYTES
        const needsPreparation = needsTrim || needsShrink

        if (needsPreparation) {
          setBusyLabel('Preparando vídeo… 0%')

          try {
            const prepared = await prepareStatusVideo(media.file, {
              startSeconds: startMs / 1000,
              endSeconds: hasKnownDuration ? endMs / 1000 : undefined,
              onProgress: (progress) => {
                const percent = Math.round(progress * 100)
                setBusyLabel(`Preparando vídeo… ${percent}%`)
              },
            })

            mediaFile = prepared.file
            videoDurationMs = prepared.durationMs

            if (prepared.processed) {
              setBusyLabel('Subiendo vídeo comprimido…')
            }
          } catch (prepareError) {
            // Si el teléfono no puede procesar el vídeo, nunca lo publicamos
            // en silencio: subimos el original con su audio si su tamaño lo
            // permite. Así se evita el error de «no se pudo leer el vídeo».
            if (media.file.size <= STATUS_VIDEO_DIRECT_MAX_BYTES) {
              mediaFile = media.file
              videoDurationMs = media.durationMs ?? null
              setBusyLabel('Subiendo vídeo original con audio…')
            } else {
              throw prepareError
            }
          }
        }
      }

      const published = await addStatus({
        text: draft,
        mediaFile,
        mediaType: media?.type ?? 'text',
        videoDurationMs,
        trimStartMs: videoTrimStartMs,
        trimEndMs: videoTrimEndMs,
        startTime: videoTrimStartMs / 1000,
        endTime:
          videoTrimEndMs != null
            ? videoTrimEndMs / 1000
            : Number.isFinite(Number(videoDurationMs))
              ? Number(videoDurationMs) / 1000
              : null,
        bgColor: normalizeStatusBackground(palette.background),
        accent: palette.accent,
        location,
        music,
        allowDownload,
        framing:
          media?.type === 'image'
            ? resolveFraming(media.framing, null, DEFAULT_FRAMING)
            : null,
      })

      if (published) onClose()
    } catch (error) {
      showToast(error?.message || 'No se pudo preparar el vídeo.')
    } finally {
      setBusy(false)
      setBusyLabel('')
    }
  }

  function handleBackdrop(event) {
    if (event.target === event.currentTarget) onClose()
  }

  const previewText = draft.trim()
  const previewSize = getStatusTextFontSize(
    previewText || '¿Qué estás pensando?',
    'carousel',
  )
  const imageFraming =
    media?.type === 'image'
      ? resolveFraming(media.framing, null, DEFAULT_FRAMING)
      : DEFAULT_FRAMING
  const cropInitialFraming =
    cropSource?.mode === 'adjust' && media?.type === 'image'
      ? resolveFraming(media.framing, null, DEFAULT_FRAMING)
      : DEFAULT_FRAMING
  const videoDurationMs = Number(media?.durationMs)
  const hasVideoDuration = Boolean(
    media?.type === 'video' &&
      Number.isFinite(videoDurationMs) &&
      videoDurationMs > 0,
  )
  const videoNeedsTrim = Boolean(
    hasVideoDuration &&
      videoDurationMs > STATUS_VIDEO_MAX_SECONDS * 1000,
  )
  const videoNeedsShrink = Boolean(
    media?.type === 'video' && media.file.size > STATUS_VIDEO_MAX_BYTES,
  )
  const videoNeedsEdit = videoNeedsTrim || videoNeedsShrink
  const videoSizeMb = media?.file
    ? Math.max(1, Math.round(media.file.size / (1024 * 1024)))
    : 0
  const videoChip =
    media?.type === 'video' && media.file
      ? videoNeedsShrink && videoNeedsTrim
        ? `${videoSizeMb} MB · Se optimizará y recortará al publicar`
        : videoNeedsShrink
          ? `${videoSizeMb} MB · Se optimizará al publicar`
          : videoNeedsTrim
            ? `${videoSizeMb} MB · Se recortará al publicar`
            : `${videoSizeMb} MB · Se publicará con su audio original`
      : ''
  const videoNotice =
    media?.type === 'video' && mediaNotice ? mediaNotice : ''

  return (
    <div
      ref={overlayRef}
      className="status-composer-overlay"
      onMouseDown={handleBackdrop}
      role="presentation"
    >
      <form
        className="status-composer"
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="status-composer-title"
      >
        <header className="status-composer__head">
          <div className="status-composer__heading">
            <h2 id="status-composer-title">Nuevo estado</h2>
            <p>
              {media?.type === 'video'
                ? 'Ajusta el fragmento y comparte tu estado'
                : 'Elige un fondo y comparte lo que piensas'}
            </p>
          </div>
          <button
            type="button"
            className="status-composer__close"
            onClick={onClose}
            aria-label="Cerrar compositor de estados"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="status-composer__body">
          <div
            className={`status-composer__preview ${
              media ? 'has-media' : 'is-text'
            } ${media?.type === 'video' ? 'has-video' : ''} ${
              media?.type === 'video' && hasVideoDuration && videoNeedsEdit
                ? 'has-trim'
                : ''
            }`}
            style={
              media
                ? undefined
                : {
                    background: palette.background,
                    '--preview-accent': palette.accent,
                  }
            }
            onClick={(event) => {
              if (
                media ||
                event.target.closest?.('button, video, input, textarea')
              ) {
                return
              }
              textareaRef.current?.focus()
            }}
          >
            {media?.type === 'image' && (
              <img
                className="status-composer__preview-media"
                src={media.url}
                alt="Vista previa del estado"
                draggable="false"
                decoding="async"
                style={framingStyle(imageFraming)}
              />
            )}

            {media?.type === 'video' && (
              <StatusVideoPreview
                key={media.url}
                url={media.url}
                durationMs={hasVideoDuration ? videoDurationMs : null}
                needsTrim={videoNeedsEdit}
                disabled={busy}
                onMetadata={handleVideoMetadata}
                onTrimChange={handleTrimChange}
                onDurationUnknown={handleDurationUnknown}
              />
            )}

            {!media && (
              <>
                <span
                  className="status-composer__preview-gloss"
                  aria-hidden="true"
                />
                <span
                  className="status-composer__preview-wlm"
                  aria-hidden="true"
                >
                  MSN
                </span>
                <textarea
                  ref={textareaRef}
                  id="status-composer-text"
                  className="status-composer__preview-editor"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="¿Qué estás pensando?"
                  maxLength={280}
                  aria-label="Escribe tu estado"
                  spellCheck="true"
                  style={{ fontSize: previewSize }}
                />
              </>
            )}

            {media && (
              <>
                <button
                  type="button"
                  className="status-composer__preview-remove"
                  onClick={resetMedia}
                  aria-label="Quitar archivo"
                  disabled={busy}
                >
                  <X size={15} aria-hidden="true" />
                </button>
                {media.type === 'image' && (
                  <button
                    type="button"
                    className="status-composer__preview-adjust"
                    onClick={handleAdjustFraming}
                    disabled={busy}
                    aria-label="Ajustar el encuadre de la foto"
                  >
                    <Scan size={13} aria-hidden="true" />
                    Ajustar encuadre
                  </button>
                )}
                <span className="status-composer__preview-meta">
                  {media.type === 'video' ? (
                    <>
                      <span className="status-composer__preview-dot" />
                      Audio original
                    </>
                  ) : (
                    'Foto'
                  )}
                </span>
              </>
            )}
          </div>

          {videoNotice ? (
            <p className="status-composer__notice" role="status">
              <Info size={14} aria-hidden="true" />
              <span>{videoNotice}</span>
            </p>
          ) : videoChip ? (
            <p
              className="status-composer__video-chip"
              role="status"
              title={videoChip}
            >
              <Info size={12} aria-hidden="true" />
              <span>{videoChip}</span>
            </p>
          ) : null}

          <div className="status-composer__media-bar">
            <button
              type="button"
              className="status-composer__media-btn"
              onClick={handleChoosePhoto}
              disabled={busy || pickingPhoto}
            >
              <ImageIcon size={16} aria-hidden="true" />
              {pickingPhoto ? 'Abriendo…' : 'Foto'}
            </button>

            <button
              type="button"
              className="status-composer__media-btn"
              onClick={handleChooseVideo}
              disabled={busy || pickingVideo}
            >
              <Video size={16} aria-hidden="true" />
              {pickingVideo ? 'Abriendo…' : 'Vídeo'}
            </button>

            {!media && (
              <span className="status-composer__media-hint">
                Vídeo de 1 minuto máximo · conserva su audio
              </span>
            )}
          </div>

          {media && (
            <div className="status-composer__caption">
              <textarea
                ref={textareaRef}
                id="status-composer-text"
                className="status-composer__caption-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Escribe un pie de foto o comentario..."
                maxLength={280}
                rows={1}
                aria-label="Escribe tu estado"
                spellCheck="true"
              />
              <span
                className={`status-composer__caption-count ${
                  draft.length >= 280 ? 'is-limit' : ''
                }`}
                aria-label={`${draft.length} de 280 caracteres`}
              >
                {draft.length}/280
              </span>
            </div>
          )}

          <section
            className="status-composer__extras"
            aria-label="Ubicación y música del estado"
          >
            <div className="status-composer__extra">
              <MapPin size={15} aria-hidden="true" />
              <input
                id="status-composer-location"
                type="text"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="Añadir ubicación (opcional)"
                maxLength={80}
                disabled={busy}
                aria-label="Ubicación del estado"
                autoComplete="off"
              />
              <button
                type="button"
                className="status-composer__locate"
                onClick={handleUseMyLocation}
                disabled={busy || locating}
                aria-label="Usar mi ubicación actual"
                title="Usar mi ubicación actual"
              >
                {locating ? (
                  <Loader2
                    size={15}
                    className="status-compose__spin"
                    aria-hidden="true"
                  />
                ) : (
                  <LocateFixed size={15} aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="status-composer__extra">
              <Music2 size={15} aria-hidden="true" />
              <input
                id="status-composer-music"
                type="text"
                value={music}
                onChange={(event) => setMusic(event.target.value)}
                placeholder="Añadir música: canción — artista (opcional)"
                maxLength={120}
                disabled={busy}
                aria-label="Música del estado"
                autoComplete="off"
              />
            </div>
          </section>

          <button
            type="button"
            role="switch"
            aria-checked={allowDownload}
            aria-label="Permitir que mis contactos descarguen este estado"
            className={`status-composer__download-toggle ${
              allowDownload ? 'is-on' : ''
            }`}
            onClick={() => setAllowDownload((previous) => !previous)}
            disabled={busy}
          >
            <span className="status-composer__download-icon" aria-hidden="true">
              <Download size={15} />
            </span>
            <span className="status-composer__download-copy">
              <strong>Permitir que mis contactos descarguen este estado</strong>
              <small>
                {allowDownload
                  ? 'La opción Descargar aparecerá en el visor del estado.'
                  : 'Solo tú podrás descargar este estado.'}
              </small>
            </span>
            <span className="status-composer__switch" aria-hidden="true">
              <span />
            </span>
          </button>

          <section
            className="status-palette"
            aria-label="Color de fondo del estado"
          >
            <div className="status-palette__head">
              <h3>Color de fondo</h3>
              <span>{palette.label}</span>
            </div>

            <div className="status-palette__grid">
              {STATUS_BG_PALETTES.map((item) => {
                const isActive = item.id === palette.id

                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`status-palette__item ${
                      isActive ? 'is-active' : ''
                    }`}
                    style={{ '--palette-bg': item.background }}
                    onClick={() => setPalette(item)}
                    aria-pressed={isActive}
                    aria-label={`Fondo ${item.label}`}
                    title={item.label}
                  >
                    <span className="status-palette__swatch">
                      {isActive && (
                        <Check size={16} aria-hidden="true" />
                      )}
                    </span>
                    <span className="status-palette__label">{item.label}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <p
            className={`status-composer__privacy ${
              shareStatusesInCarousels ? 'is-shared' : 'is-private'
            }`}
          >
            {shareStatusesInCarousels ? (
              <Users size={13} aria-hidden="true" />
            ) : (
              <EyeOff size={13} aria-hidden="true" />
            )}
            {shareStatusesInCarousels
              ? 'Tus estados se compartirán en el carrusel de otros usuarios.'
              : 'Tus estados no aparecerán en el carrusel de otros usuarios.'}
          </p>
        </div>

        <footer className="status-composer__foot">
          <span className="status-composer__count">
            {media
              ? media.type === 'video'
                ? 'Vídeo'
                : 'Foto'
              : `${draft.length}/280 · ${currentUser.nombre}`}
          </span>

          <div className="status-composer__actions">
            <button
              type="button"
              className="status-composer__cancel"
              onClick={onClose}
              disabled={busy}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="status-composer__publish"
              disabled={busy || (!draft.trim() && !media)}
            >
              {busy ? (
                <Loader2
                  size={16}
                  className="status-compose__spin"
                  aria-hidden="true"
                />
              ) : (
                <Send size={16} aria-hidden="true" />
              )}
              {busy ? busyLabel || 'Publicando…' : 'Publicar'}
            </button>
          </div>
        </footer>

        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={handleFileInput}
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*"
          className="sr-only"
          onChange={handleFileInput}
        />
      </form>

      {cropSource && (
        <Suspense fallback={null}>
          <ImageCropDialog
            source={cropSource.source}
            aspect={STATUS_IMAGE_CROP_ASPECT}
            initialFraming={cropInitialFraming}
            title="Ajusta tu estado"
            description="Arrastra y acerca para elegir el área visible"
            hint="El encuadre se aplica en las tarjetas y el visor muestra siempre la foto original completa."
            applyLabel="Usar esta foto"
            busy={busy}
            onCancel={handleCropCancel}
            onApply={handleCropApply}
          />
        </Suspense>
      )}
    </div>
  )
}
