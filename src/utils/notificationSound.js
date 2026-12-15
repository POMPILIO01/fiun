/**
 * Sonidos de notificación de mensajes de Fiun.
 *
 * Independiente por completo del sonido de zumbido: usa su propia clave de
 * almacenamiento, su propio preset por defecto y su propia precarga única en
 * memoria. El tono por defecto es un MP3 ligero (~8 KB, 0,6 s, mono) incluido
 * en la app; al elegir otro preset se libera el anterior para no mantener dos
 * audios cargados en teléfonos de gama baja.
 */

import { getAudioContext } from './nudgeSound'

export const NOTIFICATION_SOUND_PRESETS = [
  {
    id: 'fiun',
    name: 'Aviso Fiun',
    description: 'El nuevo tono de notificación de Fiun, claro y breve.',
    asset: 'sounds/notificacion-fiun.mp3',
  },
  {
    id: 'bip',
    name: 'Bip clásico',
    description: 'El bip doble de mensajes de siempre, generado por código.',
  },
]

const DEFAULT_PRESET_ID = 'fiun'
const PRESET_STORAGE_KEY = 'fiun-notification-sound'

let activeSound = null

function getAudioAssetUrl(preset) {
  if (!preset?.asset || typeof document === 'undefined') return ''

  try {
    return new URL(preset.asset, document.baseURI).href
  } catch {
    return ''
  }
}

/** Devuelve el preset guardado o el tono por defecto si no hay ninguno válido. */
export function getNotificationSoundPreset(id = getNotificationSoundPresetId()) {
  return (
    NOTIFICATION_SOUND_PRESETS.find((preset) => preset.id === id) ??
    NOTIFICATION_SOUND_PRESETS[0]
  )
}

export function getNotificationSoundPresetId() {
  try {
    const stored = window.localStorage.getItem(PRESET_STORAGE_KEY)

    if (
      stored &&
      NOTIFICATION_SOUND_PRESETS.some((preset) => preset.id === stored)
    ) {
      return stored
    }
  } catch {
    // Sin localStorage (modo privado): usamos el tono por defecto.
  }

  return DEFAULT_PRESET_ID
}

/** Guarda el tono elegido. Devuelve el id realmente aplicado. */
export function setNotificationSoundPresetId(id) {
  const preset = getNotificationSoundPreset(id).id

  try {
    window.localStorage.setItem(PRESET_STORAGE_KEY, preset)
  } catch {
    // El sonido seguirá funcionando durante esta sesión.
  }

  // Al cambiar de tono se libera el anterior y se precarga solo el nuevo.
  preloadNotificationSound(preset)

  return preset
}

/** Bip doble sintetizado: respaldo y preset "Bip clásico". */
function playSynthNotificationSound() {
  try {
    const context = getAudioContext()
    if (!context) return false

    if (context.state !== 'running') {
      context.resume().catch(() => {})
    }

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

    return true
  } catch {
    return false
  }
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
}

/** Libera por completo el sonido de notificación activo. */
export function releaseNotificationSound() {
  const entry = activeSound
  activeSound = null
  disposeSoundEntry(entry)
}

function startEntryPlayback(entry) {
  if (!entry || entry.disposed || activeSound !== entry) return false

  if (entry.mode === 'synth') return playSynthNotificationSound()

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
        // Si el navegador bloquea el elemento de audio, usamos el bip sintetizado.
        playSynthNotificationSound()
      })
    }

    return true
  } catch {
    return playSynthNotificationSound()
  }
}

/**
 * Precarga el archivo del tono activo sin bloquear el hilo principal. Solo
 * existe una entrada activa en memoria: al cambiar de tono se libera la
 * anterior antes de cargar la nueva.
 */
export function preloadNotificationSound(id = getNotificationSoundPresetId()) {
  const preset = getNotificationSoundPreset(id)

  if (activeSound && activeSound.id === preset.id) {
    return activeSound.readyPromise ?? Promise.resolve(true)
  }

  releaseNotificationSound()

  const entry = {
    id: preset.id,
    audio: null,
    mode: 'loading',
    pendingPlay: false,
    fallbackTried: false,
    disposed: false,
    readyPromise: null,
  }
  activeSound = entry

  const assetUrl = getAudioAssetUrl(preset)

  if (!assetUrl) {
    entry.mode = 'synth'
    entry.readyPromise = Promise.resolve(true)

    if (entry.pendingPlay) {
      entry.pendingPlay = false
      playSynthNotificationSound()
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
        playSynthNotificationSound()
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
 * Reproduce el tono de notificación activo usando el audio ya precargado.
 * Devuelve true si pudo iniciar la reproducción en este mismo instante.
 */
export function playNotificationSound(id = getNotificationSoundPresetId()) {
  try {
    const preset = getNotificationSoundPreset(id)

    if (activeSound && activeSound.id === preset.id) {
      if (activeSound.mode === 'audio') return startEntryPlayback(activeSound)
      if (activeSound.mode === 'synth') return playSynthNotificationSound()
      activeSound.pendingPlay = true
      return false
    }

    preloadNotificationSound(preset.id)

    if (activeSound && activeSound.id === preset.id) {
      if (activeSound.mode === 'audio') return startEntryPlayback(activeSound)
      if (activeSound.mode === 'synth') return playSynthNotificationSound()
      activeSound.pendingPlay = true
      return false
    }

    return playSynthNotificationSound()
  } catch {
    return playSynthNotificationSound()
  }
}
