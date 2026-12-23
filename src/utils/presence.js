/**
 * Presencia de usuarios en Fiun.
 *
 * Se distinguen tres estados de ciclo de vida:
 *  - active: la app está abierta en primer plano y el latido es reciente.
 *  - background: la sesión sigue activa pero la app está pausada o en otra app.
 *  - offline: sesión cerrada, sin conexión o latido caducado por TTL.
 *
 * Los umbrales se comparten con la función SQL `fiun_effective_presence` para
 * que el cliente y Supabase descarten por igual una presencia fantasma tras un
 * cierre forzado.
 */
export const PRESENCE_ACTIVE = 'active'
export const PRESENCE_BACKGROUND = 'background'
export const PRESENCE_OFFLINE = 'offline'

export const PRESENCE_HEARTBEAT_MS = 20_000
export const PRESENCE_ACTIVE_TTL_MS = 60_000
export const PRESENCE_BACKGROUND_TTL_MS = 24 * 60 * 60 * 1000

export const PRESENCE_STATES = [
  PRESENCE_ACTIVE,
  PRESENCE_BACKGROUND,
  PRESENCE_OFFLINE,
]

export const PRESENCE_STATE_LABELS = {
  [PRESENCE_ACTIVE]: 'Activo',
  [PRESENCE_BACKGROUND]: 'En segundo plano',
  [PRESENCE_OFFLINE]: 'Desconectado',
}

export const PRESENCE_STATE_LONG_LABELS = {
  [PRESENCE_ACTIVE]: 'Activo ahora',
  [PRESENCE_BACKGROUND]: 'En segundo plano o sin usar la app',
  [PRESENCE_OFFLINE]: 'Cerrada por completo o desconectada',
}

const PRESENCE_STATE_COMPACT_LABELS = {
  [PRESENCE_ACTIVE]: 'Activo',
  [PRESENCE_BACKGROUND]: 'Segundo plano',
  [PRESENCE_OFFLINE]: 'Desconectado',
}

const PRESENCE_STATE_SET = new Set(PRESENCE_STATES)

export function normalizePresenceState(value) {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase()

  if (PRESENCE_STATE_SET.has(raw)) return raw
  if (raw === 'foreground' || raw === 'activo' || raw === 'online') {
    return PRESENCE_ACTIVE
  }
  if (
    raw === 'segundo_plano' ||
    raw === 'backgrounded' ||
    raw === 'paused' ||
    raw === 'away'
  ) {
    return PRESENCE_BACKGROUND
  }
  if (
    raw === 'desconectado' ||
    raw === 'disconnected' ||
    raw === 'closed' ||
    raw === 'cerrado'
  ) {
    return PRESENCE_OFFLINE
  }

  return null
}

export function presenceTimestamp(value) {
  if (value === null || value === undefined || value === '') return 0
  const time = typeof value === 'number' ? value : Date.parse(String(value))
  return Number.isFinite(time) && time > 0 ? time : 0
}

/**
 * Calcula el estado efectivo a partir de la marca guardada y su antigüedad.
 * Un latido activo vencido se considera desconectado (por ejemplo, tras un
 * cierre forzado en el que Android no dejó ejecutar ningún evento JS).
 */
export function effectivePresenceState(
  rawState,
  lastSeen,
  now = Date.now(),
) {
  const state = normalizePresenceState(rawState)
  if (!state) return PRESENCE_OFFLINE

  const seenAt = presenceTimestamp(lastSeen)
  const current = Number.isFinite(Number(now)) ? Number(now) : Date.now()

  if (state === PRESENCE_ACTIVE) {
    if (!seenAt) return PRESENCE_OFFLINE
    const age = current - seenAt
    return age <= PRESENCE_ACTIVE_TTL_MS ? PRESENCE_ACTIVE : PRESENCE_OFFLINE
  }

  if (state === PRESENCE_BACKGROUND) {
    if (!seenAt) return PRESENCE_BACKGROUND
    const age = current - seenAt
    return age <= PRESENCE_BACKGROUND_TTL_MS
      ? PRESENCE_BACKGROUND
      : PRESENCE_OFFLINE
  }

  return PRESENCE_OFFLINE
}

export function presenceStateLabel(state) {
  return PRESENCE_STATE_LABELS[normalizePresenceState(state) ?? PRESENCE_OFFLINE]
}

export function presenceStateCompactLabel(state) {
  return (
    PRESENCE_STATE_COMPACT_LABELS[
      normalizePresenceState(state) ?? PRESENCE_OFFLINE
    ]
  )
}

export function presenceStateLongLabel(state) {
  return (
    PRESENCE_STATE_LONG_LABELS[
      normalizePresenceState(state) ?? PRESENCE_OFFLINE
    ]
  )
}

export function presenceDotClass(state) {
  const normalized = normalizePresenceState(state) ?? PRESENCE_OFFLINE
  if (normalized === PRESENCE_ACTIVE) return 'is-active'
  if (normalized === PRESENCE_BACKGROUND) return 'is-background'
  return 'is-offline'
}

export function presenceStateClass(state) {
  const normalized = normalizePresenceState(state) ?? PRESENCE_OFFLINE
  return `is-${normalized}`
}

export function presencePriority(state) {
  const normalized = normalizePresenceState(state) ?? PRESENCE_OFFLINE
  if (normalized === PRESENCE_ACTIVE) return 2
  if (normalized === PRESENCE_BACKGROUND) return 1
  return 0
}

/**
 * Obtiene la presencia visible de un contacto. Prioriza el estado efectivo ya
 * calculado (`presenceState`) y, para datos antiguos, aplica el TTL al estado
 * crudo. Los datos heredados sin estado explícito solo se consideran activos si
 * tienen un `lastSeen` reciente, evitando arrastrar «en línea» fantasma.
 */
export function resolveContactPresence(store, now = Date.now()) {
  if (!store) return PRESENCE_OFFLINE

  if (
    store.presenceHidden === true ||
    store.showPresence === false ||
    store.presencePrivacy === 'hidden' ||
    store.show_last_seen === false ||
    store.hide_last_seen === true
  ) {
    return PRESENCE_OFFLINE
  }

  const explicit = normalizePresenceState(store.presenceState)
  if (explicit) return explicit

  const raw = normalizePresenceState(
    store.presence_state ?? store.presenceRawState,
  )
  if (raw) {
    return effectivePresenceState(
      raw,
      store.lastSeen ?? store.last_seen_at,
      now,
    )
  }

  if (store.online) {
    const seenAt = presenceTimestamp(store.lastSeen ?? store.last_seen_at)
    if (!seenAt) return PRESENCE_OFFLINE
    return effectivePresenceState(PRESENCE_ACTIVE, seenAt, now)
  }

  return PRESENCE_OFFLINE
}

export function isPresenceActive(store, now = Date.now()) {
  return resolveContactPresence(store, now) === PRESENCE_ACTIVE
}

export function sortByPresence(first, second) {
  return (
    presencePriority(resolveContactPresence(second)) -
      presencePriority(resolveContactPresence(first)) ||
    String(first?.name ?? '').localeCompare(String(second?.name ?? ''), 'es')
  )
}
