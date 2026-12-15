import { useEffect } from 'react'
import { LogOut, RefreshCw } from 'lucide-react'
import fiunLogo from './assets/fiun-logo.png'
import AppEntry from './AppEntry'
import AppLockGate from './components/AppLockGate'
import AuthScreen from './components/AuthScreen'
import UsernameScreen from './components/UsernameScreen'
import { useAuth } from './context/auth'
import { notifyAppReady } from './utils/appReady'

/** Recuperación para una cuenta sin fila de perfil confirmada en Supabase. */
function ProfileRecovery({ message, onRetry, onSignOut }) {
  useEffect(() => {
    notifyAppReady()
  }, [])

  return (
    <div className="auth-backdrop">
      <div className="auth-window auth-window--compact">
        <div className="auth-titlebar">
          <span className="auth-titlebar__brand">
            <img src={fiunLogo} alt="" className="auth-titlebar__logo" />
            Fiun
          </span>
          <span className="auth-titlebar__caption">Tu cuenta</span>
        </div>

        <div className="auth-body">
          <section className="auth-panel">
            <h2 className="auth-heading">No pudimos cargar tu perfil</h2>
            <p className="auth-lead">
              {message || 'Inténtalo de nuevo en unos segundos.'}
            </p>

            <div className="auth-form">
              <button
                type="button"
                className="auth-submit"
                onClick={onRetry}
              >
                <RefreshCw size={18} aria-hidden="true" />
                Reintentar
              </button>

              <button
                type="button"
                className="auth-link auth-link--danger"
                onClick={onSignOut}
              >
                <LogOut size={15} aria-hidden="true" />
                Cerrar sesión
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

export default function Root() {
  const auth = useAuth()

  // Sin sesión local el formulario está listo en el primer frame: no se espera
  // a getSession ni se muestra ninguna splash intermedia. Si Supabase recupera
  // una sesión (deep link o copia nativa), el cambio entra solo.
  if (!auth.user) {
    return <AuthScreen />
  }

  if (!auth.isDev) {
    const confirmedProfile = auth.profile && !auth.profile._provisional

    if (confirmedProfile && !auth.profile.username) {
      return (
        <AppLockGate key={auth.user.id} userId={auth.user.id}>
          <UsernameScreen />
        </AppLockGate>
      )
    }

    // Solo cuando Supabase confirma que la cuenta no tiene perfil. Un fallo de
    // red no bloquea: se sigue con el perfil cacheado o provisional.
    if (auth.profileMissing) {
      return (
        <AppLockGate key={auth.user.id} userId={auth.user.id}>
          <ProfileRecovery
            message={auth.profileError}
            onRetry={auth.refreshProfile}
            onSignOut={auth.signOut}
          />
        </AppLockGate>
      )
    }
  }

  return (
    <AppLockGate
      key={auth.user.id}
      userId={auth.user.id}
      deferChildren={!auth.isDev}
    >
      <AppEntry authUser={auth.user} />
    </AppLockGate>
  )
}
