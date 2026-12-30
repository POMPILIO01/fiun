import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { ADMIN_PREVIEW, isAdminEmail } from '../config/admin'
import { DEV_MODE, DEV_USER } from '../config/devAuth'
import { prepareAppearanceForUser } from '../config/themes'
import {
  clearNudgeWatcher,
  getNudgeWatcherSession,
  setNudgeWatcher,
} from '../services/nativeAlerts'
import { clearChatMediaCache } from '../services/chatMediaCache'
import { clearImageCache } from '../services/imageCache'
import { markOwnPresenceOffline } from '../services/presence'
import { clearOfflineCache } from '../services/offlineCache'
import {
  cleanAuthCallbackUrl,
  clearPersistedSession,
  getSupabase,
  getSupabaseSync,
  NATIVE_AUTH_REDIRECT_URL,
  persistSession,
  readPersistedSession,
  setAuthSessionRemovalAllowed,
  SUPABASE_ANON_KEY,
  SUPABASE_CONFIGURED,
  SUPABASE_URL,
} from '../config/supabase'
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
  const client = getSupabaseSync()

  try {
    client?.realtime?.setAuth(nextSession?.access_token ?? null)
  } catch {
    // Realtime puede no estar disponible; los datos siguen cargando por REST.
  }
}

/** Lee la sesión guardada (y su respaldo) sin esperar a la red. */
function readStoredAuthSession() {
  return readPersistedSession()
}

