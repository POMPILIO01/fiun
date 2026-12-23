import { Capacitor } from '@capacitor/core'

export const NATIVE_AUTH_REDIRECT_URL = 'fiun://auth-callback'

const rawUrl = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const rawKey = String(
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    '',
).trim()

export const SUPABASE_URL = rawUrl
export const SUPABASE_ANON_KEY = rawKey
export const SUPABASE_CONFIGURED = Boolean(rawUrl && rawKey)

/**
 * Clave donde Supabase guarda la sesión. La calculamos igual que
 * `supabase-js` para poder leerla al instante al abrir la app.
 */
export const AUTH_STORAGE_KEY = (() => {
  if (!SUPABASE_CONFIGURED) return ''

  try {
    const projectRef = new URL(rawUrl).hostname.split('.')[0]
    return projectRef ? `sb-${projectRef}-auth-token` : ''
  } catch {
    return ''
  }
})()

const AUTH_SESSION_BACKUP_KEY = 'fiun-auth-session-backup'

// Solo el botón «Cerrar sesión» activa este permiso temporalmente. Cualquier
// intento interno de Supabase de borrar la sesión (refresh fallido, error de
// red, token rechazado…) se ignora para no expulsar al usuario.
let authSessionRemovalAllowed = false

export function setAuthSessionRemovalAllowed(allowed) {
  authSessionRemovalAllowed = Boolean(allowed)
}

function isValidSessionValue(raw) {
  if (!raw) return false

  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Boolean(
      parsed?.user?.id && parsed?.access_token && parsed?.refresh_token,
    )
  } catch {
    return false
  }
}

function readBackupSessionRaw() {
  if (typeof window === 'undefined') return null

  try {
    const backup = window.localStorage.getItem(AUTH_SESSION_BACKUP_KEY)
    return isValidSessionValue(backup) ? backup : null
  } catch {
    return null
  }
}

const sessionStorageAdapter = {
  getItem(key) {
    if (typeof window === 'undefined') return null

    try {
      const primary = window.localStorage.getItem(key)

      if (key === AUTH_STORAGE_KEY) {
        if (isValidSessionValue(primary)) return primary

        const backup = readBackupSessionRaw()
        if (backup) {
          try {
            window.localStorage.setItem(key, backup)
          } catch {
            // La copia de respaldo sigue disponible aunque no se repare.
          }
          return backup
        }
      }

      return primary
    } catch {
      return null
    }
  },
  setItem(key, value) {
    if (typeof window === 'undefined') return

    const raw = typeof value === 'string' ? value : JSON.stringify(value)

    try {
      window.localStorage.setItem(key, raw)

      if (key === AUTH_STORAGE_KEY && isValidSessionValue(raw)) {
        window.localStorage.setItem(AUTH_SESSION_BACKUP_KEY, raw)
      }
    } catch {
      // Sin almacenamiento disponible.
    }
  },
  removeItem(key) {
    if (typeof window === 'undefined') return

    const protectedKey =
      key === AUTH_STORAGE_KEY || key === `${AUTH_STORAGE_KEY}-user`

    if (protectedKey && !authSessionRemovalAllowed) return

    try {
      window.localStorage.removeItem(key)
    } catch {
      // Sin almacenamiento disponible.
    }
  },
}

