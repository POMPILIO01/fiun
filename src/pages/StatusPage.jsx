import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Clock3,
  EyeOff,
  Hourglass,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Send,
  Users,
  Video,
  X,
} from 'lucide-react'
import StatusBubbleCarousel from '../components/StatusBubbleCarousel'
import StatusQuickView from '../components/StatusQuickView'
import ContactAvatar from '../components/ContactAvatar'
import UserAvatar from '../components/UserAvatar'
import { useApp } from '../context/AppContext'
import { formatChatListTime } from '../utils/format'
import {
  formatStatusExpiry,
  getStatusAuthorId,
  isStatusActive,
} from '../utils/status'

const MAX_VIDEO_SECONDS = 60
const MAX_VIDEO_BYTES = 50 * 1024 * 1024
const MAX_IMAGE_BYTES = 15 * 1024 * 1024

function formatDuration(durationMs) {
  const totalSeconds = Math.max(1, Math.round(Number(durationMs) / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function readVideoDuration(url) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    let settled = false

    function finish(duration) {
      if (settled) return
      settled = true
      resolve(Number.isFinite(duration) && duration > 0 ? duration : 0)
    }

    video.preload = 'metadata'
    video.muted = true

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        finish(video.duration)
        return
      }

      // Algunos WebM no traen la duración en el encabezado. Forzamos un salto
      // al final para que el navegador la calcule.
      try {
        video.currentTime = Number.MAX_SAFE_INTEGER
      } catch {
        finish(0)
      }
    }

    video.ondurationchange = () => finish(video.duration)
    video.ontimeupdate = () => finish(video.duration || video.currentTime)
    video.onerror = () => finish(0)
    video.src = url
  })
}

