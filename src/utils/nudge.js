import { isNativeApp, playNativeNudgeFeedback } from '../services/nativeAlerts'
import { playNudgeSound as playPreloadedNudgeSound } from './nudgeSound'
import { playNotificationSound } from './notificationSound'

let wakeLockSentinel = null
let wakeLockTimer = 0

/** Zumbido por defecto precargado (con respaldo sintetizado). */
export function playNudgeSound() {
  try {
    return playPreloadedNudgeSound()
  } catch {
    return false
  }
}

/** Vibración del zumbido: golpes cortos y secos, ~0,36 s en total. */
export function vibrateNudge() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([0, 180, 60, 120])
    }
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
export function showMessageNotification(senderName, body, options = {}) {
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
      tag: options.tag || 'fiun-message',
      renotify: true,
      icon,
      badge: icon,
    })

    notification.onclick = () => {
      window.focus()
      notification.close()
      try {
        options.onClick?.()
      } catch {
        // El aviso se cierra igualmente.
      }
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

/** Tono de notificación activo cuando llega un mensaje de texto. */
export function playReceiveBeep(volumeScale = 1) {
  try {
    return playNotificationSound(undefined, volumeScale)
  } catch {
    // El mensaje se recibe igualmente.
    return false
  }
}

// ---------- Zumbido visual 100 % GPU por ref (sin setState) ----------

const NUDGE_VISUAL_DURATION_MS = 280
const NUDGE_CLEANUP_GRACE_MS = 120
const NUDGE_COOLDOWN_MS = 1000

let nudgeVisualTargets = { shell: null, overlay: null }
let cancelActiveVisual = null
let lastNudgeTriggerAt = -Infinity

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

/** App.jsx registra aquí los refs directos del contenedor y del overlay rojo. */
export function setNudgeVisualTargets(shell, overlay) {
  nudgeVisualTargets = {
    shell: shell ?? null,
    overlay: overlay ?? null,
  }
}

// Sacudida brusca estilo MSN: golpes laterales fuertes que se apagan rápido.
// Solo se anima translate3d para que todo ocurra en el compositor de GPU.
const SHAKE_STEPS = [
  [0, 0, 0],
  [0.06, 48, 6],
  [0.11, 44, 5],
  [0.19, -48, -6],
  [0.24, -44, -5],
  [0.32, 40, 5],
  [0.37, 36, 4],
  [0.45, -34, -4],
  [0.5, -30, -3],
  [0.58, 26, 3],
  [0.68, -20, -2],
  [0.78, 14, 2],
  [0.88, -8, -1],
  [0.95, 4, 0],
  [1, 0, 0],
]

const SHAKE_FRAMES = SHAKE_STEPS.map(([offset, x, y]) => ({
  offset,
  transform: `translate3d(${x}px, ${y}px, 0)`,
}))

// Parpadeo rojo rápido y seco, solo opacidad.
const FLASH_STEPS = [
  [0, 0],
  [0.12, 0.95],
  [0.25, 0.2],
  [0.38, 0.85],
  [0.51, 0.16],
  [0.64, 0.65],
  [0.77, 0.12],
  [0.88, 0.3],
  [1, 0],
]

const FLASH_FRAMES = FLASH_STEPS.map(([offset, opacity]) => ({
  offset,
  opacity,
}))

function sampleSteps(steps, progress, valueIndex) {
  if (progress <= steps[0][0]) return steps[0][valueIndex]

  for (let index = 1; index < steps.length; index += 1) {
    const previous = steps[index - 1]
    const next = steps[index]

    if (progress <= next[0]) {
      const span = next[0] - previous[0] || 1
      const t = (progress - previous[0]) / span
      return previous[valueIndex] + (next[valueIndex] - previous[valueIndex]) * t
    }
  }

  return steps[steps.length - 1][valueIndex]
}

function sampleShakeTransform(progress) {
  const x = sampleSteps(SHAKE_STEPS, progress, 1)
  const y = sampleSteps(SHAKE_STEPS, progress, 2)
  return `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`
}

function sampleFlashOpacity(progress) {
  return sampleSteps(FLASH_STEPS, progress, 1).toFixed(3)
}

function getVisualElements() {
  if (typeof document === 'undefined') {
    return { shell: null, overlay: null }
  }

  return {
    shell:
      nudgeVisualTargets.shell?.isConnected
        ? nudgeVisualTargets.shell
        : document.querySelector('.app-shell'),
    overlay:
      nudgeVisualTargets.overlay?.isConnected
        ? nudgeVisualTargets.overlay
        : document.querySelector('.nudge-flash'),
  }
}

/** Devuelve todo a su posición/estado original y libera la capa GPU. */
function cleanupNudgeVisual() {
  const { shell, overlay } = getVisualElements()

  if (shell) {
    shell.style.willChange = ''
    // Vuelve exactamente al origen; en el siguiente frame se retira el inline
    // para no dejar un contexto de transform que afecte a modales fixed.
    shell.style.transform = 'translate3d(0, 0, 0)'
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        if (!cancelActiveVisual) shell.style.transform = ''
      })
    }
  }

  if (overlay) {
    overlay.style.willChange = ''
    overlay.style.opacity = ''
    overlay.style.transform = ''
    overlay.style.visibility = ''
    overlay.hidden = true
  }
}

