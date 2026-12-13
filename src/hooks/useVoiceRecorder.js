import { useCallback, useEffect, useRef, useState } from 'react'
import {
  audioFileExtension,
  baseAudioMimeType,
  canRecordAudio,
  MAX_AUDIO_RECORDING_MS,
  pickAudioMimeType,
} from '../utils/audio'

const MIN_AUDIO_MS = 500
const MIN_AUDIO_BYTES = 900

function permissionMessage(error) {
  const name = String(error?.name ?? '')

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Permiso de micrófono denegado. Actívalo en los ajustes del navegador o de la app para grabar notas de voz.'
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No se encontró un micrófono conectado en este dispositivo.'
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'El micrófono está siendo usado por otra app. Ciérrala e inténtalo de nuevo.'
  }

  if (name === 'OverconstrainedError') {
    return 'El micrófono no admite la configuración solicitada.'
  }

  return (
    String(error?.message ?? '') ||
    'No se pudo acceder al micrófono. Inténtalo de nuevo.'
  )
}

/**
 * Grabadora de notas de voz con estados controlados:
 * idle → requesting → recording → processing → preview/sending.
 */
export default function useVoiceRecorder({ onSend, onError } = {}) {
  const [status, setStatus] = useState('idle')
  const [elapsedMs, setElapsedMs] = useState(0)
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')

  const streamRef = useRef(null)
  const recorderRef = useRef(null)
  const chunksRef = useRef([])
  const startedAtRef = useRef(0)
  const sendAfterRef = useRef(false)
  const discardRef = useRef(false)
  const attemptRef = useRef(0)
  const draftRef = useRef(null)
  const onSendRef = useRef(onSend)
  const onErrorRef = useRef(onError)

  useEffect(() => {
    onSendRef.current = onSend
    onErrorRef.current = onError
  }, [onError, onSend])

  const reportError = useCallback((message) => {
    setError(message)
    onErrorRef.current?.(message)
  }, [])

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => {
      try {
        track.stop()
      } catch {
        // Liberación best-effort.
      }
    })
    streamRef.current = null
  }, [])

  const revokeDraft = useCallback(() => {
    if (draftRef.current?.url) {
      URL.revokeObjectURL(draftRef.current.url)
    }
    draftRef.current = null
    setDraft(null)
  }, [])

  const resetToIdle = useCallback(
    ({ keepError = false } = {}) => {
      releaseStream()
      recorderRef.current = null
      chunksRef.current = []
      startedAtRef.current = 0
      sendAfterRef.current = false
      discardRef.current = false
      setElapsedMs(0)
      setStatus('idle')
      if (!keepError) setError('')
    },
    [releaseStream],
  )

  const deliver = useCallback(
    async (file, durationMs) => {
      setStatus('sending')
      let sent = false

      try {
        sent = Boolean(await onSendRef.current?.(file, durationMs))
      } catch {
        sent = false
      }

      if (sent) {
        revokeDraft()
        resetToIdle()
        return true
      }

      setStatus('preview')
      reportError('No se pudo enviar la nota de voz. Puedes reintentarlo.')
      return false
    },
    [reportError, resetToIdle, revokeDraft],
  )

  const prepareDraft = useCallback(
    (file, durationMs) => {
      revokeDraft()
      const next = {
        file,
        durationMs,
        url: URL.createObjectURL(file),
      }
      draftRef.current = next
      setDraft(next)
      return next
    },
    [revokeDraft],
  )

  const sendDraft = useCallback(async () => {
    const current = draftRef.current
    if (!current || status === 'sending') return false

    const sent = await deliver(current.file, current.durationMs)
    if (!sent) {
      // Conserva la vista previa para que se pueda reintentar.
      draftRef.current = current
      setDraft(current)
    }
    return sent
  }, [deliver, status])

  const finishRecording = useCallback(
    async () => {
      const recorder = recorderRef.current
      const durationMs = Math.min(
        MAX_AUDIO_RECORDING_MS,
        Math.max(0, Math.round(performance.now() - startedAtRef.current)),
      )
      const mimeType = baseAudioMimeType(
        recorder?.mimeType || chunksRef.current[0]?.type || 'audio/webm',
      )
      const blob = new Blob(chunksRef.current, { type: mimeType })
      const wasDiscarded = discardRef.current
      const shouldSend = sendAfterRef.current

      recorderRef.current = null
      chunksRef.current = []
      releaseStream()

      if (wasDiscarded) {
        resetToIdle()
        return
      }

      if (blob.size < MIN_AUDIO_BYTES || durationMs < MIN_AUDIO_MS) {
        resetToIdle()
        reportError(
          'La nota de voz es demasiado corta. Mantén pulsado un momento más para grabar.',
        )
        return
      }

      const file = new File(
        [blob],
        `nota-voz-${Date.now()}.${audioFileExtension(mimeType)}`,
        { type: mimeType },
      )

      if (shouldSend) {
        const sent = await deliver(file, durationMs)
        if (!sent) prepareDraft(file, durationMs)
        return
      }

      prepareDraft(file, durationMs)
      setStatus('preview')
    },
    [deliver, prepareDraft, releaseStream, reportError, resetToIdle],
  )

  const stop = useCallback(
    (options = {}) => {
      if (status === 'requesting') {
        attemptRef.current += 1
        releaseStream()
        resetToIdle()
        return
      }

      if (status !== 'recording') return

      sendAfterRef.current = Boolean(options.sendAfter)
      discardRef.current = Boolean(options.discard)
      setStatus('processing')

      const recorder = recorderRef.current
      try {
        if (recorder && recorder.state !== 'inactive') recorder.stop()
        else finishRecording()
      } catch {
        releaseStream()
        resetToIdle()
        reportError('No se pudo finalizar la grabación. Inténtalo de nuevo.')
      }
    },
    [finishRecording, releaseStream, reportError, resetToIdle, status],
  )

  const cancel = useCallback(() => {
    attemptRef.current += 1

    if (status === 'recording') {
      discardRef.current = true
      sendAfterRef.current = false
      setStatus('processing')
      try {
        if (recorderRef.current?.state !== 'inactive') {
          recorderRef.current?.stop()
        } else {
          resetToIdle()
        }
      } catch {
        resetToIdle()
      }
      return
    }

    if (status === 'requesting') {
      releaseStream()
      resetToIdle()
      return
    }

    if (status === 'preview' || status === 'idle') {
      revokeDraft()
      resetToIdle()
    }
  }, [
    releaseStream,
    resetToIdle,
    revokeDraft,
    status,
  ])

  const start = useCallback(async () => {
    if (status === 'recording' || status === 'requesting') return
    if (status === 'processing' || status === 'sending') return

    setError('')

    if (!canRecordAudio()) {
      reportError(
        'Este navegador no permite grabar audio. Prueba con Chrome, Edge o desde la app de Android.',
      )
      return
    }

    revokeDraft()
    discardRef.current = false
    sendAfterRef.current = false
    chunksRef.current = []
    setElapsedMs(0)
    setStatus('requesting')

    const attempt = attemptRef.current + 1
    attemptRef.current = attempt

    let stream

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
    } catch (getUserMediaError) {
      if (attemptRef.current !== attempt) return
      setStatus('idle')
      reportError(permissionMessage(getUserMediaError))
      return
    }

    if (attemptRef.current !== attempt) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }

    streamRef.current = stream

    const preferredMime = pickAudioMimeType()
    let recorder

    try {
      recorder = preferredMime
        ? new window.MediaRecorder(stream, { mimeType: preferredMime })
        : new window.MediaRecorder(stream)
    } catch {
      try {
        recorder = new window.MediaRecorder(stream)
      } catch {
        releaseStream()
        resetToIdle()
        reportError(
          'Tu navegador no puede generar un formato de audio compatible. Inténtalo desde Chrome o la app de Android.',
        )
        return
      }
    }

    recorderRef.current = recorder
    chunksRef.current = []
    startedAtRef.current = performance.now()

    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunksRef.current.push(event.data)
    }

    recorder.onerror = () => {
      releaseStream()
      resetToIdle()
      reportError('La grabación se interrumpió. Inténtalo de nuevo.')
    }

    recorder.onstop = () => {
      void finishRecording()
    }

    try {
      recorder.start(250)
      setStatus('recording')
    } catch {
      releaseStream()
      resetToIdle()
      reportError('No se pudo iniciar la grabación de audio.')
    }
  }, [
    finishRecording,
    releaseStream,
    reportError,
    resetToIdle,
    revokeDraft,
    status,
  ])

  const discard = useCallback(() => {
    revokeDraft()
    resetToIdle()
  }, [resetToIdle, revokeDraft])

  const clearError = useCallback(() => setError(''), [])

  // Cronómetro visible y tope de duración. Al llegar al máximo se detiene y
  // queda la vista previa, nunca se pierde el audio grabado.
  useEffect(() => {
    if (status !== 'recording') return undefined

    const interval = window.setInterval(() => {
      const next = Math.min(
        MAX_AUDIO_RECORDING_MS,
        Math.max(0, performance.now() - startedAtRef.current),
      )
      setElapsedMs(next)

      if (next >= MAX_AUDIO_RECORDING_MS) {
        window.clearInterval(interval)
        stop({ sendAfter: false })
      }
    }, 200)

    return () => window.clearInterval(interval)
  }, [status, stop])

  useEffect(
    () => () => {
      attemptRef.current += 1
      releaseStream()
      const recorder = recorderRef.current
      if (recorder) {
        recorder.onstop = null
        recorder.onerror = null
        try {
          if (recorder.state !== 'inactive') recorder.stop()
        } catch {
          // El componente ya se está desmontando.
        }
      }
      if (draftRef.current?.url) URL.revokeObjectURL(draftRef.current.url)
    },
    [releaseStream],
  )

  return {
    status,
    elapsedMs,
    draft,
    error,
    start,
    stop,
    cancel,
    sendNow: () => stop({ sendAfter: true }),
    sendDraft,
    discard,
    clearError,
  }
}
