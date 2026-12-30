import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { getSupabase, SUPABASE_CONFIGURED } from '../config/supabase'
import { isNativePushAvailable, storeNativePushToken } from './nativeAlerts'

/**
 * Registro del token FCM del dispositivo en Supabase.
 *
 * - Android/iOS: @capacitor/push-notifications obtiene el token de Firebase.
 * - Navegador: Firebase Web Messaging + service worker (si hay configuración).
 *
 * La entrega en segundo plano la hace la Edge Function send-push-notification.
 * Si Firebase no está configurado, todo queda desactivado sin romper la app.
 */

const WEB_CONFIG = {
  apiKey: String(import.meta.env.VITE_FIREBASE_API_KEY ?? '').trim(),
  authDomain: String(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim(),
  projectId: String(import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '').trim(),
  storageBucket: String(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? '').trim(),
  messagingSenderId: String(
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
  ).trim(),
  appId: String(import.meta.env.VITE_FIREBASE_APP_ID ?? '').trim(),
}

const VAPID_KEY = String(import.meta.env.VITE_FIREBASE_VAPID_KEY ?? '').trim()
const SW_FILE = 'firebase-messaging-sw.js'

let activeUserId = null
let activeToken = null
let activePlatform = null
let nativeListeners = []
let webCleanup = null
let startPromise = null
let lastSaved = ''
const warned = new Set()

function warnOnce(message, detail) {
  if (warned.has(message)) return
  warned.add(message)
  console.warn(`[Fiun push] ${message}`, detail ?? '')
}

function platform() {
  const value = Capacitor.getPlatform()
  if (value === 'ios') return 'ios'
  if (value === 'android') return 'android'
  return 'web'
}

function supabaseReady() {
  return Boolean(SUPABASE_CONFIGURED)
}

async function saveToken(userId, token, tokenPlatform) {
  if (!token || !supabaseReady()) return

  const key = `${userId}:${token}`
  if (lastSaved === key) return

  const client = await getSupabase()
  if (!client) return

  const { error } = await client.rpc('fiun_register_push_token', {
    p_token: token,
    p_platform: tokenPlatform,
  })

  if (error) throw error
  lastSaved = key
}

async function removeNativeListeners() {
  if (nativeListeners.length === 0) return

  await Promise.all(
    nativeListeners.map((listener) =>
      Promise.resolve(listener?.remove?.()).catch(() => {}),
    ),
  )
  nativeListeners = []
}

async function startNative(userId) {
  const tokenPlatform = platform()

  // Sin google-services.json Firebase no está inicializado y el plugin de
  // push lanzaría una excepción nativa. En ese caso seguimos con el sondeo.
  if (!(await isNativePushAvailable())) {
    warnOnce(
      'Firebase no está configurado en esta build (falta google-services.json).',
    )
    return false
  }

  let permission = await PushNotifications.checkPermissions()

  if (permission?.receive !== 'granted') {
    permission = await PushNotifications.requestPermissions()
  }

  if (permission?.receive !== 'granted') {
    warnOnce('El usuario no concedió permiso de notificaciones.')
    return false
  }

  await removeNativeListeners()

  const registration = await PushNotifications.addListener(
    'registration',
    (token) => {
      const value = String(token?.value ?? '').trim()
      if (!value) return

      activeToken = value
      activePlatform = tokenPlatform
      storeNativePushToken(value)

      saveToken(userId, value, tokenPlatform).catch((error) => {
        warnOnce('No se pudo guardar el token push.', error?.message)
      })
    },
  )

  const registrationError = await PushNotifications.addListener(
    'registrationError',
    (error) => {
      // Lo más habitual: falta android/app/google-services.json o la app no
      // está registrada en Firebase.
      warnOnce(
        'Firebase no pudo registrar el dispositivo. Revisa google-services.json.',
        error?.error,
      )
    },
  )

  nativeListeners = [registration, registrationError]

  await PushNotifications.register()
  return true
}

async function startWeb(userId) {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false
  }

  if (!('serviceWorker' in navigator) || !('Notification' in window)) {
    warnOnce('Este navegador no admite notificaciones push.')
    return false
  }

  if (!WEB_CONFIG.apiKey || !WEB_CONFIG.projectId || !WEB_CONFIG.appId) {
    warnOnce(
      'Web Push sin configurar (VITE_FIREBASE_*). Solo se usará Realtime.',
    )
    return false
  }

  if (!VAPID_KEY) {
    warnOnce(
      'Falta VITE_FIREBASE_VAPID_KEY para las notificaciones del navegador.',
    )
    return false
  }

  let permission = Notification.permission

  if (permission === 'default') {
    permission = await Notification.requestPermission()
  }

  if (permission !== 'granted') {
    warnOnce('El usuario no concedió permiso de notificaciones en el navegador.')
    return false
  }

  const [{ initializeApp, getApps }, messagingSdk] = await Promise.all([
    import('firebase/app'),
    import('firebase/messaging'),
  ])

  if (!(await messagingSdk.isSupported())) {
    warnOnce('Este navegador no admite Firebase Web Messaging.')
    return false
  }

  const filteredConfig = Object.fromEntries(
    Object.entries(WEB_CONFIG).filter(([, value]) => Boolean(value)),
  )

  const app = getApps()[0] ?? initializeApp(filteredConfig)
  const messaging = messagingSdk.getMessaging(app)

  const scopeUrl = new URL('./', document.baseURI)
  const swUrl = new URL(SW_FILE, document.baseURI)
  swUrl.search = new URLSearchParams(filteredConfig).toString()

  const registration = await navigator.serviceWorker.register(
    swUrl.toString(),
    { scope: scopeUrl.pathname },
  )

  await navigator.serviceWorker.ready

  const token = await messagingSdk.getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration,
  })

  if (!token) {
    warnOnce('Firebase Web no devolvió un token de notificaciones.')
    return false
  }

  activeToken = token
  activePlatform = 'web'
  await saveToken(userId, token, 'web')

  // Con la app abierta, Realtime ya muestra el aviso; no duplicamos.
  const unsubscribe = messagingSdk.onMessage(messaging, () => {})
  webCleanup = () => {
    unsubscribe()
    messagingSdk.deleteToken(messaging).catch(() => {})
  }

  return true
}

