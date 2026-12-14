import { getStatusReactionOption } from '../config/statusReactions'
import { STATUS_TTL_MS } from '../config/statusConfig'

export function getStatusAuthorId(status) {
  return status?.userId ?? status?.storeId ?? status?.author ?? ''
}

/**
 * Datos de una reacción a un estado guardada como mensaje del chat.
 * Acepta tanto el formato de la interfaz (`statusMeta`) como el de Supabase.
 */
export function getStatusReactionMeta(message) {
  const raw =
    message?.statusMeta && typeof message.statusMeta === 'object'
      ? message.statusMeta
      : message?.status_meta && typeof message.status_meta === 'object'
        ? message.status_meta
        : {}
  const option = getStatusReactionOption(raw.reaction)

  return {
    ...raw,
    reaction: option.key,
    emoji: raw.emoji || option.emoji,
    label: raw.label || option.label,
  }
}

/**
 * Frase que se muestra en el chat y en la vista previa de la conversación:
 * «Fulano reaccionó a tu publicación con 😂 Me divierte» para el dueño del
 * estado y «Reaccionaste a la publicación de Fulano con 😂 Me divierte» para
 * quien reaccionó.
 */
export function statusReactionSentence(
  message,
  { isOwn = false, contactName = '' } = {},
) {
  const meta = getStatusReactionMeta(message)
  const emoji = meta.emoji
  const label = meta.label
  const fallbackName = String(contactName ?? '').trim()
  const ownerName = String(meta.ownerName ?? '').trim()
  const actorName = String(meta.actorName ?? '').trim()

  if (isOwn) {
    return `Reaccionaste a la publicación de ${
      fallbackName || ownerName || 'tu contacto'
    } con ${emoji} ${label}`
  }

  return `${fallbackName || actorName || 'Alguien'} reaccionó a tu publicación con ${emoji} ${label}`
}

function statusTime(status) {
  const time = new Date(status?.createdAt ?? 0).getTime()
  return Number.isFinite(time) ? time : 0
}

/**
 * Agrupa las publicaciones por contacto para que el carrusel muestre un solo
 * círculo por persona. `latest` es la publicación que representa al grupo y
 * `statuses` conserva todas las publicaciones, de la más nueva a la más vieja,
 * para poder recorrerlas dentro del visor.
 */
export function groupStatusesByAuthor(statuses) {
  const groups = new Map()

  for (const status of statuses ?? []) {
    if (!status?.id) continue

    const authorId = getStatusAuthorId(status)
    if (!authorId) continue

    const group = groups.get(authorId)

    if (!group) {
      groups.set(authorId, {
        id: authorId,
        author: status.author,
        latest: status,
        statuses: [status],
      })
      continue
    }

    group.statuses.push(status)

    if (statusTime(status) > statusTime(group.latest)) {
      group.latest = status
    }
  }

  return [...groups.values()].map((group) => ({
    ...group,
    statuses: [...group.statuses].sort(
      (first, second) => statusTime(second) - statusTime(first),
    ),
  }))
}

export function getStatusRemainingMs(status, now = Date.now()) {
  const createdAt = new Date(status?.createdAt).getTime()

  if (!Number.isFinite(createdAt)) return 0

  return Math.max(0, createdAt + STATUS_TTL_MS - now)
}

export function isStatusActive(status, now = Date.now()) {
  return getStatusRemainingMs(status, now) > 0
}

/** Tiempo transcurrido desde la publicación: «Hace 42 min», «Hace 3 h»… */
export function formatStatusRelativeTime(isoDate, now = Date.now()) {
  const created = new Date(isoDate ?? 0).getTime()
  if (!Number.isFinite(created)) return ''

  const minutes = Math.max(0, Math.floor((now - created) / 60000))
  if (minutes < 1) return 'Ahora'
  if (minutes === 1) return 'Hace 1 min'
  if (minutes < 60) return `Hace ${minutes} min`

  return `Hace ${Math.floor(minutes / 60)} h`
}

export function formatStatusExpiry(status, now = Date.now()) {
  const remaining = getStatusRemainingMs(status, now)

  if (remaining <= 0) return 'Expirado'

  const minutes = Math.max(1, Math.ceil(remaining / 60000))

  if (minutes < 60) return `${minutes} min restantes`

  const hours = Math.floor(minutes / 60)

  return `${hours} h restantes`
}

const CAROUSEL_TEXT_STEPS = [
  { max: 10, size: 'clamp(34px, 10.5vw, 64px)' },
  { max: 18, size: 'clamp(28px, 8vw, 50px)' },
  { max: 32, size: 'clamp(23px, 6.2vw, 40px)' },
  { max: 56, size: 'clamp(18px, 4.8vw, 32px)' },
  { max: 90, size: 'clamp(17px, 4.6vw, 30px)' },
  { max: 140, size: 'clamp(15px, 4vw, 26px)' },
  { max: 220, size: 'clamp(13px, 3.4vw, 22px)' },
  { max: Infinity, size: 'clamp(10px, 2.7vw, 18px)' },
]

const VIEWER_TEXT_STEPS = [
  { max: 10, size: 'clamp(46px, 12vw, 112px)' },
  { max: 18, size: 'clamp(38px, 9.6vw, 90px)' },
  { max: 32, size: 'clamp(31px, 7.4vw, 72px)' },
  { max: 56, size: 'clamp(25px, 5.8vw, 56px)' },
  { max: 90, size: 'clamp(21px, 4.6vw, 44px)' },
  { max: 140, size: 'clamp(18px, 3.8vw, 34px)' },
  { max: Infinity, size: 'clamp(15px, 3vw, 28px)' },
]

/**
 * Escala el texto según su longitud para que los estados cortos luzcan
 * protagonistas y los largos sigan cabiendo sin verse diminutos.
 */
export function getStatusTextFontSize(text, variant = 'carousel') {
  const length = String(text ?? '').trim().length
  const steps = variant === 'viewer' ? VIEWER_TEXT_STEPS : CAROUSEL_TEXT_STEPS
  const step = steps.find((item) => length <= item.max) ?? steps[steps.length - 1]

  return step.size
}
