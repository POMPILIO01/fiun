import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Scan, X, ZoomIn, ZoomOut } from 'lucide-react'

const MIN_ZOOM = 1
const MAX_ZOOM = 3

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

export default function ImageCropDialog({
  source,
  busy = false,
  onCancel,
  onApply,
}) {
  const stageRef = useRef(null)
  const dragRef = useRef(null)
  const [stageSize, setStageSize] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  const { dataUrl, width, height } = source

  useEffect(() => {
    const node = stageRef.current

    if (!node) return undefined

    function measure() {
      setStageSize(node.clientWidth)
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
    function handleKeyDown(event) {
      if (event.key !== 'Escape') return

      event.stopPropagation()
      onCancel()
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [onCancel])

  const baseScale = stageSize
    ? Math.max(stageSize / width, stageSize / height)
    : 0
  const scale = baseScale * zoom
  const displayWidth = width * scale
  const displayHeight = height * scale
  const maxOffsetX = Math.max(0, (displayWidth - stageSize) / 2)
  const maxOffsetY = Math.max(0, (displayHeight - stageSize) / 2)
  const x = clamp(offset.x, -maxOffsetX, maxOffsetX)
  const y = clamp(offset.y, -maxOffsetY, maxOffsetY)

  function handlePointerDown(event) {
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
    const nextMaxX = Math.max(0, (width * nextScale - stageSize) / 2)
    const nextMaxY = Math.max(0, (height * nextScale - stageSize) / 2)

    setZoom(nextZoom)
    setOffset((previous) => ({
      x: clamp(previous.x, -nextMaxX, nextMaxX),
      y: clamp(previous.y, -nextMaxY, nextMaxY),
    }))
  }

  function handleApply() {
    if (!stageSize || busy) return

    const sourceSize = stageSize / scale

    onApply({
      x: width / 2 - sourceSize / 2 - x / scale,
      y: height / 2 - sourceSize / 2 - y / scale,
      width: sourceSize,
      height: sourceSize,
    })
  }

  const canApply = stageSize > 0 && !busy

  return createPortal(
    <div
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
            <h2 id="crop-title">Ajusta tu foto</h2>
            <p id="crop-description">Arrastra y acerca para elegir el área</p>
          </div>
          <button
            type="button"
            className="crop-dialog__close"
            onClick={onCancel}
            aria-label="Cancelar recorte"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="crop-dialog__stage-wrap">
          <div
            ref={stageRef}
            className="crop-dialog__stage"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onDragStart={(event) => event.preventDefault()}
          >
            {stageSize > 0 && (
              <img
                className="crop-dialog__image"
                src={dataUrl}
                alt=""
                draggable="false"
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
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            onChange={handleZoomChange}
            aria-label="Zoom de la foto"
          />
          <ZoomIn size={16} aria-hidden="true" />
        </div>

        <p className="crop-dialog__hint">
          Esta foto se verá en el recuadro de tu perfil.
        </p>

        <div className="crop-dialog__actions">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onCancel}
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
            {busy ? 'Aplicando…' : 'Usar esta foto'}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  )
}
