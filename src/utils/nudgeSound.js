/**
 * Sonido de zumbido sintetizado para Fiun.
 *
 * Reproduce por código (sin archivos de audio ni dependencias) un zumbido
 * mecánico y agresivo de ~0,65 s inspirado en el "nudge" de los mensajeros
 * clásicos: una base grave de sierra y cuadrada, una ráfaga rápida de pulsos a
 * 32 Hz, armónicos altos para que se oiga nítido en el altavoz del teléfono y
 * una saturación suave que lo mantiene fuerte sin distorsionar.
 */

let audioContext = null
let audioKeepAlive = null
let nudgeBus = null
let unlockInstalled = false
let saturationCurve = null

function getAudioCtor() {
  if (typeof window === 'undefined') return null
  return window.AudioContext || window.webkitAudioContext || null
}

/** Reanuda el AudioContext cuando el navegador lo permite. */
export function resumeNudgeAudio() {
  if (!audioContext) return null

  if (audioContext.state !== 'running') {
    audioContext.resume().catch(() => {})
  }

  return audioContext
}

/**
 * Contexto compartido por el zumbido y el bip de mensajes. Se crea una sola
 * vez y se mantiene vivo con un oscilador silencioso para que los WebView de
 * Android no lo suspendan entre avisos.
 */
