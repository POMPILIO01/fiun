import {
  getSupabase,
  getSupabaseSync,
  registerSupabaseAbortSignal,
} from '../config/supabase'
import { getContactThemeAccent } from '../config/themes'
import { albumStatusMeta, normalizeChatMessage } from '../utils/chat'
import { parseFramingFromUrl } from '../utils/framing'
import { isNetworkError } from '../utils/network'
import { getServerNow } from './serverClock'
import {
  effectivePresenceState,
  presenceStateLabel,
} from '../utils/presence'

export const MESSAGE_COLUMNS =
  'id, conversation_id, sender_id, body, kind, attachment_url, attachment_duration_ms, reply_to_id, forwarded, forward_quote, status_meta, created_at, edited_at, deleted_at, delivered_at, read_at'

export const CONVERSATION_COLUMNS = `
  id,
  kind,
  title,
  created_by,
  direct_low,
  direct_high,
  created_at,
  updated_at,
  participants:conversation_participants(
    profile:profiles!conversation_participants_profile_id_fkey(
      id, username, full_name, avatar_url, avatar_original_url, banner_url, banner_original_url, status, status_message, presence_state, last_seen_at, interface_theme
    )
  )
`

async function requireSupabase() {
  const client = await getSupabase()
  if (!client) throw new Error('Supabase no está configurado.')
  return client
}

