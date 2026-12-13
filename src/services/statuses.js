import { supabase } from '../config/supabase'
import {
  DEFAULT_STATUS_BG_COLOR,
  normalizeStatusBackground,
} from '../config/statusPalettes'
import { STATUS_TTL_HOURS } from '../config/statusConfig'

const STATUS_COLUMNS = `
  id,
  profile_id,
  body,
  media_url,
  media_type,
  media_duration_ms,
  background,
  bg_color,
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
  const mediaType =
    row.media_type || (row.media_url ? 'image' : 'text')
  const mediaUrl = row.media_url || null
  const bgColor = normalizeStatusBackground(
    row.bg_color || row.background || DEFAULT_STATUS_BG_COLOR,
  )

  return {
    id: row.id,
    userId: row.profile_id,
    storeId: row.profile_id,
    author: name,
    name,
    photo: author?.avatar_url ?? '',
    emoji: '💬',
    accent: row.background || '#0b6fd1',
    bgColor,
    mediaType,
    image: mediaType === 'image' ? mediaUrl : null,
    video: mediaType === 'video' ? mediaUrl : null,
    videoDurationMs: row.media_duration_ms ?? null,
    imageAlt: `Estado de ${name}`,
    text: row.body ?? '',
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

function getExtension(file) {
  const name = String(file?.name ?? '')
  const fromName = name.includes('.') ? name.split('.').pop().toLowerCase() : ''

  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName

  const type = String(file?.type ?? '')
  if (type.includes('png')) return 'png'
  if (type.includes('webp')) return 'webp'
  if (type.includes('gif')) return 'gif'
  if (type.includes('webm')) return 'webm'
  if (type.includes('quicktime')) return 'mov'
  if (type.includes('mp4')) return 'mp4'
  if (type.startsWith('video/')) return 'mp4'
  return 'jpg'
}

/** Sube una foto o un vídeo del estado al almacenamiento público. */
export async function uploadStatusMedia(userId, file) {
  if (!supabase || !userId) throw new Error('Necesitas iniciar sesión.')
  if (!file) return ''

  const extension = getExtension(file)
  const path = `${userId}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${extension}`

  const { error } = await supabase.storage.from('statuses').upload(path, file, {
    contentType: file.type || 'application/octet-stream',
    cacheControl: '3600',
    upsert: false,
  })

  if (error) throw error

  const { data } = supabase.storage.from('statuses').getPublicUrl(path)
  return data.publicUrl
}

/** Publica un estado de texto, foto o vídeo durante 24 horas. */
export async function createStatus(
  userId,
  {
    text = '',
    mediaUrl = '',
    mediaType = 'text',
    videoDurationMs = null,
    bgColor = DEFAULT_STATUS_BG_COLOR,
    accent = '#0b6fd1',
  } = {},
) {
  if (!supabase || !userId) throw new Error('Necesitas iniciar sesión.')

  const body = String(text ?? '').trim()
  const type = ['text', 'image', 'video'].includes(mediaType)
    ? mediaType
    : 'text'
  const background = /^#[0-9a-fA-F]{6}$/.test(String(accent ?? ''))
    ? String(accent)
    : '#0b6fd1'

  if (type === 'text' && !body) {
    throw new Error('Escribe algo antes de publicar tu estado.')
  }

  if (type !== 'text' && !mediaUrl) {
    throw new Error('Adjunta la foto o el vídeo de tu estado.')
  }

  const { data, error } = await supabase
    .from('statuses')
    .insert({
      profile_id: userId,
      body,
      media_url: type === 'text' ? null : mediaUrl,
      media_type: type,
      media_duration_ms:
        type === 'video' && Number.isFinite(videoDurationMs)
          ? Math.round(videoDurationMs)
          : null,
      background,
      bg_color: normalizeStatusBackground(bgColor),
    })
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
