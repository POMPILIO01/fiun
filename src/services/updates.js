import { Capacitor } from '@capacitor/core'
import { APP_BUILD_ID, APP_VERSION } from '../config/update'

export const GITHUB_REPO = 'POMPILIO01/fiun'
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases/latest`
const GITHUB_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`

/** Espejo de descarga servido por Supabase para evitar bloqueos del CDN de GitHub. */
function getUpdateMirrorUrl(version) {
  const base = String(import.meta.env.VITE_SUPABASE_URL ?? '')
    .trim()
    .replace(/\/$/, '')

  if (!base) return ''

  const url = new URL(`${base}/functions/v1/fiun-update`)
  if (version) url.searchParams.set('version', version)
  return url.toString()
}

function parseVersion(value) {
  return String(value ?? '')
    .trim()
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .map((part) => Number.parseInt(part, 10))
    .map((part) => (Number.isFinite(part) ? part : 0))
}

/** Compara dos versiones tipo 1.5.12. Devuelve >0 si `first` es más nueva. */
export function compareVersions(first, second) {
  const a = parseVersion(first)
  const b = parseVersion(second)
  const length = Math.max(a.length, b.length)

  for (let index = 0; index < length; index += 1) {
    const left = a[index] ?? 0
    const right = b[index] ?? 0

    if (left !== right) return left - right
  }

  return 0
}

/**
 * Última release de GitHub (el APK que se publica al subir a main).
 * Se usa dentro del APK, donde no existe un version.json remoto.
 */
export async function fetchGithubRelease() {
  const response = await fetch(GITHUB_API_URL, {
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  })

  if (!response.ok) return null

  const data = await response.json()
  if (!data || typeof data !== 'object') return null

  const tag = String(data.tag_name ?? '').trim()
  const apk = Array.isArray(data.assets)
    ? data.assets.find((asset) => /\.apk$/i.test(asset?.name ?? ''))
    : null

  // Sin APK no hay nada que instalar (por ejemplo, una release solo web).
  if (!apk) return null

  const version = tag.replace(/^v/i, '')
  const mirrorUrl = getUpdateMirrorUrl(version)

  return {
    version,
    buildId: tag,
    downloadUrl: mirrorUrl || apk.browser_download_url,
    fallbackDownloadUrl: apk.browser_download_url,
    notes: typeof data.body === 'string' ? data.body : '',
    publishedAt: data.published_at ?? null,
    source: 'github',
  }
}

/**
 * Descarga el version.json publicado junto a la app web.
 * Se añade un parámetro para esquivar cualquier caché intermedia.
 */
export async function fetchDeployedWebVersion() {
  const base =
    typeof document !== 'undefined' ? document.baseURI : window.location.href
  const url = new URL('version.json', base)
  url.searchParams.set('t', Date.now().toString(36))

  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) return null

  const data = await response.json()
  if (!data || typeof data !== 'object') return null

  return {
    version: typeof data.version === 'string' ? data.version : '',
    buildId: typeof data.buildId === 'string' ? data.buildId : '',
    downloadUrl: null,
    notes: '',
    publishedAt: data.builtAt ?? null,
    source: 'web',
  }
}

/** Consulta la fuente de actualizaciones adecuada (APK o web). */
export async function fetchDeployedVersion() {
  if (Capacitor.isNativePlatform()) {
    return fetchGithubRelease()
  }

  return fetchDeployedWebVersion()
}

/** ¿La versión publicada es distinta de la que está ejecutándose? */
export function isNewerVersion(remote) {
  if (!remote) return false

  if (remote.source === 'github') {
    if (!remote.version) return false
    if (remote.version === APP_VERSION) return false
    return compareVersions(remote.version, APP_VERSION) > 0
  }

  if (remote.buildId) return remote.buildId !== APP_BUILD_ID
  return Boolean(remote.version && remote.version !== APP_VERSION)
}
