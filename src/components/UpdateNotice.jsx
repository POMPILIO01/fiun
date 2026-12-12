import { ArrowDownToLine, RefreshCw, Smartphone } from 'lucide-react'
import { useUpdate } from '../context/update'

/**
 * Aviso flotante inspirado en Windows Live Messenger: pequeño, azul y sin
 * interrumpir lo que el usuario esté haciendo.
 */
export default function UpdateNotice() {
  const {
    applyUpdate,
    downloaded,
    downloadState,
    error,
    native,
    postpone,
    progress,
    showNotice,
    version,
  } = useUpdate()

  if (!showNotice) return null

  const downloading = native && downloadState === 'downloading'
  const ready = native && (downloaded || downloadState === 'ready')
  const failed = native && downloadState === 'failed'

  let description = 'Hay mejoras listas para ti. Actualiza cuando quieras: tu sesión se mantendrá abierta.'

  if (native) {
    if (ready) {
      description =
        'La actualización ya está descargada. Pulsa instalar y confirma en Android; tus permisos y tu sesión se conservan.'
    } else if (downloading) {
      description = `Descargando la actualización en segundo plano… ${progress}%`
    } else if (failed) {
      description =
        'La descarga se interrumpió. Pulsa reintentar para continuar.'
    } else {
      description =
        'Fiun descargará la actualización automáticamente. Tus permisos y tu sesión se conservan.'
    }
  }

  return (
    <aside
      className="update-card"
      role="status"
      aria-live="polite"
      aria-label="Nueva versión de Fiun disponible"
    >
      <div className="update-card__head">
        <span className="update-card__mark" aria-hidden="true">
          {native ? <Smartphone size={16} /> : <RefreshCw size={16} />}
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
        <p>{description}</p>

        {downloading && (
          <div
            className="update-card__progress"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={progress}
            aria-label="Progreso de la actualización"
          >
            <span style={{ width: `${progress}%` }} />
          </div>
        )}

        {error && <p className="update-card__error">{error}</p>}

        <div className="update-card__actions">
          <button
            type="button"
            className="update-card__primary"
            onClick={applyUpdate}
            disabled={downloading}
          >
            <ArrowDownToLine size={15} aria-hidden="true" />
            {downloading
              ? `Descargando… ${progress}%`
              : ready
                ? 'Instalar actualización'
                : failed
                  ? 'Reintentar descarga'
                  : 'Actualizar ahora'}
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
