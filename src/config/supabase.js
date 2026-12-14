import { Capacitor } from '@capacitor/core'
import { createClient } from '@supabase/supabase-js'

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

export const supabase = SUPABASE_CONFIGURED
  ? createClient(rawUrl, rawKey, {
      auth: {
        // La sesión vive en localStorage y solo la borra el cierre de sesión
        // manual. Importante: la WebView es la ÚNICA que renueva el token; si
        // otro cliente (servicio nativo) rota el refresh token, Supabase lo
        // marca como reutilizado y cierra la sesión.
        storage:
          typeof window !== 'undefined' ? window.localStorage : undefined,
        ...(AUTH_STORAGE_KEY ? { storageKey: AUTH_STORAGE_KEY } : {}),
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null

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
