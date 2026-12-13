/**
 * Sonidos de zumbido sintetizados para Fiun.
 *
 * Todo se genera por código (sin archivos de audio ni dependencias) con un
 * diseño inspirado en el "nudge" de los mensajeros clásicos: una base grave de
 * sierra y cuadrada, una ráfaga rápida de pulsos, armónicos altos para que se
 * oiga nítido en el altavoz del teléfono y una saturación suave que lo mantiene
 * fuerte sin distorsionar. Hay varios sabores para que cada usuario elija el
 * que más le guste.
 */

export const NUDGE_SOUND_PRESETS = [
  {
    id: 'classic',
    name: 'Clásico MSN',
    description: 'El «brrr» original del zumbido de Windows Live Messenger.',
  },
  {
    id: 'thunder',
    name: 'Trueno profundo',
    description: 'Graves potentes que hacen vibrar el altavoz.',
  },
  {
    id: 'metal',
    name: 'Sacudida metálica',
    description: 'Un golpe seco, brillante y muy agresivo.',
  },
  {
    id: 'alarm',
    name: 'Alarma Messenger',
    description: 'Timbre doble de los mensajeros de escritorio.',
  },
  {
    id: 'siren',
    name: 'Sirena retro',
    description: 'Barrido de sirena imposible de ignorar.',
  },
  {
    id: 'nudge2000',
    name: 'Nudge 2000',
    description: 'El clásico, más agudo y eléctrico.',
  },
  {
    id: 'bell',
    name: 'Campana de alerta',
    description: 'Campanilla metálica de mensajería.',
  },
  {
    id: 'klaxon',
    name: 'Claxon retro',
    description: 'Bocina de dos tonos que no pasa desapercibida.',
  },
  {
    id: 'desk',
    name: 'Golpe de escritorio',
    description: 'Un batacazo grave que retumba en la mesa.',
  },
  {
    id: 'turbine',
    name: 'Turbina',
    description: 'Motor que sube de revoluciones.',
  },
]

const DEFAULT_PRESET_ID = 'classic'
const PRESET_STORAGE_KEY = 'fiun-nudge-sound'

/**
 * Parámetros de síntesis. Cada voz es un oscilador; la ráfaga de pulsos crea
 * el "brrr" mecánico y el barrido opcional añade el vaivén de la sirena.
 */
