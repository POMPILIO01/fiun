/**
 * Avisa una sola vez a la splash estática de index.html de que la primera
 * pantalla útil (acceso, bloqueo o chats) ya está pintada. Así se retira sin
 * encadenar pantallas de carga intermedias.
 */
let notified = false

export function notifyAppReady() {
  if (notified || typeof window === 'undefined') return
  notified = true

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('fiun:app-ready'))
    })
  })
}
