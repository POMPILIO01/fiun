import { getSupabase, getSupabaseSync } from '../config/supabase'
import { normalizeThemeId } from '../config/themes'
import {
  prepareProfileUpload,
  PROFILE_IMAGE_MIME_TYPES,
  PROFILE_UPLOAD_MAX_BYTES,
} from '../utils/images'

export const PROFILE_COLUMNS =
  'id, username, full_name, avatar_url, avatar_original_url, banner_url, banner_original_url, status, status_message, presence_state, last_seen_at, interface_theme'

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

  if (patch.interface_theme !== undefined) {
    const themeId = normalizeThemeId(patch.interface_theme)
    if (themeId) payload.interface_theme = themeId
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

const THEME_CHANNEL_NAME = 'fiun-interface-themes'

/**
 * Avisa al instante a los demás dispositivos conectados de que una persona
 * cambió su color de interfaz. El cambio también queda guardado en su perfil,
 * así que el sondeo habitual lo recupera aunque el aviso en vivo se pierda.
 */
export async function subscribeToThemeChanges(onChange) {
  const client = await getSupabase()
  if (!client) return null

  return client
    .channel(THEME_CHANNEL_NAME, {
      config: { broadcast: { self: false } },
    })
    .on('broadcast', { event: 'theme' }, (message) => {
      onChange?.(message?.payload ?? null)
    })
    .subscribe()
}

export function unsubscribeFromThemeChanges(channel) {
  const client = getSupabaseSync()
  if (client && channel) client.removeChannel(channel)
}

const PROFILE_BUCKET = 'avatars'
const PROFILE_UPLOAD_ATTEMPTS = 6
const PROFILE_UPLOAD_RETRY_FLOOR = 64 * 1024

function storageErrorText(error) {
  return [
    error?.message,
    error?.error,
    error?.code,
    error?.status,
    error?.statusCode,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function isObjectTooLargeError(error) {
  const text = storageErrorText(error)
  return (
    text.includes('maximum allowed size') ||
    text.includes('object exceeded') ||
    text.includes('payload too large') ||
    text.includes('entity too large') ||
    text.includes('file size') ||
    text.includes('too large') ||
    /\b413\b/.test(text)
  )
}

function isMimeTypeError(error) {
  const text = storageErrorText(error)
  return (
    text.includes('mime type') ||
    text.includes('invalid file type') ||
    text.includes('not supported')
  )
}

/**
 * Sube una foto de perfil o banner adaptándola automáticamente al límite del
 * bucket. Primero se intenta conservar el archivo original; si el servidor lo
 * rechaza por tamaño o formato, se recomprime y se reintenta con un objetivo
 * menor hasta que quepa. La URL devuelta es la del archivo completo (sin
 * recortar), que es la que se abre a pantalla completa en el visor.
 */
async function uploadProfileBlob(client, userId, file, prefix) {
  let maxBytes = PROFILE_UPLOAD_MAX_BYTES
  let allowedMimeTypes = [...PROFILE_IMAGE_MIME_TYPES]
  let lastSizeError = null

  for (let attempt = 0; attempt < PROFILE_UPLOAD_ATTEMPTS; attempt += 1) {
    const prepared = await prepareProfileUpload(file, {
      maxBytes,
      allowedMimeTypes,
      forceReencode: attempt > 0,
    })

    const path = `${userId}/${prefix}-${Date.now()}-${attempt}.${prepared.extension}`
    const { error } = await client.storage.from(PROFILE_BUCKET).upload(
      path,
      prepared.blob,
      {
        contentType: prepared.contentType,
        cacheControl: '3600',
        upsert: false,
      },
    )

    if (!error) {
      const { data } = client.storage.from(PROFILE_BUCKET).getPublicUrl(path)
      return data.publicUrl
    }

    if (isMimeTypeError(error) && attempt < PROFILE_UPLOAD_ATTEMPTS - 1) {
      allowedMimeTypes = ['image/jpeg']
      maxBytes = Math.max(
        PROFILE_UPLOAD_RETRY_FLOOR,
        Math.floor(maxBytes * 0.9),
      )
      continue
    }

    if (isObjectTooLargeError(error) && attempt < PROFILE_UPLOAD_ATTEMPTS - 1) {
      lastSizeError = error
      maxBytes = Math.max(
        PROFILE_UPLOAD_RETRY_FLOOR,
        Math.floor(
          Math.min(maxBytes * 0.65, Math.max(prepared.size * 0.62, 1)),
        ),
      )
      continue
    }

    if (isObjectTooLargeError(error)) {
      lastSizeError = error
      break
    }

    throw error
  }

  if (lastSizeError) {
    throw new Error(
      'La imagen es demasiado grande para el servidor incluso después de optimizarla. Prueba con otra foto.',
    )
  }

  throw new Error('No se pudo subir la imagen.')
}

export async function uploadProfileImage(userId, dataUrl, prefix = 'avatar') {
  const client = await getSupabase()
  if (!client || !userId) {
    throw new Error('Necesitas iniciar sesión.')
  }

  const response = await fetch(dataUrl)
  const blob = await response.blob()

  if (!blob.size) throw new Error('La imagen está vacía.')

  return uploadProfileBlob(client, userId, blob, prefix)
}

export function uploadAvatar(userId, dataUrl) {
  return uploadProfileImage(userId, dataUrl, 'avatar')
}

/**
 * Sube la foto de perfil o el banner. Si la imagen original entra en el
 * límite del bucket se conserva intacta; si no, se adapta automáticamente
 * manteniendo la máxima resolución y calidad que el servidor permite.
 */
export async function uploadProfileFile(userId, file, prefix = 'avatar') {
  const client = await getSupabase()
  if (!client || !userId) {
    throw new Error('Necesitas iniciar sesión.')
  }

  if (!file?.size) throw new Error('La imagen está vacía.')

  return uploadProfileBlob(client, userId, file, prefix)
}
