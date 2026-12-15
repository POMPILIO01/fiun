/**
 * Sonidos de zumbido para Fiun.
 *
 * El sonido por defecto es un MP3 ligero (~12 KB, 0,9 s, mono) incluido en la app, pensado
 * para teléfonos de gama baja: se precarga solo ese archivo en cuanto arranca
 * la app y se libera al elegir otro. Los demás presets se generan por código
 * con un diseño inspirado en el "nudge" de los mensajeros clásicos: una base
 * grave de sierra y cuadrada, una ráfaga rápida de pulsos, armónicos altos
 * para que se oiga nítido en el altavoz del teléfono y una saturación suave
 * que lo mantiene fuerte sin distorsionar.
 */

export const NUDGE_SOUND_PRESETS = [
  {
    id: 'classic',
    name: 'Zumbido Fiun',
    description: 'El nuevo sonido de zumbido de Fiun, fuerte y nítido.',
    asset: 'sounds/zumbido-fiun.mp3',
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

/** Devuelve el preset guardado o el sonido por defecto si no hay ninguno válido. */
export function getNudgeSoundPreset(id = getNudgeSoundPresetId()) {
  return (
    NUDGE_SOUND_PRESETS.find((preset) => preset.id === id) ??
    NUDGE_SOUND_PRESETS[0]
  )
}

/** URL absoluta del archivo de audio público del preset (si lo tiene). */
function getPresetAssetUrl(preset) {
  if (!preset?.asset || typeof document === 'undefined') return ''

  try {
    return new URL(preset.asset, document.baseURI).href
  } catch {
    return ''
  }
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
    // Sin localStorage (modo privado): usamos el sonido por defecto.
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

  // Al cambiar de sonido se libera el anterior y se deja precargado solo el
  // nuevo, para que el siguiente zumbido suene al instante sin cargar los diez.
  preloadNudgeSound(preset)

  return preset
}

/** Cadena master del zumbido: ganancia alta y compresor para no saturar. */
function createNudgeMaster(context) {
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

  return master
}

function getNudgeBus(context) {
  if (nudgeBus && nudgeBus.context === context) return nudgeBus.output

  const output = createNudgeMaster(context)
  nudgeBus = { context, output }
  return output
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

/** Programa el grafo del zumbido sobre un contexto (real u offline). */
function scheduleNudgeGraph(context, master, preset, start) {
  const duration = preset.duration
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
    oscillator.frequency.setValueAtTime(voice.from, start + duration * 0.78)
    oscillator.frequency.linearRampToValueAtTime(voice.to, start + duration)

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

  return {
    duration,
    nodes: [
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
  }
}

/** Sintetizador en tiempo real de respaldo si el audio precargado falla. */
function playSynthNudgeSound(presetId = getNudgeSoundPresetId()) {
  try {
    const context = getAudioContext()
    if (!context) return false

    if (context.state !== 'running') {
      context.resume().catch(() => {})
    }

    const preset = PRESET_SYNTH[presetId] ?? PRESET_SYNTH[DEFAULT_PRESET_ID]
    const start = context.currentTime + 0.01
    const master = getNudgeBus(context)
    const { duration, nodes } = scheduleNudgeGraph(
      context,
      master,
      preset,
      start,
    )

    // Libera los nodos cuando termine el sonido.
    releaseNodes(nodes, (duration + 0.2) * 1000)

    return true
  } catch {
    // Si el navegador bloquea el audio, el zumbido sigue con la vibración.
    return false
  }
}

// ---------- Precarga inteligente: un solo sonido activo en RAM ----------

const OFFLINE_SAMPLE_RATE = 22050

let activeSound = null

function getOfflineAudioCtor() {
  if (typeof window === 'undefined') return null
  return window.OfflineAudioContext || window.webkitOfflineAudioContext || null
}

/** Codifica un AudioBuffer mono como WAV PCM 16 bits (buffer muy ligero). */
function encodeWav(audioBuffer) {
  const samples = audioBuffer.getChannelData(0)
  const bytesPerSample = 2
  const dataSize = samples.length * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const writeText = (offset, text) => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index))
    }
  }

  writeText(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, audioBuffer.sampleRate, true)
  view.setUint32(28, audioBuffer.sampleRate * bytesPerSample, true)
  view.setUint16(32, bytesPerSample, true)
  view.setUint16(34, 16, true)
  writeText(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let index = 0; index < samples.length; index += 1) {
    let sample = samples[index]
    if (!Number.isFinite(sample)) sample = 0
    if (sample > 1) sample = 1
    else if (sample < -1) sample = -1
    view.setInt16(
      offset,
      Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff),
      true,
    )
    offset += bytesPerSample
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

/** Renderiza solo el preset elegido a un WAV ligero, listo para precargar. */
async function renderNudgeWav(preset) {
  const OfflineCtor = getOfflineAudioCtor()
  if (!OfflineCtor) return null

  try {
    const duration = preset.duration + 0.04
    const frameCount = Math.max(1, Math.ceil(duration * OFFLINE_SAMPLE_RATE))
    const context = new OfflineCtor(1, frameCount, OFFLINE_SAMPLE_RATE)
    const master = createNudgeMaster(context)

    scheduleNudgeGraph(context, master, preset, 0)

    const rendered = await context.startRendering()
    return encodeWav(rendered)
  } catch {
    return null
  }
}

/**
 * Precarga el archivo de audio del preset activo sin tocar el hilo principal:
 * el WebView carga y decodifica el MP3 en segundo plano con `preload="auto"`.
 * Si el archivo falla, el preset usa su sintetizador de respaldo.
 */
function preloadAssetSound(entry, url) {
  return new Promise((resolve) => {
    if (entry.disposed || activeSound !== entry) {
      resolve(false)
      return
    }

    const audio = new Audio()
    audio.preload = 'auto'
    audio.setAttribute('preload', 'auto')
    audio.playsInline = true
    audio.src = url
    entry.mode = 'audio'
    entry.audio = audio
    entry.url = null

    let settled = false
    const finish = (ready) => {
      if (settled) return
      settled = true
      resolve(ready)
    }

    const handleError = () => {
      if (entry.disposed || activeSound !== entry) {
        finish(false)
        return
      }

      entry.mode = 'synth'
      finish(false)

      if (entry.pendingPlay) {
        entry.pendingPlay = false
        playSynthNudgeSound(entry.id)
      }
    }

    audio.addEventListener('error', handleError, { once: true })
    audio.addEventListener('loadeddata', () => finish(true), { once: true })

    try {
      audio.load()
    } catch {
      // La carga arranca igualmente al reproducir.
    }

    if (entry.pendingPlay) {
      entry.pendingPlay = false
      startEntryPlayback(entry)
    }
  })
}

function disposeSoundEntry(entry) {
  if (!entry) return
  entry.disposed = true
  entry.pendingPlay = false

  const audio = entry.audio
  entry.audio = null
  if (audio) {
    try {
      audio.pause()
    } catch {
      // El elemento ya estaba pausado.
    }
    try {
      audio.removeAttribute('src')
      audio.load()
    } catch {
      // El WebView ya liberó el recurso.
    }
  }

  if (entry.url) {
    try {
      URL.revokeObjectURL(entry.url)
    } catch {
      // El objeto URL ya estaba revocado.
    }
    entry.url = null
  }
}

/** Libera por completo el sonido activo (audio, buffer y blob URL). */
export function releaseNudgeSound() {
  const entry = activeSound
  activeSound = null
  disposeSoundEntry(entry)
}

function startEntryPlayback(entry) {
  if (!entry || entry.disposed || activeSound !== entry) return false

  if (entry.mode === 'synth') return playSynthNudgeSound(entry.id)

  const audio = entry.audio
  if (!audio || entry.mode !== 'audio') return false

  try {
    audio.pause()
    audio.currentTime = 0
    entry.fallbackTried = false
    const playback = audio.play()

    if (playback && typeof playback.catch === 'function') {
      playback.catch(() => {
        if (entry.disposed || activeSound !== entry) return
        if (entry.fallbackTried) return
        entry.fallbackTried = true
        // Si el navegador bloquea el elemento de audio, sintetizamos al vuelo.
        playSynthNudgeSound(entry.id)
      })
    }

    return true
  } catch {
    try {
      return playSynthNudgeSound(entry.id)
    } catch {
      return false
    }
  }
}

/**
 * Deja precargado únicamente el sonido indicado (o el elegido actualmente).
 * Si había otro activo, lo libera antes: nunca hay dos sonidos en memoria.
 */
export function preloadNudgeSound(presetId = getNudgeSoundPresetId()) {
  const preset = getNudgeSoundPreset(presetId)

  if (activeSound && activeSound.id === preset.id) {
    return activeSound.readyPromise ?? Promise.resolve(true)
  }

  releaseNudgeSound()

  const synthPreset = PRESET_SYNTH[preset.id] ?? PRESET_SYNTH[DEFAULT_PRESET_ID]
  const entry = {
    id: preset.id,
    audio: null,
    url: null,
    mode: 'loading',
    pendingPlay: false,
    fallbackTried: false,
    disposed: false,
    readyPromise: null,
  }
  activeSound = entry

  const assetUrl = getPresetAssetUrl(preset)

  if (assetUrl) {
    // Sonido incluido en la app: un solo elemento de audio ligero, sin
    // renderizar nada en el hilo principal.
    entry.readyPromise = preloadAssetSound(entry, assetUrl)
    return entry.readyPromise
  }

  entry.readyPromise = renderNudgeWav(synthPreset)
    .then((blob) => {
      if (entry.disposed || activeSound !== entry) return false

      if (!blob) {
        entry.mode = 'synth'
        if (entry.pendingPlay) {
          entry.pendingPlay = false
          playSynthNudgeSound(entry.id)
        }
        return false
      }

      let url = ''
      try {
        url = URL.createObjectURL(blob)
      } catch {
        entry.mode = 'synth'
        if (entry.pendingPlay) {
          entry.pendingPlay = false
          playSynthNudgeSound(entry.id)
        }
        return false
      }

      if (entry.disposed || activeSound !== entry) {
        URL.revokeObjectURL(url)
        return false
      }

      const audio = new Audio()
      audio.preload = 'auto'
      audio.setAttribute('preload', 'auto')
      audio.playsInline = true
      audio.src = url
      entry.mode = 'audio'
      entry.audio = audio
      entry.url = url

      const handleError = () => {
        if (entry.disposed || activeSound !== entry) return
        entry.mode = 'synth'
        if (entry.pendingPlay) {
          entry.pendingPlay = false
          playSynthNudgeSound(entry.id)
        }
      }

      audio.addEventListener('error', handleError, { once: true })

      try {
        audio.load()
      } catch {
        // La carga arranca igualmente al reproducir.
      }

      if (entry.pendingPlay) {
        entry.pendingPlay = false
        startEntryPlayback(entry)
      }

      return true
    })
    .catch(() => {
      if (entry.disposed || activeSound !== entry) return false
      entry.mode = 'synth'
      if (entry.pendingPlay) {
        entry.pendingPlay = false
        playSynthNudgeSound(entry.id)
      }
      return false
    })

  return entry.readyPromise
}

/**
 * Reproduce el zumbido elegido usando el audio ya precargado. Devuelve true si
 * pudo iniciar la reproducción en este mismo instante.
 */
export function playNudgeSound(presetId = getNudgeSoundPresetId()) {
  try {
    const preset = getNudgeSoundPreset(presetId)

    if (activeSound && activeSound.id === preset.id) {
      if (activeSound.mode === 'audio') return startEntryPlayback(activeSound)
      if (activeSound.mode === 'synth') return playSynthNudgeSound(activeSound.id)

      activeSound.pendingPlay = true
      return false
    }

    preloadNudgeSound(preset.id)
    if (activeSound && activeSound.id === preset.id) {
      if (activeSound.mode === 'audio') return startEntryPlayback(activeSound)
      if (activeSound.mode === 'synth') {
        return playSynthNudgeSound(activeSound.id)
      }
      activeSound.pendingPlay = true
    } else {
      return playSynthNudgeSound(preset.id)
    }
    return false
  } catch {
    return playSynthNudgeSound(presetId)
  }
}
