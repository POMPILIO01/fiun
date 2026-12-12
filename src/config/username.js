export const USERNAME_PATTERN = /^[a-z0-9._]{3,20}$/

export function normalizeUsername(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9._]/g, '')
    .slice(0, 20)
}

/** Propone un username válido a partir del correo o del nombre del usuario. */
export function suggestUsername(user) {
  const email = String(user?.email ?? '')
  const metadata = user?.user_metadata ?? {}
  const raw =
    email.split('@')[0] ||
    metadata.user_name ||
    metadata.preferred_username ||
    metadata.full_name ||
    metadata.name ||
    ''

  const candidate = normalizeUsername(raw).replace(/^[._]+/, '')

  if (candidate.length >= 3) return candidate

  const suffix = String(user?.id ?? '')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 4)
    .toLowerCase()

  return normalizeUsername(`${candidate || 'fiun'}${suffix || 'user'}`)
}
