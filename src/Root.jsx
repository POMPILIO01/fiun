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
    if (!auth.profile) {
      if (auth.profileError && !auth.profileLoading) {
        return (
          <AuthSplash
            message="No pudimos cargar tu perfil."
            error={auth.profileError}
            onRetry={auth.refreshProfile}
            onSignOut={auth.signOut}
          />
        )
      }

      return <AuthSplash message="Cargando tu perfil…" />
    }

    if (!auth.profile.username) {
      return <UsernameScreen />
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