function writeStoredAuthSession(nextSession) {
  persistSession(nextSession)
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
  if (!Capacitor.isNativePlatform() || !SUPABASE_CONFIGURED) return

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

/**
 * Perfil provisional para pintar la app al instante cuando hay sesión local
 * pero todavía no existe copia del perfil en caché. La consulta a Supabase lo
 * sustituye en segundo plano sin bloquear la interfaz.
 */
function buildProvisionalProfile(user) {
  if (!user?.id) return null

  const meta = user.user_metadata ?? {}

  return {
    id: user.id,
    username: typeof meta.username === 'string' ? meta.username : null,
    full_name: meta.full_name || meta.name || '',
    email: user.email ?? '',
    avatar_url: meta.avatar_url || null,
    avatar_original_url: null,
    banner_url: null,
    banner_original_url: null,
    status: 'online',
    status_message: '',
    _provisional: true,
  }
}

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
    () => (SUPABASE_CONFIGURED ? readStoredAuthSession() : null),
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
    () => SUPABASE_CONFIGURED && !initialSession && !devMode,
  )
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState(null)
  const [profileMissing, setProfileMissing] = useState(false)
  const [authCallbackError, setAuthCallbackError] = useState(null)

  const sessionRef = useRef(initialSession)
  // Solo el cierre de sesión manual pone esto en true. Cualquier SIGNED_OUT
  // automático de Supabase se ignora mientras haya una sesión activa.
  const signingOutRef = useRef(false)
  const profileLoadedUserIdRef = useRef(null)
  const profileRequestRef = useRef({ userId: null, promise: null })
  const profileRequestSeqRef = useRef(0)

  /**
   * Carga el perfil una sola vez por usuario y reutiliza la petición en vuelo.
   * `force` se usa solo tras editar el perfil o reclamar el @usuario.
   */
  const loadProfile = useCallback((userId, { force = false } = {}) => {
    if (!SUPABASE_CONFIGURED || !userId) return Promise.resolve()

    if (!force && profileLoadedUserIdRef.current === userId) {
      return Promise.resolve()
    }

    const inFlight = profileRequestRef.current

    if (!force && inFlight?.userId === userId && inFlight.promise) {
      return inFlight.promise
    }

    const requestId = profileRequestSeqRef.current + 1
    profileRequestSeqRef.current = requestId

    setProfileLoading(true)
    setProfileError(null)

    const promise = (async () => {
      try {
        const client = await getSupabase()
        if (!client) return

        const { data, error } = await client
          .from('profiles')
          .select(
            'id, username, full_name, avatar_url, avatar_original_url, banner_url, banner_original_url, status, status_message, presence_state, last_seen_at, interface_theme',
          )
          .eq('id', userId)
          .maybeSingle()

        if (error) throw error
        if (requestId !== profileRequestSeqRef.current) return

        profileLoadedUserIdRef.current = userId

        if (data) {
          // La caché evita que un arranque sin red deje la app bloqueada.
          writeCachedProfile(data)
          setProfileMissing(false)
          setProfile(data)
          return
        }

        setProfile(null)
        setProfileMissing(true)
        setProfileError(
          'No encontramos tu perfil. Vuelve a iniciar sesión para crearlo.',
        )
      } catch (error) {
        if (requestId !== profileRequestSeqRef.current) return

        // Si falla la red conservamos el perfil cacheado o provisional y
        // reintentamos en segundo plano sin bloquear la app.
        profileLoadedUserIdRef.current = null
        setProfileMissing(false)
        setProfileError(
          error?.message || 'No se pudo cargar tu perfil. Inténtalo de nuevo.',
        )
      } finally {
        if (requestId === profileRequestSeqRef.current) {
          if (profileRequestRef.current.promise === promise) {
            profileRequestRef.current = { userId: null, promise: null }
          }
          setProfileLoading(false)
        }
      }
    })()

    profileRequestRef.current = { userId, promise }
    return promise
  }, [])

  const refreshProfile = useCallback(async () => {
    if (sessionRef.current?.user?.id) {
      await loadProfile(sessionRef.current.user.id, { force: true })
    }
  }, [loadProfile])

  /** Actualiza el perfil en memoria y en caché sin esperar a la red. */
  const patchProfile = useCallback((patch) => {
    if (!patch || typeof patch !== 'object') return

    setProfile((current) => {
      if (!current?.id) return current
      const next = { ...current, ...patch }
      writeCachedProfile(next)
      return next
    })
  }, [])

  useEffect(() => {
    if (!SUPABASE_CONFIGURED) {
      return undefined
    }

    let active = true
    let subscription = null

    if (initialSession?.user) {
      prepareAppearanceForUser(initialSession.user)
    }

    function syncProfileForUser(user) {
      const cached = readCachedProfile(user.id)

      setProfile((current) => {
        if (cached) return current?.id === cached.id ? current : cached
        return current?.id === user.id ? current : null
      })
      setProfileMissing(false)

      // Una sola consulta por usuario aunque Supabase emita INITIAL_SESSION,
      // SIGNED_IN y TOKEN_REFRESHED en el mismo arranque.
      loadProfile(user.id)
    }

    function applySession(nextSession) {
      if (!active) return

      let resolvedSession = nextSession ?? null

      if (!resolvedSession?.user && !signingOutRef.current) {
        // Si Supabase emite SIGNED_OUT por un refresh fallido, un timeout, falta
        // de red o un error de sincronización, jamás cerramos la sesión local.
        if (sessionRef.current?.user) {
          setLoading(false)
          return
        }

        const stored = readStoredAuthSession()
        if (stored?.user) {
          resolvedSession = stored
        }
      }

      const previous = sessionRef.current
      const nextUser = resolvedSession?.user ?? null
      const sameUser = previous?.user?.id === nextUser?.id

      if (nextUser) {
        prepareAppearanceForUser(nextUser)
        writeCachedAuthUser(nextUser)
      } else if (signingOutRef.current) {
        writeCachedAuthUser(null)
      }

      const sameTokens =
        sameUser &&
        (previous?.access_token ?? null) ===
          (resolvedSession?.access_token ?? null) &&
        (previous?.refresh_token ?? null) ===
          (resolvedSession?.refresh_token ?? null)

      if (!sameTokens) {
        sessionRef.current = resolvedSession
        syncRealtimeAuth(resolvedSession)
        setSession(resolvedSession)
      }

      setLoading(false)

      if (nextUser) {
        if (!sameUser) {
          profileLoadedUserIdRef.current = null
          profileRequestRef.current = { userId: null, promise: null }
          profileRequestSeqRef.current += 1
          setProfile(null)
          setProfileError(null)
          setProfileMissing(false)
        }

        syncProfileForUser(nextUser)
        cleanAuthCallbackUrl()
      } else {
        profileLoadedUserIdRef.current = null
        profileRequestRef.current = { userId: null, promise: null }
        profileRequestSeqRef.current += 1
        setProfile(null)
        setProfileError(null)
        setProfileMissing(false)
      }
    }

    async function start() {
      try {
        // El servicio nativo guarda una copia de la última sesión buena. Solo
        // se usa si el WebView se quedó sin almacenamiento; nunca pisa una
        // sesión. No necesita el SDK: se lee de forma nativa.
        if (!initialSession) {
          await restoreSessionFromNativeBackup()
          if (!active) return
        }

        // El SDK se importa en su propio chunk después del primer pintado.
        const client = await getSupabase()
        if (!active) return

        if (!client) {
          setLoading(false)
          return
        }

        syncRealtimeAuth(sessionRef.current)

        const { data: subscriptionData } = client.auth.onAuthStateChange(
          (_event, nextSession) => {
            applySession(nextSession)
          },
        )
        subscription = subscriptionData.subscription

        const { data, error } = await client.auth.getSession()
        if (!active) return

        if (error) {
          setProfileError((current) => current ?? error.message)
        }

        applySession(data?.session ?? null)
      } catch (error) {
        if (!active) return
        setLoading(false)
        setProfileError(
          (current) => current ?? error?.message ?? null,
        )
      }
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
      clearNudgeWatcher().catch(() => {})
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
        }).catch(() => {})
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
        import('../services/pushNotifications')
          .then(({ startPushNotifications }) => startPushNotifications(userId))
          .catch(() => {})
      },
      { delay: 2200, timeout: 4000 },
    )
  }, [loading, session?.user?.id])

  // Único punto de cierre de sesión: solo se invoca desde el botón explícito
  // «Cerrar sesión» (menú de cabecera, Configuración, Usuario o recuperación).
  const signOut = useCallback(async () => {
    const offlineUserId = session?.user?.id ?? (DEV_MODE ? DEV_USER.id : null)

    signingOutRef.current = true
    setAuthSessionRemovalAllowed(true)

    try {
      // Quita este dispositivo de los tokens push y del vigilante nativo antes
      // de borrar la sesión, para que no pueda restaurarse sola.
      const push = await import('../services/pushNotifications').catch(
        () => null,
      )
      await Promise.allSettled([
        push?.stopPushNotifications?.(),
        clearNudgeWatcher(),
      ])

      // scope: 'local' borra la sesión del dispositivo siempre, incluso si no
      // hay conexión. La revocación remota del token es secundaria.
      const client = await getSupabase().catch(() => null)
      if (client && session?.user?.id) {
        await markOwnPresenceOffline(session.user.id).catch(() => {})
        await client.auth.signOut({ scope: 'local' }).catch(() => {})
      }

      // Limpia también la copia de respaldo y cualquier credencial residual.
      clearPersistedSession()
      syncRealtimeAuth(null)
      writeCachedAuthUser(null)

      // Cierra sesión también en la caché offline: los contactos, chats,
      // estados y archivos guardados en este dispositivo no deben quedar
      // accesibles a la siguiente cuenta.
      await Promise.allSettled([
        clearOfflineCache(offlineUserId),
        clearChatMediaCache(),
        clearImageCache(),
      ])
    } finally {
      setAuthSessionRemovalAllowed(false)
      signingOutRef.current = false
    }

    sessionRef.current = null
    setSession(null)
    setProfile(null)
    setProfileError(null)
    setProfileMissing(false)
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
      if (
        !SUPABASE_CONFIGURED ||
        !url ||
        !url.startsWith(NATIVE_AUTH_REDIRECT_URL)
      ) {
        return false
      }

      setAuthCallbackError(null)
      let Browser = null

      try {
        ;({ Browser } = await import('@capacitor/browser'))
        const client = await getSupabase()
        if (!client) return false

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
          const { error } = await client.auth.exchangeCodeForSession(code)
          if (error) throw error
        } else if (accessToken && refreshToken) {
          const { error } = await client.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          })
          if (error) throw error
        } else {
          throw new Error(
            'Google no devolvió una sesión válida. Inténtalo de nuevo.',
          )
        }

        await Browser?.close?.().catch(() => {})
        return true
      } catch (error) {
        setAuthCallbackError(
          error?.message || 'No se pudo completar el inicio de sesión.',
        )
        await Browser?.close?.().catch(() => {})
        return false
      }
    },
    [],
  )

  useEffect(() => {
    if (!SUPABASE_CONFIGURED || !Capacitor.isNativePlatform()) return undefined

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
    ? profile ?? buildProvisionalProfile(session.user)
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
      patchProfile,
      profile: effectiveProfile,
      profileError,
      profileLoading,
      profileMissing,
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
      patchProfile,
      profileError,
      profileLoading,
      profileMissing,
      refreshProfile,
      session,
      signOut,
      user,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
