import { useEffect, useId, useRef } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { useBackOverlay } from '../hooks/useBackOverlay'

export default function Sheet({
  title,
  subtitle,
  onClose,
  onBack,
  backHandler,
  canBack,
  children,
  className = '',
  escapeDisabled = false,
  style,
}) {
  const titleId = useId()
  const overlayRef = useRef(null)
  const handleBack = backHandler ?? onBack ?? onClose

  useBackOverlay(!escapeDisabled, handleBack, {
    getElement: () => overlayRef.current,
    kind: 'sheet',
    canBack,
  })

  useEffect(() => {
    if (escapeDisabled) return undefined

    function handleKeyDown(event) {
      if (event.key === 'Escape') handleBack()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [escapeDisabled, handleBack])

  function handleBackdrop(event) {
    if (event.target === event.currentTarget) onClose()
  }

  return (
    <div
      ref={overlayRef}
      className="sheet-overlay"
      onMouseDown={handleBackdrop}
    >
      <section
        className={`sheet ${className}`.trim()}
        style={style}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="sheet__head">
          <button
            type="button"
            className="sheet__back"
            onClick={onBack ?? onClose}
            aria-label="Volver"
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
          <div className="sheet__heading">
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="sheet__close"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        {children}
      </section>
    </div>
  )
}
