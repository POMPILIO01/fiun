import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { ADMIN_PREVIEW, isAdminEmail } from '../config/admin'
import { DEV_MODE, DEV_USER } from '../config/devAuth'
import { prepareAppearanceForUser } from '../config/themes'
import {
  AUTH_STORAGE_KEY,
  cleanAuthCallbackUrl,
  NATIVE_AUTH_REDIRECT_URL,
  supabase,
  SUPABASE_ANON_KEY,
  SUPABASE_CONFIGURED,
  SUPABASE_URL,
} from '../config/supabase'
import {
  clearNudgeWatcher,
  getNudgeWatcherSession,
  setNudgeWatcher,
} from '../services/nativeAlerts'
import {
  startPushNotifications,
  stopPushNotifications,
} from '../services/pushNotifications'
import { clearOfflineCache } from '../services/offlineCache'
import { scheduleIdle } from '../utils/scheduling'
import { AuthContext } from './auth'

const FORCE_AUTH_KEY = 'fiun-force-auth'
const PROFILE_CACHE_PREFIX = 'fiun-auth-profile'
const AUTH_USER_CACHE_KEY = 'fiun-auth-user'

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

/** Lee la sesión guardada sin esperar a la red (arranque instantáneo). */
function readStoredAuthSession() {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return null

    const parsed = JSON.parse(raw)

    if (
      !parsed?.user?.id ||
      !parsed?.access_token ||
      !parsed?.refresh_token
    ) {
      return null
    }

    return parsed
  } catch {
    return null
  }
}

function writeStoredAuthSession(nextSession) {
  if (typeof window === 'undefined' || !nextSession) return

  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextSession))
  } catch {
    // Sin almacenamiento disponible.
  }
}

/** Guarda el último usuario válido para poder recuperar la sesión si el
 * almacenamiento del WebView se borra (limpieza de datos, poca memoria…). */
function readCachedAuthUser() {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(AUTH_USER_CACHE_KEY)
    if (!raw) return null

    const parsed = JSON.parse(raw)
    return parsed?.id ? parsed : null
  } catch {
    return null
  }
}

function writeCachedAuthUser(user) {
  if (typeof window === 'undefined') return

  try {
    if (user?.id) {
      window.localStorage.setItem(AUTH_USER_CACHE_KEY, JSON.stringify(user))
    } else {
      window.localStorage.removeItem(AUTH_USER_CACHE_KEY)
    }
  } catch {
    // Sin almacenamiento disponible.
  }
}

function readCachedProfile(userId) {
  if (!userId || typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(
      `${PROFILE_CACHE_PREFIX}:${userId}`,
    )
    if (!raw) return null

    const parsed = JSON.parse(raw)
    return parsed?.id === userId ? parsed : null
  } catch {
    return null
  }
}

function writeCachedProfile(profile) {
  if (!profile?.id || typeof window === 'undefined') return

  try {
    window.localStorage.setItem(
      `${PROFILE_CACHE_PREFIX}:${profile.id}`,
      JSON.stringify(profile),
    )
  } catch {
    // Sin almacenamiento disponible.
  }
}

function readJwtExpiry(token) {
  try {
    const payload = String(token ?? '').split('.')[1]
    if (!payload) return 0

    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
    const parsed = JSON.parse(window.atob(padded))

    return Number(parsed?.exp) || 0
  } catch {
    return 0
  }
}

/**
 * Si el WebView perdió su sesión (por ejemplo Android liberó el almacenamiento)
 * la reconstruimos con la copia que guarda el servicio nativo. Esto solo se usa
 * cuando no hay ninguna sesión local: nunca pisa una sesión válida.
 */
