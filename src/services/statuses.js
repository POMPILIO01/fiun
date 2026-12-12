import { supabase } from '../config/supabase'
import { STATUS_TTL_HOURS } from '../config/statusConfig'

const STATUS_COLUMNS = `
  id,
  profile_id,
  body,
  media_url,
  background,
  created_at,
  expires_at,
  author:profiles!statuses_profile_id_fkey(
    id, username, full_name, avatar_url
  )
`

export function mapStatusRow(row) {
  if (!row?.id || !row.profile_id) return null

  const author = row.author ?? null
  const name =
    author?.full_name?.trim() || author?.username || 'Usuario de Fiun'

  return {
    id: row.id,
    userId: row.profile_id,
    storeId: row.profile_id,
    author: name,
    name,
    photo: author?.avatar_url ?? '',
    emoji: '💬',
    accent: row.background || '#0b6fd1',
    image: row.media_url || null,
    imageAlt: `Estado de ${name}`,
    text: row.body,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }
}

/** Estados activos de todo Fiun (los expirados del propio usuario también). */
export async function fetchStatuses() {
  if (!supabase) return []

  const { data, error } = await supabase
    .from('statuses')
    .select(STATUS_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(80)

  if (error) throw error

  return (data ?? []).map(mapStatusRow).filter(Boolean)
}

/** Publica un estado de texto durante 24 horas. */
export async function createStatus(userId, text) {
  if (!supabase || !userId) throw new Error('Necesitas iniciar sesión.')

  const body = String(text ?? '').trim()
  if (!body) throw new Error('Escribe algo antes de publicar tu estado.')

  const { data, error } = await supabase
    .from('statuses')
    .insert({ profile_id: userId, body })
    .select(STATUS_COLUMNS)
    .single()

  if (error) throw error

  return mapStatusRow(data)
}

/** Escucha publicaciones de estados en tiempo real. */
export function subscribeToStatuses(onChange) {
  if (!supabase) return null

  return supabase
    .channel('fiun-statuses')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'statuses' },
      () => onChange?.(),
    )
    .subscribe()
}

export function unsubscribeFromStatuses(channel) {
  if (supabase && channel) supabase.removeChannel(channel)
}

export const STATUS_MAX_AGE_MS = STATUS_TTL_HOURS * 60 * 60 * 1000
