import { lazy, Suspense, useEffect } from 'react'
import AppLockGate from './components/AppLockGate'
import AuthScreen from './components/AuthScreen'
import AuthSplash from './components/AuthSplash'
import UsernameScreen from './components/UsernameScreen'
import { useAuth } from './context/auth'
import { scheduleIdle } from './utils/scheduling'

// El proveedor de datos y la interfaz principal se cargan aparte: el login y
// el desbloqueo aparecen al instante sin evaluar chats, estados ni modales.
const AppEntry = lazy(() => import('./AppEntry'))

export default function Root() {
  const auth = useAuth()

  // Mientras se muestra el login o el bloqueo, adelantamos el chunk principal
  // en tiempo libre para que entrar o desbloquear sea casi instantáneo.
  useEffect(() => {
    if (auth.loading) return undefined

    return scheduleIdle(
      () => {
        import('./AppEntry').catch(() => {})
      },
      { delay: auth.user && !auth.isDev ? 700 : 1800, timeout: 3500 },
    )
  }, [auth.isDev, auth.loading, auth.user])

  if (auth.loading) {
    return <AuthSplash />
  }

  if (!auth.user) {
    return <AuthScreen />
  }

  if (!auth.isDev) {
    // El bloqueo se aplica en cuanto hay usuario, aunque el perfil todavía se
    // esté cargando: así al reabrir la app nunca se ve la interfaz antes de
    // pedir el PIN o la huella.
    if (!auth.profile) {
      return (
        <AppLockGate key={auth.user.id} userId={auth.user.id}>
          {auth.profileError && !auth.profileLoading ? (
            <AuthSplash
              message="No pudimos cargar tu perfil."
              error={auth.profileError}
              onRetry={auth.refreshProfile}
              onSignOut={auth.signOut}
            />
          ) : (
            <AuthSplash message="Cargando tu perfil…" />
          )}
        </AppLockGate>
      )
    }

    if (!auth.profile.username) {
      return (
        <AppLockGate key={auth.user.id} userId={auth.user.id}>
          <UsernameScreen />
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
      <Suspense fallback={<AuthSplash message="Abriendo Fiun…" />}>
        <AppEntry authUser={auth.user} />
      </Suspense>
    </AppLockGate>
  )
}
