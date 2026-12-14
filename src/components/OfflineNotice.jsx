import { CloudOff, RefreshCw, Send } from 'lucide-react'
import { useApp } from '../context/AppContext'
import useOnlineStatus from '../hooks/useOnlineStatus'

function pendingLabel(count) {
  if (count === 1) return '1 mensaje en espera'
  return `${count} mensajes en espera`
}

/**
 * Banda fina de estado, inspirada en la barra de Windows Live Messenger.
 * Solo aparece cuando no hay conexión o justo después de recuperarla.
 */
export default function OfflineNotice() {
  const { pendingMessageCount } = useApp()
  const { online, reconnected } = useOnlineStatus()

  if (online && !reconnected) return null

  const pending = Number(pendingMessageCount) || 0

  return (
    <div
      className={`offline-banner ${online ? 'is-back' : 'is-offline'}`.trim()}
      role="status"
      aria-live="polite"
      aria-label={
        online
          ? 'Conexión restablecida'
          : `Sin conexión. Mostrando datos guardados${
              pending > 0 ? `. ${pendingLabel(pending)}` : ''
            }`
      }
    >
      <span className="offline-banner__glow" aria-hidden="true" />
      <span className="offline-banner__dot" aria-hidden="true" />
      <span className="offline-banner__icon" aria-hidden="true">
        {online ? <RefreshCw size={13} /> : <CloudOff size={13} />}
      </span>
      <strong className="offline-banner__text">
        {online ? 'Conexión restablecida' : 'Sin conexión'}
      </strong>
      <span className="offline-banner__meta">
        {pending > 0 && <Send size={11} aria-hidden="true" />}
        {online
          ? pending > 0
            ? `Enviando ${pendingLabel(pending)}…`
            : 'Sincronizando…'
          : pending > 0
            ? pendingLabel(pending)
            : 'Mostrando datos guardados'}
      </span>
    </div>
  )
}
