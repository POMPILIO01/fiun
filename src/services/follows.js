import { supabase } from '../config/supabase'
import { PROFILE_COLUMNS } from './social'

/**
 * Relaciones de seguimiento de Fiun.
 *
 * Seguir a alguien crea una solicitud pendiente. Solo cuando la otra persona
 * la acepta existe una conexión real: chat con recibos, zumbidos y estados.
 * Mientras tanto los mensajes recibidos se muestran aparte, en «Vetado».
 */

export const FOLLOW_FIELDS = `
  id,
  requester_id,
  target_id,
  status,
  created_at,
  responded_at,
  requester:profiles!follows_requester_id_fkey(${PROFILE_COLUMNS}),
  target:profiles!follows_target_id_fkey(${PROFILE_COLUMNS})
`

export const CONNECTION = {
  accepted: 'accepted',
  pendingOut: 'pending_out',
  pendingIn: 'pending_in',
  rejected: 'rejected',
  none: 'none',
}

function requireSupabase() {
  if (!supabase) throw new Error('Supabase no está configurado.')
  return supabase
}

function edgeProfiles(edge) {
  return {
    requester: edge.requester ?? null,
    target: edge.target ?? null,
  }
}

/**
 * Devuelve el grafo de seguimiento del usuario:
 *  - edges: filas completas con ambos perfiles.
 *  - stateByUserId: Map id → { state, requestId, direction }.
 *  - accepted: perfiles con los que hay conexión aceptada.
 *  - requests: solicitudes recibidas pendientes.
 *  - outgoing: solicitudes enviadas pendientes.
 */
export async function fetchFollowGraph(me) {
  if (!supabase || !me) {
    return {
      edges: [],
      stateByUserId: new Map(),
      accepted: [],
      requests: [],
      outgoing: [],
    }
  }

  const { data, error } = await supabase
    .from('follows')
    .select(FOLLOW_FIELDS)
    .or(`requester_id.eq.${me},target_id.eq.${me}`)

  if (error) throw error

  const edges = data ?? []
  const stateByUserId = new Map()
  const acceptedById = new Map()
  const requests = []
  const outgoing = []

  const rank = {
    accepted: 5,
    pending_out: 4,
    pending_in: 3,
    rejected: 2,
    none: 1,
  }

  function remember(otherId, next) {
    if (!otherId) return
    const current = stateByUserId.get(otherId)

    if (!current || rank[next.state] > rank[current.state]) {
      stateByUserId.set(otherId, next)
    }
  }

  for (const edge of edges) {
    const { requester, target } = edgeProfiles(edge)
    const isMine = edge.requester_id === me
    const other = isMine ? target : requester
    const otherId = isMine ? edge.target_id : edge.requester_id

    if (!otherId) continue

    if (edge.status === 'accepted') {
      remember(otherId, { state: CONNECTION.accepted, requestId: null, edgeId: edge.id })
      if (other) acceptedById.set(otherId, other)
      continue
    }

    if (edge.status === 'pending') {
      if (isMine) {
        remember(otherId, {
          state: CONNECTION.pendingOut,
          requestId: edge.id,
          edgeId: edge.id,
        })
        if (other) {
          outgoing.push({
            id: edge.id,
            profile: other,
            createdAt: edge.created_at,
          })
        }
      } else {
        remember(otherId, {
          state: CONNECTION.pendingIn,
          requestId: edge.id,
          edgeId: edge.id,
        })
        if (other) {
          requests.push({
            id: edge.id,
            profile: other,
            createdAt: edge.created_at,
          })
        }
      }
      continue
    }

    remember(otherId, {
      state: CONNECTION.rejected,
      requestId: edge.id,
      edgeId: edge.id,
    })
  }

  requests.sort(
    (first, second) =>
      new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime(),
  )

  return {
    edges,
    stateByUserId,
    accepted: [...acceptedById.values()],
    requests,
    outgoing,
  }
}

/** Envía una solicitud de seguimiento (o crea la conexión si es mutua). */
export async function requestFollow(targetId) {
  const client = requireSupabase()
  const { data, error } = await client.rpc('fiun_request_follow', {
    p_target: targetId,
  })

  if (error) throw error
  return typeof data === 'string' ? data : CONNECTION.pendingOut
}

/** Acepta o rechaza una solicitud recibida. */
export async function respondFollowRequest(requestId, accept) {
  const client = requireSupabase()
  const { data, error } = await client.rpc('fiun_respond_follow', {
    p_request: requestId,
    p_accept: Boolean(accept),
  })

  if (error) throw error
  return typeof data === 'string' ? data : accept ? 'accepted' : 'rejected'
}

/** Rompe la conexión con otra persona en ambos sentidos. */
export async function unfollowUser(otherId) {
  const client = requireSupabase()
  const { error } = await client.rpc('fiun_unfollow', {
    p_other: otherId,
  })

  if (error) throw error
}

/** Escucha cambios en solicitudes y conexiones del usuario. */
export function subscribeToFollows(userId, { onChange, onStatus } = {}) {
  if (!supabase || !userId) return null

  return supabase
    .channel(`fiun-follows-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'follows' },
      () => onChange?.(),
    )
    .subscribe((status, error) => onStatus?.(status, error))
}

export function unsubscribeFromFollows(channel) {
  if (supabase && channel) supabase.removeChannel(channel)
}
