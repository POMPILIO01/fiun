import { getSupabase, getSupabaseSync } from '../config/supabase'
import { getContactThemeAccent } from '../config/themes'
import {
  DEFAULT_STATUS_BG_COLOR,
  normalizeStatusBackground,
} from '../config/statusPalettes'
import { STATUS_TTL_HOURS } from '../config/statusConfig'
import { STATUS_REACTION_KEYS } from '../config/statusReactions'
import {
  applyFramingToUrl,
  parseFramingFromUrl,
} from '../utils/framing'
import { statusAllowsDownload } from '../utils/status'
import { effectivePresenceState } from '../utils/presence'
import { getServerNow } from './serverClock'

const STATUS_COLUMNS = `
  id,
  profile_id,
  body,
  media_url,
  media_type,
  media_duration_ms,
  background,
  bg_color,
  location,
  music,
  allow_download,
  views,
  created_at,
  expires_at,
  author:profiles!statuses_profile_id_fkey(
    id, username, full_name, avatar_url, interface_theme, presence_state, last_seen_at
  )
`

const STATUS_COMMENT_COLUMNS = `
  id,
  status_id,
  author_id,
  body,
  created_at,
  author:profiles!status_comments_author_id_fkey(
    id, username, full_name, avatar_url
  )
`

const STATUS_MEDIA_MAX_BYTES = 50 * 1024 * 1024
const STATUS_MEDIA_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
])

function wait(ms) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

function isNetworkError(error) {
  const message = String(error?.message ?? '').toLowerCase()

  return (
    message.includes('failed to fetch') ||
    message.includes('fetch failed') ||
    message.includes('load failed') ||
    message.includes('networkerror') ||
    message.includes('network request failed') ||
    message.includes('timed out')
  )
}

function inferMimeType(file) {
  const type = String(file?.type ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()

  if (type) return type

  const extension = getExtension(file)

  if (extension === 'png') return 'image/png'
  if (extension === 'webp') return 'image/webp'
  if (extension === 'gif') return 'image/gif'
  if (extension === 'webm') return 'video/webm'
  if (extension === 'mov') return 'video/quicktime'
  if (extension === 'mp4') return 'video/mp4'
  if (extension === 'ogg' || extension === 'ogv') return 'video/ogg'

  return ''
}

export function mapStatusRow(row) {
  if (!row?.id || !row.profile_id) return null

  const author = row.author ?? null
  const name =
    author?.full_name?.trim() || author?.username || 'Usuario de Fiun'
  const mediaType =
    row.media_type || (row.media_url ? 'image' : 'text')
  const mediaUrl = row.media_url || null
  const framing =
    mediaType === 'image' && mediaUrl ? parseFramingFromUrl(mediaUrl) : null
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
    photoFraming: parseFramingFromUrl(author?.avatar_url) || null,
    emoji: '💬',
    accent: row.background || '#0b6fd1',
    authorTheme: author?.interface_theme ?? null,
    authorAccent: getContactThemeAccent(
      author?.interface_theme,
      author?.id ?? row.profile_id,
    ),
    presenceState: effectivePresenceState(
      author?.presence_state,
      author?.last_seen_at,
      getServerNow(),
    ),
    lastSeen: author?.last_seen_at ?? null,
    bgColor,
    mediaType,
    framing,
    image: mediaType === 'image' ? mediaUrl : null,
    video: mediaType === 'video' ? mediaUrl : null,
    videoDurationMs: row.media_duration_ms ?? null,
    imageAlt: `Estado de ${name}`,
    text: row.body ?? '',
    location: String(row.location ?? '').trim(),
    music: String(row.music ?? '').trim(),
    allowDownload: statusAllowsDownload(row),
    views: Math.max(0, Number(row.views) || 0),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }
}

