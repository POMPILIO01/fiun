import { LoaderCircle, LogOut } from 'lucide-react'
import fiunLogo from '../assets/fiun-logo.png'

export default function AuthSplash({
  message = 'Preparando tu sesión…',
  error = '',
  onRetry,
  onSignOut,
}) {
  return (
    <div className="auth-backdrop">
      <div className="auth-splash" role="status" aria-live="polite">
        <div className="auth-splash__logo">
          <img src={fiunLogo} alt="Fiun" />
        </div>
        <h1>Fiun</h1>

        {error ? (
          <>
            <p>{error}</p>
            <div className="auth-splash__actions">
              {onRetry && (
                <button type="button" onClick={onRetry}>
                  Reintentar
                </button>
              )}
              {onSignOut && (
                <button
                  type="button"
                  className="auth-splash__logout"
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
            <LoaderCircle
              size={22}
              className="auth-splash__spin"
              aria-hidden="true"
            />
            <p>{message}</p>
          </>
        )}
      </div>
    </div>
  )
}
