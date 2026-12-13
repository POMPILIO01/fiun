import SplashScreen from './SplashScreen'

export default function AuthSplash({
  message = 'Preparando tu sesión…',
  error = '',
  onRetry,
  onSignOut,
}) {
  return (
    <SplashScreen
      message={message}
      error={error}
      onRetry={onRetry}
      onSignOut={onSignOut}
    />
  )
}
