/**
 * Fondos personalizables para la conversación.
 *
 * Cada opción aporta una paleta propia. El arte (logo, nombre «Fiun» y ondas)
 * se fusiona en tiempo real con el color actual de la app mediante `--ui-h`,
 * así que también cambia cuando la persona elige otro tema de interfaz.
 */

export const CHAT_BACKGROUNDS = [
  {
    id: 'oceano',
    label: 'Océano',
    swatch: '#0c5fb8',
    from: '#062c68',
    via: '#0b5db3',
    to: '#1aa8dd',
    glow: '#8be8ff',
    deep: '#031b45',
  },
  {
    id: 'turquesa',
    label: 'Turquesa',
    swatch: '#0b95a3',
    from: '#054552',
    via: '#0b8c9f',
    to: '#2ed3c4',
    glow: '#a6f8ee',
    deep: '#022a35',
  },
  {
    id: 'aguamarina',
    label: 'Aguamarina',
    swatch: '#13a3c4',
    from: '#06496c',
    via: '#1091b7',
    to: '#52dce4',
    glow: '#c0fbff',
    deep: '#032843',
  },
  {
    id: 'menta',
    label: 'Menta',
    swatch: '#1da377',
    from: '#094838',
    via: '#158767',
    to: '#51d5a4',
    glow: '#bdffe4',
    deep: '#04261e',
  },
  {
    id: 'cielo',
    label: 'Cielo',
    swatch: '#2b8bdd',
    from: '#0b3a73',
    via: '#2175c4',
    to: '#64c2ef',
    glow: '#cdf2ff',
    deep: '#062248',
  },
  {
    id: 'lavanda',
    label: 'Lavanda',
    swatch: '#745fd5',
    from: '#291f66',
    via: '#5843b4',
    to: '#a088ef',
    glow: '#e3d8ff',
    deep: '#160d40',
  },
  {
    id: 'coral',
    label: 'Coral',
    swatch: '#e25f7d',
    from: '#741d45',
    via: '#c74971',
    to: '#ff97a6',
    glow: '#ffd6de',
    deep: '#450c29',
  },
  {
    id: 'atardecer',
    label: 'Atardecer',
    swatch: '#e0873c',
    from: '#742f0e',
    via: '#c86726',
    to: '#ffb562',
    glow: '#ffe2b3',
    deep: '#451705',
  },
  {
    id: 'bosque',
    label: 'Bosque',
    swatch: '#28975a',
    from: '#0b3a28',
    via: '#1a7448',
    to: '#5cc682',
    glow: '#c7ffda',
    deep: '#051f17',
  },
  {
    id: 'medianoche',
    label: 'Medianoche',
    swatch: '#3b4db5',
    from: '#060a30',
    via: '#1a2874',
    to: '#486cd0',
    glow: '#a1bdff',
    deep: '#02041c',
  },
]

const BACKGROUND_BY_ID = new Map(
  CHAT_BACKGROUNDS.map((background) => [background.id, background]),
)

export function getChatBackground(backgroundId) {
  if (!backgroundId) return null
  return BACKGROUND_BY_ID.get(backgroundId) ?? null
}

export function getChatBackgroundStyle(background) {
  if (!background) return undefined

  return {
    '--bg-1': background.from,
    '--bg-2': background.via,
    '--bg-3': background.to,
    '--bg-glow': background.glow,
    '--bg-deep': background.deep,
  }
}
