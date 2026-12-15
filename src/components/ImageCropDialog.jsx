import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBackOverlay } from '../hooks/useBackOverlay'
import { Check, Scan, X, ZoomIn, ZoomOut } from 'lucide-react'
import {
  MAX_FRAMING_ZOOM,
  MIN_FRAMING_ZOOM,
  formatFramingToken,
  normalizeFraming,
} from '../utils/framing'

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function offsetFromFraming(framing, stageWidth, stageHeight, width, height) {
  const value = normalizeFraming(framing)
  const baseScale = Math.max(stageWidth / width, stageHeight / height)
  const scale = baseScale * value.zoom
  const baseWidth = stageWidth / baseScale
  const baseHeight = stageHeight / baseScale
  const visibleFractionX = Math.min(1, baseWidth / (value.zoom * width))
  const visibleFractionY = Math.min(1, baseHeight / (value.zoom * height))
  const centerX = 0.5 * visibleFractionX + (value.x / 100) * (1 - visibleFractionX)
  const centerY = 0.5 * visibleFractionY + (value.y / 100) * (1 - visibleFractionY)
  const maxOffsetX = Math.max(0, (width * scale - stageWidth) / 2)
  const maxOffsetY = Math.max(0, (height * scale - stageHeight) / 2)

  return {
    zoom: value.zoom,
    x: clamp(
      scale * width * (0.5 - centerX),
      -maxOffsetX,
      maxOffsetX,
    ),
    y: clamp(
      scale * height * (0.5 - centerY),
      -maxOffsetY,
      maxOffsetY,
    ),
  }
}

function framingFromView({
  zoom,
  offset,
  stageWidth,
  stageHeight,
  width,
  height,
}) {
  const baseScale = Math.max(stageWidth / width, stageHeight / height)
  const scale = baseScale * zoom
  const visibleFractionX = clamp((stageWidth / scale) / width, 0, 1)
  const visibleFractionY = clamp((stageHeight / scale) / height, 0, 1)
  const centerX = clamp(0.5 - offset.x / (scale * width), 0, 1)
  const centerY = clamp(0.5 - offset.y / (scale * height), 0, 1)
  const x =
    visibleFractionX >= 0.9999
      ? 0.5
      : clamp(
          (centerX - 0.5 * visibleFractionX) / (1 - visibleFractionX),
          0,
          1,
        )
  const y =
    visibleFractionY >= 0.9999
      ? 0.5
      : clamp(
          (centerY - 0.5 * visibleFractionY) / (1 - visibleFractionY),
          0,
          1,
        )

  return normalizeFraming({ x: x * 100, y: y * 100, zoom })
}

