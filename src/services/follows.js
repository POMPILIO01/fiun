import { getSupabase, getSupabaseSync } from '../config/supabase'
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

async function requireSupabase() {
  const client = await getSupabase()
  if (!client) throw new Error('Supabase no está configurado.')
  return client
}

function edgeProfiles(edge) {
  return {
    requester: edge.requester ?? null,
    target: edge.target ?? null,
  }
}

/**
 * Personas que la cuenta bloqueó. Si la tabla todavía no existe en algún
 * entorno, el resto de la app sigue funcionando sin bloqueos.
 */
async function fetchBlockedProfiles(me) {
  try {
    const client = await getSupabase()
    if (!client) return { profiles: [], ids: new Set() }

    const { data: rows, error } = await client
      .from('follow_blocks')
      .select('blocked_id')
      .eq('owner_id', me)

    if (error) return { profiles: [], ids: new Set() }

    const ids = [
      ...new Set(
        (rows ?? [])
          .map((row) => row.blocked_id)
          .filter((id) => typeof id === 'string' && id),
      ),
    ]

    if (ids.length === 0) return { profiles: [], ids: new Set() }

    const { data: profiles, error: profileError } = await client
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .in('id', ids)

    if (profileError) {
      return {
        profiles: ids.map((id) => ({ id, profile: null })),
        ids: new Set(ids),
      }
    }

    const byId = new Map(
      (profiles ?? []).map((profile) => [profile.id, profile]),
    )

    return {
      profiles: ids.map((id) => ({ id, profile: byId.get(id) ?? null })),
      ids: new Set(ids),
    }
  } catch {
    return { profiles: [], ids: new Set() }
  }
}

/**
 * Devuelve el grafo de seguimiento del usuario:
 *  - edges: filas completas con ambos perfiles.
 *  - stateByUserId: Map id → { state, requestId, direction }.
 *  - accepted: perfiles con los que hay conexión aceptada.
 *  - requests: solicitudes recibidas pendientes.
 *  - outgoing: solicitudes enviadas pendientes.
 *  - blocked: personas bloqueadas por esta cuenta.
 *  - blockedIds: Set con sus identificadores.
 */
export async function fetchFollowGraph(me) {
  const client = await getSupabase()
  if (!client || !me) {
    return {
      edges: [],
      stateByUserId: new Map(),
      accepted: [],
      requests: [],
      outgoing: [],
      blocked: [],
      blockedIds: new Set(),
    }
  }

  const [{ data, error }, blocked] = await Promise.all([
    client
      .from('follows')
      .select(FOLLOW_FIELDS)
      .or(`requester_id.eq.${me},target_id.eq.${me}`),
    fetchBlockedProfiles(me),
  ])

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
      remember(otherId, {
        state: CONNECTION.accepted,
        requestId: null,
        edgeId: edge.id,
        direction: null,
        profile: other,
      })
      if (other) acceptedById.set(otherId, other)
      continue
    }

    if (edge.status === 'pending') {
      if (isMine) {
        remember(otherId, {
          state: CONNECTION.pendingOut,
          requestId: edge.id,
          edgeId: edge.id,
          direction: 'out',
          profile: other,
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
          direction: 'in',
          profile: other,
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
      direction: isMine ? 'out' : 'in',
      profile: other,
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
    blocked: blocked.profiles,
    blockedIds: blocked.ids,
  }
}

/** Envía una solicitud de seguimiento (o crea la conexión si es mutua). */
export async function requestFollow(targetId) {
  const client = await requireSupabase()
  const { data, error } = await client.rpc('fiun_request_follow', {
    p_target: targetId,
  })

  if (error) throw error
  return typeof data === 'string' ? data : CONNECTION.pendingOut
}

/** Acepta o rechaza una solicitud recibida. */
export async function respondFollowRequest(requestId, accept) {
  const client = await requireSupabase()
  const { data, error } = await client.rpc('fiun_respond_follow', {
    p_request: requestId,
    p_accept: Boolean(accept),
  })

  if (error) throw error
  return typeof data === 'string' ? data : accept ? 'accepted' : 'rejected'
}

/**
 * Vuelve a aceptar una solicitud que antes se rechazó. Solo la persona que la
 * recibió puede hacerlo; sirve para poder arrepentirse desde «Vetados».
 */
export async function acceptFollowAgain(otherId) {
  const client = await requireSupabase()
  const { data, error } = await client.rpc('fiun_accept_follow', {
    p_other: otherId,
  })

  if (error) throw error
  return typeof data === 'string' ? data : CONNECTION.accepted
}

/**
 * Elimina definitivamente cualquier relación con otra persona, incluida una
 * solicitud rechazada que ya no se quiere recuperar. A diferencia de
 * `unfollowUser`, borra también las solicitudes recibidas en estado rechazado.
 */
export async function deleteFollowForever(otherId) {
  const client = await requireSupabase()
  const { data, error } = await client.rpc('fiun_delete_follow', {
    p_other: otherId,
  })

  if (error) throw error
  return data ?? null
}

/** Rompe la conexión con otra persona en ambos sentidos. */
export async function unfollowUser(otherId) {
  const client = await requireSupabase()
  const { error } = await client.rpc('fiun_unfollow', {
    p_other: otherId,
  })

  if (error) throw error
}

/**
 * Bloquea a otra persona: rompe la conexión existente y le impide volver a
 * enviar una solicitud de seguimiento.
 */
export async function blockUser(otherId) {
  const client = await requireSupabase()
  const { error } = await client.rpc('fiun_block_user', {
    p_other: otherId,
  })

  if (error) throw error
}

/**
 * Quita el bloqueo. Devuelve true si se restauró la conexión aceptada que
 * existía antes de bloquear; false si solo se libera para nuevas solicitudes.
 */
export async function unblockUser(otherId) {
  const client = await requireSupabase()
  const { data, error } = await client.rpc('fiun_unblock_user', {
    p_other: otherId,
  })

  if (error) throw error
  return data === true
}

/** Escucha cambios en solicitudes y conexiones del usuario. */
export async function subscribeToFollows(userId, { onChange, onStatus } = {}) {
  const client = await getSupabase()
  if (!client || !userId) return null

  return client
    .channel(`fiun-follows-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'follows' },
      () => onChange?.(),
    )
    .subscribe((status, error) => onStatus?.(status, error))
}

export function unsubscribeFromFollows(channel) {
  const client = getSupabaseSync()
  if (client && channel) client.removeChannel(channel)
}
