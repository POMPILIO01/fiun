import { CHAT_DECOR_STORAGE_PREFIX } from '../config/chatDecorations'
import { getProfileStorageKey } from '../config/profile'
import { clearAppearanceForUser } from '../config/themes'
import { getSupabase } from '../config/supabase'
import { clearAppLock } from './appLock'

const BLOCKED_STORAGE_PREFIX = 'fiun-blocked-contacts'
const SIGNATURE_STORAGE_KEY = 'fiun-signature'

function functionErrorMessage(error, fallback) {
  const context = error?.context

  if (context && typeof context.json === 'function') {
    return context
      .clone()
      .json()
      .then((body) => body?.error || body?.message || fallback)
      .catch(() => fallback)
  }

  return Promise.resolve(error?.message || fallback)
}

/**
 * Indica si la cuenta tiene una contraseña real. Los usuarios que solo entran
 * con Google no tienen identidad de correo/contraseña, aunque Supabase guarde
 * una contraseña interna que ellos desconocen.
 */
export function accountHasPassword(user) {
  const identities = Array.isArray(user?.identities) ? user.identities : []

  if (identities.length > 0) {
    return identities.some((identity) => identity?.provider === 'email')
  }

  return user?.app_metadata?.provider === 'email'
}

/** Correo con el que se puede verificar la cuenta (el de Supabase o el perfil). */
export function accountEmail(user) {
  return String(user?.email ?? '').trim()
}

/**
 * Envía un código de verificación al correo del usuario autenticado mediante
 * el flujo de reautenticación de Supabase. El código solo lo valida el
 * servidor.
 */
export async function requestAccountDeletionCode() {
  const client = await getSupabase()
  if (!client) {
    throw new Error('Supabase no está configurado.')
  }

  const { error } = await client.auth.reauthenticate()

  if (error) {
    const message = String(error.message ?? '')

    if (/rate limit|only request this after/i.test(message)) {
      throw new Error(
        'Espera un momento antes de pedir otro código. Revisa tu correo.',
      )
    }

    if (/verify your email first/i.test(message)) {
      throw new Error(
        'Tu correo aún no está confirmado. Confírmalo antes de eliminar la cuenta.',
      )
    }

    if (/auth session missing|session.*missing|jwt/i.test(message)) {
      throw new Error(
        'Tu sesión caducó. Vuelve a iniciar sesión e inténtalo de nuevo.',
      )
    }

    if (/failed to fetch|network|load failed/i.test(message)) {
      throw new Error(
        'No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.',
      )
    }

    throw new Error(
      message || 'No se pudo enviar el código a tu correo. Inténtalo de nuevo.',
    )
  }
}

/** Pide al servidor que elimine la cuenta y todos sus datos. La Edge Function
 * usa la clave de servicio: el cliente nunca puede borrar usuarios de Auth
 * por su cuenta.
 *
 * - `method: 'email'` exige `code`: el servidor comprueba el OTP enviado por
 *   correo antes de borrar nada.
 * - `method: 'password'` exige `password`: el servidor vuelve a comprobarla.
 * - `method: 'device'` se usa tras verificar la huella o el PIN en el teléfono.
 */
export async function deleteAccount(verification = {}) {
  const client = await getSupabase()
  if (!client) {
    throw new Error('Supabase no está configurado.')
  }

  const { data: sessionData, error: sessionError } =
    await client.auth.getSession()

  if (sessionError) throw sessionError

  const accessToken = sessionData?.session?.access_token
  if (!accessToken) {
    throw new Error('Tu sesión caducó. Vuelve a iniciar sesión.')
  }

  const { data, error } = await client.functions.invoke(
    'fiun-delete-account',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      body: verification,
    },
  )

  if (error) {
    const message = await functionErrorMessage(
      error,
      'No se pudo eliminar la cuenta. Inténtalo de nuevo.',
    )
    throw new Error(message)
  }

  if (data?.error) throw new Error(data.error)

  return data ?? { deleted: true }
}

/** Borra del dispositivo los datos locales que pertenecían a esa cuenta. */
export function clearLocalAccountData(userId) {
  if (!userId) return

  const keys = [
    getProfileStorageKey(userId),
    `${BLOCKED_STORAGE_PREFIX}-${userId}`,
    `${CHAT_DECOR_STORAGE_PREFIX}-${userId}`,
    SIGNATURE_STORAGE_KEY,
  ]

  try {
    keys.forEach((key) => window.localStorage.removeItem(key))
  } catch {
    // El almacenamiento puede no estar disponible.
  }

  clearAppLock(userId)
  clearAppearanceForUser(userId)
}
