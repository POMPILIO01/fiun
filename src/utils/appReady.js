import { Capacitor } from '@capacitor/core'

/**
 * Avisa una sola vez de que la primera pantalla útil (acceso, bloqueo o
 * chats) ya está pintada. En Android mantiene el splash del sistema hasta
 * este instante para pasar directamente a la interfaz, sin pantallas
 * intermedias; en web solo notifica el evento.
 */
let notified = false

function notifyNativeBootReady() {
  if (!Capacitor.isNativePlatform()) return

  import('../services/nativeAlerts')
    .then(({ notifyNativeBootReady: notify }) => notify())
    .catch(() => {})
}

export function notifyAppReady() {
  if (notified || typeof window === 'undefined') return
  notified = true

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      notifyNativeBootReady()
      window.dispatchEvent(new Event('fiun:app-ready'))
    })
  })
}
