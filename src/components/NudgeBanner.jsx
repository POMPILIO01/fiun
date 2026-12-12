import { BellRing, X } from 'lucide-react'

/** Aviso superior del zumbido (también en la versión web). */
export default function NudgeBanner({ notice, onDismiss }) {
  if (!notice) return null

  const from = notice.senderName?.trim()

  return (
    <aside className="nudge-banner" role="alert" aria-live="assertive">
      <span className="nudge-banner__icon" aria-hidden="true">
        <BellRing size={18} strokeWidth={2.4} />
      </span>

      <span className="nudge-banner__body">
        <strong>Te han enviado un zumbido</strong>
        <span>
          {from && from !== 'Alguien'
            ? `${from} te está llamando la atención.`
            : 'Abre Fiun para ver quién te busca.'}
        </span>
      </span>

      <button
        type="button"
        className="nudge-banner__close"
        onClick={onDismiss}
        aria-label="Cerrar aviso de zumbido"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </aside>
  )
}