export default function StatusPage() {
  const {
    addStatus,
    closeQuickStatus,
    currentUser,
    openChatForStore,
    openQuickStatus,
    quickStatusId,
    restrictedCarouselAuthorIds,
    showToast,
    shareStatusesInCarousels,
    statuses,
  } = useApp()
  const [draft, setDraft] = useState('')
  const [media, setMedia] = useState(null)
  const [busy, setBusy] = useState(false)
  const photoInputRef = useRef(null)
  const videoInputRef = useRef(null)
  const mediaRef = useRef(null)

  useEffect(() => {
    mediaRef.current = media
  }, [media])

  useEffect(
    () => () => {
      const current = mediaRef.current
      if (current?.url) URL.revokeObjectURL(current.url)
    },
    [],
  )

  const sortedStatuses = useMemo(
    () =>
      [...statuses].sort(
        (first, second) =>
          new Date(second.createdAt).getTime() -
          new Date(first.createdAt).getTime(),
      ),
    [statuses],
  )

  const quickStatus =
    statuses.find((status) => status.id === quickStatusId) ?? null

  function resetMedia() {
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

    if (isVideo && file.size > MAX_VIDEO_BYTES) {
      showToast('El vídeo supera los 50 MB. Elige uno más corto.')
      return
    }

    const url = URL.createObjectURL(file)

    if (isVideo) {
      const duration = await readVideoDuration(url)

      if (!Number.isFinite(duration) || duration <= 0) {
        URL.revokeObjectURL(url)
        showToast('No se pudo leer ese vídeo. Prueba con otro archivo.')
        return
      }

      if (duration > MAX_VIDEO_SECONDS + 0.6) {
        URL.revokeObjectURL(url)
        showToast('El vídeo debe durar 1 minuto o menos.')
        return
      }

      resetMedia()
      setMedia({
        file,
        type: 'video',
        url,
        durationMs: Math.round(duration * 1000),
      })
      return
    }

    resetMedia()
    setMedia({ file, type: 'image', url, durationMs: null })
  }

  function handleFileInput(event, reset) {
    const file = event.target.files?.[0] ?? null
    reset()
    handleFile(file)
  }

  async function handleSubmit(event) {
    event.preventDefault()

    if (busy) return

    if (!draft.trim() && !media) {
      showToast('Escribe algo o adjunta una foto o un vídeo.')
      return
    }

    setBusy(true)

    try {
      const published = await addStatus({
        text: draft,
        mediaFile: media?.file ?? null,
        mediaType: media?.type ?? 'text',
        videoDurationMs: media?.durationMs ?? null,
      })

      if (published) {
        setDraft('')
        resetMedia()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="status-page">
      <header className="chat-pane__head">
        <div>
          <h2>Estados</h2>
          <p>Lo último de tus contactos</p>
        </div>
        <span className="chat-pane__count">{sortedStatuses.length}</span>
      </header>

      <div className="status-page__scroll">
        <div className="status-page__content">
          <form className="status-compose" onSubmit={handleSubmit}>
            <div className="status-compose__row">
              <UserAvatar name={currentUser.nombre} size="md" />
              <label className="sr-only" htmlFor="status-draft">
                Escribe un estado
              </label>
              <textarea
                id="status-draft"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="¿Qué quieres compartir hoy?"
                maxLength={280}
              />
            </div>

            {media && (
              <div
                className={`status-compose__preview status-compose__preview--${media.type}`}
              >
                {media.type === 'video' ? (
                  <video
                    src={media.url}
                    controls
                    playsInline
                    preload="metadata"
                  />
                ) : (
                  <img src={media.url} alt="Vista previa del estado" />
                )}

                <button
                  type="button"
                  className="status-compose__preview-remove"
                  onClick={resetMedia}
                  aria-label="Quitar archivo"
                >
                  <X size={15} aria-hidden="true" />
                </button>

                <span className="status-compose__preview-meta">
                  {media.type === 'video'
                    ? `Vídeo · ${formatDuration(media.durationMs)} / 1:00`
                    : 'Foto'}
                </span>
              </div>
            )}

            <div className="status-compose__media-bar">
              <button
                type="button"
                className="status-compose__media-btn"
                onClick={() => photoInputRef.current?.click()}
                disabled={busy}
              >
                <ImageIcon size={15} aria-hidden="true" />
                Foto
              </button>

              <button
                type="button"
                className="status-compose__media-btn"
                onClick={() => videoInputRef.current?.click()}
                disabled={busy}
              >
                <Video size={15} aria-hidden="true" />
                Vídeo
              </button>

              <span className="status-compose__media-hint">
                Vídeo de 1 minuto máximo
              </span>
            </div>

            <p
              className={`status-compose__privacy ${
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

            <div className="status-compose__foot">
              <span className="status-compose__hint">
                {draft.length}/280 ·{' '}
                {media
                  ? media.type === 'video'
                    ? `Vídeo ${formatDuration(media.durationMs)}`
                    : 'Foto'
                  : currentUser.nombre}
              </span>
              <button
                type="submit"
                className="btn btn--primary btn--sm"
                disabled={busy || (!draft.trim() && !media)}
              >
                {busy ? (
                  <Loader2
                    size={15}
                    className="status-compose__spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Send size={15} aria-hidden="true" />
                )}
                {busy ? 'Publicando…' : 'Publicar'}
              </button>
            </div>

            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) =>
                handleFileInput(event, () => {
                  event.target.value = ''
                })
              }
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              className="sr-only"
              onChange={(event) =>
                handleFileInput(event, () => {
                  event.target.value = ''
                })
              }
            />
          </form>

          <StatusBubbleCarousel
            key={sortedStatuses[0]?.id ?? 'status-bubbles'}
            statuses={sortedStatuses}
            onOpen={openQuickStatus}
          />

          <div className="status-list">
            {sortedStatuses.map((status) => {
              const isOwn = status.userId === currentUser.id
              const isRestricted = restrictedCarouselAuthorIds.has(
                getStatusAuthorId(status),
              )
              const isExpired = !isStatusActive(status)

              return (
                <article key={status.id} className="status-card">
                  <header className="status-card__head">
                    {isOwn ? (
                      <UserAvatar name={status.author} size="md" />
                    ) : (
                      <ContactAvatar contact={status} size="md" />
                    )}

                    <div className="status-card__who">
                      <strong>{status.author}</strong>
                      <time dateTime={status.createdAt}>
                        {formatChatListTime(status.createdAt)}
                      </time>
                    </div>

                    {isOwn && <span className="status-card__own">Tú</span>}
                  </header>

                  <div className="status-card__flags">
                    <span
                      className={`status-card__flag ${
                        isExpired
                          ? 'status-card__flag--expired'
                          : 'status-card__flag--time'
                      }`}
                    >
                      {isExpired ? (
                        <Hourglass size={10} aria-hidden="true" />
                      ) : (
                        <Clock3 size={10} aria-hidden="true" />
                      )}
                      {formatStatusExpiry(status)}
                    </span>

                    {status.mediaType === 'video' && (
                      <span className="status-card__flag status-card__flag--video">
                        <Video size={10} aria-hidden="true" />
                        Vídeo
                      </span>
                    )}

                    {isRestricted && (
                      <span className="status-card__flag status-card__flag--restricted">
                        <EyeOff size={10} aria-hidden="true" />
                        Oculto del carrusel
                      </span>
                    )}
                  </div>

                  {status.image && (
                    <img
                      className="status-card__image"
                      src={status.image}
                      alt={status.imageAlt ?? `Estado de ${status.author}`}
                      loading="lazy"
                    />
                  )}

                  {status.video && (
                    <video
                      className="status-card__video"
                      src={status.video}
                      controls
                      playsInline
                      preload="metadata"
                    />
                  )}

                  {status.text && (
                    <p className="status-card__text">{status.text}</p>
                  )}

                  {status.storeId && (
                    <button
                      type="button"
                      className="status-card__action"
                      onClick={() => openChatForStore(status.storeId)}
                    >
                      <MessageCircle size={14} aria-hidden="true" />
                      Abrir chat
                    </button>
                  )}
                </article>
              )
            })}
          </div>
        </div>
      </div>

      {quickStatus && (
        <StatusQuickView
          status={quickStatus}
          onClose={closeQuickStatus}
          onOpenChat={(storeId) => {
            openChatForStore(storeId)
          }}
        />
      )}
    </div>
  )
}