/**
 * Dispara la sacudida + parpadeo rojo durante ~280 ms. No usa estado de React:
 * escribe directamente sobre los refs y limpia con onfinish + timeout.
 */
function playNudgeVisual() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false
  }

  if (cancelActiveVisual) {
    const finish = cancelActiveVisual
    cancelActiveVisual = null
    finish(false)
  }

  const { shell, overlay } = getVisualElements()
  if (!shell || !overlay) return false

  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    cleanupNudgeVisual()
    return false
  }

  // will-change solo existe mientras dura el efecto.
  shell.style.willChange = 'transform, opacity'
  overlay.hidden = false
  overlay.style.visibility = 'visible'
  overlay.style.opacity = '0'
  overlay.style.transform = 'translate3d(0px, 0px, 0)'
  overlay.style.willChange = 'transform, opacity'

  let finished = false
  let fallbackTimer = 0
  let shellAnimation = null
  let overlayAnimation = null
  let rafId = 0

  const finish = (clean = true) => {
    if (finished) return
    finished = true
    window.clearTimeout(fallbackTimer)
    if (rafId) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
    if (shellAnimation) {
      try {
        shellAnimation.cancel()
      } catch {
        // La animación ya había terminado.
      }
      shellAnimation = null
    }
    if (overlayAnimation) {
      try {
        overlayAnimation.cancel()
      } catch {
        // La animación ya había terminado.
      }
      overlayAnimation = null
    }
    if (clean) cleanupNudgeVisual()
    if (cancelActiveVisual === finish) cancelActiveVisual = null
  }
  cancelActiveVisual = finish

  let usedWaapi = false

  try {
    if (
      typeof shell.animate === 'function' &&
      typeof overlay.animate === 'function'
    ) {
      shellAnimation = shell.animate(SHAKE_FRAMES, {
        duration: NUDGE_VISUAL_DURATION_MS,
        easing: 'linear',
        fill: 'none',
      })
      overlayAnimation = overlay.animate(FLASH_FRAMES, {
        duration: NUDGE_VISUAL_DURATION_MS,
        easing: 'linear',
        fill: 'none',
      })
      shellAnimation.onfinish = () => finish()
      overlayAnimation.onfinish = () => finish()
      usedWaapi = true
    }
  } catch {
    usedWaapi = false
    shellAnimation = null
    overlayAnimation = null
  }

  // Respaldo para navegadores sin Web Animations API.
  if (!usedWaapi) {
    const startedAt = nowMs()

    const tick = () => {
      if (finished) return

      const progress = Math.min(
        1,
        (nowMs() - startedAt) / NUDGE_VISUAL_DURATION_MS,
      )

      shell.style.transform = sampleShakeTransform(progress)
      overlay.style.opacity = sampleFlashOpacity(progress)

      if (progress >= 1) {
        finish()
        return
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
  }

  // Respaldo duro: garantiza la limpieza aunque onfinish no llegue.
  fallbackTimer = window.setTimeout(
    () => finish(),
    NUDGE_VISUAL_DURATION_MS + NUDGE_CLEANUP_GRACE_MS,
  )

  return true
}

/** Hace temblar la interfaz con la sacudida visual del zumbido. */
export function shakeScreen() {
  try {
    return playNudgeVisual()
  } catch {
    cleanupNudgeVisual()
    return false
  }
}

function playFallbackWebFeedback() {
  playNudgeSound()
  vibrateNudge()
}

/**
 * Efecto completo del zumbido (sonido + vibración + sacudida + destello rojo).
 * Aplica un cooldown estricto para ignorar ráfagas encimadas y nunca bloquea
 * la interfaz: cada efecto va en su propio try/catch.
 */
export function triggerNudgeEffect({ native = isNativeApp } = {}) {
  const current = nowMs()
  if (current - lastNudgeTriggerAt < NUDGE_COOLDOWN_MS) return false
  lastNudgeTriggerAt = current

  if (native) {
    let nativePromise = null
    try {
      nativePromise = playNativeNudgeFeedback()
    } catch {
      playFallbackWebFeedback()
    }

    if (nativePromise && typeof nativePromise.then === 'function') {
      nativePromise
        .then((result) => {
          if (result === null) playFallbackWebFeedback()
        })
        .catch(() => {
          playFallbackWebFeedback()
        })
    }
  } else {
    playNudgeSound()
    vibrateNudge()
  }

  try {
    playNudgeVisual()
  } catch {
    cleanupNudgeVisual()
  }

  return true
}
