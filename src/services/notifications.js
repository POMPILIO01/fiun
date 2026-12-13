import { supabase } from '../config/supabase'

export const ACTIVITY_NOTIFICATION_COLUMNS = `
  id,
  recipient_id,
  actor_id,
  kind,
  status_id,
  body,
  created_at,
  actor:profiles!activity_notifications_actor_id_fkey(
    full_name, username, avatar_url
  )
`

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
    createdAt: row.created_at,
  }
}

/** Trae un aviso concreto con el perfil de quien reaccionó. */
export async function fetchActivityNotification(id) {
  if (!supabase || !id) return null

  const { data, error } = await supabase
    .from('activity_notifications')
    .select(ACTIVITY_NOTIFICATION_COLUMNS)
    .eq('id', id)
    .maybeSingle()

  if (error) throw error
  return mapActivityNotification(data)
}

/** Texto que se muestra en el aviso de actividad. */
export function activityNotificationMessage(notification) {
  const actorName = notification?.actorName || 'Alguien'
  const body = String(notification?.body ?? '').trim()

  if (notification?.kind === 'status_like') {
    return `${actorName} le gustó tu estado`
  }

  if (notification?.kind === 'status_funny') {
    return `${actorName} se divirtió con tu estado`
  }

  if (notification?.kind === 'status_comment') {
    return body
      ? `${actorName} comentó tu estado: “${body}”`
      : `${actorName} comentó tu estado`
  }

  return `${actorName} interactuó con tu estado`
}

/** Escucha reacciones y comentarios nuevos sobre los estados propios. */
export function subscribeToActivityNotifications(
  userId,
  { onInsert, onStatus } = {},
) {
  if (!supabase || !userId) return null

  let channel = supabase.channel(`fiun-activity-${userId}`)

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
  if (supabase && channel) supabase.removeChannel(channel)
}
