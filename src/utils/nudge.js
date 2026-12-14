import { getAudioContext, playNudgeSound as playSynthNudgeSound } from './nudgeSound'

let wakeLockSentinel = null
let wakeLockTimer = 0

/** Zumbido sintetizado (Windows Live Messenger) a todo volumen. */
export function playNudgeSound(presetId) {
  return playSynthNudgeSound(presetId)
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

const SHAKE_DURATION_MS = 900
let shakeAnimation = null

function getShakeMetrics() {
  const width = window.innerWidth || 390
  const maxX = Math.min(36, Math.max(22, width * 0.07))

  return {
    maxX,
    maxY: maxX * 0.35,
    maxRotation: Math.min(1.8, maxX * 0.06),
  }
}

/**
 * Sacudida amortiguada con varias frecuencias: entra fuerte y se va apagando
 * como un temblor real, sin saltos bruscos entre fotogramas.
 */
function shakeTransform(progress, metrics) {
  const envelope = (1 - progress) ** 1.45
  const feel = progress * Math.PI * 2

  const x =
    metrics.maxX *
    envelope *
    (Math.sin(feel * 3.15) * 0.78 +
      Math.sin(feel * 1.35 + 0.85) * 0.22)
  const y =
    metrics.maxY *
    envelope *
    (Math.sin(feel * 2.4) * 0.84 + Math.cos(feel * 1.7) * 0.16)
  const rotation =
    metrics.maxRotation * envelope * Math.sin(feel * 2.75)
  const scale = 1 + 0.016 * envelope * Math.sin(feel * 1.9)

  return (
    `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) ` +
    `rotate(${rotation.toFixed(3)}deg) scale(${scale.toFixed(4)})`
  )
}

function buildShakeFrames(total, metrics) {
  const steps = Math.max(60, Math.round(total / 12))
  const frames = []

  for (let index = 0; index <= steps; index += 1) {
    const progress = index / steps
    frames.push({
      offset: progress,
      transform: shakeTransform(progress, metrics),
    })
  }

  return frames
}

/** Hace temblar toda la interfaz con una sacudida fluida de ~0,9 s. */
export function shakeScreen(duration = SHAKE_DURATION_MS) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return
  }

  const shell = document.querySelector('.app-shell')
  const root = document.documentElement
  if (!shell || !root) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

  const total = Math.max(600, Number(duration) || SHAKE_DURATION_MS)
  const metrics = getShakeMetrics()

  if (shakeAnimation) {
    if (typeof shakeAnimation.cancel === 'function') {
      shakeAnimation.cancel()
    } else {
      window.cancelAnimationFrame(shakeAnimation)
    }
    shakeAnimation = null
  }

  // Reinicia el destello aunque lleguen dos zumbidos seguidos.
  root.classList.remove('is-nudged')
  void root.offsetWidth
  root.classList.add('is-nudged')

  const finish = () => {
    root.classList.remove('is-nudged')
    shell.style.transform = ''
    shell.style.willChange = ''
  }

  if (typeof shell.animate === 'function') {
    const animation = shell.animate(buildShakeFrames(total, metrics), {
      duration: total,
      easing: 'linear',
      fill: 'none',
    })

    shakeAnimation = animation
    animation.onfinish = () => {
      if (shakeAnimation === animation) shakeAnimation = null
      finish()
    }
    animation.oncancel = () => {
      if (shakeAnimation === animation) shakeAnimation = null
    }
    return
  }

  // Respaldo para navegadores sin Web Animations API.
  const start = performance.now()

  const tick = (now) => {
    const progress = Math.min(1, (now - start) / total)

    if (progress >= 1) {
      finish()
      return
    }

    shell.style.willChange = 'transform'
    shell.style.transform = shakeTransform(progress, metrics)
    shakeAnimation = window.requestAnimationFrame(tick)
  }

  shakeAnimation = window.requestAnimationFrame(tick)
}
