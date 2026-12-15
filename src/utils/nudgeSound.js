/**
 * Sonido de zumbido para Fiun.
 *
 * Solo existe el sonido por defecto: un MP3 ligero (~12 KB, 0,9 s, mono)
 * incluido en la app, pensado para teléfonos de gama baja. Se precarga en
 * memoria con `preload="auto"` y, si el audio falla, usa un sintetizador
 * mínimo de respaldo con el mismo carácter fuerte del zumbido clásico.
 */

const DEFAULT_ASSET = 'sounds/zumbido-fiun.mp3'

let audioContext = null
let audioKeepAlive = null
let nudgeBus = null
let unlockInstalled = false
let activeSound = null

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

/** URL absoluta del MP3 de zumbido incluido en la app. */
function getDefaultAssetUrl() {
  if (typeof document === 'undefined') return ''

  try {
    return new URL(DEFAULT_ASSET, document.baseURI).href
  } catch {
    return ''
  }
}

// ---------- Respaldo sintetizado (solo sonido por defecto) ----------

const FALLBACK_SYNTH = {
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
}

const saturationCurves = new Map()

/** Cadena master del zumbido: ganancia alta y compresor para no saturar. */
function createNudgeMaster(context) {
  const master = context.createGain()
  const compressor = context.createDynamicsCompressor()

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

function scheduleNudgeGraph(context, master, start) {
  const preset = FALLBACK_SYNTH
  const duration = preset.duration
  const nodes = []

  const envelope = context.createGain()
  envelope.gain.setValueAtTime(0.0001, start)
  envelope.gain.exponentialRampToValueAtTime(1, start + 0.012)
  envelope.gain.setValueAtTime(1, start + duration - 0.12)
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)

  const pulse = context.createGain()
  pulse.gain.setValueAtTime(preset.pulse.base, start)

  const lfo = context.createOscillator()
  const lfoDepth = context.createGain()
  lfo.type = 'square'
  lfo.frequency.setValueAtTime(preset.pulse.rate, start)
  lfoDepth.gain.value = preset.pulse.depth
  lfo.connect(lfoDepth)
  lfoDepth.connect(pulse.gain)

  const grit = context.createOscillator()
  const gritDepth = context.createGain()
  grit.type = 'square'
  grit.frequency.setValueAtTime(preset.pulse.gritRate, start)
  gritDepth.gain.value = preset.pulse.gritDepth
  grit.connect(gritDepth)
  gritDepth.connect(pulse.gain)

  const highPass = context.createBiquadFilter()
  highPass.type = 'highpass'
  highPass.frequency.value = preset.highpass
  highPass.Q.value = 0.7

  const lowPass = context.createBiquadFilter()
  lowPass.type = 'lowpass'
  lowPass.frequency.value = preset.lowpass
  lowPass.Q.value = 0.9

  const shaper = context.createWaveShaper()
  shaper.curve = getSaturationCurve(preset.drive)
  shaper.oversample = '4x'

  const toneGain = context.createGain()
  toneGain.gain.value = preset.toneGain

  const oscillators = []

  for (const voice of preset.voices) {
    const oscillator = context.createOscillator()
    const voiceGain = context.createGain()

    oscillator.type = voice.type
    oscillator.frequency.setValueAtTime(voice.from, start)
    oscillator.frequency.setValueAtTime(voice.from, start + duration * 0.78)
    oscillator.frequency.linearRampToValueAtTime(voice.to, start + duration)

    if (voice.detune) oscillator.detune.value = voice.detune

    voiceGain.gain.value = voice.gain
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
function playSynthNudgeSound() {
  try {
    const context = getAudioContext()
    if (!context) return false

    if (context.state !== 'running') {
      context.resume().catch(() => {})
    }

    const start = context.currentTime + 0.01
    const master = getNudgeBus(context)
    const { duration, nodes } = scheduleNudgeGraph(context, master, start)

    releaseNodes(nodes, (duration + 0.2) * 1000)

    return true
  } catch {
    // Si el navegador bloquea el audio, el zumbido sigue con la vibración.
    return false
  }
}

// ---------- Precarga única del sonido por defecto en memoria ----------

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
}

/** Libera por completo el sonido de zumbido precargado. */
export function releaseNudgeSound() {
  const entry = activeSound
  activeSound = null
  disposeSoundEntry(entry)
}

function startEntryPlayback(entry) {
  if (!entry || entry.disposed || activeSound !== entry) return false

  if (entry.mode === 'synth') return playSynthNudgeSound()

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
        playSynthNudgeSound()
      })
    }

    return true
  } catch {
    return playSynthNudgeSound()
  }
}

/**
 * Precarga en memoria únicamente el MP3 por defecto con `preload="auto"`.
 * Si el archivo falla, queda listo el sintetizador de respaldo.
 */
export function preloadNudgeSound() {
  if (activeSound) {
    return activeSound.readyPromise ?? Promise.resolve(true)
  }

  const entry = {
    audio: null,
    mode: 'loading',
    pendingPlay: false,
    fallbackTried: false,
    disposed: false,
    readyPromise: null,
  }
  activeSound = entry

  const assetUrl = getDefaultAssetUrl()

  if (!assetUrl) {
    entry.mode = 'synth'
    entry.readyPromise = Promise.resolve(true)

    if (entry.pendingPlay) {
      entry.pendingPlay = false
      playSynthNudgeSound()
    }

    return entry.readyPromise
  }

  entry.readyPromise = new Promise((resolve) => {
    if (entry.disposed || activeSound !== entry) {
      resolve(false)
      return
    }

    const audio = new Audio()
    audio.preload = 'auto'
    audio.setAttribute('preload', 'auto')
    audio.playsInline = true
    audio.src = assetUrl
    entry.mode = 'audio'
    entry.audio = audio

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
        playSynthNudgeSound()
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

  return entry.readyPromise
}

/**
 * Reproduce el zumbido por defecto usando el audio ya precargado. Devuelve
 * true si pudo iniciar la reproducción en este mismo instante.
 */
export function playNudgeSound() {
  try {
    if (!activeSound) preloadNudgeSound()

    if (activeSound) {
      if (activeSound.mode === 'audio') return startEntryPlayback(activeSound)
      if (activeSound.mode === 'synth') return playSynthNudgeSound()

      activeSound.pendingPlay = true
      return false
    }

    return playSynthNudgeSound()
  } catch {
    return playSynthNudgeSound()
  }
}
