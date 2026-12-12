let audioContext = null

/** Patrón de vibración del zumbido (ritmo de tres golpes). */
export function vibrateNudge() {
  try {
    navigator.vibrate?.([170, 80, 170, 80, 320])
  } catch {
    // Algunos navegadores no permiten vibrar.
  }
}

/**
 * Sonido sintetizado al ritmo del zumbido: tres pares de tonos cortos.
 * No necesita archivos de audio y funciona también dentro del APK.
 */
export function playNudgeSound() {
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext
    if (!AudioCtor) return

    audioContext ??= new AudioCtor()
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {})

    const start = audioContext.currentTime
    const notes = [
      { at: 0, frequency: 660 },
      { at: 0.13, frequency: 880 },
      { at: 0.28, frequency: 660 },
      { at: 0.46, frequency: 990 },
      { at: 0.59, frequency: 740 },
      { at: 0.74, frequency: 990 },
    ]

    for (const note of notes) {
      const oscillator = audioContext.createOscillator()
      const gain = audioContext.createGain()

      oscillator.type = 'square'
      oscillator.frequency.setValueAtTime(note.frequency, start + note.at)

      gain.gain.setValueAtTime(0.0001, start + note.at)
      gain.gain.exponentialRampToValueAtTime(0.16, start + note.at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.at + 0.13)

      oscillator.connect(gain)
      gain.connect(audioContext.destination)
      oscillator.start(start + note.at)
      oscillator.stop(start + note.at + 0.15)
    }
  } catch {
    // Si el navegador bloquea el audio, el zumbido sigue vibrando.
  }
}

/** Hace temblar toda la interfaz durante el zumbido. */
export function shakeScreen(duration = 1400) {
  const root = document.documentElement
  if (!root) return

  root.classList.remove('is-nudged')
  // Reinicia la animación aunque lleguen dos zumbidos seguidos.
  void root.offsetWidth
  root.classList.add('is-nudged')

  window.setTimeout(() => root.classList.remove('is-nudged'), duration)
}
