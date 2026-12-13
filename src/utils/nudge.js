import { getAudioContext, playNudgeSound as playSynthNudgeSound } from './nudgeSound'

let wakeLockSentinel = null
let wakeLockTimer = 0

/** Zumbido sintetizado (Windows Live Messenger) a todo volumen. */
export function playNudgeSound() {
  return playSynthNudgeSound()
}

/** Vibración del zumbido: dos golpes secos, ~0,65 s en total. */
export function vibrateNudge() {
  try {
    navigator.vibrate?.([300, 80, 260])
  } catch {
    // Algunos navegadores no permiten vibrar.
  }
}

/** Permiso de notificaciones del navegador (escritorio). */
export function getNudgeNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }

  return window.Notification.permission
}

export async function requestNudgeNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }

  if (window.Notification.permission === 'granted') return 'granted'

  try {
    return await window.Notification.requestPermission()
  } catch {
    return window.Notification.permission
  }
}

/**
 * Notificación del sistema en escritorio. Solo se muestra cuando la ventana no
 * está enfocada, para que el aviso no se duplique con el banner de Fiun.
 */
export function showNudgeNotification(senderName) {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      window.Notification.permission !== 'granted'
    ) {
      return false
    }

    if (document.visibilityState === 'visible' && document.hasFocus()) {
      return false
    }

    const name = senderName || 'Alguien'
    const icon = new URL('fiun-icon-192.png', document.baseURI).href
    const notification = new window.Notification('Te han enviado un zumbido', {
      body: `${name} te está buscando. Abre Fiun ahora.`,
      tag: 'fiun-nudge',
      renotify: true,
      requireInteraction: true,
      icon,
      badge: icon,
    })

    notification.onclick = () => {
      window.focus()
      notification.close()
    }

    return true
  } catch {
    return false
  }
}

/**
 * Notificación del sistema para mensajes nuevos en escritorio. Igual que la
 * del zumbido, solo aparece cuando la ventana no tiene el foco.
 */
export function showMessageNotification(senderName, body) {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      window.Notification.permission !== 'granted'
    ) {
      return false
    }

    if (document.visibilityState === 'visible' && document.hasFocus()) {
      return false
    }

    const name = senderName || 'Alguien'
    const icon = new URL('fiun-icon-192.png', document.baseURI).href
    const notification = new window.Notification(name, {
      body: String(body ?? '').trim() || 'Te ha enviado un mensaje.',
      tag: 'fiun-message',
      renotify: true,
      icon,
      badge: icon,
    })

    notification.onclick = () => {
      window.focus()
      notification.close()
    }

    return true
  } catch {
    return false
  }
}

/**
 * Notificación del sistema para reacciones y comentarios en los estados.
 * Funciona en escritorio/PWA cuando la pestaña está en segundo plano.
 */
export function showActivityNotification(title, body, tag = 'fiun-activity') {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      window.Notification.permission !== 'granted'
    ) {
      return false
    }

    if (document.visibilityState === 'visible' && document.hasFocus()) {
      return false
    }

    const icon = new URL('fiun-icon-192.png', document.baseURI).href
    const notification = new window.Notification(title || 'Fiun', {
      body: String(body ?? '').trim() || 'Tienes una nueva interacción.',
      tag,
      renotify: true,
      icon,
      badge: icon,
    })

    notification.onclick = () => {
      window.focus()
      notification.close()
    }

    return true
  } catch {
    return false
  }
}

/**
 * Best-effort para mantener la pantalla encendida en escritorio. Los
 * navegadores no permiten encender una pantalla bloqueada por seguridad; si la
 * pestaña está visible, esta llamada evita que se apague durante el zumbido.
 */
export async function wakeScreenForNudge() {
  try {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return

    if (wakeLockSentinel) {
      await wakeLockSentinel.release().catch(() => {})
      wakeLockSentinel = null
    }

    wakeLockSentinel = await navigator.wakeLock.request('screen')
    window.clearTimeout(wakeLockTimer)
    // Solo mantenemos la pantalla encendida lo que dura el aviso (4 s).
    wakeLockTimer = window.setTimeout(() => {
      wakeLockSentinel?.release().catch(() => {})
      wakeLockSentinel = null
    }, 4_000)
  } catch {
    // Sin Wake Lock: el aviso y el sonido siguen funcionando.
  }
}

/** Bip corto y claro cuando llega un mensaje de texto. */
export function playReceiveBeep() {
  try {
    const context = getAudioContext()
    if (!context) return

    const start = context.currentTime

    for (const [offset, frequency] of [
      [0, 1040],
      [0.09, 1480],
    ]) {
      const oscillator = context.createOscillator()
      const gain = context.createGain()

      oscillator.type = 'square'
      oscillator.frequency.setValueAtTime(frequency, start + offset)

      gain.gain.setValueAtTime(0.0001, start + offset)
      gain.gain.exponentialRampToValueAtTime(0.34, start + offset + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.085)

      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(start + offset)
      oscillator.stop(start + offset + 0.1)
    }
  } catch {
    // El mensaje se recibe igualmente.
  }
}

/** Hace temblar toda la interfaz durante ~0,65 s, como el zumbido. */
export function shakeScreen(duration = 650) {
  const root = document.documentElement
  if (!root) return

  root.classList.remove('is-nudged')
  // Reinicia la animación aunque lleguen dos zumbidos seguidos.
  void root.offsetWidth
  root.classList.add('is-nudged')

  window.setTimeout(() => root.classList.remove('is-nudged'), duration)
}