export default function ImageCropDialog({
  source,
  aspect = 1,
  title = 'Ajusta tu foto',
  description = 'Arrastra y acerca para elegir el área',
  hint = 'El recuadro marca el área que se verá en tu foto de perfil.',
  applyLabel = 'Usar esta foto',
  busyLabel = 'Aplicando…',
  busy = false,
  initialFraming = null,
  onCancel,
  onApply,
}) {
  const stageRef = useRef(null)
  const overlayRef = useRef(null)
  const dragRef = useRef(null)
  const initializedKeyRef = useRef('')
  const [stage, setStage] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  useBackOverlay(true, onCancel, {
    kind: 'sheet',
    getElement: () => overlayRef.current,
  })

  const { dataUrl, width, height } = source
  const sourceKey =
    dataUrl.length > 256
      ? `${dataUrl.slice(0, 32)}:${dataUrl.length}:${dataUrl.slice(-24)}`
      : dataUrl
  const initialKey = `${sourceKey}|${width}x${height}|${formatFramingToken(
    normalizeFraming(initialFraming),
  )}`

  useEffect(() => {
    const node = stageRef.current

    if (!node) return undefined

    function measure() {
      const next = { width: node.clientWidth, height: node.clientHeight }

      setStage((previous) =>
        previous.width === next.width && previous.height === next.height
          ? previous
          : next,
      )
    }

    measure()

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }

    const observer = new ResizeObserver(measure)
    observer.observe(node)

    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (stage.width <= 0 || stage.height <= 0) return
    if (initializedKeyRef.current === initialKey) return

    initializedKeyRef.current = initialKey
    const initial = offsetFromFraming(
      initialFraming,
      stage.width,
      stage.height,
      width,
      height,
    )

    setZoom(initial.zoom)
    setOffset({ x: initial.x, y: initial.y })
  }, [
    height,
    initialFraming,
    initialKey,
    stage.height,
    stage.width,
    width,
  ])

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key !== 'Escape') return

      event.stopPropagation()
      onCancel()
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [onCancel])

  const stageWidth = stage.width
  const stageHeight = stage.height
  const ready = stageWidth > 0 && stageHeight > 0
  const baseScale = ready
    ? Math.max(stageWidth / width, stageHeight / height)
    : 0
  const scale = baseScale * zoom
  const displayWidth = width * scale
  const displayHeight = height * scale
  const maxOffsetX = Math.max(0, (displayWidth - stageWidth) / 2)
  const maxOffsetY = Math.max(0, (displayHeight - stageHeight) / 2)
  const x = clamp(offset.x, -maxOffsetX, maxOffsetX)
  const y = clamp(offset.y, -maxOffsetY, maxOffsetY)

  function handlePointerDown(event) {
    if (!ready) return
    if (event.pointerType === 'mouse' && event.button !== 0) return

    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: x,
      originY: y,
    }
  }

  function handlePointerMove(event) {
    const drag = dragRef.current

    if (!drag || drag.pointerId !== event.pointerId) return

    setOffset({
      x: clamp(
        drag.originX + event.clientX - drag.startX,
        -maxOffsetX,
        maxOffsetX,
      ),
      y: clamp(
        drag.originY + event.clientY - drag.startY,
        -maxOffsetY,
        maxOffsetY,
      ),
    })
  }

  function handlePointerUp(event) {
    if (dragRef.current?.pointerId !== event.pointerId) return

    dragRef.current = null
    event.currentTarget.releasePointerCapture?.(event.pointerId)
  }

  function handleZoomChange(event) {
    const nextZoom = Number(event.target.value)
    const nextScale = baseScale * nextZoom
    const nextMaxX = Math.max(0, (width * nextScale - stageWidth) / 2)
    const nextMaxY = Math.max(0, (height * nextScale - stageHeight) / 2)

    setZoom(nextZoom)
    setOffset((previous) => ({
      x: clamp(previous.x, -nextMaxX, nextMaxX),
      y: clamp(previous.y, -nextMaxY, nextMaxY),
    }))
  }

  function handleApply() {
    if (!ready || busy) return

    onApply(
      framingFromView({
        zoom,
        offset: { x, y },
        stageWidth,
        stageHeight,
        width,
        height,
      }),
    )
  }

  const canApply = ready && !busy

  return createPortal(
    <div
      ref={overlayRef}
      className="crop-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <section
        className="crop-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="crop-title"
        aria-describedby="crop-description"
      >
        <header className="crop-dialog__head">
          <span className="crop-dialog__icon" aria-hidden="true">
            <Scan size={18} />
          </span>
          <div className="crop-dialog__heading">
            <h2 id="crop-title">{title}</h2>
            <p id="crop-description">{description}</p>
          </div>
          <button
            type="button"
            className="crop-dialog__close"
            onClick={onCancel}
            aria-label="Cancelar encuadre"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="crop-dialog__stage-wrap">
          <div
            ref={stageRef}
            className="crop-dialog__stage"
            style={{ aspectRatio: String(aspect) }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onDragStart={(event) => event.preventDefault()}
          >
            {ready && (
              <img
                className="crop-dialog__image"
                src={dataUrl}
                alt=""
                draggable="false"
                decoding="async"
                style={{
                  width: `${displayWidth}px`,
                  height: `${displayHeight}px`,
                  transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
                }}
              />
            )}
            <span className="crop-dialog__grid" aria-hidden="true" />
            <span className="crop-dialog__frame" aria-hidden="true" />
          </div>
        </div>

        <div className="crop-dialog__zoom">
          <ZoomOut size={16} aria-hidden="true" />
          <input
            type="range"
            min={MIN_FRAMING_ZOOM}
            max={MAX_FRAMING_ZOOM}
            step={0.01}
            value={zoom}
            onChange={handleZoomChange}
            aria-label="Zoom de la foto"
          />
          <ZoomIn size={16} aria-hidden="true" />
        </div>

        <p className="crop-dialog__hint">{hint}</p>

        <div className="crop-dialog__actions">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onCancel}
            disabled={busy}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={handleApply}
            disabled={!canApply}
          >
            <Check size={15} aria-hidden="true" />
            {busy ? busyLabel : applyLabel}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  )
}
