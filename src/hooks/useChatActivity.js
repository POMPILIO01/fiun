import { useCallback, useEffect, useRef, useState } from 'react'
import { getSupabase } from '../config/supabase'

// Eventos efímeros por conversación (Supabase Realtime Broadcast).
// No escriben en tablas: si se pierde un evento, el estado caduca solo.
const TYPING_EVENT = 'typing'
const RECORDING_EVENT = 'recording'
const TYPING_THROTTLE_MS = 1100
const RECORDING_HEARTBEAT_MS = 1400
const REMOTE_ACTIVITY_TIMEOUT_MS = 3500

function createLocalState() {
  return {
    typing: { desired: false, sent: false, lastSentAt: 0, timer: 0 },
    recording: { desired: false, sent: false, lastSentAt: 0, timer: 0 },
  }
}

function clearTimer(state) {
  if (!state.timer) return
  window.clearTimeout(state.timer)
  state.timer = 0
}

/**
 * Indicador efímero de «escribiendo…» y «grabando nota de voz…» entre los
 * participantes de un chat. Usa un único canal Broadcast por conversación y
 * limpia el estado al enviar, cancelar, borrar el texto, pasar a segundo plano
 * o al caducar (~3,5 s sin eventos nuevos del otro dispositivo).
 */
export default function useChatActivity({
  conversationId,
  currentUserId,
  peerId,
  enabled = true,
}) {
  const [remoteActivity, setRemoteActivity] = useState(null)
  const localRef = useRef(createLocalState())

  const syncRef = useRef(() => {})
  const idsRef = useRef({ currentUserId, peerId })

  const remoteTimerRef = useRef(0)
  const remoteTypeRef = useRef(null)

  const clearRemoteTimer = useCallback(() => {
    if (!remoteTimerRef.current) return
    window.clearTimeout(remoteTimerRef.current)
    remoteTimerRef.current = 0
  }, [])

  const clearRemote = useCallback(() => {
    clearRemoteTimer()
    if (remoteTypeRef.current !== null) {
      remoteTypeRef.current = null
      setRemoteActivity(null)
    }
  }, [clearRemoteTimer])

  const setTypingActive = useCallback((active) => {
    const state = localRef.current.typing
    state.desired = Boolean(active)
    syncRef.current?.(TYPING_EVENT, state.desired)
  }, [])

  const setRecordingActive = useCallback((active) => {
    const state = localRef.current.recording
    const next = Boolean(active)
    if (state.desired === next) return
    state.desired = next
    syncRef.current?.(RECORDING_EVENT, next)
  }, [])

  useEffect(() => {
    const topic =
      conversationId && currentUserId && peerId
        ? `fiun-chat-activity-${conversationId}`
        : ''

    if (!enabled || !topic) {
      syncRef.current = () => {}
      clearRemote()
      return undefined
    }

    let active = true
    let client = null
    let channel = null
    let ready = false
    idsRef.current = { currentUserId, peerId }

    const states = localRef.current
    for (const type of [TYPING_EVENT, RECORDING_EVENT]) {
      clearTimer(states[type])
      states[type].desired = false
      states[type].sent = false
      states[type].lastSentAt = 0
    }
    clearRemote()

    function emit(type, isActive) {
      if (!ready || !channel) return false
      try {
        const result = channel.send({
          type: 'broadcast',
          event: type,
          payload: {
            userId: idsRef.current.currentUserId,
            active: Boolean(isActive),
          },
        })
        Promise.resolve(result).catch(() => {})
        return true
      } catch {
        return false
      }
    }

    function scheduleRecordingHeartbeat() {
      const state = states.recording
      clearTimer(state)
      if (
        !state.desired ||
        !ready ||
        document.visibilityState === 'hidden'
      ) {
        return
      }
      state.timer = window.setTimeout(() => {
        state.timer = 0
        if (
          !state.desired ||
          !ready ||
          document.visibilityState === 'hidden'
        ) {
          return
        }
        if (emit(RECORDING_EVENT, true)) {
          state.sent = true
          state.lastSentAt = Date.now()
        }
        scheduleRecordingHeartbeat()
      }, RECORDING_HEARTBEAT_MS)
    }

    function applyLocal(type, isActive) {
      const state = states[type]
      clearTimer(state)

      if (!isActive) {
        if (state.sent) emit(type, false)
        state.sent = false
        state.lastSentAt = 0
        return
      }

      if (document.visibilityState === 'hidden') return

      const now = Date.now()
      if (!state.sent || now - state.lastSentAt >= TYPING_THROTTLE_MS) {
        if (emit(type, true)) {
          state.sent = true
          state.lastSentAt = now
        }
      } else if (type === TYPING_EVENT) {
        state.timer = window.setTimeout(() => {
          state.timer = 0
          if (
            !state.desired ||
            !ready ||
            document.visibilityState === 'hidden'
          ) {
            return
          }
          if (emit(TYPING_EVENT, true)) {
            state.sent = true
            state.lastSentAt = Date.now()
          }
        }, TYPING_THROTTLE_MS - (now - state.lastSentAt))
      }

      if (type === RECORDING_EVENT && state.desired) {
        scheduleRecordingHeartbeat()
      }
    }

    function handleIncoming(type, message) {
      const payload = message?.payload
      const { currentUserId: selfId, peerId: expectedPeerId } = idsRef.current
      if (!payload) return
      if (!expectedPeerId || payload.userId !== expectedPeerId) return
      if (!selfId || payload.userId === selfId) return
      if (document.visibilityState === 'hidden') return

      if (payload.active) {
        remoteTypeRef.current = type
        setRemoteActivity(type)
        clearRemoteTimer()
        remoteTimerRef.current = window.setTimeout(() => {
          remoteTimerRef.current = 0
          if (remoteTypeRef.current !== type) return
          remoteTypeRef.current = null
          setRemoteActivity(null)
        }, REMOTE_ACTIVITY_TIMEOUT_MS)
        return
      }

      if (remoteTypeRef.current === type) clearRemote()
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        states.typing.desired = false
        for (const type of [TYPING_EVENT, RECORDING_EVENT]) {
          const state = states[type]
          clearTimer(state)
          if (state.sent) emit(type, false)
          state.sent = false
          state.lastSentAt = 0
        }
        clearRemote()
        return
      }

      if (!ready) return
      for (const type of [TYPING_EVENT, RECORDING_EVENT]) {
        if (states[type].desired) applyLocal(type, true)
      }
    }

    syncRef.current = applyLocal
    document.addEventListener('visibilitychange', handleVisibilityChange)

    getSupabase()
      .then(async (supabase) => {
        if (!active || !supabase) return
        client = supabase

        // Si quedó un canal del mismo tema cerrándose, se retira antes de
        // crear el nuevo para no reutilizar una suscripción zombi.
        const realtimeTopic = `realtime:${topic}`
        const existing = client
          .getChannels()
          .find((item) => item.topic === realtimeTopic)
        if (existing) {
          try {
            await client.removeChannel(existing)
          } catch {
            // La limpieza anterior puede haber terminado ya.
          }
        }
        if (!active) return

        channel = client.channel(topic, {
          config: {
            broadcast: { self: false, ack: false },
          },
        })
        channel
          .on('broadcast', { event: TYPING_EVENT }, (message) =>
            handleIncoming(TYPING_EVENT, message),
          )
          .on('broadcast', { event: RECORDING_EVENT }, (message) =>
            handleIncoming(RECORDING_EVENT, message),
          )
          .subscribe((status) => {
            if (!active) return
            if (status === 'SUBSCRIBED') {
              ready = true
              for (const type of [TYPING_EVENT, RECORDING_EVENT]) {
                const state = states[type]
                if (
                  state.desired &&
                  document.visibilityState !== 'hidden'
                ) {
                  applyLocal(type, true)
                }
              }
              return
            }
            if (
              status === 'CHANNEL_ERROR' ||
              status === 'TIMED_OUT' ||
              status === 'CLOSED'
            ) {
              ready = false
            }
          })
      })
      .catch(() => {})

    return () => {
      active = false
      syncRef.current = () => {}
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      clearRemoteTimer()
      if (remoteTypeRef.current !== null) {
        remoteTypeRef.current = null
        setRemoteActivity(null)
      }

      for (const type of [TYPING_EVENT, RECORDING_EVENT]) {
        const state = states[type]
        clearTimer(state)
        if (ready && state.sent) emit(type, false)
        state.desired = false
        state.sent = false
        state.lastSentAt = 0
      }

      ready = false
      const closing = channel
      channel = null
      if (closing && client) {
        Promise.resolve(client.removeChannel(closing)).catch(() => {})
      }
    }
  }, [
    clearRemote,
    clearRemoteTimer,
    conversationId,
    currentUserId,
    enabled,
    peerId,
  ])

  return {
    remoteActivity,
    setTypingActive,
    setRecordingActive,
  }
}