/** Estados activos de todo Fiun (los expirados del propio usuario también). */
export async function fetchStatuses() {
  const client = await getSupabase()
  if (!client) return []

  const { data, error } = await client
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
  const client = await getSupabase()
  if (!client || !userId) throw new Error('Necesitas iniciar sesión.')
  if (!file) return ''

  const mimeType = inferMimeType(file)

  if (!STATUS_MEDIA_MIME_TYPES.has(mimeType)) {
    throw new Error(
      'Este formato de archivo no es compatible. Usa una foto JPG, PNG, WEBP o GIF, o un vídeo MP4, WEBM o MOV.',
    )
  }

  if (file.size > STATUS_MEDIA_MAX_BYTES) {
    throw new Error(
      'El archivo supera los 50 MB. Elige una foto o un vídeo más ligero.',
    )
  }

  const extension = getExtension(file)
  let lastError = null

  // Un corte momentáneo de red no debería perder el estado: reintentamos con
  // una ruta nueva (los envíos fallidos no dejan objetos a medias).
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await wait(600 * attempt)

    const path = `${userId}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}.${extension}`

    const { error } = await client.storage
      .from('statuses')
      .upload(path, file, {
        contentType: mimeType,
        cacheControl: '3600',
        upsert: false,
      })

    if (!error) {
      const { data } = client.storage.from('statuses').getPublicUrl(path)
      return data.publicUrl
    }

    lastError = error

    if (!isNetworkError(error)) break
  }

  if (isNetworkError(lastError)) {
    throw new Error(
      'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
    )
  }

  throw lastError ?? new Error('No se pudo subir el archivo del estado.')
}

/** Registra que el usuario actual vio un estado y devuelve el total de vistas. */
export async function registerStatusView(statusId) {
  const client = await getSupabase()
  if (!client || !statusId) return null

  const { data, error } = await client.rpc('register_status_view', {
    p_status_id: statusId,
  })

  if (error) throw error

  return Math.max(0, Number(data) || 0)
}

export const EMPTY_STATUS_REACTIONS = {
  like: 0,
  love: 0,
  funny: 0,
  wow: 0,
  mine: null,
}

/** Devuelve los contadores de reacciones y la reacción del usuario actual. */
export async function fetchStatusReactions(statusId, userId) {
  const client = await getSupabase()
  if (!client || !statusId) {
    return { ...EMPTY_STATUS_REACTIONS }
  }

  const { data, error } = await client
    .from('status_reactions')
    .select('reaction, reactor_id')
    .eq('status_id', statusId)

  if (error) throw error

  const counts = { ...EMPTY_STATUS_REACTIONS }

  for (const row of data ?? []) {
    if (!STATUS_REACTION_KEYS.has(row.reaction)) continue

    counts[row.reaction] += 1
    if (userId && row.reactor_id === userId) counts.mine = row.reaction
  }

  return counts
}

/** Guarda (o quita, con `reaction = null`) la reacción del usuario. */
export async function saveStatusReaction(statusId, userId, reaction) {
  const client = await getSupabase()
  if (!client || !statusId || !userId) {
    throw new Error('Necesitas iniciar sesión.')
  }

  if (reaction === null) {
    const { error } = await client
      .from('status_reactions')
      .delete()
      .eq('status_id', statusId)
      .eq('reactor_id', userId)

    if (error) throw error
    return
  }

  if (!STATUS_REACTION_KEYS.has(reaction)) {
    throw new Error('Reacción no válida.')
  }

  const { error } = await client.from('status_reactions').upsert(
    {
      status_id: statusId,
      reactor_id: userId,
      reaction,
    },
    { onConflict: 'status_id,reactor_id' },
  )

  if (error) throw error
}

