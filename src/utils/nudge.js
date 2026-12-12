let audioContext = null
let audioKeepAlive = null
let nudgeBus = null
let wakeLockSentinel = null
let wakeLockTimer = 0

function getAudioContext() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext
  if (!AudioCtor) return null

  audioContext ??= new AudioCtor()

  if (audioContext.state === 'suspended') {
    audioContext.resume().catch(() => {})
  }

  // Mantiene vivo el contexto entre zumbidos (algunos WebView lo suspenden).
  if (!audioKeepAlive && audioContext.state === 'running') {
    try {
      const silent = audioContext.createGain()
      silent.gain.value = 0.0001
      silent.connect(audioContext.destination)

      const oscillator = audioContext.createOscillator()
      oscillator.frequency.value = 20
      oscillator.connect(silent)
      oscillator.start()

      audioKeepAlive = { oscillator, silent }
    } catch {
      // Sin keep-alive; el sonido seguirá funcionando tras un gesto.
    }
  }

  return audioContext
}

/** Patrón de vibración del zumbido: largo, agresivo y repetido. */
export function vibrateNudge() {
  try {
    navigator.vibrate?.([
      700, 90, 700, 90, 950, 110, 1100, 130, 950, 90, 800, 110, 1100,
    ])
  } catch {
    // Algunos navegadores no permiten vibrar.
  }
}

/**
 * Cadena de salida del zumbido: comprime los picos para poder subir el volumen
 * sin que el sonido se corte ni distorsione en altavoces pequeños.
 */
function getNudgeBus(context) {
  if (nudgeBus && nudgeBus.context === context) return nudgeBus.output

  const master = context.createGain()
  const compressor = context.createDynamicsCompressor()

  master.gain.value = 0.96
  compressor.threshold.value = -8
  compressor.knee.value = 0
  compressor.ratio.value = 14
  compressor.attack.value = 0.003
  compressor.release.value = 0.22

  master.connect(compressor)
  compressor.connect(context.destination)

  nudgeBus = { context, output: master }
  return master
}

function scheduleTone(
  context,
  { at, frequency, duration, gainValue, destination = context.destination },
) {
  const start = context.currentTime + at
  const oscillator = context.createOscillator()
  const gain = context.createGain()

  oscillator.type = 'square'
  oscillator.frequency.setValueAtTime(frequency, start)
  oscillator.frequency.setValueAtTime(frequency * 0.82, start + duration * 0.72)

  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.012)
  gain.gain.setValueAtTime(gainValue, start + duration * 0.62)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)

  oscillator.connect(gain)
  gain.connect(destination)
  oscillator.start(start)
  oscillator.stop(start + duration + 0.02)
}

function scheduleThump(
  context,
  { at, frequency = 72, gainValue = 0.42, destination = context.destination },
) {
  const start = context.currentTime + at
  const oscillator = context.createOscillator()
  const gain = context.createGain()

  oscillator.type = 'sine'
  oscillator.frequency.setValueAtTime(frequency, start)
  oscillator.frequency.exponentialRampToValueAtTime(38, start + 0.22)

  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3)

  oscillator.connect(gain)
  gain.connect(destination)
  oscillator.start(start)
  oscillator.stop(start + 0.32)
}

/**
 * Zumbido agresivo y fuerte, sintetizado (sin archivos de audio).
 * Alterna pitidos estridentes con golpes graves para que no pase desapercibido.
 */
export function playNudgeSound() {
  try {
    const context = getAudioContext()
    if (!context) return

    const destination = getNudgeBus(context)
    const bursts = [
      0, 0.18, 0.36, 0.68, 0.86, 1.04, 1.42, 1.6, 1.78, 2.24, 2.42, 2.6,
      3.08, 3.26, 3.44,
    ]

    bursts.forEach((at, index) => {
      scheduleTone(context, {
        at,
        frequency: index % 2 === 0 ? 1320 : 860,
        duration: index % 3 === 0 ? 0.19 : 0.14,
        gainValue: index % 3 === 0 ? 0.78 : 0.62,
        destination,
      })
      scheduleThump(context, {
        at,
        frequency: index % 2 === 0 ? 92 : 68,
        gainValue: 0.72,
        destination,
      })
    })
  } catch {
    // Si el navegador bloquea el audio, el zumbido sigue vibrando.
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
    wakeLockTimer = window.setTimeout(() => {
      wakeLockSentinel?.release().catch(() => {})
      wakeLockSentinel = null
    }, 45_000)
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

/** Hace temblar toda la interfaz durante el zumbido. */
export function shakeScreen(duration = 2600) {
  const root = document.documentElement
  if (!root) return

  root.classList.remove('is-nudged')
  // Reinicia la animación aunque lleguen dos zumbidos seguidos.
  void root.offsetWidth
  root.classList.add('is-nudged')

  window.setTimeout(() => root.classList.remove('is-nudged'), duration)
}
