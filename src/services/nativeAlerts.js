import { Capacitor, registerPlugin } from '@capacitor/core'

const NativeFiunAlerts = registerPlugin('FiunAlerts')
const NativeFiunUpdater = registerPlugin('FiunUpdater')

export const isNativeApp = Capacitor.isNativePlatform()

async function callNative(plugin, method, options) {
  if (!isNativeApp) return null

  try {
    return await plugin[method](options)
  } catch (error) {
    // Si el plugin no está disponible (build antigua o web), no rompemos la UI.
    console.warn(`[Fiun] ${method} no disponible:`, error?.message ?? error)
    return null
  }
}

/** Libera el splash del sistema cuando React ya pintó la primera pantalla. */
export function notifyNativeBootReady() {
  return callNative(NativeFiunAlerts, 'appReady')
}

/** Configura el reporte nativo de errores hacia Supabase. */
export function configureNativeErrorReporting({
  supabaseUrl,
  anonKey,
  appVersion,
  userId,
}) {
  return callNative(NativeFiunAlerts, 'configureErrorReporting', {
    supabaseUrl: supabaseUrl || '',
    anonKey: anonKey || '',
    appVersion: appVersion || '',
    userId: userId || '',
  })
}

/** Guarda el token FCM en preferencias nativas para no bloquear en cada push. */
export function storeNativePushToken(token) {
  return callNative(NativeFiunAlerts, 'setPushToken', {
    token: token || '',
  })
}

/** Devuelve modelo/versión de Android para adjuntarlo a los reportes. */
export function getNativeDeviceInfo() {
  return callNative(NativeFiunAlerts, 'getDeviceInfo')
}

/**
 * Muestra el aviso nativo de un mensaje aunque la WebView no esté visible.
 * Comparte el deduplicado con FCM para no duplicar avisos ni sonidos.
 */
export function notifyNativeMessage({
  senderName,
  body,
  messageId,
  conversationId,
  senderId,
  dedupeId,
  data,
}) {
  return callNative(NativeFiunAlerts, 'notifyMessage', {
    senderName: senderName || 'Alguien',
    body: body || '',
    messageId: messageId || '',
    conversationId: conversationId || '',
    senderId: senderId || '',
    dedupeId: dedupeId || messageId || '',
    data: data || {},
  })
}

/** Muestra la notificación del zumbido y reproduce sonido/vibración nativos. */
export function notifyNativeNudge(
  senderName,
  nudgeId,
  conversationId,
  senderId,
) {
  return callNative(NativeFiunAlerts, 'notifyNudge', {
    senderName: senderName || 'Alguien',
    nudgeId: nudgeId || null,
    conversationId: conversationId || '',
    senderId: senderId || '',
  })
}

/** Comparte con Android el desfase de reloj para validar FCM con hora del servidor. */
export function setClockOffset(offsetMs) {
  return callNative(NativeFiunAlerts, 'setClockOffset', {
    offsetMs: Number(offsetMs) || 0,
  })
}

/**
 * Obtiene la hora del servidor mediante una petición nativa ligera. En Android
 * la WebView no puede leer la cabecera `Date` de Supabase por CORS.
 */
export function getNativeServerTime(url, apiKey) {
  return callNative(NativeFiunAlerts, 'getServerTime', {
    url: url || '',
    apiKey: apiKey || '',
  })
}

/** Informa a Android del chat abierto para no molestar con su notificación. */
export function setNativeActiveChat(conversationId, senderId) {
  return callNative(NativeFiunAlerts, 'setActiveChat', {
    conversationId: conversationId || '',
    senderId: senderId || '',
  })
}

/** Retira de la barra de estado los avisos pendientes de un chat leído. */
export function clearNativeChatNotifications(conversationId, senderId) {
  return callNative(NativeFiunAlerts, 'clearChatNotifications', {
    conversationId: conversationId || '',
    senderId: senderId || '',
  })
}

/** Devuelve y consume el chat de la última notificación pulsada. */
export function consumePendingNotification() {
  return callNative(NativeFiunAlerts, 'consumePendingNotification')
}

/** Escucha cuando se pulsa una notificación con la app ya abierta. */
export function subscribeToNativeNotificationOpens(listener) {
  if (!isNativeApp) return Promise.resolve({ remove() {} })

  try {
    return NativeFiunAlerts.addListener('notificationOpened', () => {
      try {
        listener?.()
      } catch {
        // Un listener con error no bloquea el resto.
      }
    })
  } catch {
    return Promise.resolve({ remove() {} })
  }
}

/** Recibe al instante los mensajes/zumbidos que entran por FCM con Fiun abierta. */
export function subscribeToNativeChatEvents(listener) {
  if (!isNativeApp || typeof listener !== 'function') {
    return Promise.resolve({ remove() {} })
  }

  try {
    return NativeFiunAlerts.addListener('chatEvent', (event) => {
      try {
        listener(event)
      } catch {
        // Un listener con error no bloquea el resto.
      }
    })
  } catch {
    return Promise.resolve({ remove() {} })
  }
}

