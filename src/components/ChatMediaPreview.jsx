import { useEffect, useId, useRef, useState } from 'react'
import { Camera, Loader2, Send, Video, X } from 'lucide-react'
import SafeVideo from './SafeVideo'

const CAPTION_MAX = 1000

export default function ChatMediaPreview({
  media,
  sending = false,
  onClose,
  onSend,
}) {
  const [caption, setCaption] = useState('')
  const titleId = useId()
  const inputRef = useRef(null)
  const isVideo = media?.kind === 'video'

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !sending) onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose, sending])

  function handleBackdrop(event) {
    if (event.target === event.currentTarget && !sending) onClose()
  }

  function handleSubmit(event) {
    event.preventDefault()
    if (sending) return
    onSend(caption.trim())
  }

  if (!media) return null

  const resolution = String(media.resolution ?? '').trim()
  const detail = resolution
    ? `${resolution} · Original`
    : isVideo
      ? 'Video original · máxima resolución'
      : 'Original · máxima resolución'

  return (
    <div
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
              {isVideo ? <Video size={17} /> : <Camera size={17} />}
            </span>
            <div className="media-preview__titles">
              <h2 id={titleId}>Vista previa</h2>
              <p>
                {isVideo
                  ? 'Video listo para enviar'
                  : 'Foto lista para enviar'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="media-preview__close"
            onClick={onClose}
            disabled={sending}
            aria-label="Cerrar vista previa"
            title="Cerrar"
          >
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        <div className="media-preview__stage">
          {isVideo ? (
            <div className="media-preview__video-wrap">
              <SafeVideo
                posterKey={`composer:${media.url}`}
                posterSrc={media.url}
                src={media.url}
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
            <img
              className="media-preview__media"
              src={media.url}
              alt="Vista previa de la foto"
              draggable={false}
            />
          )}
          <span className="media-preview__meta">{detail}</span>
        </div>

        <div className="media-preview__compose">
          <label className="sr-only" htmlFor={`${titleId}-caption`}>
            Añadir texto al mensaje
          </label>
          <textarea
            ref={inputRef}
            id={`${titleId}-caption`}
            className="media-preview__caption"
            value={caption}
            onChange={(event) =>
              setCaption(event.target.value.slice(0, CAPTION_MAX))
            }
            placeholder="Añade un texto (opcional)…"
            rows={2}
            maxLength={CAPTION_MAX}
            disabled={sending}
          />
          <span className="media-preview__count" aria-hidden="true">
            {caption.length}/{CAPTION_MAX}
          </span>
        </div>

        <footer className="media-preview__foot">
          <button
            type="button"
            className="media-preview__cancel"
            onClick={onClose}
            disabled={sending}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="media-preview__send"
            disabled={sending}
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
            <span>{sending ? 'Enviando…' : 'Enviar'}</span>
          </button>
        </footer>
      </form>
    </div>
  )
}