const PRESET_SYNTH = {
  classic: {
    duration: 0.65,
    drive: 2.4,
    highpass: 70,
    lowpass: 4200,
    toneGain: 0.62,
    pulse: { base: 0.55, rate: 32, depth: 0.45, gritRate: 64, gritDepth: 0.18 },
    voices: [
      { type: 'sawtooth', from: 92, to: 80, gain: 0.68 },
      { type: 'square', from: 138, to: 121, gain: 0.46 },
      { type: 'sawtooth', from: 184, to: 160, gain: 0.34, detune: 7 },
      { type: 'sine', from: 58, to: 52, gain: 0.38 },
    ],
  },
  thunder: {
    duration: 0.85,
    drive: 2.9,
    highpass: 45,
    lowpass: 3000,
    toneGain: 0.68,
    pulse: { base: 0.58, rate: 22, depth: 0.5, gritRate: 44, gritDepth: 0.22 },
    voices: [
      { type: 'sawtooth', from: 60, to: 48, gain: 0.82 },
      { type: 'square', from: 90, to: 76, gain: 0.52 },
      { type: 'sawtooth', from: 126, to: 102, gain: 0.3, detune: -8 },
      { type: 'sine', from: 40, to: 33, gain: 0.55 },
    ],
  },
  metal: {
    duration: 0.55,
    drive: 3.4,
    highpass: 120,
    lowpass: 6800,
    toneGain: 0.58,
    pulse: { base: 0.5, rate: 52, depth: 0.5, gritRate: 104, gritDepth: 0.3 },
    voices: [
      { type: 'sawtooth', from: 152, to: 118, gain: 0.5 },
      { type: 'square', from: 228, to: 176, gain: 0.58 },
      { type: 'sawtooth', from: 336, to: 252, gain: 0.36, detune: 12 },
      { type: 'sine', from: 76, to: 64, gain: 0.3 },
    ],
  },
  alarm: {
    duration: 0.9,
    drive: 2.1,
    highpass: 110,
    lowpass: 5600,
    toneGain: 0.55,
    pulse: { base: 0.5, rate: 16, depth: 0.42, gritRate: 32, gritDepth: 0.16 },
    voices: [
      { type: 'square', from: 660, to: 620, gain: 0.36 },
      { type: 'square', from: 880, to: 820, gain: 0.3, detune: 4 },
      { type: 'sawtooth', from: 1320, to: 1180, gain: 0.14 },
      { type: 'sine', from: 110, to: 96, gain: 0.42 },
    ],
  },
  siren: {
    duration: 0.95,
    drive: 2.7,
    highpass: 90,
    lowpass: 5200,
    toneGain: 0.6,
    pulse: { base: 0.56, rate: 28, depth: 0.46, gritRate: 56, gritDepth: 0.2 },
    sweep: { rate: 3.2, depth: 0.42 },
    voices: [
      { type: 'sawtooth', from: 250, to: 460, gain: 0.45 },
      { type: 'square', from: 380, to: 620, gain: 0.3, detune: 9 },
      { type: 'sine', from: 92, to: 120, gain: 0.46 },
    ],
  },
  nudge2000: {
    duration: 0.7,
    drive: 3,
    highpass: 100,
    lowpass: 7000,
    toneGain: 0.58,
    pulse: { base: 0.55, rate: 44, depth: 0.5, gritRate: 88, gritDepth: 0.22 },
    voices: [
      { type: 'sawtooth', from: 130, to: 105, gain: 0.6 },
      { type: 'square', from: 196, to: 160, gain: 0.5 },
      { type: 'sawtooth', from: 262, to: 214, gain: 0.34, detune: 10 },
      { type: 'sine', from: 66, to: 58, gain: 0.3 },
    ],
  },
  bell: {
    duration: 1,
    drive: 2,
    highpass: 300,
    lowpass: 9000,
    toneGain: 0.52,
    pulse: { base: 0.78, rate: 8, depth: 0.2, gritRate: 16, gritDepth: 0.1 },
    voices: [
      { type: 'sine', from: 880, to: 830, gain: 0.4 },
      { type: 'sine', from: 1320, to: 1240, gain: 0.26 },
      { type: 'square', from: 1760, to: 1660, gain: 0.12, detune: 6 },
      { type: 'sine', from: 440, to: 415, gain: 0.32 },
    ],
  },
  klaxon: {
    duration: 0.85,
    drive: 2.4,
    highpass: 180,
    lowpass: 5000,
    toneGain: 0.55,
    pulse: { base: 0.6, rate: 12, depth: 0.4, gritRate: 24, gritDepth: 0.1 },
    sweep: { rate: 2, depth: 0.12 },
    voices: [
      { type: 'square', from: 440, to: 392, gain: 0.34 },
      { type: 'square', from: 554, to: 494, gain: 0.3, detune: 5 },
      { type: 'sawtooth', from: 220, to: 196, gain: 0.3 },
      { type: 'sine', from: 110, to: 98, gain: 0.2 },
    ],
  },
  desk: {
    duration: 0.5,
    drive: 3.2,
    highpass: 35,
    lowpass: 2200,
    toneGain: 0.75,
    pulse: { base: 0.62, rate: 18, depth: 0.32, gritRate: 36, gritDepth: 0.18 },
    voices: [
      { type: 'sawtooth', from: 48, to: 38, gain: 0.9 },
      { type: 'square', from: 72, to: 58, gain: 0.55 },
      { type: 'sawtooth', from: 96, to: 76, gain: 0.3, detune: -6 },
      { type: 'sine', from: 32, to: 27, gain: 0.6 },
    ],
  },
  turbine: {
    duration: 1,
    drive: 2.8,
    highpass: 100,
    lowpass: 6000,
    toneGain: 0.62,
    pulse: { base: 0.58, rate: 26, depth: 0.4, gritRate: 52, gritDepth: 0.2 },
    sweep: { rate: 2.2, depth: 0.28 },
    voices: [
      { type: 'sawtooth', from: 160, to: 520, gain: 0.45 },
      { type: 'square', from: 240, to: 780, gain: 0.28, detune: 6 },
      { type: 'sine', from: 60, to: 150, gain: 0.4 },
    ],
  },
}

let audioContext = null
let audioKeepAlive = null
let nudgeBus = null
let unlockInstalled = false
const saturationCurves = new Map()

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

/** Devuelve el preset guardado o el clásico si no hay ninguno válido. */
export function getNudgeSoundPreset(id = getNudgeSoundPresetId()) {
  return (
    NUDGE_SOUND_PRESETS.find((preset) => preset.id === id) ??
    NUDGE_SOUND_PRESETS[0]
  )
}

export function getNudgeSoundPresetId() {
  try {
    const stored = window.localStorage.getItem(PRESET_STORAGE_KEY)

    if (
      stored &&
      NUDGE_SOUND_PRESETS.some((preset) => preset.id === stored)
    ) {
      return stored
    }
  } catch {
    // Sin localStorage (modo privado): usamos el sonido clásico.
  }

  return DEFAULT_PRESET_ID
}

/** Guarda el sonido elegido. Devuelve el id realmente aplicado. */
export function setNudgeSoundPresetId(id) {
  const preset = getNudgeSoundPreset(id).id

  try {
    window.localStorage.setItem(PRESET_STORAGE_KEY, preset)
  } catch {
    // El sonido seguirá sonando durante esta sesión.
  }

  return preset
}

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
function getSaturationCurve(drive) {
  const key = drive.toFixed(2)
  const cached = saturationCurves.get(key)
  if (cached) return cached

  const samples = 2048
  const curve = new Float32Array(samples)

  for (let index = 0; index < samples; index += 1) {
    const x = (index * 2) / (samples - 1) - 1
    curve[index] = Math.tanh(x * drive) / Math.tanh(drive)
  }

  saturationCurves.set(key, curve)
  return curve
}