function createAbortError() {
  const error = new Error('Envío cancelado.')
  error.name = 'AbortError'
  error.code = 'ABORT_ERR'
  return error
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError())
      return
    }

    let timer = 0
    function cleanup() {
      window.clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    function onAbort() {
      cleanup()
      reject(createAbortError())
    }

    timer = window.setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export const CHAT_MEDIA_UPLOAD_TIMEOUT_MS = 120000

/**
 * Ejecuta una subida cancelable: une el `AbortController` de la vista previa
 * con el timeout para abortar la petición real de inmediato al cancelar o si
 * la red se queda colgada.
 */
async function runAbortableUpload(
  requestFactory,
  { signal = null, timeoutMs = CHAT_MEDIA_UPLOAD_TIMEOUT_MS } = {},
) {
  if (signal?.aborted) throw createAbortError()

  const controller = new AbortController()
  let timer = 0
  let rejectAbort = null

  const abortPromise = new Promise((_, reject) => {
    rejectAbort = reject
  })

  function abortWith(error) {
    if (controller.signal.aborted) return
    controller.abort(error)
    rejectAbort?.(error)
  }

  const handleExternalAbort = () => abortWith(createAbortError())
  signal?.addEventListener('abort', handleExternalAbort, { once: true })

  timer = window.setTimeout(() => {
    const error = new Error(
      'La subida tardó demasiado (timeout). Revisa tu conexión e inténtalo de nuevo.',
    )
    error.code = 'UPLOAD_TIMEOUT'
    abortWith(error)
  }, timeoutMs)

  try {
    const result = await Promise.race([
      Promise.resolve().then(() => requestFactory(controller.signal)),
      abortPromise,
    ])
    if (controller.signal.aborted) {
      throw controller.signal.reason ?? createAbortError()
    }
    return result
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', handleExternalAbort)
  }
}

function uploadWithSignal(client, path, file, mimeType, uploadSignal) {
  const abortBridge = registerSupabaseAbortSignal(uploadSignal)

  return client.storage
    .from('chat_media')
    .upload(path, file, {
      contentType: mimeType,
      cacheControl: '3600',
      upsert: false,
      signal: uploadSignal,
      ...(abortBridge
        ? { headers: { 'x-fiun-abort-id': abortBridge.id } }
        : {}),
    })
    .finally(() => {
      abortBridge?.release()
    })
}

/** Estado visual de un mensaje a partir de sus recibos. */
export function messageStatus(row) {
  if (row.read_at) return 'read'
  if (row.delivered_at) return 'delivered'
  return 'sent'
}

/** Convierte una fila de `messages` al formato que usa la interfaz. */
export function mapMessage(row, reactions = []) {
  return normalizeChatMessage({
    id: row.id,
    senderId: row.sender_id,
    text: row.body,
    kind: row.kind ?? 'text',
    attachmentUrl: row.attachment_url ?? '',
    audioDurationMs: Math.max(0, Number(row.attachment_duration_ms) || 0),
    replyToId: row.reply_to_id ?? null,
    forwarded: Boolean(row.forwarded),
    forwardQuote:
      row.forward_quote && typeof row.forward_quote === 'object'
        ? row.forward_quote
        : null,
    statusMeta:
      row.status_meta && typeof row.status_meta === 'object'
        ? row.status_meta
        : null,
    reactions: Array.isArray(reactions) ? reactions : [],
    sentAt: row.created_at,
    status: messageStatus(row),
    deletedAt: row.deleted_at ?? null,
  })
}

function mapReactionRow(row) {
  if (!row?.profile_id || !row?.emoji) return null
  return {
    userId: row.profile_id,
    emoji: row.emoji,
  }
}

/** Convierte un perfil de Supabase en un contacto utilizable por la UI. */
export function mapProfileToContact(profile) {
  if (!profile?.id) return null

  const name = profile.full_name?.trim() || profile.username || 'Usuario'
  const presenceState = effectivePresenceState(
    profile.presence_state ?? profile.presenceState,
    profile.last_seen_at ?? profile.lastSeen,
    getServerNow(),
  )
  const presenceNote = presenceStateLabel(presenceState)

  return {
    id: profile.id,
    name,
    username: profile.username ?? null,
    photo: profile.avatar_url ?? '',
    photoOriginal: profile.avatar_original_url || profile.avatar_url || '',
    photoFraming:
      parseFramingFromUrl(profile.avatar_url) ||
      parseFramingFromUrl(profile.avatar_original_url) ||
      null,
    banner: profile.banner_url ?? '',
    bannerOriginal: profile.banner_original_url || profile.banner_url || '',
    bannerFraming:
      parseFramingFromUrl(profile.banner_url) ||
      parseFramingFromUrl(profile.banner_original_url) ||
      null,
    emoji: name.charAt(0).toUpperCase(),
    accent: getContactThemeAccent(
      profile.interface_theme,
      profile.id,
      '#0b6fd1',
    ),
    themeId: profile.interface_theme ?? null,
    presenceState,
    online: presenceState === 'active',
    presenceNote,
    phrase: profile.status_message?.trim() || presenceNote,
    lastSeen: profile.last_seen_at ?? profile.lastSeen ?? null,
    isRemoteContact: true,
  }
}

function participantProfiles(conversationRow) {
  return (conversationRow.participants ?? [])
    .map((participant) => participant?.profile)
    .filter(Boolean)
}

/**
 * Carga las conversaciones directas del usuario junto con sus mensajes.
 * Devuelve también los perfiles de las personas con las que ya conversa.
 */
export async function fetchDirectConversations(userId) {
  if (!userId) return { conversations: [], profiles: [] }

  const client = await requireSupabase()

  const { data: rows, error: conversationsError } = await client
    .from('conversations')
    .select(CONVERSATION_COLUMNS)
    .or(`direct_low.eq.${userId},direct_high.eq.${userId}`)
    .order('updated_at', { ascending: false })

  if (conversationsError) throw conversationsError

  const conversationRows = rows ?? []
  const conversationIds = conversationRows.map((row) => row.id)
  const messagesByConversation = new Map()

  if (conversationIds.length > 0) {
    const { data: messageRows, error: messagesError } = await client
      .from('messages')
      .select(MESSAGE_COLUMNS)
      .in('conversation_id', conversationIds)
      .is('deleted_at', null)
      .order('created_at', { ascending: true })

    if (messagesError) throw messagesError

    const reactionsByMessage = new Map()
    const messageIds = (messageRows ?? []).map((message) => message.id)

    for (let start = 0; start < messageIds.length; start += 200) {
      const chunk = messageIds.slice(start, start + 200)
      const { data: reactionRows, error: reactionsError } = await client
        .from('message_reactions')
        .select('message_id, profile_id, emoji')
        .in('message_id', chunk)

      if (reactionsError) throw reactionsError

      for (const reactionRow of reactionRows ?? []) {
        const list = reactionsByMessage.get(reactionRow.message_id) ?? []
        const reaction = mapReactionRow(reactionRow)
        if (reaction) list.push(reaction)
        reactionsByMessage.set(reactionRow.message_id, list)
      }
    }

    for (const message of messageRows ?? []) {
      const list = messagesByConversation.get(message.conversation_id) ?? []
      list.push(
        mapMessage(message, reactionsByMessage.get(message.id) ?? []),
      )
      messagesByConversation.set(message.conversation_id, list)
    }
  }

  const profilesById = new Map()
  const conversations = []

  for (const row of conversationRows) {
    const profiles = participantProfiles(row)

    for (const profile of profiles) {
      profilesById.set(profile.id, profile)
    }

    const peer = profiles.find((profile) => profile.id !== userId) ?? null

    const peerId =
      peer?.id ??
      (row.direct_low === userId ? row.direct_high : row.direct_low) ??
      null

    if (!peerId) continue

    conversations.push({
      id: row.id,
      storeId: peerId,
      createdBy: row.created_by ?? null,
      messages: messagesByConversation.get(row.id) ?? [],
    })
  }

  return { conversations, profiles: [...profilesById.values()] }
}

/** Crea (o recupera) la conversación directa entre el usuario y otra persona. */
export async function startDirectConversation(otherId) {
  const client = await requireSupabase()
  const { data, error } = await client.rpc('start_direct_conversation', {
    other_id: otherId,
  })

  if (error) throw error
  return data
}

/** Inserta un mensaje de texto y devuelve la fila real creada en Supabase. */
export async function sendTextMessage(
  conversationId,
  senderId,
  body,
  { replyToId = null, forwarded = false, forwardQuote = null } = {},
) {
  const client = await requireSupabase()
  const { data, error } = await client
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      body,
      ...(replyToId ? { reply_to_id: replyToId } : {}),
      ...(forwarded ? { forwarded: true } : {}),
      ...(forwardQuote ? { forward_quote: forwardQuote } : {}),
    })
    .select(MESSAGE_COLUMNS)
    .single()

  if (error) throw error
  return data
}

