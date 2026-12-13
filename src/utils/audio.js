/**
 * Utilidades para las notas de voz del chat.
 *
 * MediaRecorder no está disponible en todos los WebView y cada navegador
 * prefiere un contenedor distinto. Aquí elegimos el primer formato soportado y
 * mantenemos una extensión coherente con el MIME real del archivo.
 */

const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
  'audio/x-m4a',
  'audio/mpeg',
]

export const MAX_AUDIO_RECORDING_MS = 120000

export function canRecordAudio() {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.getUserMedia &&
      typeof window !== 'undefined' &&
      typeof window.MediaRecorder !== 'undefined',
  )
}

export function pickAudioMimeType() {
  if (typeof window === 'undefined' || !window.MediaRecorder) return ''

  if (typeof window.MediaRecorder.isTypeSupported !== 'function') {
    return ''
  }

  return (
    AUDIO_MIME_CANDIDATES.find((type) =>
      window.MediaRecorder.isTypeSupported(type),
    ) ?? ''
  )
}

export function baseAudioMimeType(mimeType) {
  const base = String(mimeType ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()

  return base || 'audio/webm'
}

export function audioFileExtension(mimeType) {
  const base = baseAudioMimeType(mimeType)

  if (base.includes('mp4') || base.includes('m4a')) return 'm4a'
  if (base.includes('ogg') || base.includes('opus')) return 'ogg'
  if (base.includes('mpeg') || base.includes('mp3')) return 'mp3'
  if (base.includes('wav')) return 'wav'
  if (base.includes('aac')) return 'aac'
  if (base.includes('3gpp')) return '3gp'
  return 'webm'
}

/** Formato compacto para duraciones: 0:07, 1:24. */
export function formatAudioTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const minutes = Math.floor(total / 60)
  const rest = total % 60

  return `${minutes}:${String(rest).padStart(2, '0')}`
}

export function audioDurationSeconds(durationMs) {
  return Math.max(0, (Number(durationMs) || 0) / 1000)
}
