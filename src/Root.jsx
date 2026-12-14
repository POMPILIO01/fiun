import App from './App'
import AppLockGate from './components/AppLockGate'
import AuthScreen from './components/AuthScreen'
import AuthSplash from './components/AuthSplash'
import UsernameScreen from './components/UsernameScreen'
import { AppProvider } from './context/AppProvider'
import { useAuth } from './context/auth'

export default function Root() {
  const auth = useAuth()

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
    <AppProvider authUser={auth.user}>
      <AppLockGate key={auth.user.id} userId={auth.user.id}>
        <App />
      </AppLockGate>
    </AppProvider>
  )
}
