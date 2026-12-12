import { supabase } from '../config/supabase'
import { presenceLabel } from './social'

export const MESSAGE_COLUMNS =
  'id, conversation_id, sender_id, body, kind, created_at, edited_at, deleted_at, delivered_at, read_at'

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
      id, username, full_name, avatar_url, banner_url, status, status_message, last_seen_at
    )
  )
`

function requireSupabase() {
  if (!supabase) throw new Error('Supabase no está configurado.')
  return supabase
}

/** Estado visual de un mensaje a partir de sus recibos. */
export function messageStatus(row) {
  if (row.read_at) return 'read'
  if (row.delivered_at) return 'delivered'
  return 'sent'
}

/** Convierte una fila de `messages` al formato que usa la interfaz. */
export function mapMessage(row) {
  return {
    id: row.id,
    senderId: row.sender_id,
    text: row.body,
    kind: row.kind ?? 'text',
    sentAt: row.created_at,
    status: messageStatus(row),
  }
}

/** Convierte un perfil de Supabase en un contacto utilizable por la UI. */
export function mapProfileToContact(profile) {
  if (!profile?.id) return null

  const name = profile.full_name?.trim() || profile.username || 'Usuario'
  const status = profile.status || 'online'
  const statusLabel = presenceLabel(status)

  return {
    id: profile.id,
    name,
    username: profile.username ?? null,
    photo: profile.avatar_url ?? '',
    banner: profile.banner_url ?? '',
    emoji: name.charAt(0).toUpperCase(),
    accent: '#0b6fd1',
    online: status === 'online',
    presenceNote: statusLabel,
    phrase: profile.status_message?.trim() || statusLabel,
    lastSeen: profile.last_seen_at,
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

  const client = requireSupabase()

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

    for (const message of messageRows ?? []) {
      const list = messagesByConversation.get(message.conversation_id) ?? []
      list.push(mapMessage(message))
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
  const client = requireSupabase()
  const { data, error } = await client.rpc('start_direct_conversation', {
    other_id: otherId,
  })

  if (error) throw error
  return data
}

/** Inserta un mensaje de texto y devuelve la fila real creada en Supabase. */
export async function sendTextMessage(conversationId, senderId, body) {
  const client = requireSupabase()
  const { data, error } = await client
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      body,
    })
    .select(MESSAGE_COLUMNS)
    .single()

  if (error) throw error
  return data
}

/** Envía un zumbido (nudge) que hace vibrar y sonar la app de la otra persona. */
export async function sendNudgeMessage(conversationId, senderId) {
  const client = requireSupabase()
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

/** Marca como recibidos los mensajes que otra persona envió a la conversación. */
export async function markConversationDelivered(conversationId) {
  const client = requireSupabase()
  const { error } = await client.rpc('mark_conversation_delivered', {
    target: conversationId,
  })

  if (error) throw error
}

/** Marca como leídos los mensajes que otra persona envió a la conversación. */
export async function markConversationRead(conversationId) {
  const client = requireSupabase()
  const { error } = await client.rpc('mark_conversation_read', {
    target: conversationId,
  })

  if (error) throw error
}

/** Elimina una conversación directa y sus mensajes (solo su creador). */
export async function deleteConversationRow(conversationId) {
  const client = requireSupabase()
  const { error } = await client
    .from('conversations')
    .delete()
    .eq('id', conversationId)

  if (error) throw error
}

/** Escucha mensajes y recibos en tiempo real para el usuario autenticado. */
export function subscribeToMessages(userId, { onInsert, onUpdate, onStatus }) {
  if (!supabase || !userId) return null

  let channel = supabase.channel(`fiun-messages-${userId}`)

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

  return channel.subscribe((status, error) => {
    onStatus?.(status, error)
  })
}

export function unsubscribeFromMessages(channel) {
  if (supabase && channel) supabase.removeChannel(channel)
}
