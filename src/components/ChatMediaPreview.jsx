import { memo, useEffect, useId, useRef, useState } from 'react'
import { useBackOverlay } from '../hooks/useBackOverlay'

import {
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
  createLightweightThumbnail,
  yieldToMainThread,
} from '../utils/mediaGallery'
import SafeVideo from './SafeVideo'

const CAPTION_MAX = 1000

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
  const [localUrl] = useState(() =>
    !sourceUrl && item.file ? URL.createObjectURL(item.file) : '',
  )

  useEffect(
    () => () => {
      if (localUrl) URL.revokeObjectURL(localUrl)
    },
    [localUrl],
  )

  const stageUrl = sourceUrl || localUrl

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
  progress = null,
  onClose,
  onSend,
  onSelect,
  onRemove,
}) {
  // Cada archivo guarda su propio pie por id (sin copiarlo a los demás).
  // Al cambiar de miniatura el campo lee directamente el pie de ese archivo.
  const [captions, setCaptions] = useState({})
  const [thumbs, setThumbs] = useState({})
  const thumbsRef = useRef(new Map())
  const titleId = useId()
  const overlayRef = useRef(null)
  const inputRef = useRef(null)

  useBackOverlay(
    true,
    () => {
      if (!sending) onClose?.()
    },
    {
      kind: 'sheet',
      getElement: () => overlayRef.current,
      canBack: () => !sending,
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
      if (event.key === 'Escape' && !sending) onClose?.()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose, sending])

  // Miniaturas ligeras en cola: una cada vez, en tiempo libre del hilo.
  useEffect(() => {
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
    if (event.target === event.currentTarget && !sending) onClose?.()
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
    onSend?.(items.map((item) => captions[item.id] ?? ''))
  }

  const resolution = String(activeItem.resolution ?? '').trim()
  const detail = resolution
    ? `${resolution} · Original`
    : isVideo
      ? 'Video original · máxima resolución'
      : 'Original · máxima resolución'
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
              disabled={sending}
              aria-label="Cerrar vista previa"
              title="Cerrar"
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