/**
 * Envía una respuesta a un estado como mensaje de chat con la vista previa de
 * la publicación original. El trigger de `messages` avisa al dueño del estado.
 */
export async function createStatusReplyMessage(
  conversationId,
  senderId,
  body,
  statusMeta,
) {
  const client = await requireSupabase()
  const { data, error } = await client
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      kind: 'status_reply',
      body,
      status_meta: statusMeta,
    })
    .select(MESSAGE_COLUMNS)
    .single()

  if (error) throw error
  return data
}

const CHAT_AUDIO_MAX_BYTES = 20 * 1024 * 1024
const CHAT_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/opus',
  'audio/mp4',
  'audio/x-m4a',
  'audio/mpeg',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
])

function chatAudioExtension(mimeType, fileName) {
  const base = String(mimeType ?? '').toLowerCase().split(';')[0].trim()

  if (base.includes('mp4') || base.includes('m4a')) return 'm4a'
  if (base.includes('ogg') || base.includes('opus')) return 'ogg'
  if (base.includes('mpeg') || base.includes('mp3')) return 'mp3'
  if (base.includes('wav')) return 'wav'
  if (base.includes('aac')) return 'aac'

  const fromName = String(fileName ?? '').includes('.')
    ? String(fileName).split('.').pop().toLowerCase()
    : ''
  if (/^[a-z0-9]{2,5}$/.test(fromName)) return fromName

  return 'webm'
}

/**
 * Sube una nota de voz al bucket público `chat_media`.
 * La carpeta empieza por el id del usuario para que la política de Storage
 * permita escribir solo dentro de su propia carpeta.
 */