function releaseNodes(nodes, delayMs) {
  window.setTimeout(() => {
    for (const node of nodes) {
      try {
        node.disconnect()
      } catch {
        // El nodo ya estaba desconectado.
      }
    }
  }, delayMs)
}

/**
 * Reproduce el zumbido elegido. Devuelve true si el navegador pudo
 * programarlo.
 */
export function playNudgeSound(presetId = getNudgeSoundPresetId()) {
  try {
    const context = getAudioContext()
    if (!context) return false

    if (context.state !== 'running') {
      context.resume().catch(() => {})
    }

    const preset =
      PRESET_SYNTH[presetId] ?? PRESET_SYNTH[DEFAULT_PRESET_ID]
    const start = context.currentTime + 0.01
    const duration = preset.duration
    const master = getNudgeBus(context)
    const nodes = []

    // Envolvente general con ataque casi instantáneo y caída corta.
    const envelope = context.createGain()
    envelope.gain.setValueAtTime(0.0001, start)
    envelope.gain.exponentialRampToValueAtTime(1, start + 0.012)
    envelope.gain.setValueAtTime(1, start + duration - 0.12)
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)

    // Ráfaga de pulsos: el LFO cuadrado modula la amplitud para crear el
    // característico "brrr" mecánico del zumbido.
    const pulse = context.createGain()
    pulse.gain.setValueAtTime(preset.pulse.base, start)

    const lfo = context.createOscillator()
    const lfoDepth = context.createGain()
    lfo.type = 'square'
    lfo.frequency.setValueAtTime(preset.pulse.rate, start)
    lfoDepth.gain.value = preset.pulse.depth
    lfo.connect(lfoDepth)
    lfoDepth.connect(pulse.gain)

    // Segundo pulso más rápido: añade mordida y hace el zumbido más claro.
    const grit = context.createOscillator()
    const gritDepth = context.createGain()
    grit.type = 'square'
    grit.frequency.setValueAtTime(preset.pulse.gritRate, start)
    gritDepth.gain.value = preset.pulse.gritDepth
    grit.connect(gritDepth)
    gritDepth.connect(pulse.gain)

    // Filtros: quitamos el barro grave y recortamos el filo más estridente.
    const highPass = context.createBiquadFilter()
    highPass.type = 'highpass'
    highPass.frequency.value = preset.highpass
    highPass.Q.value = 0.7

    const lowPass = context.createBiquadFilter()
    lowPass.type = 'lowpass'
    lowPass.frequency.value = preset.lowpass
    lowPass.Q.value = 0.9

    // Saturador: sube la energía percibida y evita picos descontrolados.
    const shaper = context.createWaveShaper()
    shaper.curve = getSaturationCurve(preset.drive)
    shaper.oversample = '4x'

    const toneGain = context.createGain()
    toneGain.gain.value = preset.toneGain

    const oscillators = []

    // Barrido de frecuencia opcional para la sirena.
    let sweepLfo = null
    if (preset.sweep) {
      sweepLfo = context.createOscillator()
      sweepLfo.type = 'sine'
      sweepLfo.frequency.value = preset.sweep.rate
      oscillators.push(sweepLfo)
    }

    for (const voice of preset.voices) {
      const oscillator = context.createOscillator()
      const voiceGain = context.createGain()

      oscillator.type = voice.type
      oscillator.frequency.setValueAtTime(voice.from, start)
      oscillator.frequency.setValueAtTime(
        voice.from,
        start + duration * 0.78,
      )
      oscillator.frequency.linearRampToValueAtTime(
        voice.to,
        start + duration,
      )

      if (voice.detune) oscillator.detune.value = voice.detune

      voiceGain.gain.value = voice.gain

      if (sweepLfo) {
        const sweepDepth = context.createGain()
        sweepDepth.gain.value = voice.from * preset.sweep.depth
        sweepLfo.connect(sweepDepth)
        sweepDepth.connect(oscillator.frequency)
        nodes.push(sweepDepth)
      }

      oscillator.connect(voiceGain)
      voiceGain.connect(toneGain)

      oscillators.push(oscillator)
      nodes.push(voiceGain)
    }

    toneGain.connect(pulse)
    pulse.connect(envelope)
    envelope.connect(highPass)
    highPass.connect(lowPass)
    lowPass.connect(shaper)
    shaper.connect(master)

    oscillators.push(lfo, grit)

    for (const oscillator of oscillators) {
      oscillator.start(start)
      oscillator.stop(start + duration + 0.02)
    }

    // Libera los nodos cuando termine el sonido.
    releaseNodes(
      [
        ...oscillators,
        lfoDepth,
        gritDepth,
        pulse,
        toneGain,
        envelope,
        highPass,
        lowPass,
        shaper,
        ...nodes,
      ],
      (duration + 0.2) * 1000,
    )

    return true
  } catch {
    // Si el navegador bloquea el audio, el zumbido sigue con la vibración.
    return false
  }
}
