import { DEFAULT_FRAMING, resolveFraming } from '../utils/framing'
import { CURRENT_USER } from './devAuth'

export const PROFILE_STORAGE_KEY = 'fiun-profile'

export function getProfileStorageKey(userId) {
  return userId ? `${PROFILE_STORAGE_KEY}:${userId}` : PROFILE_STORAGE_KEY
}

export const PROFILE_NAME_MAX_LENGTH = 28
export const PROFILE_EMAIL_MAX_LENGTH = 60
export const PROFILE_PHRASE_MAX_LENGTH = 120

const IMAGE_DATA_URL_PATTERN = /^data:image\/(?:png|jpe?g|webp|gif);base64,/i
const IMAGE_URL_PATTERN = /^https?:\/\/\S+$/i

export const DEFAULT_PROFILE = Object.freeze({
  id: CURRENT_USER?.id ?? 'user_test_1',
  nombre: CURRENT_USER?.nombre ?? 'Usuario',
  email: CURRENT_USER?.email ?? '',
  phrase: '',
  photo: '',
  photoOriginal: '',
  photoFraming: { ...DEFAULT_FRAMING },
  banner: '',
  bannerOriginal: '',
  bannerFraming: { ...DEFAULT_FRAMING },
})

function normalizeImage(value) {
  const image = String(value ?? '').trim()

  return IMAGE_DATA_URL_PATTERN.test(image) || IMAGE_URL_PATTERN.test(image)
    ? image
    : ''
}

export function normalizeProfile(rawProfile, authUser = null) {
  const raw = rawProfile ?? {}
  const authName =
    authUser?.user_metadata?.full_name || authUser?.user_metadata?.name
  const photo = normalizeImage(raw.photo)
  const banner = normalizeImage(raw.banner)
  // El encuadre se guarda aparte: el archivo original queda intacto y puede
  // recuperarse aunque el perfil se vuelva a cargar o sincronizar.
  const photoFraming = resolveFraming(
    raw.photoFraming ?? raw.avatarFraming,
    photo,
    DEFAULT_FRAMING,
  )
  const bannerFraming = resolveFraming(
    raw.bannerFraming,
    banner,
    DEFAULT_FRAMING,
  )

  return {
    id: authUser?.id ?? DEFAULT_PROFILE.id,
    nombre: String(raw.nombre ?? authName ?? DEFAULT_PROFILE.nombre)
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, PROFILE_NAME_MAX_LENGTH),
    email: String(raw.email ?? authUser?.email ?? DEFAULT_PROFILE.email)
      .trim()
      .slice(0, PROFILE_EMAIL_MAX_LENGTH),
    phrase: String(raw.phrase ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, PROFILE_PHRASE_MAX_LENGTH),
    photo,
    // Compatibilidad con perfiles antiguos que solo guardaban el recorte.
    photoOriginal: normalizeImage(raw.photoOriginal) || photo,
    photoFraming,
    banner,
    bannerOriginal: normalizeImage(raw.bannerOriginal) || banner,
    bannerFraming,
  }
}

export function getInitialProfile(authUser = null) {
  const userId = authUser?.id ?? DEFAULT_PROFILE.id
  const storageKey = getProfileStorageKey(userId)

  try {
    let storedProfile = window.localStorage.getItem(storageKey)

    // Compatibilidad con el perfil guardado por versiones anteriores en DEV.
    if (!storedProfile && userId === DEFAULT_PROFILE.id) {
      storedProfile = window.localStorage.getItem(PROFILE_STORAGE_KEY)
    }

    if (storedProfile) {
      const profile = normalizeProfile(JSON.parse(storedProfile), authUser)

      if (profile.nombre) return profile
    }
  } catch {
    // El almacenamiento puede no estar disponible.
  }

  const authName =
    authUser?.user_metadata?.full_name || authUser?.user_metadata?.name

  return normalizeProfile(
    {
      nombre: authName || DEFAULT_PROFILE.nombre,
      email: authUser?.email || DEFAULT_PROFILE.email,
    },
    authUser,
  )
}