export async function uploadChatAudio(userId, conversationId, file) {
  const client = await getSupabase()
  if (!client || !userId) throw new Error('Necesitas iniciar sesión.')
  if (!file) throw new Error('No hay audio para enviar.')

  const mimeType = String(file.type ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()

  if (!CHAT_AUDIO_MIME_TYPES.has(mimeType)) {
    throw new Error(
      'Este formato de audio no es compatible. Graba de nuevo desde la app o usa Chrome/Edge.',
    )
  }

  if (file.size > CHAT_AUDIO_MAX_BYTES) {
    throw new Error('La nota de voz supera los 20 MB. Grábala de nuevo más corta.')
  }

  const extension = chatAudioExtension(mimeType, file.name)
  let lastError = null

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await wait(600 * attempt)

    const path = `${userId}/${conversationId}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}.${extension}`

    const { error } = await client.storage
      .from('chat_media')
      .upload(path, file, {
        contentType: mimeType,
        cacheControl: '3600',
        upsert: false,
      })

    if (!error) {
      const { data } = client.storage.from('chat_media').getPublicUrl(path)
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

  throw lastError ?? new Error('No se pudo subir la nota de voz.')
}

/** Guarda una nota de voz ya subida y devuelve el mensaje real de Supabase. */
export async function createAudioMessage(
  conversationId,
  senderId,
  {
    audioUrl,
    durationMs = 0,
    body = 'Nota de voz',
    mimeType = '',
    replyToId = null,
    forwarded = false,
    forwardQuote = null,
  } = {},
) {
  const normalizedAudioUrl = String(audioUrl ?? '').trim()
  if (!normalizedAudioUrl) {
    throw new Error('Falta el archivo de la nota de voz.')
  }

  const normalizedBody =
    String(body ?? '').trim() || 'Nota de voz'
  const normalizedMime =
    String(mimeType ?? '')
      .toLowerCase()
      .split(';')[0]
      .trim()

  const client = await requireSupabase()
  const { data, error } = await client
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      kind: 'audio',
      body: normalizedBody,
      attachment_url: normalizedAudioUrl,
      attachment_duration_ms: Math.max(0, Math.round(Number(durationMs) || 0)),
      ...(normalizedMime
        ? {
            status_meta: {
              mediaType: 'audio',
              mimeType: normalizedMime,
            },
          }
        : {}),
      ...(replyToId ? { reply_to_id: replyToId } : {}),
      ...(forwarded ? { forwarded: true } : {}),
      ...(forwardQuote ? { forward_quote: forwardQuote } : {}),
    })
    .select(MESSAGE_COLUMNS)
    .single()

  if (error) throw error
  return data
}

const CHAT_IMAGE_MAX_BYTES = 15 * 1024 * 1024
const CHAT_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

function chatImageExtension(mimeType, fileName) {
  const base = String(mimeType ?? '').toLowerCase().split(';')[0].trim()

  if (base.includes('png')) return 'png'
  if (base.includes('webp')) return 'webp'
  if (base.includes('gif')) return 'gif'
  if (base.includes('jpeg') || base.includes('jpg')) return 'jpg'

  const fromName = String(fileName ?? '').includes('.')
    ? String(fileName).split('.').pop().toLowerCase()
    : ''
  if (/^[a-z0-9]{2,5}$/.test(fromName)) return fromName

  return 'jpg'
}

