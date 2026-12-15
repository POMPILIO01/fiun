import { useEffect, useState } from 'react'
import { LogOut, RefreshCw } from 'lucide-react'
import fiunLogo from './assets/fiun-logo.png'
import AppLockGate from './components/AppLockGate'
import AuthScreen from './components/AuthScreen'
import UsernameScreen from './components/UsernameScreen'
import { useAuth } from './context/auth'
import { notifyAppReady } from './utils/appReady'
import { getLoadedAppEntry, preloadAppEntry } from './utils/appEntryLoader'
import { scheduleIdle } from './utils/scheduling'

/** Fondo neutro mientras se evalúa el chunk local de la app (sin splash). */
function AppShellFallback() {
  return (
    <div
      aria-hidden="true"
      style={{ height: '100%', background: 'var(--bg)' }}
    />
  )
}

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
  const [AppEntryComponent, setAppEntryComponent] = useState(() =>
    getLoadedAppEntry(),
  )

  // Con sesión activa, la app se monta en cuanto su chunk local está listo.
  // Si ya se precargó antes de montar React (arranque normal), el estado
  // inicial ya lo contiene y el primer render es directamente la app.
  useEffect(() => {
    if (!auth.user || AppEntryComponent) return undefined

    let active = true

    preloadAppEntry()
      .then((component) => {
        if (active) setAppEntryComponent(() => component)
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [AppEntryComponent, auth.user])

  // Mientras se muestra el login adelantamos los chunks de la app y de chats
  // en tiempo libre para que entrar sea casi instantáneo, sin tocar el primer
  // render ni la interacción del formulario.
  useEffect(() => {
    if (auth.user) {
      preloadAppEntry().catch(() => {})
      return undefined
    }

    return scheduleIdle(
      () => {
        preloadAppEntry().catch(() => {})
        import('./pages/ChatsPage').catch(() => {})
      },
      { delay: 1800, timeout: 3500 },
    )
  }, [auth.user])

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

  if (!AppEntryComponent) {
    return <AppShellFallback />
  }

  return (
    <AppLockGate
      key={auth.user.id}
      userId={auth.user.id}
      deferChildren={!auth.isDev}
    >
      <AppEntryComponent authUser={auth.user} />
    </AppLockGate>
  )
}
