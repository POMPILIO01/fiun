import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { DEV_MODE, DEV_USER } from '../config/devAuth'
import { prepareAppearanceForUser } from '../config/themes'
import {
  cleanAuthCallbackUrl,
  NATIVE_AUTH_REDIRECT_URL,
  supabase,
  SUPABASE_ANON_KEY,
  SUPABASE_CONFIGURED,
  SUPABASE_URL,
} from '../config/supabase'
import {
  clearNudgeWatcher,
  setNudgeWatcher,
} from '../services/nativeAlerts'
import {
  startPushNotifications,
  stopPushNotifications,
} from '../services/pushNotifications'
import { AuthContext } from './auth'

const FORCE_AUTH_KEY = 'fiun-force-auth'

/**
 * Supabase Realtime solo recibe los cambios que la RLS permite al usuario.
 * Tras restaurar la sesión desde el almacenamiento hay que pasarle el token
 * explícitamente; si no, el canal queda conectado como anónimo y los mensajes
 * parecen llegar solo al volver a abrir la app.
 */
function syncRealtimeAuth(nextSession) {
  try {
    supabase?.realtime?.setAuth(nextSession?.access_token ?? null)
  } catch {
    // Realtime puede no estar disponible; los datos siguen cargando por REST.
  }
}

const DEV_AUTH_USER = Object.freeze({
  id: DEV_USER.id,
  email: DEV_USER.email,
  user_metadata: { full_name: DEV_USER.nombre },
})

const DEV_AUTH_PROFILE = Object.freeze({
  id: DEV_USER.id,
  username: 'usuario_prueba',
  full_name: DEV_USER.nombre,
  email: DEV_USER.email,
  avatar_url: null,
  status: 'online',
})

function readAuthPreference() {
  if (typeof window === 'undefined') {
    return { forced: false, disabled: false }
  }

  try {
    const params = new URLSearchParams(window.location.search)

    if (params.get('auth') === '0' || params.get('dev') === '1') {
      window.sessionStorage.removeItem(FORCE_AUTH_KEY)
      return { forced: false, disabled: true }
    }

    if (params.get('auth') === '1' || params.has('login')) {
      window.sessionStorage.setItem(FORCE_AUTH_KEY, '1')
      return { forced: true, disabled: false }
    }

    return {
      forced: window.sessionStorage.getItem(FORCE_AUTH_KEY) === '1',
      disabled: false,
    }
  } catch {
    return { forced: false, disabled: false }
  }
}