/** Sube una foto del chat al bucket público `chat_media`. */
export async function uploadChatImage(
  userId,
  conversationId,
  file,
  { signal = null, timeoutMs = CHAT_MEDIA_UPLOAD_TIMEOUT_MS } = {},
) {
  if (signal?.aborted) throw createAbortError()
  const client = await getSupabase()
  if (!client || !userId) throw new Error('Necesitas iniciar sesión.')
  if (!file) throw new Error('No hay foto para enviar.')

  const mimeType = String(file.type ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()

  if (!CHAT_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new Error(
      'Este formato de imagen no es compatible. Usa una foto JPG, PNG, WEBP o GIF.',
    )
  }

  if (file.size > CHAT_IMAGE_MAX_BYTES) {
    throw new Error('La foto supera los 15 MB. Elige una imagen más ligera.')
  }

  const extension = chatImageExtension(mimeType, file.name)
  let lastError = null

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal?.aborted) throw createAbortError()
    if (attempt > 0) await wait(600 * attempt, signal)

    const path = `${userId}/${conversationId}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}.${extension}`

    const { error } = await runAbortableUpload(
      (uploadSignal) =>
        uploadWithSignal(client, path, file, mimeType, uploadSignal),
      { signal, timeoutMs },
    )

    if (!error) {
      const { data } = client.storage.from('chat_media').getPublicUrl(path)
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

  const storageMessage = String(lastError?.message ?? '')
  const storageCode = String(lastError?.errorCode ?? '')

  if (
    storageCode === 'InvalidMimeType' ||
    /mime type|invalid_mime_type/i.test(storageMessage)
  ) {
    throw new Error(
      'El servidor no aceptó el formato de esa imagen. Prueba con una foto JPG, PNG o WEBP.',
    )
  }

  if (/exceeded the maximum allowed size|payload too large/i.test(storageMessage)) {
    throw new Error('La foto es demasiado grande. Elige una imagen más ligera.')
  }

  throw lastError ?? new Error('No se pudo subir la foto.')
}

/** Guarda una foto ya subida y devuelve el mensaje real de Supabase. */
export async function createImageMessage(
  conversationId,
  senderId,
  {
    imageUrl,
    body = 'Foto',
    replyToId = null,
    forwarded = false,
    forwardQuote = null,
    statusMeta = null,
  } = {},
) {
  if (!imageUrl) throw new Error('Falta el archivo de la foto.')

  const client = await requireSupabase()
  const { data, error } = await client
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      kind: 'image',
      body,
      attachment_url: imageUrl,
      ...(statusMeta && typeof statusMeta === 'object'
        ? { status_meta: statusMeta }
        : {}),
      ...(replyToId ? { reply_to_id: replyToId } : {}),
      ...(forwarded ? { forwarded: true } : {}),
      ...(forwardQuote ? { forward_quote: forwardQuote } : {}),
    })
    .select(MESSAGE_COLUMNS)
    .single()

  if (error) throw error
  return data
}

const CHAT_VIDEO_MAX_BYTES = 50 * 1024 * 1024
const CHAT_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  'video/3gpp',
  'video/x-matroska',
  'video/x-m4v',
])

function chatVideoExtension(mimeType, fileName) {
  const base = String(mimeType ?? '').toLowerCase().split(';')[0].trim()

  if (base.includes('quicktime')) return 'mov'
  if (base.includes('webm')) return 'webm'
  if (base.includes('matroska')) return 'mkv'
  if (base.includes('3gpp')) return '3gp'
  if (base.includes('ogg')) return 'ogv'
  if (base.includes('mp4') || base.includes('m4v')) return 'mp4'

  const fromName = String(fileName ?? '').includes('.')
    ? String(fileName).split('.').pop().toLowerCase()
    : ''
  if (/^[a-z0-9]{2,5}$/.test(fromName)) return fromName

  return 'mp4'
}

