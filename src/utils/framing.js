/**
 * Encuadre ligero y persistente para fotos de perfil, banners y estados.
 *
 * El encuadre se describe con tres números: posición horizontal y vertical
 * (porcentaje, igual que `object-position`) y acercamiento (1–3×). La imagen
 * original nunca se recorta ni se vuelve a comprimir: el navegador la pinta con
 * `object-fit: cover` y estos valores.
 *
 * En URLs remotas el encuadre viaja como fragmento (`#fiun-frame=x,y,zoom`),
 * que el navegador no envía al servidor ni vuelve a descargar la imagen. En
 * perfiles locales y estados se guarda además como campo estructurado.
 */

export const FRAME_HASH_KEY = 'fiun-frame'

export const DEFAULT_FRAMING = Object.freeze({ x: 50, y: 50, zoom: 1 })
// Encuadre histórico de los estados (rostros y sujetos en el tercio superior).
export const STATUS_DEFAULT_FRAMING = Object.freeze({ x: 50, y: 20, zoom: 1 })

export const MIN_FRAMING_ZOOM = 1
export const MAX_FRAMING_ZOOM = 3

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function round(value, digits = 2) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function parseToken(value) {
  const parts = String(value ?? '')
    .split(',')
    .map((part) => Number(part.trim()))

  if (parts.length < 2) return null
  if (!Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null

  return {
    x: parts[0],
    y: parts[1],
    zoom: Number.isFinite(parts[2]) ? parts[2] : 1,
  }
}

export function hasFraming(value) {
  if (typeof value === 'string') return Boolean(parseToken(value))
  if (!value || typeof value !== 'object') return false

  return (
    Number.isFinite(Number(value.x)) && Number.isFinite(Number(value.y))
  )
}

export function normalizeFraming(raw, fallback = DEFAULT_FRAMING) {
  const base = hasFraming(fallback) ? fallback : DEFAULT_FRAMING
  const source = typeof raw === 'string' ? parseToken(raw) : raw

  if (!hasFraming(source)) {
    return normalizeFraming(base, DEFAULT_FRAMING)
  }

  const zoomValue = Number(source.zoom)

  return {
    x: round(clamp(Number(source.x), 0, 100)),
    y: round(clamp(Number(source.y), 0, 100)),
    zoom: round(
      clamp(
        Number.isFinite(zoomValue) ? zoomValue : 1,
        MIN_FRAMING_ZOOM,
        MAX_FRAMING_ZOOM,
      ),
    ),
  }
}

export function sameFraming(first, second, fallback = DEFAULT_FRAMING) {
  if (!hasFraming(first) && !hasFraming(second)) return true

  const a = normalizeFraming(first, fallback)
  const b = normalizeFraming(second, fallback)

  return a.x === b.x && a.y === b.y && a.zoom === b.zoom
}

export function formatFramingToken(framing) {
  const value = normalizeFraming(framing)

  return `${round(value.x)},${round(value.y)},${round(value.zoom)}`
}

export function parseFramingFromUrl(url) {
  if (typeof url !== 'string' || !url) return null

  const hashIndex = url.indexOf('#')
  if (hashIndex < 0) return null

  const hash = url.slice(hashIndex + 1)
  const entry = hash
    .split('&')
    .find((part) => part.startsWith(`${FRAME_HASH_KEY}=`))

  if (!entry) return null

  try {
    const parsed = parseToken(
      decodeURIComponent(entry.slice(FRAME_HASH_KEY.length + 1)),
    )
    return parsed ? normalizeFraming(parsed) : null
  } catch {
    return null
  }
}

export function stripFramingFromUrl(url) {
  const raw = String(url ?? '')
  const hashIndex = raw.indexOf('#')
  if (hashIndex < 0) return raw

  const hash = raw.slice(hashIndex + 1)
  if (!hash.includes(`${FRAME_HASH_KEY}=`)) return raw

  const kept = hash
    .split('&')
    .filter((part) => part && !part.startsWith(`${FRAME_HASH_KEY}=`))

  return kept.length
    ? `${raw.slice(0, hashIndex)}#${kept.join('&')}`
    : raw.slice(0, hashIndex)
}

/**
 * Devuelve la misma URL remota con el encuadre en el fragmento. Las URLs
 * locales (`data:`/`blob:`) se dejan intactas porque el encuadre va en el
 * objeto del perfil o del estado.
 */
export function applyFramingToUrl(url, framing) {
  const raw = String(url ?? '').trim()
  if (!raw) return ''
  if (!/^https?:\/\//i.test(raw)) return raw

  const base = stripFramingFromUrl(raw)
  const hashIndex = base.indexOf('#')
  const existingHash =
    hashIndex >= 0
      ? base
          .slice(hashIndex + 1)
          .split('&')
          .filter(Boolean)
      : []
  const prefix = hashIndex >= 0 ? base.slice(0, hashIndex) : base

  existingHash.push(
    `${FRAME_HASH_KEY}=${encodeURIComponent(formatFramingToken(framing))}`,
  )

  return `${prefix}#${existingHash.join('&')}`
}

/** Prioriza el encuadre explícito; si no existe, lo lee de la URL. */
export function resolveFraming(framing, url, fallback = DEFAULT_FRAMING) {
  if (hasFraming(framing)) return normalizeFraming(framing, fallback)

  const parsed = parseFramingFromUrl(url)
  if (parsed) return parsed

  return normalizeFraming(fallback, DEFAULT_FRAMING)
}

/**
 * Estilos inline mínimos para pintar una imagen con el encuadre guardado.
 * Solo usa `object-fit`/`object-position` y `transform` (acelerado por GPU).
 */
export function framingStyle(framing, fallback = DEFAULT_FRAMING) {
  const value = normalizeFraming(framing, fallback)

  return {
    objectFit: 'cover',
    objectPosition: `${value.x}% ${value.y}%`,
    ...(value.zoom > 1.0001
      ? {
          transform: `scale(${value.zoom})`,
          transformOrigin: `${value.x}% ${value.y}%`,
        }
      : null),
  }
}