/** Escucha cambios en las reacciones de un estado concreto en tiempo real. */
export async function subscribeToStatusReactions(statusId, onChange, onStatus) {
  const client = await getSupabase()
  if (!client || !statusId) return null

  return client
    .channel(`fiun-status-reactions-${statusId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'status_reactions',
        filter: `status_id=eq.${statusId}`,
      },
      (payload) => onChange?.(payload),
    )
    .subscribe((status, error) => onStatus?.(status, error))
}

export function unsubscribeFromStatusReactions(channel) {
  const client = getSupabaseSync()
  if (client && channel) client.removeChannel(channel)
}

function mapStatusCommentRow(row) {
  if (!row?.id) return null

  const author = row.author ?? null
  const name =
    author?.full_name?.trim() || author?.username || 'Usuario de Fiun'

  return {
    id: row.id,
    statusId: row.status_id,
    authorId: row.author_id,
    author: name,
    photo: author?.avatar_url ?? '',
    photoFraming: parseFramingFromUrl(author?.avatar_url) || null,
    body: row.body ?? '',
    createdAt: row.created_at,
  }
}

/** Comentarios publicados dentro de un estado, del más antiguo al más nuevo. */
export async function fetchStatusComments(statusId) {
  const client = await getSupabase()
  if (!client || !statusId) return []

  const { data, error } = await client
    .from('status_comments')
    .select(STATUS_COMMENT_COLUMNS)
    .eq('status_id', statusId)
    .order('created_at', { ascending: true })
    .limit(120)

  if (error) throw error

  return (data ?? []).map(mapStatusCommentRow).filter(Boolean)
}

/** Publica un comentario dentro de un estado. */
export async function createStatusComment(statusId, userId, rawBody) {
  const client = await getSupabase()
  if (!client || !statusId || !userId) {
    throw new Error('Necesitas iniciar sesión.')
  }

  const body = String(rawBody ?? '').trim()

  if (!body) throw new Error('Escribe un comentario antes de enviarlo.')
  if (body.length > 280) {
    throw new Error('El comentario no puede superar los 280 caracteres.')
  }

  const { data, error } = await client
    .from('status_comments')
    .insert({
      status_id: statusId,
      author_id: userId,
      body,
    })
    .select(STATUS_COMMENT_COLUMNS)
    .single()

  if (error) throw error

  return mapStatusCommentRow(data)
}

/** Lista las personas que vieron un estado propio (solo el autor puede verla). */
export async function fetchStatusViewers(statusId) {
  const client = await getSupabase()
  if (!client || !statusId) return []

  const { data, error } = await client.rpc('get_status_viewers', {
    p_status_id: statusId,
  })

  if (error) throw error

  return (data ?? []).map((row) => ({
    id: row.viewer_id,
    name: row.full_name?.trim() || row.username || 'Usuario de Fiun',
    username: row.username ?? '',
    photo: row.avatar_url ?? '',
    viewedAt: row.viewed_at,
  }))
}

/** Elimina un estado propio antes de que termine su tiempo de vida. */
export async function deleteStatusRow(statusId) {
  const client = await getSupabase()
  if (!client || !statusId) {
    throw new Error('Necesitas iniciar sesión.')
  }

  const { error } = await client
    .from('statuses')
    .delete()
    .eq('id', statusId)

  if (error) throw error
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
    location = '',
    music = '',
    allowDownload = true,
    framing = null,
  } = {},
) {
  const client = await getSupabase()
  if (!client || !userId) throw new Error('Necesitas iniciar sesión.')

  const body = String(text ?? '').trim()
  const place = String(location ?? '').trim().slice(0, 80)
  const soundtrack = String(music ?? '').trim().slice(0, 120)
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

  // La foto se sube original; el encuadre visible viaja en el fragmento de la
  // URL para que el resto de dispositivos lo aplique con CSS sin recompresiones.
  const storedMediaUrl =
    type === 'text'
      ? null
      : type === 'image' && framing
        ? applyFramingToUrl(mediaUrl, framing)
        : mediaUrl

  const { data, error } = await client
    .from('statuses')
    .insert({
      profile_id: userId,
      body,
      media_url: storedMediaUrl,
      media_type: type,
      media_duration_ms:
        type === 'video' && Number.isFinite(videoDurationMs)
          ? Math.round(videoDurationMs)
          : null,
      background,
      bg_color: normalizeStatusBackground(bgColor),
      location: place || null,
      music: soundtrack || null,
      allow_download: allowDownload !== false,
    })
    .select(STATUS_COLUMNS)
    .single()

  if (error) throw error

  return mapStatusRow(data)
}

/** Escucha publicaciones de estados en tiempo real. */
export async function subscribeToStatuses(onChange) {
  const client = await getSupabase()
  if (!client) return null

  return client
    .channel('fiun-statuses')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'statuses' },
      () => onChange?.(),
    )
    .subscribe()
}

export function unsubscribeFromStatuses(channel) {
  const client = getSupabaseSync()
  if (client && channel) client.removeChannel(channel)
}

export const STATUS_MAX_AGE_MS = STATUS_TTL_HOURS * 60 * 60 * 1000