/** Sube un vídeo del chat al bucket público `chat_media`. */
export async function uploadChatVideo(
  userId,
  conversationId,
  file,
  { signal = null, timeoutMs = CHAT_MEDIA_UPLOAD_TIMEOUT_MS } = {},
) {
  if (signal?.aborted) throw createAbortError()
  const client = await getSupabase()
  if (!client || !userId) throw new Error('Necesitas iniciar sesión.')
  if (!file) throw new Error('No hay vídeo para enviar.')

  const mimeType = String(file.type ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()

  if (!CHAT_VIDEO_MIME_TYPES.has(mimeType)) {
    throw new Error(
      'Este formato de vídeo no es compatible. Usa MP4, WEBM, MOV o 3GP.',
    )
  }

  if (file.size > CHAT_VIDEO_MAX_BYTES) {
    throw new Error('El vídeo supera los 50 MB. Elige un vídeo más ligero.')
  }

  const extension = chatVideoExtension(mimeType, file.name)
  let lastError = null

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal?.aborted) throw createAbortError()
    if (attempt > 0) await wait(600 * attempt, signal)

    const path = `${userId}/${conversationId}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}.${extension}`

    const { error } = await runAbortableUpload(
      (uploadSignal) =>
        uploadWithSignal(client, path, file, mimeType, uploadSignal),
      { signal, timeoutMs },
    )

    if (!error) {
      const { data } = client.storage.from('chat_media').getPublicUrl(path)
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

  const storageMessage = String(lastError?.message ?? '')
  const storageCode = String(lastError?.errorCode ?? '')

  if (
    storageCode === 'InvalidMimeType' ||
    /mime type|invalid_mime_type/i.test(storageMessage)
  ) {
    throw new Error('El servidor no aceptó el formato de ese vídeo.')
  }

  if (/exceeded the maximum allowed size|payload too large/i.test(storageMessage)) {
    throw new Error('El vídeo es demasiado grande. Elige uno más ligero.')
  }

  throw lastError ?? new Error('No se pudo subir el vídeo.')
}

const CHAT_FILE_MAX_BYTES = 50 * 1024 * 1024

function chatFileExtension(mimeType, fileName) {
  const fromName = String(fileName ?? '').includes('.')
    ? String(fileName).split('.').pop().toLowerCase()
    : ''
  if (/^[a-z0-9]{1,8}$/.test(fromName)) return fromName

  const base = String(mimeType ?? '').toLowerCase().split(';')[0].trim()
  if (base.includes('pdf')) return 'pdf'
  if (base.includes('zip')) return 'zip'
  if (base.includes('word')) return 'docx'
  if (base.includes('sheet') || base.includes('excel')) return 'xlsx'
  if (base.includes('text/plain')) return 'txt'
  if (base.includes('json')) return 'json'

  return 'bin'
}

/** Sube un archivo genérico del chat al bucket público `chat_media`. */
export async function uploadChatFile(userId, conversationId, file) {
  const client = await getSupabase()
  if (!client || !userId) throw new Error('Necesitas iniciar sesión.')
  if (!file) throw new Error('No hay archivo para enviar.')
  if (!Number(file.size)) throw new Error('El archivo está vacío.')

  if (file.size > CHAT_FILE_MAX_BYTES) {
    throw new Error('El archivo supera los 50 MB. Elige uno más ligero.')
  }

  const mimeType =
    String(file.type ?? '')
      .toLowerCase()
      .split(';')[0]
      .trim() || 'application/octet-stream'
  const extension = chatFileExtension(mimeType, file.name)
  let lastError = null

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await wait(600 * attempt)

    const path = `${userId}/${conversationId}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}.${extension}`

    const { error } = await client.storage
      .from('chat_media')
      .upload(path, file, {
        contentType: mimeType,
        cacheControl: '3600',
        upsert: false,
      })

    if (!error) {
      const { data } = client.storage.from('chat_media').getPublicUrl(path)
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

  const storageMessage = String(lastError?.message ?? '')
  const storageCode = String(lastError?.errorCode ?? '')

  if (
    storageCode === 'InvalidMimeType' ||
    /mime type|invalid_mime_type/i.test(storageMessage)
  ) {
    throw new Error('El servidor no aceptó el formato de ese archivo.')
  }

  if (/exceeded the maximum allowed size|payload too large/i.test(storageMessage)) {
    throw new Error('El archivo es demasiado grande. Elige uno más ligero.')
  }

  throw lastError ?? new Error('No se pudo subir el archivo.')
}

/** Guarda un archivo (por ejemplo un vídeo) ya subido y devuelve la fila real. */
export async function createFileMessage(
  conversationId,
  senderId,
  {
    attachmentUrl,
    body = 'Archivo',
    fileName = '',
    mimeType = '',
    mediaType = 'file',
    replyToId = null,
    forwarded = false,
    forwardQuote = null,
    album = null,
  } = {},
) {
  if (!attachmentUrl) throw new Error('Falta el archivo adjunto.')

  const albumFields = albumStatusMeta(album)
  const client = await requireSupabase()
  const { data, error } = await client
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      kind: 'file',
      body,
      attachment_url: attachmentUrl,
      status_meta: {
        mediaType,
        fileName,
        mimeType,
        ...(albumFields ?? {}),
      },
      ...(replyToId ? { reply_to_id: replyToId } : {}),
      ...(forwarded ? { forwarded: true } : {}),
      ...(forwardQuote ? { forward_quote: forwardQuote } : {}),
    })
    .select(MESSAGE_COLUMNS)
    .single()

  if (error) throw error
  return data
}

