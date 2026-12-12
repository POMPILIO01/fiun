import { STATUS_TTL_MS } from '../config/statusConfig'

export function getStatusAuthorId(status) {
  return status?.userId ?? status?.storeId ?? status?.author ?? ''
}

export function getStatusRemainingMs(status, now = Date.now()) {
  const createdAt = new Date(status?.createdAt).getTime()

  if (!Number.isFinite(createdAt)) return 0

  return Math.max(0, createdAt + STATUS_TTL_MS - now)
}

export function isStatusActive(status, now = Date.now()) {
  return getStatusRemainingMs(status, now) > 0
}

export function formatStatusExpiry(status, now = Date.now()) {
  const remaining = getStatusRemainingMs(status, now)

  if (remaining <= 0) return 'Expirado'

  const minutes = Math.max(1, Math.ceil(remaining / 60000))

  if (minutes < 60) return `${minutes} min restantes`

  const hours = Math.floor(minutes / 60)

  return `${hours} h restantes`
}
