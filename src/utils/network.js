/**
 * Utilidades de red compartidas por la app y la caché offline.
 *
 * `navigator.onLine` es la señal más fiable para saber si el dispositivo tiene
 * conexión. En Android WebView y en navegadores de escritorio funciona con los
 * eventos online/offline, así que lo usamos como primera comprobación y, si una
 * petición falla de todas formas, tratamos el error como falta de red.
 */
export function isBrowserOnline() {
  if (typeof navigator === 'undefined') return true
  if (typeof navigator.onLine === 'boolean') return navigator.onLine
  return true
}

const NETWORK_ERROR_PATTERNS = [
  'failed to fetch',
  'fetch failed',
  'load failed',
  'networkerror',
  'network request failed',
  'network error',
  'networkerror',
  'offline',
  'internet connection',
  'no se pudo conectar con el servidor',
  'err_internet_disconnected',
  'err_network_changed',
  'econnreset',
  'econnrefused',
  'enotfound',
  'unable to resolve host',
  'timed out',
  'timeout',
]

/** Detecta una operación cancelada por el usuario (AbortController). */
export function isAbortError(error) {
  if (!error) return false
  if (error.name === 'AbortError' || error.code === 'ABORT_ERR') return true
  const message = String(error?.message ?? error).toLowerCase()
  return (
    message.includes('abort') ||
    message.includes('cancelado') ||
    message.includes('cancelada') ||
    message.includes('canceled')
  )
}

/** Detecta errores que significan «no hay red», no un rechazo del servidor. */
export function isNetworkError(error) {
  const message = String(error?.message ?? error ?? '')
    .toLowerCase()
    .trim()

  if (!message) return false

  return NETWORK_ERROR_PATTERNS.some((pattern) => message.includes(pattern))
}
