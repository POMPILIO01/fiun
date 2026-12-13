import { useEffect, useId } from 'react'
import { ArrowLeft, X } from 'lucide-react'

export default function Sheet({
  title,
  subtitle,
  onClose,
  onBack,
  children,
  className = '',
  escapeDisabled = false,
}) {
  const titleId = useId()

  useEffect(() => {
    if (escapeDisabled) return undefined

    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [escapeDisabled, onClose])

  function handleBackdrop(event) {
    if (event.target === event.currentTarget) onClose()
  }

  return (
    <div className="sheet-overlay" onMouseDown={handleBackdrop}>
      <section
        className={`sheet ${className}`.trim()}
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
