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
export function notifyNativeNudge(senderName) {
  return callNative(NativeFiunAlerts, 'notifyNudge', {
    senderName: senderName || 'Alguien',
  })
}

export function getPriorityStatus() {
  return callNative(NativeFiunAlerts, 'getStatus')
}

export function requestNotificationPermission() {
  return callNative(NativeFiunAlerts, 'requestNotifications')
}

export function requestBatteryOptimization() {
  return callNative(NativeFiunAlerts, 'requestBatteryOptimization')
}

export function requestFullScreenIntent() {
  return callNative(NativeFiunAlerts, 'requestFullScreenIntent')
}

export function requestOverlayPermission() {
  return callNative(NativeFiunAlerts, 'requestOverlay')
}

export function setPriorityService(enabled) {
  return callNative(NativeFiunAlerts, 'setPriorityService', { enabled })
}

/** Activa o desactiva los zumbidos nativos (el permiso se conserva). */
export function setNudgesEnabled(enabled) {
  return callNative(NativeFiunAlerts, 'setNudgesEnabled', { enabled })
}

/**
 * Activa el modo prioridad de Fiun: pide permiso de notificaciones y de
 * batería, y arranca el servicio que mantiene la app lista para los zumbidos.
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

      if (!status?.overlay) {
        await requestOverlayPermission()
      }

      if (!status?.fullScreen) {
        await requestFullScreenIntent()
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
