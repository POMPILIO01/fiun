import { useEffect, useMemo, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import {
  ArrowRight,
  AtSign,
  Check,
  Eye,
  EyeOff,
  LoaderCircle,
  Lock,
  Mail,
  MessageCircle,
  UserRound,
  X,
} from 'lucide-react'
import fiunLogo from '../assets/fiun-logo.png'
import { DEV_MODE } from '../config/devAuth'
import {
  markNewAccountAppearance,
  resetStoredAppearance,
} from '../config/themes'
import {
  getAuthRedirectUrl,
  getSupabase,
  SUPABASE_CONFIGURED,
} from '../config/supabase'
import { normalizeUsername, USERNAME_PATTERN } from '../config/username'
import { useAuth } from '../context/auth'
import { notifyAppReady } from '../utils/appReady'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function translateAuthError(message) {
  const text = String(message ?? '').toLowerCase()

  if (!text) return 'Algo salió mal. Inténtalo de nuevo.'
  if (text.includes('invalid login credentials')) {
    return 'Correo o contraseña incorrectos.'
  }
  if (text.includes('email not confirmed')) {
    return 'Confirma tu correo antes de iniciar sesión.'
  }
  if (text.includes('user already registered')) {
    return 'Ese correo ya tiene una cuenta. Inicia sesión.'
  }
  if (text.includes('password should be')) {
    return 'La contraseña debe tener al menos 8 caracteres.'
  }
  if (text.includes('rate limit') || text.includes('too many')) {
    return 'Demasiados intentos seguidos. Espera un momento.'
  }
  if (text.includes('provider is not enabled')) {
    return 'El acceso con Google todavía no está habilitado.'
  }
  if (text.includes('invalid email')) {
    return 'Escribe un correo electrónico válido.'
  }
  if (text.includes('email address') && text.includes('invalid')) {
    return 'Escribe un correo electrónico válido.'
  }

  return message
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.57 5.57 0 0 1-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.29a11.99 11.99 0 0 0 0 10.76l3.98-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42A11.5 11.5 0 0 0 12 0 11.99 11.99 0 0 0 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z"
      />
    </svg>
  )
}

function AuthStatus({ state, username }) {
  if (state === 'idle' || state === 'invalid') return null

  if (state === 'checking') {
    return (
      <span className="auth-username-hint is-checking">
        <LoaderCircle size={13} className="auth-spin" aria-hidden="true" />
        Comprobando…
      </span>
    )
  }

  if (state === 'available') {
    return (
      <span className="auth-username-hint is-ok">
        <Check size={13} aria-hidden="true" />
        @{username} está disponible
      </span>
    )
  }

  if (state === 'taken') {
    return (
      <span className="auth-username-hint is-bad">
        <X size={13} aria-hidden="true" />
        Ese usuario ya está en uso
      </span>
    )
  }

  return (
    <span className="auth-username-hint is-muted">
      No pudimos comprobarlo, lo validaremos al crear la cuenta.
    </span>
  )
}

