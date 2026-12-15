import { getSupabase } from '../config/supabase'

export const PROFILE_COLUMNS =
  'id, username, full_name, avatar_url, avatar_original_url, banner_url, banner_original_url, status, status_message, last_seen_at'

export const PRESENCE_OPTIONS = [
  { value: 'online', label: 'En línea' },
  { value: 'ausente', label: 'Ausente' },
  { value: 'ocupado', label: 'Ocupado' },
]

const PRESENCE_VALUES = new Set(PRESENCE_OPTIONS.map((option) => option.value))

export function normalizePresence(status) {
  return PRESENCE_VALUES.has(status) ? status : 'online'
}

export function presenceLabel(status) {
  return (
    PRESENCE_OPTIONS.find((option) => option.value === status)?.label ??
    'En línea'
  )
}

export function presenceDotClass(status) {
  if (status === 'ausente') return 'is-away'
  if (status === 'ocupado') return 'is-busy'
  return 'is-online'
}

export function normalizeTerm(value) {
  return String(value ?? '')
    .replace(/\s+/g, '')
    .replace(/^@+/, '')
    .toLowerCase()
}

export async function searchProfilesByUsername(rawTerm, options = {}) {
  const client = await getSupabase()
  if (!client) return []

  const term = normalizeTerm(rawTerm)
  if (!term) return []

  const { data, error } = await client.rpc('search_profiles', {
    term,
    max_results: options.limit ?? 12,
  })

  if (error) throw error

  return (data ?? []).filter(
    (profile) => profile?.id && profile.id !== options.excludeId,
  )
}

export async function fetchContacts(ownerId) {
  const client = await getSupabase()
  if (!client || !ownerId) return []

  const { data, error } = await client
    .from('contacts')
    .select(
      `id, alias, created_at, profile:profiles!contacts_contact_id_fkey(${PROFILE_COLUMNS})`,
    )
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false })

  if (error) throw error

  return (data ?? []).filter((row) => row.profile)
}

export async function addContact(ownerId, contactId) {
  const client = await getSupabase()
  if (!client) throw new Error('Supabase no está configurado.')

  const { error } = await client
    .from('contacts')
    .insert({ owner_id: ownerId, contact_id: contactId })

  if (error) {
    if (error.code === '23505') return { duplicate: true }
    throw error
  }

  return { duplicate: false }
}

export async function removeContact(ownerId, contactId) {
  const client = await getSupabase()
  if (!client) throw new Error('Supabase no está configurado.')

  const { error } = await client
    .from('contacts')
    .delete()
    .eq('owner_id', ownerId)
    .eq('contact_id', contactId)

  if (error) throw error
}

function buildProfilePatch(patch) {
  const payload = {}

  if (patch.full_name !== undefined) {
    payload.full_name = String(patch.full_name ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 60)
  }

  if (patch.status !== undefined) {
    payload.status = normalizePresence(patch.status)
  }

  if (patch.status_message !== undefined) {
    payload.status_message =
      String(patch.status_message ?? '')
        .trim()
        .slice(0, 140) || null
  }

  if (patch.avatar_url !== undefined) {
    payload.avatar_url = patch.avatar_url || null
  }

  if (patch.avatar_original_url !== undefined) {
    payload.avatar_original_url = patch.avatar_original_url || null
  }

  if (patch.banner_url !== undefined) {
    payload.banner_url = patch.banner_url || null
  }

  if (patch.banner_original_url !== undefined) {
    payload.banner_original_url = patch.banner_original_url || null
  }

  return payload
}

export async function updateOwnProfile(userId, patch) {
  const client = await getSupabase()
  if (!client || !userId) {
    throw new Error('Necesitas iniciar sesión.')
  }

  const payload = buildProfilePatch(patch)
  if (Object.keys(payload).length === 0) return null

  const { data, error } = await client
    .from('profiles')
    .update(payload)
    .eq('id', userId)
    .select(PROFILE_COLUMNS)
    .maybeSingle()

  if (error) throw error

  return data
}

export async function uploadProfileImage(userId, dataUrl, prefix = 'avatar') {
  const client = await getSupabase()
  if (!client || !userId) {
    throw new Error('Necesitas iniciar sesión.')
  }

  const response = await fetch(dataUrl)
  const blob = await response.blob()

  if (!blob.size) throw new Error('La imagen está vacía.')

  const extension = blob.type === 'image/png' ? 'png' : 'jpg'
  const path = `${userId}/${prefix}-${Date.now()}.${extension}`

  const { error } = await client.storage.from('avatars').upload(path, blob, {
    contentType: blob.type || 'image/jpeg',
    cacheControl: '3600',
    upsert: false,
  })

  if (error) throw error

  const { data } = client.storage.from('avatars').getPublicUrl(path)
  return data.publicUrl
}

export function uploadAvatar(userId, dataUrl) {
  return uploadProfileImage(userId, dataUrl, 'avatar')
}

/**
 * Sube el archivo original tal cual (sin canvas ni recompresión). El encuadre
 * visible se guarda después en la URL y se aplica con CSS.
 */
export async function uploadProfileFile(userId, file, prefix = 'avatar') {
  const client = await getSupabase()
  if (!client || !userId) {
    throw new Error('Necesitas iniciar sesión.')
  }

  if (!file?.size) throw new Error('La imagen está vacía.')

  const type = String(file.type || 'image/jpeg').toLowerCase()
  const extension =
    type === 'image/png'
      ? 'png'
      : type === 'image/webp'
        ? 'webp'
        : type === 'image/gif'
          ? 'gif'
          : 'jpg'
  const path = `${userId}/${prefix}-${Date.now()}.${extension}`
  const { error } = await client.storage.from('avatars').upload(path, file, {
    contentType: type,
    cacheControl: '3600',
    upsert: false,
  })

  if (error) throw error

  const { data } = client.storage.from('avatars').getPublicUrl(path)
  return data.publicUrl
}
