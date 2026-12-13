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

/** Muestra la notificación del zumbido y reproduce sonido/vibración nativos. */
export function notifyNativeNudge(senderName, nudgeId) {
  return callNative(NativeFiunAlerts, 'notifyNudge', {
    senderName: senderName || 'Alguien',
    nudgeId: nudgeId || null,
  })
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

export function setPriorityService(enabled) {
  return callNative(NativeFiunAlerts, 'setPriorityService', { enabled })
}

/**
 * Configura el servicio nativo que consulta zumbidos y mensajes nuevos con la
 * app cerrada. Se actualiza cada vez que Supabase renueva los tokens de sesión.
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

/** Guarda el sonido elegido para el zumbido nativo y el servicio en segundo plano. */
export function setNudgeSound(sound) {
  return callNative(NativeFiunAlerts, 'setNudgeSound', {
    sound: sound || 'classic',
  })
}

/**
 * Activa el modo prioridad de Fiun: pide permiso de notificaciones y de
 * batería, y arranca el servicio que mantiene la app lista para los zumbidos.
 * Fiun nunca se abre sobre el bloqueo ni encima de otras apps, así que no se
 * piden permisos de pantalla completa ni de superposición.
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

    // Tras una actualización el servicio puede haberse detenido: lo volvemos a
    // arrancar sin pedir nada otra vez. Los permisos ya concedidos siguen ahí.
    if (window.localStorage.getItem(readyKey) === '1' && status?.notifications) {
      setPriorityService(true)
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
