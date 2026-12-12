import { ArrowDownToLine, RefreshCw } from 'lucide-react'
import { useUpdate } from '../context/update'

/**
 * Aviso flotante inspirado en Windows Live Messenger: pequeño, azul y sin
 * interrumpir lo que el usuario esté haciendo.
 */
export default function UpdateNotice() {
  const { showNotice, version, applyUpdate, postpone } = useUpdate()

  if (!showNotice) return null

  return (
    <aside
      className="update-card"
      role="status"
      aria-live="polite"
      aria-label="Nueva versión de Fiun disponible"
    >
      <div className="update-card__head">
        <span className="update-card__mark" aria-hidden="true">
          <RefreshCw size={16} />
        </span>
        <div className="update-card__titles">
          <strong>Nueva versión de Fiun</strong>
          <span>
            {version
              ? `Versión ${version} disponible`
              : 'Hay una actualización disponible'}
          </span>
        </div>
      </div>

      <div className="update-card__body">
        <p>
          Hay mejoras listas para ti. Actualiza cuando quieras: tu sesión se
          mantendrá abierta.
        </p>

        <div className="update-card__actions">
          <button
            type="button"
            className="update-card__primary"
            onClick={applyUpdate}
          >
            <ArrowDownToLine size={15} aria-hidden="true" />
            Actualizar ahora
          </button>
          <button
            type="button"
            className="update-card__later"
            onClick={postpone}
          >
            Más tarde
          </button>
        </div>
      </div>
    </aside>
  )
}