/** Registra (o actualiza) el token del dispositivo para el usuario actual. */
export function startPushNotifications(userId) {
  if (!userId || !supabaseReady()) return Promise.resolve(false)

  if (activeUserId === userId && (activeToken || startPromise)) {
    return startPromise ?? Promise.resolve(true)
  }

  activeUserId = userId
  activeToken = null
  activePlatform = platform()

  startPromise = (async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        return await startNative(userId)
      }

      return await startWeb(userId)
    } catch (error) {
      warnOnce('No se pudo activar la entrega push.', error?.message)
      return false
    } finally {
      startPromise = null
    }
  })()

  return startPromise
}

/** Borra el token del dispositivo al cerrar sesión. */
export async function stopPushNotifications() {
  const token = activeToken
  const tokenPlatform = activePlatform
  const userId = activeUserId

  activeUserId = null
  activeToken = null
  activePlatform = null
  lastSaved = ''

  try {
    if (token && userId && supabaseReady()) {
      const client = await getSupabase()
      if (client) {
        await client
          .rpc('fiun_unregister_push_token', { p_token: token })
          .catch(() => {})
      }
    }

    if (tokenPlatform === 'web') {
      webCleanup?.()
      webCleanup = null
    } else if (Capacitor.isNativePlatform()) {
      await removeNativeListeners()

      try {
        if (await isNativePushAvailable()) {
          await PushNotifications.unregister()
        }
      } catch {
        // El dispositivo puede no tener Firebase configurado.
      }
    }
  } finally {
    await removeNativeListeners()
  }
}
