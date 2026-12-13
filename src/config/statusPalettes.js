/**
 * Paletas de fondo para los estados, inspiradas en los degradados clásicos de
 * Windows Live Messenger. Se guardan en Supabase como parte del estado.
 */
export const STATUS_BG_PALETTES = [
  {
    id: 'wlm-azul',
    label: 'Azul WLM',
    background:
      'linear-gradient(135deg, #0a4fa3 0%, #1379d8 48%, #4db8f7 100%)',
    accent: '#1379d8',
  },
  {
    id: 'menta',
    label: 'Verde menta',
    background:
      'linear-gradient(135deg, #0b5d4d 0%, #12886f 48%, #22b48f 100%)',
    accent: '#12886f',
  },
  {
    id: 'morado',
    label: 'Morado',
    background:
      'linear-gradient(135deg, #3f1f73 0%, #6b3ac0 48%, #9a63e0 100%)',
    accent: '#6b3ac0',
  },
  {
    id: 'naranja',
    label: 'Naranja cálido',
    background:
      'linear-gradient(135deg, #7a2e08 0%, #c25513 48%, #e57d2f 100%)',
    accent: '#c25513',
  },
  {
    id: 'oscuro',
    label: 'Oscuro elegante',
    background:
      'linear-gradient(135deg, #050d18 0%, #0f2138 52%, #1d3a5c 100%)',
    accent: '#1d3a5c',
  },
  {
    id: 'rosa',
    label: 'Rosa retro',
    background:
      'linear-gradient(135deg, #6d1b3f 0%, #b02f63 48%, #d95b8b 100%)',
    accent: '#b02f63',
  },
  {
    id: 'cielo',
    label: 'Cielo',
    background:
      'linear-gradient(135deg, #1c5d9e 0%, #3f8ed0 48%, #7cc3ee 100%)',
    accent: '#3f8ed0',
  },
  {
    id: 'atardecer',
    label: 'Atardecer',
    background:
      'linear-gradient(135deg, #5b1d5e 0%, #b4437a 52%, #e0785f 100%)',
    accent: '#b4437a',
  },
]

export const DEFAULT_STATUS_BG_PALETTE = STATUS_BG_PALETTES[0]
export const DEFAULT_STATUS_BG_COLOR = DEFAULT_STATUS_BG_PALETTE.background

const MAX_BG_LENGTH = 400

/** Evita guardar valores raros en una propiedad CSS que llega de otra cuenta. */
export function normalizeStatusBackground(value) {
  const raw = String(value ?? '').trim()

  if (!raw || raw.length > MAX_BG_LENGTH) return DEFAULT_STATUS_BG_COLOR
  if (/url\s*\(|expression\s*\(|javascript:/i.test(raw)) {
    return DEFAULT_STATUS_BG_COLOR
  }

  return raw
}

export function getStatusBackground(statusOrColor) {
  const value =
    typeof statusOrColor === 'string'
      ? statusOrColor
      : statusOrColor?.bgColor ?? statusOrColor?.accent

  return normalizeStatusBackground(value)
}
