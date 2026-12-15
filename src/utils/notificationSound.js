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
    isDefault: true,
  },
  {
    id: 'campana-cristalina',
    name: 'Campana cristalina',
    description: 'Dragon Studio · Campana de aviso.',
    asset: 'sounds/notificaciones/campana-cristalina.mp3',
  },
  {
    id: 'campana-clasica',
    name: 'Campana clásica',
    description: 'Freesound Community · Campana.',
    asset: 'sounds/notificaciones/campana-clasica.mp3',
  },
  {
    id: 'campanilla',
    name: 'Campanilla',
    description: 'Olivia Parker · Alerta tipo chime.',
    asset: 'sounds/notificaciones/campanilla.mp3',
  },
  {
    id: 'timbre',
    name: 'Timbre de puerta',
    description: 'Timbre clásico de aviso.',
    asset: 'sounds/notificaciones/timbre.mp3',
  },
  {
    id: 'aviso-dragon',
    name: 'Aviso Dragon Studio',
    description: 'Dragon Studio · Tono de notificación.',
    asset: 'sounds/notificaciones/aviso-dragon.mp3',
  },
  {
    id: 'aviso-loverespect',
    name: 'Aviso Loverespect',
    description: 'Free Palestine · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-loverespect.mp3',
  },
  {
    id: 'aviso-07',
    name: 'Aviso 07',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-07.mp3',
  },
  {
    id: 'aviso-08',
    name: 'Aviso 08',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-08.mp3',
  },
  {
    id: 'aviso-09',
    name: 'Aviso 09',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-09.mp3',
  },
  {
    id: 'aviso-013',
    name: 'Aviso 013',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-013.mp3',
  },
  {
    id: 'aviso-014',
    name: 'Aviso 014',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-014.mp3',
  },
  {
    id: 'aviso-015',
    name: 'Aviso 015',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-015.mp3',
  },
  {
    id: 'aviso-020',
    name: 'Aviso 020',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-020.mp3',
  },
  {
    id: 'aviso-029',
    name: 'Aviso 029',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-029.mp3',
  },
  {
    id: 'aviso-033',
    name: 'Aviso 033',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-033.mp3',
  },
  {
    id: 'aviso-046',
    name: 'Aviso 046',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-046.mp3',
  },
  {
    id: 'aviso-047',
    name: 'Aviso 047',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-047.mp3',
  },
  {
    id: 'aviso-054',
    name: 'Aviso 054',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-054.mp3',
  },
  {
    id: 'aviso-055',
    name: 'Aviso 055',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-055.mp3',
  },
  {
    id: 'aviso-059',
    name: 'Aviso 059',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-059.mp3',
  },
  {
    id: 'aviso-062',
    name: 'Aviso 062',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-062.mp3',
  },
  {
    id: 'aviso-064',
    name: 'Aviso 064',
    description: 'Universfield · Aviso breve.',
    asset: 'sounds/notificaciones/aviso-064.mp3',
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
function playSynthNotificationSound(volumeScale = 1) {
  try {
    const context = getAudioContext()
    if (!context) return false
    const scale = Math.min(1, Math.max(0.05, Number(volumeScale) || 1))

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
      gain.gain.exponentialRampToValueAtTime(
        0.34 * scale,
        start + offset + 0.01,
      )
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

function startEntryPlayback(entry, volumeScale = 1) {
  if (!entry || entry.disposed || activeSound !== entry) return false
  const scale = Math.min(1, Math.max(0.05, Number(volumeScale) || 1))

  if (entry.mode === 'synth') return playSynthNotificationSound(scale)

  const audio = entry.audio
  if (!audio || entry.mode !== 'audio') return false

  try {
    audio.pause()
    audio.currentTime = 0
    audio.volume = scale
    entry.fallbackTried = false
    const playback = audio.play()

    if (playback && typeof playback.catch === 'function') {
      playback.catch(() => {
        if (entry.disposed || activeSound !== entry) return
        if (entry.fallbackTried) return
        entry.fallbackTried = true
        // Si el navegador bloquea el elemento de audio, usamos el bip sintetizado.
        playSynthNotificationSound(scale)
      })
    }

    return true
  } catch {
    return playSynthNotificationSound(scale)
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
    pendingVolume: 1,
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
      playSynthNotificationSound(entry.pendingVolume)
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
        playSynthNotificationSound(entry.pendingVolume)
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
      startEntryPlayback(entry, entry.pendingVolume)
    }
  })

  return entry.readyPromise
}

/**
 * Reproduce el tono de notificación activo usando el audio ya precargado.
 * `volumeScale` permite un aviso más suave cuando ya se está dentro del chat.
 * Devuelve true si pudo iniciar la reproducción en este mismo instante.
 */
export function playNotificationSound(
  id = getNotificationSoundPresetId(),
  volumeScale = 1,
) {
  try {
    const preset = getNotificationSoundPreset(id)
    const volume = Math.min(1, Math.max(0.05, Number(volumeScale) || 1))

    if (activeSound && activeSound.id === preset.id) {
      if (activeSound.mode === 'audio') {
        return startEntryPlayback(activeSound, volume)
      }
      if (activeSound.mode === 'synth') {
        return playSynthNotificationSound(volume)
      }
      activeSound.pendingPlay = true
      activeSound.pendingVolume = volume
      return false
    }

    preloadNotificationSound(preset.id)

    if (activeSound && activeSound.id === preset.id) {
      if (activeSound.mode === 'audio') {
        return startEntryPlayback(activeSound, volume)
      }
      if (activeSound.mode === 'synth') {
        return playSynthNotificationSound(volume)
      }
      activeSound.pendingPlay = true
      activeSound.pendingVolume = volume
      return false
    }

    return playSynthNotificationSound(volume)
  } catch {
    return playSynthNotificationSound(volumeScale)
  }
}
