import { Capacitor } from '@capacitor/core'
import { notifyNativeBootReady } from '../services/nativeAlerts'

/**
 * Avisa una sola vez de que la primera pantalla útil (acceso, bloqueo o
 * chats) ya está pintada. En Android mantiene el splash del sistema hasta
 * este instante para pasar directamente a la interfaz, sin pantallas
 * intermedias; en web solo notifica el evento.
 */
let notified = false

function notifyNativeBoot() {
  if (!Capacitor.isNativePlatform()) return

  notifyNativeBootReady().catch(() => {})
}

export function notifyAppReady() {
  if (notified || typeof window === 'undefined') return
  notified = true

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      notifyNativeBoot()
      window.dispatchEvent(new Event('fiun:app-ready'))
    })
  })
}
