import { getSupabase, getSupabaseSync } from '../config/supabase'

// Las reacciones a estados viven ahora como mensajes `status_reaction` dentro
// del chat del contacto. En la bandeja de actividad solo quedan los
// comentarios; los tipos antiguos de reacción se ignoran aunque lleguen de una
// fila vieja para no duplicar contactos.
export const STATUS_ACTIVITY_KINDS = ['status_comment']

export const LEGACY_STATUS_REACTION_KINDS = [
  'status_like',
  'status_love',
  'status_funny',
  'status_wow',
]

export const ACTIVITY_NOTIFICATION_COLUMNS = `
  id,
  recipient_id,
  actor_id,
  kind,
  status_id,
  body,
  read_at,
  created_at,
  actor:profiles!activity_notifications_actor_id_fkey(
    full_name, username, avatar_url
  )
`

export function isStatusActivityKind(kind) {
  return STATUS_ACTIVITY_KINDS.includes(kind)
}

export function mapActivityNotification(row) {
  if (!row?.id) return null

  const actor = row.actor ?? null

  return {
    id: row.id,
    actorId: row.actor_id,
    actorName: actor?.full_name?.trim() || actor?.username || 'Alguien',
    actorPhoto: actor?.avatar_url ?? '',
    kind: row.kind,
    body: row.body ?? '',
    statusId: row.status_id,
    readAt: row.read_at ?? null,
    createdAt: row.created_at,
  }
}

/** Trae un aviso concreto con el perfil de quien reaccionó. */
export async function fetchActivityNotification(id) {
  const client = await getSupabase()
  if (!client || !id) return null

  const { data, error } = await client
    .from('activity_notifications')
    .select(ACTIVITY_NOTIFICATION_COLUMNS)
    .eq('id', id)
    .maybeSingle()

  if (error) throw error
  return mapActivityNotification(data)
}

/** Avisos de reacciones y comentarios recibidos, del más reciente al más viejo. */
export async function fetchActivityNotifications(userId) {
  const client = await getSupabase()
  if (!client || !userId) return []

  const { data, error } = await client
    .from('activity_notifications')
    .select(ACTIVITY_NOTIFICATION_COLUMNS)
    .eq('recipient_id', userId)
    .in('kind', STATUS_ACTIVITY_KINDS)
    .order('created_at', { ascending: false })
    .limit(60)

  if (error) throw error
  return (data ?? []).map(mapActivityNotification).filter(Boolean)
}

/** Marca como leído un aviso de la bandeja. */
export async function markActivityNotificationRead(id) {
  const client = await getSupabase()
  if (!client || !id) return

  const { error } = await client
    .from('activity_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
    .is('read_at', null)

  if (error) throw error
}

/** Marca como leídos todos los avisos pendientes del usuario. */
export async function markAllActivityNotificationsRead(userId) {
  const client = await getSupabase()
  if (!client || !userId) return

  const { error } = await client
    .from('activity_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('recipient_id', userId)
    .is('read_at', null)

  if (error) throw error
}

/** Acción realizada sobre el estado, sin el nombre de quien la hizo. */
export function activityNotificationBody(notification) {
  const body = String(notification?.body ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  const preview = body.length > 160 ? `${body.slice(0, 157)}…` : body

  if (notification?.kind === 'status_like') {
    return 'reaccionó a tu publicación con 👍 Me gusta'
  }

  if (notification?.kind === 'status_love') {
    return 'reaccionó a tu publicación con ❤️ Me encanta'
  }

  if (notification?.kind === 'status_funny') {
    return 'reaccionó a tu publicación con 😂 Me divierte'
  }

  if (notification?.kind === 'status_wow') {
    return 'reaccionó a tu publicación con 😮 Me sorprende'
  }

  if (notification?.kind === 'status_comment') {
    return preview
      ? `comentó tu estado: “${preview}”`
      : 'comentó tu estado'
  }

  if (notification?.kind === 'follow_request') {
    return 'te envió una solicitud de seguimiento'
  }

  return 'interactuó con tu estado'
}

/** Texto que se muestra en el aviso de actividad y en la bandeja. */
export function activityNotificationMessage(notification) {
  const actorName = notification?.actorName || 'Alguien'
  return `${actorName} ${activityNotificationBody(notification)}`
}

/** Escucha avisos nuevos: reacciones, comentarios y solicitudes de seguimiento. */
export async function subscribeToActivityNotifications(
  userId,
  { onInsert, onStatus } = {},
) {
  const client = await getSupabase()
  if (!client || !userId) return null

  let channel = client.channel(`fiun-activity-${userId}`)

  channel = channel.on(
    'postgres_changes',
    {
      event: 'INSERT',
      schema: 'public',
      table: 'activity_notifications',
      filter: `recipient_id=eq.${userId}`,
    },
    (payload) => {
      if (payload?.new?.id) onInsert?.(payload.new)
    },
  )

  return channel.subscribe((status, error) => {
    onStatus?.(status, error)
  })
}

export function unsubscribeFromActivityNotifications(channel) {
  const client = getSupabaseSync()
  if (client && channel) client.removeChannel(channel)
}