export function getAudioContext() {
  const AudioCtor = getAudioCtor()
  if (!AudioCtor) return null

  audioContext ??= new AudioCtor()

  if (audioContext.state === 'suspended') {
    audioContext.resume().catch(() => {})
  }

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

function installAudioUnlock() {
  if (unlockInstalled || typeof window === 'undefined') return
  unlockInstalled = true

  const unlock = () => {
    const context = getAudioContext()
    if (context && context.state !== 'running') {
      context.resume().catch(() => {})
    }
  }

  // Las políticas de autoplay exigen un gesto del usuario. Nos adelantamos en
  // cualquier interacción para que el primer zumbido ya suene.
  for (const eventName of [
    'pointerdown',
    'touchstart',
    'mousedown',
    'keydown',
    'click',
  ]) {
    window.addEventListener(eventName, unlock, {
      capture: true,
      passive: true,
    })
  }
}

installAudioUnlock()

/** Cadena master del zumbido: ganancia alta y compresor para no saturar. */
function getNudgeBus(context) {
  if (nudgeBus && nudgeBus.context === context) return nudgeBus.output

  const master = context.createGain()
  const compressor = context.createDynamicsCompressor()

  // Ganancia al 100 % de escala, sin amplificar por encima de 0 dBFS: el
  // compresor mantiene el zumbido fuerte pero limpio, sin distorsión.
  master.gain.value = 1
  compressor.threshold.value = -6
  compressor.knee.value = 4
  compressor.ratio.value = 12
  compressor.attack.value = 0.001
  compressor.release.value = 0.16

  master.connect(compressor)
  compressor.connect(context.destination)

  nudgeBus = { context, output: master }
  return master
}

/**
 * Curva de saturación suave tipo válvula. Deja el zumbido fuerte y compacto
 * sin que el pico golpee el altavoz con un corte duro.
 */
function getSaturationCurve() {
  if (saturationCurve) return saturationCurve

  const samples = 2048
  const curve = new Float32Array(samples)
  const drive = 2.4

  for (let index = 0; index < samples; index += 1) {
    const x = (index * 2) / (samples - 1) - 1
    curve[index] = Math.tanh(x * drive) / Math.tanh(drive)
  }

  saturationCurve = curve
  return saturationCurve
}

/**
 * Zumbido de ~0,65 s. Devuelve true si el navegador pudo programarlo.
 */
export function playNudgeSound() {
  try {
    const context = getAudioContext()
    if (!context) return false

    if (context.state !== 'running') {
      context.resume().catch(() => {})
    }

    const start = context.currentTime + 0.01
    const duration = 0.65
    const master = getNudgeBus(context)

    // Envolvente general con ataque casi instantáneo y caída corta.
    const envelope = context.createGain()
    envelope.gain.setValueAtTime(0.0001, start)
    envelope.gain.exponentialRampToValueAtTime(1, start + 0.012)
    envelope.gain.setValueAtTime(1, start + duration - 0.12)
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)

    // Ráfaga de pulsos: el LFO cuadrado modula la amplitud para crear el
    // característico "brrr" mecánico del zumbido.
    const pulse = context.createGain()
    pulse.gain.setValueAtTime(0.55, start)

    const lfo = context.createOscillator()
    const lfoDepth = context.createGain()
    lfo.type = 'square'
    lfo.frequency.setValueAtTime(32, start)
    lfoDepth.gain.value = 0.45
    lfo.connect(lfoDepth)
    lfoDepth.connect(pulse.gain)

    // Segundo pulso más rápido: añade mordida y hace el zumbido más claro.
    const grit = context.createOscillator()
    const gritDepth = context.createGain()
    grit.type = 'square'
    grit.frequency.setValueAtTime(64, start)
    gritDepth.gain.value = 0.18
    grit.connect(gritDepth)
    gritDepth.connect(pulse.gain)

    // Filtros: quitamos el barro grave y recortamos el filo más estridente.
    const highPass = context.createBiquadFilter()
    highPass.type = 'highpass'
    highPass.frequency.value = 70
    highPass.Q.value = 0.7

    const lowPass = context.createBiquadFilter()
    lowPass.type = 'lowpass'
    lowPass.frequency.value = 4200
    lowPass.Q.value = 0.9

    // Saturador: sube la energía percibida y evita picos descontrolados.
    const shaper = context.createWaveShaper()
    shaper.curve = getSaturationCurve()
    shaper.oversample = '4x'

    const toneGain = context.createGain()
    toneGain.gain.value = 0.62

    // Osciladores: sierra grave + cuadrada media + sierra alta desafinada y un
    // seno subgrave que le da cuerpo al golpe.
    const low = context.createOscillator()
    const lowGain = context.createGain()
    low.type = 'sawtooth'
    low.frequency.setValueAtTime(92, start)
    low.frequency.setValueAtTime(92, start + duration * 0.78)
    low.frequency.linearRampToValueAtTime(80, start + duration)
    lowGain.gain.value = 0.68

    const mid = context.createOscillator()
    const midGain = context.createGain()
    mid.type = 'square'
    mid.frequency.setValueAtTime(138, start)
    mid.frequency.setValueAtTime(138, start + duration * 0.78)
    mid.frequency.linearRampToValueAtTime(121, start + duration)
    midGain.gain.value = 0.46

    const high = context.createOscillator()
    const highGain = context.createGain()
    high.type = 'sawtooth'
    high.frequency.setValueAtTime(184, start)
    high.frequency.setValueAtTime(184, start + duration * 0.78)
    high.frequency.linearRampToValueAtTime(160, start + duration)
    high.detune.value = 7
    highGain.gain.value = 0.34

    const rumble = context.createOscillator()
    const rumbleGain = context.createGain()
    rumble.type = 'sine'
    rumble.frequency.setValueAtTime(58, start)
    rumble.frequency.linearRampToValueAtTime(52, start + duration)
    rumbleGain.gain.value = 0.38

    low.connect(lowGain)
    mid.connect(midGain)
    high.connect(highGain)
    rumble.connect(rumbleGain)

    lowGain.connect(toneGain)
    midGain.connect(toneGain)
    highGain.connect(toneGain)
    rumbleGain.connect(toneGain)

    toneGain.connect(pulse)
    pulse.connect(envelope)
    envelope.connect(highPass)
    highPass.connect(lowPass)
    lowPass.connect(shaper)
    shaper.connect(master)

    const oscillators = [low, mid, high, rumble, lfo, grit]

    for (const oscillator of oscillators) {
      oscillator.start(start)
      oscillator.stop(start + duration + 0.02)
    }

    // Libera los nodos cuando termine el sonido.
    window.setTimeout(() => {
      for (const node of [
        ...oscillators,
        lowGain,
        midGain,
        highGain,
        rumbleGain,
        lfoDepth,
        gritDepth,
        pulse,
        toneGain,
        envelope,
        highPass,
        lowPass,
        shaper,
      ]) {
        try {
          node.disconnect()
        } catch {
          // El nodo ya estaba desconectado.
        }
      }
    }, (duration + 0.2) * 1000)

    return true
  } catch {
    // Si el navegador bloquea el audio, el zumbido sigue con la vibración.
    return false
  }
}
