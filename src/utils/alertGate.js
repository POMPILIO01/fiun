import { getServerNow } from '../services/serverClock'

// Una alerta de mensaje/zumbido solo es válida si el evento del servidor es
// reciente y su ID no se procesó ya. Los Sets se mantienen acotados para no
// consumir RAM en teléfonos de gama baja.
export const ALERT_FRESH_MS = 60_000
export const ALERT_CLOCK_SKEW_MS = 5 * 60_000
export const MAX_SEEN_ALERT_IDS = 200

const ALERT_WATERMARK_PREFIX = 'fiun-last-alerted-ts'

function getLocalStorage() {
  if (typeof window === 'undefined') return null

  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function alertWatermarkKey(userId) {
  return `${ALERT_WATERMARK_PREFIX}:${userId || 'local'}`
}

export function readLastAlertedTs(userId) {
  if (!userId) return 0
  const storage = getLocalStorage()
  if (!storage) return 0

  try {
    const raw = storage.getItem(alertWatermarkKey(userId))
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

export function writeLastAlertedTs(userId, timestamp) {
  if (!userId) return
  const storage = getLocalStorage()
  if (!storage) return

  const value = Number(timestamp)
  if (!Number.isFinite(value) || value <= 0) return

  try {
    storage.setItem(alertWatermarkKey(userId), String(Math.round(value)))
  } catch {
    // Sin almacenamiento disponible: la marca sigue en memoria.
  }
}

export function firstTimestamp(value) {
  if (value === null || value === undefined || value === '') return 0
  const time = typeof value === 'number' ? value : new Date(value).getTime()
  return Number.isFinite(time) && time > 0 ? time : 0
}

export function messageAlertTime(message) {
  return (
    firstTimestamp(message?.sentAt) ||
    firstTimestamp(message?.sent_at) ||
    firstTimestamp(message?.createdAt) ||
    firstTimestamp(message?.created_at)
  )
}

export function isFreshAlertTimestamp(value, now = getServerNow()) {
  const time = firstTimestamp(value)
  if (!time) return false
  const age = now - time
  return age <= ALERT_FRESH_MS && age >= -ALERT_CLOCK_SKEW_MS
}

export function isFreshAlertMessage(message, now = getServerNow()) {
  return isFreshAlertTimestamp(messageAlertTime(message), now)
}

/** Frescura para marcas de recepción local (no timestamps del servidor). */
export function isFreshLocalTimestamp(value, now = Date.now()) {
  return isFreshAlertTimestamp(value, now)
}

/**
 * Un evento con timestamp menor o igual a la marca de agua ya fue alertado
 * antes (o es historial viejo). Solo el flujo en vivo con un ID nuevo puede
 * saltarse esta comprobación.
 */
export function shouldSkipByWatermark(
  timestamp,
  lastAlertedTs,
  { bypass = false } = {},
) {
  if (bypass) return false
  const time = firstTimestamp(timestamp)
  const watermark = Number(lastAlertedTs) || 0
  return watermark > 0 && time > 0 && time <= watermark
}

export function isValidIncomingSenderId(senderId, ownId) {
  return (
    typeof senderId === 'string' &&
    senderId.trim() !== '' &&
    senderId !== ownId
  )
}

export function markSeenBounded(set, id, limit = MAX_SEEN_ALERT_IDS) {
  if (!id) return
  set.add(id)
  let excess = set.size - limit
  if (excess <= 0) return

  for (const oldest of set) {
    set.delete(oldest)
    excess -= 1
    if (excess <= 0) break
  }
}
