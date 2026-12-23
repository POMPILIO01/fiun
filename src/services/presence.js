import { getSupabase } from '../config/supabase'
import { getServerNow } from './serverClock'
import {
  normalizePresenceState,
  PRESENCE_ACTIVE,
  PRESENCE_HEARTBEAT_MS,
  PRESENCE_OFFLINE,
} from '../utils/presence'

/**
 * Cola mínima de latidos de presencia.
 *
 * Solo se envía una petición a la vez y el estado más reciente sustituye a los
 * pendientes: si la app pasa a segundo plano mientras hay un latido en vuelo,
 * el siguiente envío es `background` sin acumular peticiones. En primer plano
 * el heartbeat se repite cada 20 s; en segundo plano se detiene por completo.
 */
let inFlight = null
let queued = null
let lastSent = { userId: '', state: '', at: 0 }
let listeners = new Set()

export function subscribeToOwnPresence(listener) {
  if (typeof listener !== 'function') return () => {}
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function emitOwnPresence(payload) {
  for (const listener of listeners) {
    try {
      listener(payload)
    } catch {
      // Un consumidor con error no bloquea el latido.
    }
  }
}

async function pushPresence(userId, state) {
  if (!userId) return null

  const client = await getSupabase().catch(() => null)
  if (!client) return null

  let presenceState = state
  let lastSeenAt = new Date(getServerNow()).toISOString()

  const { data, error } = await client.rpc('touch_presence', {
    p_state: state,
  })

  if (error) {
    // Compatibilidad si la migración todavía no está aplicada en el entorno.
    const fallback = await client
      .from('profiles')
      .update({
        presence_state: state,
        last_seen_at: lastSeenAt,
      })
      .eq('id', userId)
      .select('presence_state, last_seen_at')
      .maybeSingle()

    if (fallback.error) throw fallback.error

    if (fallback.data) {
      presenceState = normalizePresenceState(fallback.data.presence_state) ?? state
      lastSeenAt = fallback.data.last_seen_at ?? lastSeenAt
    }
  } else {
    const row = Array.isArray(data) ? data[0] : data
    if (row) {
      presenceState = normalizePresenceState(row.presence_state) ?? state
      lastSeenAt = row.last_seen_at ?? lastSeenAt
    }
  }

  lastSent = { userId, state: presenceState, at: Date.now() }
  const payload = { userId, state: presenceState, lastSeenAt }
  emitOwnPresence(payload)
  return payload
}

/**
 * Envía el estado de presencia propio con deduplicado y cola de un solo
 * elemento. Devuelve la promesa del envío más reciente.
 */
export function syncOwnPresence(userId, nextState) {
  if (!userId) return Promise.resolve(null)

  const state = normalizePresenceState(nextState) ?? PRESENCE_OFFLINE
  queued = { userId, state }

  if (inFlight) return inFlight

  inFlight = (async () => {
    let result = null

    try {
      while (queued) {
        const job = queued
        queued = null

        // Evita repetir el mismo latido activo si ya se envió hace un instante.
        const now = Date.now()
        if (
          job.state === PRESENCE_ACTIVE &&
          lastSent.userId === job.userId &&
          lastSent.state === PRESENCE_ACTIVE &&
          now - lastSent.at < PRESENCE_HEARTBEAT_MS - 3000
        ) {
          continue
        }

        try {
          result = await pushPresence(job.userId, job.state)
        } catch {
          // Sin red o sin permisos: se reintentará en el próximo heartbeat o
          // al recuperar el foco. No se muestra error al usuario.
        }
      }
    } finally {
      inFlight = null
    }

    return result
  })()

  return inFlight
}

/** Marca la sesión como cerrada antes de un cierre de sesión explícito. */
export function markOwnPresenceOffline(userId) {
  if (!userId) return Promise.resolve(null)
  return syncOwnPresence(userId, PRESENCE_OFFLINE).catch(() => null)
}
