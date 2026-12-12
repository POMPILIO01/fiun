export const THEME_STORAGE_KEY = 'fiun-theme'

export const THEME_PRESETS = [
  {
    id: 'azul',
    label: 'Azul',
    hue: 210,
    swatch: 'hsl(210, 90%, 45%)',
  },
  {
    id: 'indigo',
    label: 'Índigo',
    hue: 236,
    swatch: 'hsl(236, 80%, 52%)',
  },
  {
    id: 'cian',
    label: 'Cian',
    hue: 192,
    swatch: 'hsl(192, 85%, 42%)',
    headerScrim: 0.28,
    strongScrim: 0.3,
    panelScrim: 0.24,
  },
  {
    id: 'verde',
    label: 'Verde',
    hue: 150,
    swatch: 'hsl(150, 78%, 38%)',
    headerScrim: 0.34,
    strongScrim: 0.4,
    panelScrim: 0.32,
  },
  {
    id: 'violeta',
    label: 'Violeta',
    hue: 268,
    swatch: 'hsl(268, 80%, 55%)',
  },
  {
    id: 'fucsia',
    label: 'Fucsia',
    hue: 315,
    swatch: 'hsl(315, 80%, 50%)',
  },
  {
    id: 'naranja',
    label: 'Naranja',
    hue: 26,
    swatch: 'hsl(26, 88%, 48%)',
    headerScrim: 0.14,
    strongScrim: 0.18,
    panelScrim: 0.08,
  },
  {
    id: 'rojo',
    label: 'Rojo',
    hue: 358,
    swatch: 'hsl(358, 70%, 50%)',
  },
]

export const DEFAULT_THEME_ID = 'azul'

export function getThemeById(themeId) {
  return (
    THEME_PRESETS.find((theme) => theme.id === themeId) ?? THEME_PRESETS[0]
  )
}
