import { APP_BUILD_ID, APP_VERSION } from '../config/update'

/**
 * Descarga el version.json publicado junto a la app.
 * Se añade un parámetro para esquivar cualquier caché intermedia.
 */
export async function fetchDeployedVersion() {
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
  }
}

/** ¿La versión publicada es distinta de la que está ejecutándose? */
export function isNewerVersion(remote) {
  if (!remote) return false
  if (remote.buildId) return remote.buildId !== APP_BUILD_ID
  return Boolean(remote.version && remote.version !== APP_VERSION)
}