export function AuthProvider({ children }) {
  const preference = useMemo(() => readAuthPreference(), [])
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState(null)
  const [authCallbackError, setAuthCallbackError] = useState(null)

  const devMode = DEV_MODE && !preference.forced

  const loadProfile = useCallback(async (userId) => {
    if (!supabase || !userId) return

    setProfileLoading(true)
    setProfileError(null)

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(
          'id, username, full_name, avatar_url, banner_url, status, status_message, last_seen_at',
        )
        .eq('id', userId)
        .maybeSingle()

      if (error) throw error

      setProfile(data ?? null)

      if (!data) {
        setProfileError(
          'No encontramos tu perfil. Vuelve a iniciar sesión para crearlo.',
        )
      }
    } catch (error) {
      setProfileError(
        error?.message || 'No se pudo cargar tu perfil. Inténtalo de nuevo.',
      )
    } finally {
      setProfileLoading(false)
    }
  }, [])

  const refreshProfile = useCallback(async () => {
    if (session?.user?.id) await loadProfile(session.user.id)
  }, [loadProfile, session])

  useEffect(() => {
    if (!supabase) {
      return undefined
    }

    let active = true

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return

      if (error) {
        setProfileError(error.message)
      }

      const nextSession = data?.session ?? null
      if (nextSession?.user) prepareAppearanceForUser(nextSession.user)
      syncRealtimeAuth(nextSession)
      setSession(nextSession)
      setLoading(false)

      if (nextSession?.user) {
        loadProfile(nextSession.user.id)
        cleanAuthCallbackUrl()
      }
    })

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        if (!active) return

        if (nextSession?.user) prepareAppearanceForUser(nextSession.user)
        syncRealtimeAuth(nextSession)
        setSession(nextSession ?? null)

        if (nextSession?.user) {
          loadProfile(nextSession.user.id)
          cleanAuthCallbackUrl()
        } else {
          setProfile(null)
          setProfileError(null)
        }
      },
    )

    return () => {
      active = false
      subscription.subscription.unsubscribe()
    }
  }, [loadProfile])

  // Mantiene el vigilante nativo sincronizado con la sesión de Supabase.
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !SUPABASE_CONFIGURED || loading) {
      return
    }

    if (!session?.user?.id || !session.access_token) {
      clearNudgeWatcher()
      return
    }

    setNudgeWatcher({
      userId: session.user.id,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      supabaseUrl: SUPABASE_URL,
      anonKey: SUPABASE_ANON_KEY,
    })
  }, [loading, session])

  // Registra el token FCM del dispositivo al iniciar sesión o abrir la app.
  // En Android lo usa la Edge Function para despertar el teléfono al instante.
  useEffect(() => {
    if (loading || !SUPABASE_CONFIGURED || !session?.user?.id) return

    startPushNotifications(session.user.id).catch(() => {})
  }, [loading, session?.user?.id])

  const signOut = useCallback(async () => {
    // Quita este dispositivo de los tokens push antes de borrar la sesión.
    await stopPushNotifications().catch(() => {})

    // scope: 'local' borra la sesión del dispositivo siempre, incluso si no hay
    // conexión. La revocación remota del token es secundaria.
    if (supabase) await supabase.auth.signOut({ scope: 'local' })
    syncRealtimeAuth(null)

    setSession(null)
    setProfile(null)
    setProfileError(null)
    setAuthCallbackError(null)

    // Con DEV_MODE activo el usuario de prueba entraría solo; tras un cierre
    // manual de sesión forzamos la pantalla de login hasta que vuelva a entrar
    // (o pulse "Entrar en modo de prueba").
    if (DEV_MODE) {
      try {
        window.sessionStorage.setItem(FORCE_AUTH_KEY, '1')
      } catch {
        // Sin almacenamiento disponible.
      }

      window.location.reload()
    }
  }, [])

  const enableDevMode = useCallback(() => {
    try {
      window.sessionStorage.removeItem(FORCE_AUTH_KEY)
    } catch {
      // Sin almacenamiento disponible.
    }

    try {
      const url = new URL(window.location.href)

      url.searchParams.delete('auth')
      url.searchParams.delete('login')
      window.history.replaceState(window.history.state, '', url.toString())
    } catch {
      // Sin acceso a la URL.
    }

    window.location.reload()
  }, [])

  const completeAuthCallback = useCallback(
    async (url) => {
      if (!supabase || !url || !url.startsWith(NATIVE_AUTH_REDIRECT_URL)) {
        return false
      }

      setAuthCallbackError(null)

      try {
        const parsed = new URL(url)
        const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''))
        const getParam = (name) =>
          parsed.searchParams.get(name) ?? hashParams.get(name)

        const providerError = getParam('error_description') || getParam('error')
        if (providerError) throw new Error(providerError)

        const code = getParam('code')
        const accessToken = getParam('access_token')
        const refreshToken = getParam('refresh_token')

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code)
          if (error) throw error
        } else if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          })
          if (error) throw error
        } else {
          throw new Error(
            'Google no devolvió una sesión válida. Inténtalo de nuevo.',
          )
        }

        await Browser.close().catch(() => {})
        return true
      } catch (error) {
        setAuthCallbackError(
          error?.message || 'No se pudo completar el inicio de sesión.',
        )
        await Browser.close().catch(() => {})
        return false
      }
    },
    [],
  )

  useEffect(() => {
    if (!supabase || !Capacitor.isNativePlatform()) return undefined

    let active = true
    let listenerHandle = null

    CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      completeAuthCallback(url)
    }).then((handle) => {
      if (active) listenerHandle = handle
      else handle.remove()
    })

    // Si Android abrió la app directamente desde el enlace de vuelta de Google
    // (la app estaba cerrada), el evento appUrlOpen no se emite.
    CapacitorApp.getLaunchUrl().then((launch) => {
      if (active && launch?.url) completeAuthCallback(launch.url)
    })

    return () => {
      active = false
      listenerHandle?.remove()
    }
  }, [completeAuthCallback])

  const enableRealAuth = useCallback(() => {
    try {
      window.sessionStorage.setItem(FORCE_AUTH_KEY, '1')
    } catch {
      // Sin almacenamiento disponible.
    }

    try {
      const url = new URL(window.location.href)

      url.searchParams.set('auth', '1')
      window.history.replaceState(window.history.state, '', url.toString())
    } catch {
      // Sin acceso a la URL.
    }

    window.location.reload()
  }, [])

  const clearAuthCallbackError = useCallback(() => {
    setAuthCallbackError(null)
  }, [])

  const user = session?.user ?? (devMode ? DEV_AUTH_USER : null)
  const effectiveProfile = session?.user
    ? profile
    : devMode
      ? DEV_AUTH_PROFILE
      : null

  const value = useMemo(
    () => ({
      authCallbackError,
      clearAuthCallbackError,
      enableDevMode,
      enableRealAuth,
      isDev: !session?.user && devMode,
      loading,
      profile: effectiveProfile,
      profileError,
      profileLoading,
      refreshProfile,
      session,
      signOut,
      supabaseAvailable: SUPABASE_CONFIGURED,
      user,
    }),
    [
      authCallbackError,
      clearAuthCallbackError,
      devMode,
      enableDevMode,
      enableRealAuth,
      effectiveProfile,
      loading,
      profileError,
      profileLoading,
      refreshProfile,
      session,
      signOut,
      user,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