/** Envía un zumbido (nudge) que hace vibrar y sonar la app de la otra persona. */
export async function sendNudgeMessage(conversationId, senderId) {
  const client = await requireSupabase()
  const { data, error } = await client
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      body: 'Zumbido',
      kind: 'nudge',
    })
    .select(MESSAGE_COLUMNS)
    .single()

  if (error) throw error
  return data
}

/**
 * Guarda (o quita, con `emoji = null`) la reacción de una persona a un
 * mensaje. Cada cuenta tiene una sola reacción por mensaje.
 */
export async function saveMessageReaction(messageId, userId, emoji) {
  if (!messageId || !userId) throw new Error('Falta el mensaje a reaccionar.')

  const client = await requireSupabase()

  if (!emoji) {
    const { error } = await client
      .from('message_reactions')
      .delete()
      .eq('message_id', messageId)
      .eq('profile_id', userId)

    if (error) throw error
    return null
  }

  const { data, error } = await client
    .from('message_reactions')
    .upsert(
      {
        message_id: messageId,
        profile_id: userId,
        emoji,
      },
      { onConflict: 'message_id,profile_id' },
    )
    .select('message_id, profile_id, emoji')
    .single()

  if (error) throw error
  return data
}

/** Marca como recibidos los mensajes que otra persona envió a la conversación. */
export async function markConversationDelivered(conversationId) {
  const client = await requireSupabase()
  const { error } = await client.rpc('mark_conversation_delivered', {
    target: conversationId,
  })

  if (error) throw error
}

/** Marca como leídos los mensajes que otra persona envió a la conversación. */
export async function markConversationRead(conversationId) {
  const client = await requireSupabase()
  const { error } = await client.rpc('mark_conversation_read', {
    target: conversationId,
  })

  if (error) throw error
}

/**
 * Marca como eliminados para todos los mensajes propios indicados. La RLS de
 * `messages` solo permite actualizar filas cuyo `sender_id` coincide con la
 * cuenta autenticada, así que nunca se pueden borrar mensajes ajenos.
 */
export async function deleteMessagesForEveryone(senderId, messageIds) {
  const ids = [...new Set(messageIds ?? [])].filter(Boolean)
  if (!senderId || ids.length === 0) return []

  const client = await requireSupabase()
  const { data, error } = await client
    .from('messages')
    .update({ deleted_at: new Date().toISOString() })
    .in('id', ids)
    .eq('sender_id', senderId)
    .is('deleted_at', null)
    .select('id')

  if (error) throw error
  return (data ?? []).map((row) => row.id)
}

/** Elimina una conversación directa y sus mensajes (solo su creador). */
export async function deleteConversationRow(conversationId) {
  const client = await requireSupabase()
  const { error } = await client
    .from('conversations')
    .delete()
    .eq('id', conversationId)

  if (error) throw error
}

/** Escucha mensajes, recibos y reacciones en tiempo real para el usuario autenticado. */
export async function subscribeToMessages(
  userId,
  { onInsert, onUpdate, onReaction, onStatus },
) {
  const client = await getSupabase()
  if (!client || !userId) return null

  let channel = client.channel(`fiun-messages-${userId}`)

  channel = channel.on(
    'postgres_changes',
    {
      event: 'INSERT',
      schema: 'public',
      table: 'messages',
    },
    (payload) => {
      if (payload?.new?.id) onInsert?.(payload.new)
    },
  )

  channel = channel.on(
    'postgres_changes',
    {
      event: 'UPDATE',
      schema: 'public',
      table: 'messages',
    },
    (payload) => {
      if (payload?.new?.id) onUpdate?.(payload.new)
    },
  )

  for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
    channel = channel.on(
      'postgres_changes',
      {
        event,
        schema: 'public',
        table: 'message_reactions',
      },
      (payload) => {
        const row = event === 'DELETE' ? payload?.old : payload?.new
        if (row?.message_id && row?.profile_id) {
          onReaction?.({ type: event, row })
        }
      },
    )
  }

  return channel.subscribe((status, error) => {
    onStatus?.(status, error)
  })
}

export function unsubscribeFromMessages(channel) {
  const client = getSupabaseSync()
  if (client && channel) client.removeChannel(channel)
}
