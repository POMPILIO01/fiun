export const THEME_STORAGE_KEY = 'fiun-theme'
export const THEME_PENDING_SYNC_KEY = 'fiun-theme-pending-sync'
export const DARK_MODE_STORAGE_KEY = 'fiun-dark-mode'

/** Marca local de una cuenta recién creada (se consume al abrir la app). */
export const NEW_ACCOUNT_THEME_KEY_PREFIX = 'fiun-new-account'
/** Evita volver a resetear el aspecto de una cuenta ya inicializada. */
export const THEME_INIT_KEY_PREFIX = 'fiun-theme-init'

export const THEME_PRESETS = [
  {
    id: 'azul',
    label: 'Azul',
    hue: 210,
    swatch: 'hsl(210, 90%, 45%)',
    accent: '#0b73da',
  },
  {
    id: 'indigo',
    label: 'Índigo',
    hue: 236,
    swatch: 'hsl(236, 80%, 52%)',
    accent: '#2330e7',
  },
  {
    id: 'cian',
    label: 'Cian',
    hue: 192,
    swatch: 'hsl(192, 85%, 42%)',
    accent: '#10a2c6',
    headerScrim: 0.28,
    strongScrim: 0.3,
    panelScrim: 0.24,
  },
  {
    id: 'verde',
    label: 'Verde',
    hue: 150,
    swatch: 'hsl(150, 78%, 38%)',
    accent: '#15ac61',
    headerScrim: 0.34,
    strongScrim: 0.4,
    panelScrim: 0.32,
  },
  {
    id: 'violeta',
    label: 'Violeta',
    hue: 268,
    swatch: 'hsl(268, 80%, 55%)',
    accent: '#8630e8',
  },
  {
    id: 'fucsia',
    label: 'Fucsia',
    hue: 315,
    swatch: 'hsl(315, 80%, 50%)',
    accent: '#e619b3',
  },
  {
    id: 'naranja',
    label: 'Naranja',
    hue: 26,
    swatch: 'hsl(26, 88%, 48%)',
    accent: '#e66c0f',
    headerScrim: 0.14,
    strongScrim: 0.18,
    panelScrim: 0.08,
  },
  {
    id: 'rojo',
    label: 'Rojo',
    hue: 358,
    swatch: 'hsl(358, 70%, 50%)',
    accent: '#d9262c',
  },
]

export const DEFAULT_THEME_ID = 'azul'

export function getThemeById(themeId) {
  return (
    THEME_PRESETS.find((theme) => theme.id === themeId) ?? THEME_PRESETS[0]
  )
}

/** Devuelve el id si es un tema conocido; si no, cadena vacía. */
export function normalizeThemeId(value) {
  const id = String(value ?? '').trim()
  return THEME_PRESETS.some((theme) => theme.id === id) ? id : ''
}

/** Color de acento del tema elegido por una persona. */
export function getThemeAccent(themeId, fallback = '') {
  return (
    THEME_PRESETS.find((theme) => theme.id === themeId)?.accent ?? fallback
  )
}

/**
 * Color provisional y estable para contactos que todavía no han abierto una
 * versión que sincronice su tema. En cuanto su perfil tenga `interface_theme`
 * se usa su color real.
 */
export function getFallbackTheme(seed) {
  const text = String(seed ?? '')
  let hash = 2166136261

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619) >>> 0
  }

  return THEME_PRESETS[hash % THEME_PRESETS.length]
}

export function getContactThemeAccent(themeId, seed, fallback = '') {
  const chosen = getThemeAccent(themeId)
  if (chosen) return chosen
  if (seed) return getFallbackTheme(seed).accent
  return fallback
}

/** Modo oscuro guardado por la persona. Solo se activa si lo eligió. */
export function getStoredDarkMode() {
  try {
    return window.localStorage.getItem(DARK_MODE_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/** Vuelve al color y al modo nativos de Fiun. */
export function resetStoredAppearance() {
  try {
    window.localStorage.removeItem(THEME_STORAGE_KEY)
    window.localStorage.removeItem(DARK_MODE_STORAGE_KEY)
  } catch {
    // El almacenamiento puede no estar disponible.
  }
}

/** Marca una cuenta recién registrada para que arranque con el color nativo. */
export function markNewAccountAppearance(userId) {
  if (!userId) return

  try {
    window.localStorage.setItem(
      `${NEW_ACCOUNT_THEME_KEY_PREFIX}:${userId}`,
      '1',
    )
  } catch {
    // El almacenamiento puede no estar disponible.
  }
}

/**
 * Prepara el aspecto antes de montar la app:
 *  - una cuenta recién creada empieza siempre con el color nativo;
 *  - las cuentas ya inicializadas conservan el aspecto de este dispositivo.
 */
export function prepareAppearanceForUser(user) {
  if (!user?.id) return

  try {
    const initKey = `${THEME_INIT_KEY_PREFIX}:${user.id}`
    if (window.localStorage.getItem(initKey) === '1') return

    const pendingKey = `${NEW_ACCOUNT_THEME_KEY_PREFIX}:${user.id}`
    const pending = window.localStorage.getItem(pendingKey) === '1'
    const createdAt = Date.parse(user.created_at ?? '')
    const recentlyCreated =
      Number.isFinite(createdAt) && Date.now() - createdAt < 5 * 60 * 1000

    if (pending || recentlyCreated) resetStoredAppearance()

    window.localStorage.setItem(initKey, '1')
    window.localStorage.removeItem(pendingKey)
  } catch {
    // El almacenamiento puede no estar disponible.
  }
}

/** Borra las marcas locales de una cuenta que se elimina. */
export function clearAppearanceForUser(userId) {
  if (!userId) return

  try {
    window.localStorage.removeItem(`${NEW_ACCOUNT_THEME_KEY_PREFIX}:${userId}`)
    window.localStorage.removeItem(`${THEME_INIT_KEY_PREFIX}:${userId}`)
  } catch {
    // El almacenamiento puede no estar disponible.
  }
}

/**
 * Pinta el modo en el documento antes de que React monte la interfaz. Así la
 * pantalla de carga, el login y la app arrancan siempre con el modo correcto.
 */
export function applyColorMode(isDark) {
  const root = document.documentElement

  root.dataset.mode = isDark ? 'dark' : 'light'
  root.style.colorScheme = isDark ? 'dark' : 'light'
}