/** Lee la sesión persistida (principal o copia de respaldo) sin tocar la red. */
export function readPersistedSession() {
  if (!SUPABASE_CONFIGURED || !AUTH_STORAGE_KEY) return null

  const raw = sessionStorageAdapter.getItem(AUTH_STORAGE_KEY)
  if (!raw) return null

  try {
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

/** Guarda la sesión en localStorage y en su copia de respaldo. */
export function persistSession(session) {
  if (!session || !isValidSessionValue(session)) return

  sessionStorageAdapter.setItem(AUTH_STORAGE_KEY, JSON.stringify(session))
}

/** Borra credenciales locales. Solo debe llamarse tras un cierre manual. */
export function clearPersistedSession() {
  if (typeof window === 'undefined' || !AUTH_STORAGE_KEY) return

  try {
    const storage = window.localStorage
    const keys = []

    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (
        key &&
        (key === AUTH_SESSION_BACKUP_KEY ||
          key.startsWith(`${AUTH_STORAGE_KEY}`))
      ) {
        keys.push(key)
      }
    }

    keys.forEach((key) => storage.removeItem(key))
  } catch {
    // Sin almacenamiento disponible.
  }
}

/** True si el dispositivo ya tiene una sesión de Supabase guardada. */
export function hasStoredLocalSession() {
  return Boolean(readPersistedSession())
}

/**
 * Cliente de Supabase cargado bajo demanda.
 *
 * El SDK (`@supabase/supabase-js`) pesa bastante y no hace falta para pintar
 * el primer frame: el bloqueo, la sesión guardada y la caché local se leen de
 * forma sincrónica. El cliente se importa en un chunk aparte después del
 * primer pintado y queda cacheado para el resto de la sesión.
 */
const SUPABASE_ABORT_HEADER = 'x-fiun-abort-id'
const supabaseAbortSignals = new Map()
let supabaseAbortSequence = 0

/**
 * Asocia una señal de cancelación a una subida concreta de Supabase Storage.
 *
 * `storage-js` no reenvía `signal` al `fetch` interno en `upload()`. Usamos una
 * cabecera interna temporal que el fetch del cliente extrae y elimina antes de
 * llegar a la red, aplicando así el `AbortSignal` real a la petición.
 */
export function registerSupabaseAbortSignal(signal) {
  if (!signal) return null

  supabaseAbortSequence += 1
  const id = `fiun-abort-${Date.now()}-${supabaseAbortSequence}`
  supabaseAbortSignals.set(id, signal)

  return {
    id,
    release() {
      supabaseAbortSignals.delete(id)
    },
  }
}

function abortableSupabaseFetch(input, init) {
  if (!init?.headers) return fetch(input, init)

  const headers = new Headers(init.headers)
  const abortId = headers.get(SUPABASE_ABORT_HEADER)
  if (!abortId) return fetch(input, init)

  headers.delete(SUPABASE_ABORT_HEADER)
  const linkedSignal = supabaseAbortSignals.get(abortId) ?? init.signal
  const nextInit = { ...init, headers }

  if (linkedSignal) nextInit.signal = linkedSignal
  return fetch(input, nextInit)
}

let supabaseClient = null
let supabasePromise = null

/** Devuelve el cliente ya cargado o null si todavía no se ha importado. */
export function getSupabaseSync() {
  return supabaseClient
}

/** Importa el SDK (una sola vez) y devuelve el cliente listo para usar. */
export function getSupabase() {
  if (!SUPABASE_CONFIGURED) return Promise.resolve(null)
  if (supabaseClient) return Promise.resolve(supabaseClient)

  if (!supabasePromise) {
    supabasePromise = import('@supabase/supabase-js')
      .then(({ createClient }) => {
        if (!supabaseClient) {
          supabaseClient = createClient(rawUrl, rawKey, {
            global: {
              fetch: abortableSupabaseFetch,
            },
            auth: {
              // La sesión vive en localStorage + copia de respaldo y solo la
              // borra el cierre de sesión manual. La WebView es la ÚNICA que
              // renueva el token; si otro cliente (servicio nativo) rota el
              // refresh token, Supabase lo marca como reutilizado y podría
              // intentar cerrar sesión. El adaptador bloquea ese borrado.
              storage:
                typeof window !== 'undefined'
                  ? sessionStorageAdapter
                  : undefined,
              ...(AUTH_STORAGE_KEY
                ? { storageKey: AUTH_STORAGE_KEY }
                : {}),
              persistSession: true,
              autoRefreshToken: true,
              detectSessionInUrl: true,
              flowType: 'pkce',
            },
          })
        }

        return supabaseClient
      })
      .catch((error) => {
        supabasePromise = null
        throw error
      })
  }

  return supabasePromise
}

export const loadSupabase = getSupabase

/**
 * URL a la que Supabase devuelve al usuario después de confirmar el correo o
 * de completar el login con Google. Se puede sobrescribir con
 * VITE_AUTH_REDIRECT_URL (por ejemplo, un deep link de Android).
 */
export function getAuthRedirectUrl() {
  const override = String(import.meta.env.VITE_AUTH_REDIRECT_URL ?? '').trim()

  if (override) return override

  if (Capacitor.isNativePlatform()) return NATIVE_AUTH_REDIRECT_URL

  if (typeof window === 'undefined') return undefined

  return `${window.location.origin}${window.location.pathname}`
}

/** Quita el ?code=... que Supabase añade al volver del login OAuth. */
export function cleanAuthCallbackUrl() {
  if (typeof window === 'undefined') return

  const url = new URL(window.location.href)
  const authParams = ['code', 'error', 'error_code', 'error_description']

  if (!authParams.some((param) => url.searchParams.has(param))) return

  authParams.forEach((param) => url.searchParams.delete(param))
  window.history.replaceState(window.history.state, '', url.toString())
}