/** Recoge los mensajes/zumbidos recibidos con Fiun en segundo plano. */
export function consumePendingChatEvents() {
  return callNative(NativeFiunAlerts, 'consumePendingChatEvents')
}

/**
 * Sonido y vibración nativos para cuando Fiun ya está abierto. Usa el volumen
 * del sistema al máximo sin mostrar notificación ni encender la pantalla.
 */
export function playNativeNudgeFeedback() {
  return callNative(NativeFiunAlerts, 'playNudgeFeedback')
}

export function getPriorityStatus() {
  return callNative(NativeFiunAlerts, 'getStatus')
}

/**
 * Comprueba si esta build tiene google-services.json y Firebase inicializado.
 * Sin esta comprobación, el plugin de push lanzaría una excepción nativa al
 * intentar registrar el token.
 */
export async function isNativePushAvailable() {
  const result = await callNative(NativeFiunAlerts, 'isPushAvailable')
  return Boolean(result?.available)
}

export function requestNotificationPermission() {
  return callNative(NativeFiunAlerts, 'requestNotifications')
}

export function requestBatteryOptimization() {
  return callNative(NativeFiunAlerts, 'requestBatteryOptimization')
}

/**
 * Guarda la sesión que usa el plugin nativo para recuperar la cuenta si el
 * WebView pierde su almacenamiento. Ya no arranca ningún servicio en primer
 * plano: los avisos con la app cerrada llegan por FCM.
 */
export function setNudgeWatcher({
  userId,
  accessToken,
  refreshToken,
  supabaseUrl,
  anonKey,
}) {
  return callNative(NativeFiunAlerts, 'setNudgeWatcher', {
    enabled: true,
    userId,
    accessToken,
    refreshToken: refreshToken || '',
    supabaseUrl,
    anonKey,
  })
}

export function clearNudgeWatcher() {
  return callNative(NativeFiunAlerts, 'setNudgeWatcher', { enabled: false })
}

/**
 * Devuelve la copia de la sesión que guarda el servicio nativo. Se usa solo
 * para recuperar la sesión si el WebView perdió su almacenamiento; el servicio
 * nativo nunca renueva tokens (eso cerraría la sesión del usuario).
 */
export function getNudgeWatcherSession() {
  return callNative(NativeFiunAlerts, 'getNudgeWatcherSession')
}

/** Recoge el último zumbido que el servicio nativo mostró al abrir la app. */
export function consumePendingNudge() {
  return callNative(NativeFiunAlerts, 'consumePendingNudge')
}

/** Evita que un zumbido ya mostrado en vivo se repita al volver a la app. */
export function clearPendingNudge(nudgeId) {
  return callNative(NativeFiunAlerts, 'clearPendingNudge', {
    nudgeId: nudgeId || '',
  })
}

/** Activa o desactiva los zumbidos nativos (el permiso se conserva). */
export function setNudgesEnabled(enabled) {
  return callNative(NativeFiunAlerts, 'setNudgesEnabled', { enabled })
}

/** Guarda el tono de notificación elegido (independiente del zumbido). */
export function setNotificationSound(sound) {
  return callNative(NativeFiunAlerts, 'setNotificationSound', {
    sound: sound || 'fiun',
  })
}

/**
 * Prepara los permisos nativos de Fiun: notificaciones y batería. No inicia
 * ningún servicio en primer plano, así que la app nunca deja un aviso fijo en
 * la barra de estado. Los avisos con Fiun cerrada llegan por FCM.
 * Los permisos de Android se conservan entre actualizaciones mientras la app
 * se instale encima con la misma firma.
 */
export async function ensureNativePriority() {
  if (!isNativeApp) return null

  const readyKey = 'fiun-priority-ready'

  try {
    const status = await getPriorityStatus()

    if (window.localStorage.getItem(readyKey) !== '1') {
      if (!status?.notifications) {
        await requestNotificationPermission()
      }

      if (!status?.battery) {
        await requestBatteryOptimization()
      }

      window.localStorage.setItem(readyKey, '1')
    }

    return getPriorityStatus()
  } catch {
    return null
  }
}

/** Descarga el APK de la última release y lo deja listo para instalar. */
export function downloadAndInstallApk(url, version, fallbackUrl) {
  return callNative(NativeFiunUpdater, 'downloadAndInstall', {
    url,
    version,
    fallbackUrl,
  })
}

/** Estado de la descarga de la actualización (progreso, error, listo). */
export function getApkDownloadStatus() {
  return callNative(NativeFiunUpdater, 'getDownloadStatus')
}

/** Abre el instalador de Android para el APK ya descargado. */
export function installDownloadedApk() {
  return callNative(NativeFiunUpdater, 'installDownloaded')
}

/** Abre los ajustes para permitir que Fiun instale actualizaciones. */
export function requestInstallPermission() {
  return callNative(NativeFiunUpdater, 'requestInstallPermission')
}
