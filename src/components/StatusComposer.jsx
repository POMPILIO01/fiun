import { lazy, Suspense, useEffect, useRef, useState } from 'react'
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
  readVideoInfo,
  STATUS_VIDEO_DIRECT_MAX_BYTES,
  STATUS_VIDEO_MAX_BYTES,
  STATUS_VIDEO_MAX_SECONDS,
  STATUS_VIDEO_SOURCE_MAX_BYTES,
} from '../utils/video'
import SafeVideo from './SafeVideo'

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

/** Igual que formatDuration, pero permite mostrar 0:00 al inicio del recorte. */
function formatTrimTime(durationMs) {
  const totalSeconds = Math.max(0, Math.round(Number(durationMs) / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  return `${minutes}:${String(seconds).padStart(2, '0')}`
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
  const [cropSource, setCropSource] = useState(null)
  const overlayRef = useRef(null)
  const photoInputRef = useRef(null)
  const videoInputRef = useRef(null)
  const textareaRef = useRef(null)
  const mediaRef = useRef(null)
  const cropSourceRef = useRef(null)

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
    setMedia((previous) => {
      if (previous?.url) URL.revokeObjectURL(previous.url)
      return null
    })
  }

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
      const info = await readVideoInfo(url)

      if (!info.duration || info.duration <= 0) {
        // Algunos MP4/MOV del teléfono no exponen la duración al WebView.
        // No bloqueamos la publicación: se sube el archivo original, que
        // conserva su pista de audio y su calidad.
        resetMedia()
        setMedia({
          file,
          type: 'video',
          url,
          durationMs: null,
          width: info.width,
          height: info.height,
          trimStartMs: 0,
          durationUnknown: true,
        })
        setMediaNotice(
          'Vídeo listo con su audio original. No se pudo calcular la duración para recortarlo.',
        )
        return
      }

      resetMedia()
      setMediaNotice('')
      setMedia({
        file,
        type: 'video',
        url,
        durationMs: Math.round(info.duration * 1000),
        width: info.width,
        height: info.height,
        // Si dura más de un minuto, aquí se elige desde dónde empieza el
        // recorte. Se recorta y comprime al publicar.
        trimStartMs: 0,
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

      if (media?.type === 'video') {
        const durationMs = Number(media.durationMs)
        const needsTrim =
          Number.isFinite(durationMs) &&
          durationMs > (STATUS_VIDEO_MAX_SECONDS + 0.6) * 1000
        const needsShrink = media.file.size > STATUS_VIDEO_MAX_BYTES
        const needsPreparation = needsTrim || needsShrink

        if (needsPreparation) {
          setBusyLabel('Preparando vídeo… 0%')

          try {
            const prepared = await prepareStatusVideo(media.file, {
              startSeconds: Math.max(0, media.trimStartMs ?? 0) / 1000,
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
  const videoNeedsTrim = Boolean(
    media?.type === 'video' &&
      media.durationMs > (STATUS_VIDEO_MAX_SECONDS + 0.6) * 1000,
  )
  const videoNeedsShrink = Boolean(
    media?.type === 'video' && media.file.size > STATUS_VIDEO_MAX_BYTES,
  )
  const trimMaxSeconds = videoNeedsTrim
    ? Math.max(0, media.durationMs / 1000 - STATUS_VIDEO_MAX_SECONDS)
    : 0
  const trimStartSeconds = Math.max(
    0,
    Math.min(trimMaxSeconds, (media?.trimStartMs ?? 0) / 1000),
  )
  const videoSizeMb = media?.file
    ? Math.max(1, Math.round(media.file.size / (1024 * 1024)))
    : 0
  const videoNotice =
    media?.type === 'video'
      ? mediaNotice ||
        (videoNeedsShrink
          ? `El vídeo pesa ${videoSizeMb} MB. Al publicar se reduce la resolución y el bitrate para que suba ligero.`
          : videoNeedsTrim
            ? 'Al publicar se recorta al minuto seleccionado antes de subirlo.'
            : '')
      : ''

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
            <p>Elige un fondo y comparte lo que piensas</p>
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
              media ? 'has-media' : ''
            }`}
            style={{
              background: media ? '#05111f' : palette.background,
            }}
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
              <>
                <img
                  className="status-composer__preview-backdrop"
                  src={media.url}
                  alt=""
                  aria-hidden="true"
                />
                <img
                  className="status-composer__preview-media"
                  src={media.url}
                  alt="Vista previa del estado"
                  draggable="false"
                  decoding="async"
                  style={framingStyle(imageFraming)}
                />
              </>
            )}

            {media?.type === 'video' && (
              <SafeVideo
                key={media.url}
                posterKey={`composer:${media.url}`}
                src={media.url}
                className="status-composer__preview-media"
                posterClassName="status-composer__preview-poster video-guard-poster"
                controls
                playsInline
                preload="auto"
                revealOn="data"
                onLoadedMetadata={(event) => {
                  const video = event.currentTarget
                  video.muted = false
                  video.volume = 1
                }}
              />
            )}

            {!media && (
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
                      Vídeo · audio original
                    </>
                  ) : (
                    'Foto'
                  )}
                </span>
              </>
            )}
          </div>

          {videoNotice && (
            <p className="status-composer__notice" role="status">
              <Info size={14} aria-hidden="true" />
              <span>{videoNotice}</span>
            </p>
          )}

          <div className="status-composer__media-bar">
            <button
              type="button"
              className="status-composer__media-btn"
              onClick={() => photoInputRef.current?.click()}
              disabled={busy}
            >
              <ImageIcon size={16} aria-hidden="true" />
              Foto
            </button>

            <button
              type="button"
              className="status-composer__media-btn"
              onClick={() => videoInputRef.current?.click()}
              disabled={busy}
            >
              <Video size={16} aria-hidden="true" />
              Vídeo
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

          {media?.type === 'video' && (videoNeedsTrim || videoNeedsShrink) && (
            <div className="status-composer__trim">
              {videoNeedsTrim && (
                <>
                  <div className="status-composer__trim-head">
                    <strong>Recorta tu vídeo a 1 minuto</strong>
                    <span>
                      {formatTrimTime(trimStartSeconds * 1000)} –{' '}
                      {formatTrimTime(
                        (trimStartSeconds + STATUS_VIDEO_MAX_SECONDS) * 1000,
                      )}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max={trimMaxSeconds}
                    step="0.5"
                    value={trimStartSeconds}
                    onChange={(event) => {
                      const nextStart = Number(event.target.value) || 0
                      setMedia((previous) =>
                        previous
                          ? { ...previous, trimStartMs: nextStart * 1000 }
                          : previous,
                      )
                    }}
                    aria-label="Inicio del recorte del vídeo"
                  />
                </>
              )}
            </div>
          )}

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
