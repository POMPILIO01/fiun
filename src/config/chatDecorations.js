/**
 * Decoración personal de cada chat de la pantalla principal.
 *
 * El color tiñe la tarjeta de esa conversación y la «cinta» es una pegatina
 * pequeña que se coloca en la esquina interna superior izquierda de la
 * tarjeta. Se guarda solo en este dispositivo, porque es una preferencia
 * visual de quien mira la lista.
 */

import { getChatBackground } from './chatBackgrounds'

export const CHAT_DECOR_STORAGE_PREFIX = 'fiun-chat-decorations'

export const CHAT_COLORS = [
  {
    id: 'original',
    label: 'Original',
    swatch: '#ffffff',
    top: '#ffffff',
    bottom: '#f7fbff',
    border: '',
    accent: '',
  },
  {
    id: 'sky',
    label: 'Cielo',
    swatch: '#cfe6ff',
    top: '#f4faff',
    bottom: '#d8ecff',
    border: '#a8cdf3',
    accent: '#0b6fd1',
  },
  {
    id: 'mint',
    label: 'Menta',
    swatch: '#c9f2d9',
    top: '#f4fdf7',
    bottom: '#d6f5e1',
    border: '#a4dcb8',
    accent: '#0f7a47',
  },
  {
    id: 'lemon',
    label: 'Limón',
    swatch: '#ffe9a3',
    top: '#fffdef',
    bottom: '#fff0bd',
    border: '#e9d27d',
    accent: '#8a6400',
  },
  {
    id: 'peach',
    label: 'Melocotón',
    swatch: '#ffd6b8',
    top: '#fff9f3',
    bottom: '#ffe3cc',
    border: '#f2bc92',
    accent: '#a34f10',
  },
  {
    id: 'rose',
    label: 'Rosa',
    swatch: '#ffd0e2',
    top: '#fff6f9',
    bottom: '#ffdcea',
    border: '#f0aec8',
    accent: '#b0306b',
  },
  {
    id: 'lavender',
    label: 'Lavanda',
    swatch: '#ded0ff',
    top: '#f9f6ff',
    bottom: '#e6dcff',
    border: '#c2acef',
    accent: '#5b3fb0',
  },
  {
    id: 'graphite',
    label: 'Grafito',
    swatch: '#d3dbe8',
    top: '#f6f8fc',
    bottom: '#dde4ee',
    border: '#b0bdce',
    accent: '#33415c',
  },
]

export const CHAT_STICKERS = [
  { id: 'bow', value: '🎀', label: 'Lazo' },
  { id: 'ribbon', value: '🎗️', label: 'Cinta' },
  { id: 'heart', value: '❤️', label: 'Corazón' },
  { id: 'star', value: '⭐', label: 'Estrella' },
  { id: 'sparkles', value: '✨', label: 'Destellos' },
  { id: 'flower', value: '🌸', label: 'Flor' },
  { id: 'butterfly', value: '🦋', label: 'Mariposa' },
  { id: 'crown', value: '👑', label: 'Corona' },
  { id: 'fire', value: '🔥', label: 'Fuego' },
  { id: 'clover', value: '🍀', label: 'Trébol' },
]

const COLOR_IDS = new Set(CHAT_COLORS.map((color) => color.id))
const STICKER_IDS = new Set(CHAT_STICKERS.map((sticker) => sticker.id))

export function getChatColor(colorId) {
  return CHAT_COLORS.find((color) => color.id === colorId) ?? CHAT_COLORS[0]
}

export function getChatSticker(stickerId) {
  return CHAT_STICKERS.find((sticker) => sticker.id === stickerId) ?? null
}

/** Limpia un valor guardado y devuelve `null` cuando no hay decoración. */
export function normalizeChatDecoration(raw) {
  if (!raw || typeof raw !== 'object') return null

  const colorId = COLOR_IDS.has(raw.colorId) ? raw.colorId : 'original'
  const stickerId = STICKER_IDS.has(raw.stickerId) ? raw.stickerId : null
  const backgroundId = getChatBackground(raw.backgroundId)
    ? raw.backgroundId
    : null

  if (colorId === 'original' && !stickerId && !backgroundId) return null

  return { colorId, stickerId, backgroundId }
}

export function readChatDecorations(userId) {
  if (!userId) return {}

  try {
    const raw = window.localStorage.getItem(
      `${CHAT_DECOR_STORAGE_PREFIX}-${userId}`,
    )
    const stored = JSON.parse(raw ?? '{}')
    if (!stored || typeof stored !== 'object') return {}

    const next = {}
    for (const [storeId, value] of Object.entries(stored)) {
      const decoration = normalizeChatDecoration(value)
      if (storeId && decoration) next[storeId] = decoration
    }

    return next
  } catch {
    return {}
  }
}

export function writeChatDecorations(userId, decorations) {
  if (!userId) return

  try {
    window.localStorage.setItem(
      `${CHAT_DECOR_STORAGE_PREFIX}-${userId}`,
      JSON.stringify(decorations),
    )
  } catch {
    // El almacenamiento puede no estar disponible.
  }
}
