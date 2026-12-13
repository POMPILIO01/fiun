import { LoaderCircle, LogOut, Wifi } from 'lucide-react'
import fiunLogo from '../assets/fiun-logo.png'

/**
 * Pantalla de carga común. Recrea la ventana brillante de MSN Messenger:
 * barra de título azul, reflejos, burbujas y barra de progreso.
 */
export default function SplashScreen({
  message = 'Conectando…',
  error = '',
  onRetry,
  onSignOut,
  leaving = false,
  overlay = true,
}) {
  return (
    <div
      className={`boot-splash ${leaving ? 'is-leaving' : ''} ${
        overlay ? 'is-overlay' : ''
      }`.trim()}
      role="status"
      aria-live="polite"
      aria-label="Cargando Fiun"
    >
      <div className="boot-splash__aura" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>

      <div className="boot-splash__card">
        <header className="boot-splash__titlebar">
          <span className="boot-splash__status-dot" aria-hidden="true" />
          <span className="boot-splash__title">Fiun Messenger</span>
          <span className="boot-splash__window-buttons" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </header>

        <div className="boot-splash__panel">
          <div className="boot-splash__logo">
            <img src={fiunLogo} alt="" />
            <span className="boot-splash__gloss" aria-hidden="true" />
          </div>

          <div className="boot-splash__text">
            <h1 className="boot-splash__name">Fiun</h1>
            <p className="boot-splash__tagline">
              Mensajes, estados y zumbidos con tu gente
            </p>

            {error ? (
              <>
                <p className="boot-splash__error">{error}</p>
                <div className="boot-splash__actions">
                  {onRetry && (
                    <button type="button" onClick={onRetry}>
                      Reintentar
                    </button>
                  )}
                  {onSignOut && (
                    <button
                      type="button"
                      className="boot-splash__logout"
                      onClick={onSignOut}
                    >
                      <LogOut size={15} aria-hidden="true" />
                      Cerrar sesión
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="boot-splash__progress" aria-hidden="true">
                  <span />
                </div>
                <p className="boot-splash__status">
                  <Wifi size={13} aria-hidden="true" />
                  <span className="boot-splash__ellipsis">{message}</span>
                  <LoaderCircle
                    size={13}
                    className="boot-splash__spin"
                    aria-hidden="true"
                  />
                </p>
              </>
            )}
          </div>
        </div>

        <footer className="boot-splash__footer" aria-hidden="true">
          <span className="boot-splash__chip">En línea</span>
          <span>Fiun · estilo Windows Live</span>
        </footer>
      </div>
    </div>
  )
}
