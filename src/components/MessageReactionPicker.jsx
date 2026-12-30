import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBackOverlay } from '../hooks/useBackOverlay'
import { MESSAGE_REACTIONS } from '../config/messageReactions'

const VIEWPORT_MARGIN = 8
const ANCHOR_GAP = 10

/**
 * Barra flotante de reacciones que aparece junto al mensaje presionado.
 * Se monta en <body> para que el scroll del hilo no la recorte.
 */
export default function MessageReactionPicker({
  anchor,
  isOwn = false,
  activeEmoji = null,
  nonModal = false,
  topInset = VIEWPORT_MARGIN,
  onPick,
  onClose,
}) {
  const barRef = useRef(null)
  const rootRef = useRef(null)
  const [layout, setLayout] = useState(null)

  useBackOverlay(true, () => onClose?.(), {
    kind: 'popover',
    getElement: () => barRef.current,
  })

  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar || !anchor) return

    // offsetWidth/offsetHeight ignoran la animación de escala inicial; con
    // getBoundingClientRect la barra se mediría más estrecha y podría salirse
    // de la pantalla en los mensajes propios pegados al borde derecho.
    const width = bar.offsetWidth
    const height = bar.offsetHeight
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight
    const maxLeft = Math.max(
      VIEWPORT_MARGIN,
      viewportWidth - width - VIEWPORT_MARGIN,
    )
    const preferredLeft = isOwn ? anchor.right - width : anchor.left
    const left = Math.min(Math.max(VIEWPORT_MARGIN, preferredLeft), maxLeft)
    const safeTop = Math.max(VIEWPORT_MARGIN, Number(topInset) || 0)

    const above = anchor.top - height - ANCHOR_GAP
    const below = anchor.bottom + ANCHOR_GAP
    let placement = 'above'
    let top = above

    if (above < safeTop) {
      placement = 'below'
      top = below
      if (top + height > viewportHeight - VIEWPORT_MARGIN) {
        top = Math.max(
          safeTop,
          viewportHeight - height - VIEWPORT_MARGIN,
        )
      }
    }

    const anchorCenter = (anchor.left + anchor.right) / 2
    const arrowLeft = Math.min(
      Math.max(20, anchorCenter - left),
      Math.max(20, width - 20),
    )

    setLayout({ left, top, arrowLeft, placement })
  }, [anchor, isOwn, topInset])

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose?.()
    }

    function handleDismiss() {
      onClose?.()
    }

    window.addEventListener('keydown', handleKeyDown)

    // Al entrar en modo selección cambian los márgenes de las burbujas y el
    // navegador puede ajustar el scroll del hilo en el mismo instante. En modo
    // no modal esperamos a que se asiente ese ajuste antes de cerrar por scroll.
    let settleTimer = 0
    function bindDismissListeners() {
      window.addEventListener('resize', handleDismiss)
      window.addEventListener('scroll', handleDismiss, true)
    }

    if (nonModal) {
      settleTimer = window.setTimeout(bindDismissListeners, 240)
    } else {
      bindDismissListeners()
    }

    return () => {
      window.clearTimeout(settleTimer)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleDismiss)
      window.removeEventListener('scroll', handleDismiss, true)
    }
  }, [nonModal, onClose])

  function handleBackdropPointerDown(event) {
    event.stopPropagation()
    if (nonModal) return
    if (event.target === event.currentTarget) onClose?.()
  }

  function stopPortalPointer(event) {
    // Evita que los gestos de la barra (que vive en <body>) activen el
    // arrastre o el mantenimiento presionado del mensaje que queda debajo.
    event.stopPropagation()
  }

  function handleReactionClick(event, emoji) {
    event.preventDefault()
    event.stopPropagation()
    window.getSelection?.()?.removeAllRanges?.()
    onPick?.(emoji)
  }

  return createPortal(
    <div
      ref={rootRef}
      className={`message-reaction-picker ${
        nonModal ? 'is-non-modal' : ''
      }`.trim()}
      onPointerDown={handleBackdropPointerDown}
      onPointerMove={stopPortalPointer}
      onPointerUp={stopPortalPointer}
      onPointerCancel={stopPortalPointer}
      onMouseDown={(event) => event.preventDefault()}
      onSelect={(event) => event.preventDefault()}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <div
        ref={barRef}
        className={`message-reaction-picker__bar ${
          layout ? `is-${layout.placement}` : ''
        }`.trim()}
        style={{
          left: layout ? `${layout.left}px` : 0,
          top: layout ? `${layout.top}px` : 0,
          visibility: layout ? 'visible' : 'hidden',
          '--reaction-arrow-x': `${layout?.arrowLeft ?? 0}px`,
        }}
        role="group"
        aria-label="Reaccionar al mensaje"
      >
        {MESSAGE_REACTIONS.map((reaction, index) => {
          const active = activeEmoji === reaction.emoji

          return (
            <button
              key={reaction.emoji}
              type="button"
              className={`message-reaction-option ${
                active ? 'is-active' : ''
              }`.trim()}
              style={{ '--reaction-index': index }}
              onClick={(event) => handleReactionClick(event, reaction.emoji)}
              aria-label={
                active
                  ? `Quitar reacción: ${reaction.label}`
                  : `Reaccionar con ${reaction.label}`
              }
              aria-pressed={active}
              title={
                active
                  ? `${reaction.label} · Toca para quitar`
                  : reaction.label
              }
            >
              <span aria-hidden="true">{reaction.emoji}</span>
            </button>
          )
        })}
        <span className="message-reaction-picker__arrow" aria-hidden="true" />
      </div>
    </div>,
    document.body,
  )
}