async function restoreSessionFromNativeBackup() {
  if (!Capacitor.isNativePlatform() || !supabase) return

  if (readStoredAuthSession()) return

  try {
    const native = await getNudgeWatcherSession()
    if (!native?.accessToken || !native?.refreshToken) return

    const user = readCachedAuthUser()
    if (!user?.id || user.id !== native.userId) return

    const expiresAt =
      readJwtExpiry(native.accessToken) ||
      Math.floor(Date.now() / 1000) + 3600

    writeStoredAuthSession({
      access_token: native.accessToken,
      refresh_token: native.refreshToken,
      token_type: 'bearer',
      expires_in: Math.max(0, expiresAt - Math.floor(Date.now() / 1000)),
      expires_at: expiresAt,
      user,
    })
  } catch {
    // Sin copia nativa: el usuario simplemente verá el login si hace falta.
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
  const devMode = DEV_MODE && !preference.forced
  const initialSession = useMemo(
    () => (supabase ? readStoredAuthSession() : null),
    [],
  )
  const [session, setSession] = useState(initialSession)
  const [profile, setProfile] = useState(() =>
    initialSession?.user?.id
      ? readCachedProfile(initialSession.user.id)
      : null,
  )
  // Si hay sesión guardada (o estamos en modo de prueba) mostramos la interfaz
  // al instante. La comprobación y la renovación del token siguen en segundo
  // plano, sin una pantalla de carga intermedia.
  const [loading, setLoading] = useState(
    () => Boolean(supabase) && !initialSession && !devMode,
  )
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState(null)
  const [authCallbackError, setAuthCallbackError] = useState(null)

  const loadProfile = useCallback(async (userId) => {
    if (!supabase || !userId) return

    setProfileLoading(true)
    setProfileError(null)

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(
          'id, username, full_name, avatar_url, avatar_original_url, banner_url, banner_original_url, status, status_message, last_seen_at',
        )
        .eq('id', userId)
        .maybeSingle()

      if (error) throw error

      if (data) {
        // La caché evita que un arranque sin red deje la app bloqueada.
        writeCachedProfile(data)
      }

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
    let subscription = null

    if (initialSession?.user) {
      prepareAppearanceForUser(initialSession.user)
      syncRealtimeAuth(initialSession)
    }

    function applySession(nextSession) {
      if (!active) return

      if (nextSession?.user) {
        prepareAppearanceForUser(nextSession.user)
        writeCachedAuthUser(nextSession.user)

        const cached = readCachedProfile(nextSession.user.id)
        setProfile((current) => {
          if (cached) return current?.id === cached.id ? current : cached
          return current?.id === nextSession.user.id ? current : null
        })
      } else {
        writeCachedAuthUser(null)
      }

      syncRealtimeAuth(nextSession)
      setSession(nextSession ?? null)
      setLoading(false)

      if (nextSession?.user) {
        loadProfile(nextSession.user.id)
        cleanAuthCallbackUrl()
      } else {
        setProfile(null)
        setProfileError(null)
      }
    }

    async function start() {
      // El servicio nativo guarda una copia de la última sesión buena. Solo se
      // usa si el WebView se quedó sin almacenamiento; nunca pisa una sesión.
      await restoreSessionFromNativeBackup()
      if (!active) return

      const { data: subscriptionData } =
        supabase.auth.onAuthStateChange((_event, nextSession) => {
          applySession(nextSession)
        })
      subscription = subscriptionData.subscription

      const { data, error } = await supabase.auth.getSession()
      if (!active) return

      if (error) {
        setProfileError((current) => current ?? error.message)
      }

      applySession(data?.session ?? null)
    }

    start()

    return () => {
      active = false
      subscription?.unsubscribe()
    }
  }, [initialSession, loadProfile])

  // Mantiene el vigilante nativo sincronizado con la sesión de Supabase.
  // Se difiere al tiempo libre para no competir con el primer render ni con
  // el toque en la pantalla de desbloqueo.
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !SUPABASE_CONFIGURED || loading) {
      return undefined
    }

    if (!session?.user?.id || !session.access_token) {
      clearNudgeWatcher()
      return undefined
    }

    return scheduleIdle(
      () => {
        setNudgeWatcher({
          userId: session.user.id,
          accessToken: session.access_token,
          refreshToken: session.refresh_token,
          supabaseUrl: SUPABASE_URL,
          anonKey: SUPABASE_ANON_KEY,
        })
      },
      { delay: 1200, timeout: 2500 },
    )
  }, [loading, session])

  // Registra el token FCM del dispositivo al iniciar sesión o abrir la app.
  // En Android lo usa la Edge Function para despertar el teléfono al instante.
  // Se lanza tras el primer render: no es necesario para pintar la interfaz.
  useEffect(() => {
    if (loading || !SUPABASE_CONFIGURED || !session?.user?.id) return undefined

    const userId = session.user.id

    return scheduleIdle(
      () => {
        startPushNotifications(userId).catch(() => {})
      },
      { delay: 2200, timeout: 4000 },
    )
  }, [loading, session?.user?.id])

  const signOut = useCallback(async () => {
    const offlineUserId = session?.user?.id ?? (DEV_MODE ? DEV_USER.id : null)

    // Quita este dispositivo de los tokens push y del vigilante nativo antes de
    // borrar la sesión, para que no pueda restaurarse sola.
    await stopPushNotifications().catch(() => {})
    await clearNudgeWatcher().catch(() => {})

    // scope: 'local' borra la sesión del dispositivo siempre, incluso si no hay
    // conexión. La revocación remota del token es secundaria.
    if (supabase) await supabase.auth.signOut({ scope: 'local' })
    syncRealtimeAuth(null)
    writeCachedAuthUser(null)

    // Cierra sesión también en la caché offline: los contactos, chats y
    // estados guardados en este dispositivo no deben quedar accesibles.
    await clearOfflineCache(offlineUserId).catch(() => {})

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
  }, [session?.user?.id])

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
  // El correo de Auth es la única fuente fiable: el perfil se puede editar
  // desde la app y no debe servir para conceder acceso al panel.
  const isAdmin = isAdminEmail(user?.email) || ADMIN_PREVIEW

  const value = useMemo(
    () => ({
      authCallbackError,
      clearAuthCallbackError,
      enableDevMode,
      enableRealAuth,
      isAdmin,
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
      isAdmin,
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