export default function AuthScreen() {
  const {
    authCallbackError,
    clearAuthCallbackError,
    enableDevMode,
    supabaseAvailable,
  } = useAuth()
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [lookup, setLookup] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const normalizedUsername = normalizeUsername(username)
  const isSignup = mode === 'signup'

  useEffect(() => {
    notifyAppReady()
  }, [])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined

    let active = true
    let listenerHandle = null

    import('@capacitor/browser')
      .then(({ Browser }) => {
        if (!active) return null

        return Browser.addListener('browserFinished', () => {
          setSubmitting(false)
        })
      })
      .then((handle) => {
        if (active) listenerHandle = handle
        else handle?.remove?.()
      })
      .catch(() => {})

    return () => {
      active = false
      listenerHandle?.remove?.()
    }
  }, [])

  const usernameState = useMemo(() => {
    if (!isSignup || !normalizedUsername) return 'idle'
    if (!USERNAME_PATTERN.test(normalizedUsername)) return 'invalid'
    if (!SUPABASE_CONFIGURED) return 'unknown'
    if (lookup?.name === normalizedUsername) return lookup.result
    return 'checking'
  }, [isSignup, lookup, normalizedUsername])

  const canSubmit = useMemo(() => {
    if (submitting || !supabaseAvailable) return false
    if (!EMAIL_PATTERN.test(email.trim())) return false
    if (password.length < 8) return false

    if (isSignup) {
      if (!fullName.trim()) return false
      if (!USERNAME_PATTERN.test(normalizedUsername)) return false
      if (usernameState === 'taken' || usernameState === 'checking') {
        return false
      }
    }

    return true
  }, [
    email,
    fullName,
    isSignup,
    normalizedUsername,
    password,
    submitting,
    supabaseAvailable,
    usernameState,
  ])

  useEffect(() => {
    if (
      !isSignup ||
      !normalizedUsername ||
      !USERNAME_PATTERN.test(normalizedUsername) ||
      !SUPABASE_CONFIGURED
    ) {
      return undefined
    }

    let cancelled = false

    const timer = window.setTimeout(async () => {
      try {
        const client = await getSupabase()
        if (cancelled) return
        if (!client) throw new Error('Supabase no disponible.')

        const { data, error: rpcError } = await client.rpc(
          'is_username_available',
          { candidate: normalizedUsername },
        )

        if (cancelled) return
        if (rpcError) throw rpcError

        setLookup({
          name: normalizedUsername,
          result: data === true ? 'available' : 'taken',
        })
      } catch {
        if (!cancelled) {
          setLookup({ name: normalizedUsername, result: 'unknown' })
        }
      }
    }, 420)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isSignup, normalizedUsername])

  function switchMode(nextMode) {
    if (nextMode === mode) return
    setMode(nextMode)
    setError('')
    setNotice(null)
    clearAuthCallbackError()
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!canSubmit) return

    setSubmitting(true)
    setError('')

    try {
      const client = await getSupabase()
      if (!client) throw new Error('Supabase no está configurado.')

      if (isSignup) {
        const { data, error: signUpError } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: getAuthRedirectUrl(),
            data: {
              username: normalizedUsername,
              full_name: fullName.trim(),
            },
          },
        })

        if (signUpError) throw signUpError

        // Una cuenta recién creada arranca con el color nativo de Fiun, sin
        // heredar el tema que hubiera elegido otra cuenta en este dispositivo.
        resetStoredAppearance()
        markNewAccountAppearance(data.user?.id)

        if (!data.session) {
          setNotice({
            title: 'Revisa tu correo',
            text: `Te enviamos un enlace de confirmación a ${email.trim()}. Ábrelo y después inicia sesión con tu contraseña.`,
          })
          setMode('login')
          setPassword('')
        }
      } else {
        const { error: signInError } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        })

        if (signInError) throw signInError
      }
    } catch (submitError) {
      setError(translateAuthError(submitError?.message))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleGoogle() {
    if (submitting) return

    setSubmitting(true)
    setError('')
    clearAuthCallbackError()

    try {
      const client = await getSupabase()
      if (!client) throw new Error('Supabase no está configurado.')

      if (Capacitor.isNativePlatform()) {
        const { Browser } = await import('@capacitor/browser')
        const { data, error: oauthError } =
          await client.auth.signInWithOAuth({
            provider: 'google',
            options: {
              redirectTo: getAuthRedirectUrl(),
              skipBrowserRedirect: true,
              queryParams: { prompt: 'select_account' },
            },
          })

        if (oauthError) throw oauthError
        if (!data?.url) {
          throw new Error('No se pudo abrir el inicio de sesión con Google.')
        }

        await Browser.open({ url: data.url })
        return
      }

      const { error: oauthError } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getAuthRedirectUrl(),
          queryParams: { prompt: 'select_account' },
        },
      })

      if (oauthError) throw oauthError
    } catch (oauthError) {
      setError(translateAuthError(oauthError?.message))
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-backdrop">
      <div className="auth-window">
        <div className="auth-titlebar">
          <span className="auth-titlebar__brand">
            <img src={fiunLogo} alt="" className="auth-titlebar__logo" />
            Fiun
          </span>
          <span className="auth-titlebar__caption">
            Windows Live Messenger
          </span>
          <span className="auth-titlebar__controls" aria-hidden="true">
            <span className="auth-titlebar__button">—</span>
            <span className="auth-titlebar__button">▢</span>
            <span className="auth-titlebar__button auth-titlebar__button--close">
              ×
            </span>
          </span>
        </div>

        <div className="auth-body">
          <aside className="auth-brand">
            <div className="auth-brand__badge">
              <img src={fiunLogo} alt="Logo de Fiun" />
            </div>
            <h1 className="auth-brand__name">Fiun</h1>
            <p className="auth-brand__tagline">Mensajería en línea</p>

            <ul className="auth-brand__features">
              <li>
                <MessageCircle size={15} aria-hidden="true" />
                Chats y estados con tus contactos
              </li>
            </ul>
          </aside>

          <section className="auth-panel">
            <div className="auth-tabs" role="tablist" aria-label="Acceso">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={`auth-tab ${mode === 'login' ? 'is-active' : ''}`}
                onClick={() => switchMode('login')}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={`auth-tab ${mode === 'signup' ? 'is-active' : ''}`}
                onClick={() => switchMode('signup')}
              >
                Crear cuenta
              </button>
            </div>

            {!supabaseAvailable && (
              <p className="auth-alert" role="alert">
                Falta configurar Supabase en .env.local
                (VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY).
              </p>
            )}

            {notice && (
              <div className="auth-notice" role="status">
                <span className="auth-notice__icon">
                  <Mail size={18} aria-hidden="true" />
                </span>
                <div>
                  <strong>{notice.title}</strong>
                  <p>{notice.text}</p>
                </div>
                <button
                  type="button"
                  className="auth-notice__close"
                  onClick={() => setNotice(null)}
                  aria-label="Cerrar aviso"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            )}

            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              {isSignup && (
                <label className="auth-field">
                  <span className="auth-field__label">Tu nombre</span>
                  <span className="auth-input">
                    <UserRound size={17} aria-hidden="true" />
                    <input
                      type="text"
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      placeholder="Cómo te llamas"
                      autoComplete="name"
                      maxLength={60}
                      required
                    />
                  </span>
                </label>
              )}

              {isSignup && (
                <label className="auth-field">
                  <span className="auth-field__label">Nombre de usuario</span>
                  <span className="auth-input">
                    <AtSign size={17} aria-hidden="true" />
                    <input
                      type="text"
                      value={username}
                      onChange={(event) =>
                        setUsername(normalizeUsername(event.target.value))
                      }
                      placeholder="tu.usuario"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck="false"
                      maxLength={20}
                      required
                    />
                  </span>
                  <AuthStatus
                    state={usernameState}
                    username={normalizedUsername}
                  />
                </label>
              )}

              <label className="auth-field">
                <span className="auth-field__label">Correo electrónico</span>
                <span className="auth-input">
                  <Mail size={17} aria-hidden="true" />
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="tucorreo@ejemplo.com"
                    autoComplete="email"
                    inputMode="email"
                    required
                  />
                </span>
              </label>

              <label className="auth-field">
                <span className="auth-field__label">Contraseña</span>
                <span className="auth-input">
                  <Lock size={17} aria-hidden="true" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Mínimo 8 caracteres"
                    autoComplete={isSignup ? 'new-password' : 'current-password'}
                    minLength={8}
                    required
                  />
                  <button
                    type="button"
                    className="auth-input__action"
                    onClick={() => setShowPassword((previous) => !previous)}
                    aria-label={
                      showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                    }
                  >
                    {showPassword ? (
                      <EyeOff size={17} aria-hidden="true" />
                    ) : (
                      <Eye size={17} aria-hidden="true" />
                    )}
                  </button>
                </span>
              </label>

              {(error || authCallbackError) && (
                <p className="auth-alert" role="alert">
                  {error || translateAuthError(authCallbackError)}
                </p>
              )}

              <button
                type="submit"
                className="auth-submit"
                disabled={!canSubmit}
              >
                {submitting ? (
                  <LoaderCircle
                    size={18}
                    className="auth-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowRight size={18} aria-hidden="true" />
                )}
                {isSignup ? 'Crear mi cuenta' : 'Iniciar sesión'}
              </button>
            </form>

            <div className="auth-divider">
              <span>o continúa con</span>
            </div>

            <button
              type="button"
              className="auth-google"
              onClick={handleGoogle}
              disabled={submitting || !supabaseAvailable}
            >
              <GoogleMark />
              Continuar con Google
            </button>

            {isSignup && (
              <p className="auth-terms">
                Al crear tu cuenta aceptas las normas de la comunidad de Fiun.
                Podrás empezar a conversar de inmediato.
              </p>
            )}

            {DEV_MODE && (
              <div className="auth-dev">
                <span>Modo de desarrollo disponible</span>
                <button type="button" onClick={enableDevMode}>
                  Entrar en modo de prueba
                </button>
              </div>
            )}
          </section>
        </div>

        <footer className="auth-footer">
          <span>© 2026 Fiun</span>
          <span>Hecho con cariño para tus conversaciones</span>
        </footer>
      </div>
    </div>
  )
}
