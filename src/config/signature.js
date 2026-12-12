export const SIGNATURE_STORAGE_KEY = 'fiun-signature'

export const SIGNATURE_MAX_LENGTH = 36

export const DEFAULT_SIGNATURE = {
  text: '',
  fontId: 'playball',
  color: '#111111',
  backgroundColor: '#f7f4ee',
}

export const SIGNATURE_FONTS = [
  {
    id: 'playball',
    label: 'Clásica',
    category: 'Cursiva',
    family:
      "'Playball', 'Segoe Script', 'Lucida Handwriting', 'Brush Script MT', cursive",
    size: 1.14,
    weight: 400,
  },
  {
    id: 'great-vibes',
    label: 'Elegante',
    category: 'Cursiva',
    family: "'Great Vibes', 'Segoe Script', cursive",
    size: 1.34,
    weight: 400,
  },
  {
    id: 'parisienne',
    label: 'Romántica',
    category: 'Cursiva',
    family: "'Parisienne', 'Segoe Script', cursive",
    size: 1.24,
    weight: 400,
  },
  {
    id: 'cormorant',
    label: 'Molde suave',
    category: 'Molde',
    family:
      "'Cormorant Garamond', Georgia, 'Times New Roman', serif",
    size: 1.02,
    weight: 600,
  },
  {
    id: 'cinzel',
    label: 'Molde romana',
    category: 'Molde',
    family: "'Cinzel', 'Palatino Linotype', Georgia, serif",
    size: 0.92,
    weight: 600,
  },
]

export const SIGNATURE_COLORS = [
  { id: 'negro', label: 'Negro', value: '#111111' },
  { id: 'blanco', label: 'Blanco', value: '#ffffff' },
  { id: 'azul', label: 'Azul', value: '#1d4ed8' },
  { id: 'indigo', label: 'Índigo', value: '#4338ca' },
  { id: 'turquesa', label: 'Turquesa', value: '#0f766e' },
  { id: 'verde', label: 'Verde', value: '#15803d' },
  { id: 'dorado', label: 'Dorado', value: '#b7791f' },
  { id: 'vino', label: 'Vino', value: '#9f1239' },
  { id: 'rosa', label: 'Rosa', value: '#db2777' },
  { id: 'violeta', label: 'Violeta', value: '#7e22ce' },
]

export const SIGNATURE_BACKGROUNDS = [
  { id: 'crema', label: 'Crema', value: '#f7f4ee' },
  { id: 'blanco', label: 'Blanco', value: '#ffffff' },
  { id: 'arena', label: 'Arena', value: '#f3e8d8' },
  { id: 'rosa', label: 'Rosa', value: '#f9e8ef' },
  { id: 'cielo', label: 'Cielo', value: '#e8f1fb' },
  { id: 'menta', label: 'Menta', value: '#e7f5eb' },
  { id: 'lavanda', label: 'Lavanda', value: '#efeaf9' },
  { id: 'oro', label: 'Oro', value: '#f8efd8' },
  { id: 'grafito', label: 'Grafito', value: '#2d2d2d' },
]

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i

export function getSignatureFont(fontId) {
  return (
    SIGNATURE_FONTS.find((font) => font.id === fontId) ?? SIGNATURE_FONTS[0]
  )
}

export function normalizeSignatureColor(
  color,
  fallback = DEFAULT_SIGNATURE.color,
) {
  return HEX_COLOR_PATTERN.test(String(color ?? ''))
    ? String(color).toLowerCase()
    : fallback
}

export function getSignatureContrastColor(color) {
  const hex = normalizeSignatureColor(color)
  const value = Number.parseInt(hex.slice(1), 16)
  const red = (value >> 16) & 255
  const green = (value >> 8) & 255
  const blue = value & 255
  const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255

  return luminance > 0.62 ? '#111111' : '#ffffff'
}

export function normalizeSignature(rawSignature) {
  const raw = rawSignature ?? {}
  const text = String(raw.text ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, SIGNATURE_MAX_LENGTH)

  return {
    text,
    fontId: getSignatureFont(raw.fontId).id,
    color: normalizeSignatureColor(raw.color),
    backgroundColor: normalizeSignatureColor(
      raw.backgroundColor,
      DEFAULT_SIGNATURE.backgroundColor,
    ),
  }
}
