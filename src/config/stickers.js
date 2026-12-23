/**
 * Packs base de stickers de Fiun.
 *
 * Los archivos WebP viven en `public/stickers/<pack>/` y se empaquetan con la
 * app (web y Android), así que están disponibles sin conexión y sin pedir
 * nada a la red. Ocupan pocos KB cada uno para cuidar teléfonos de gama baja.
 */

const STICKER_BASE = `${import.meta.env.BASE_URL}stickers/`

export function stickerAssetUrl(path) {
  return `${STICKER_BASE}${String(path ?? '').replace(/^\/+/, '')}`
}

function baseSticker(packId, id, label, keywords = []) {
  return {
    id: `${packId}:${id}`,
    packId,
    label,
    keywords,
    local: true,
    url: stickerAssetUrl(`${packId}/${id}.webp`),
    previewUrl: stickerAssetUrl(`${packId}/${id}.webp`),
    width: 256,
    height: 256,
  }
}

export const BASE_STICKER_PACKS = [
  {
    id: 'fiun',
    title: 'Fiun',
    icon: '💙',
    source: 'base',
    builtIn: true,
    stickers: [
      baseSticker('fiun', 'hola', 'Hola', ['saludo', 'holi', 'bienvenida']),
      baseSticker('fiun', 'amor', 'Amor', ['corazon', 'te quiero', 'enamorado']),
      baseSticker('fiun', 'risa', 'Risa', ['jaja', 'feliz', 'divertido']),
      baseSticker('fiun', 'bravo', 'Bravo', ['aplausos', 'bien hecho', 'genial']),
      baseSticker('fiun', 'gracias', 'Gracias', ['agradecido', 'thanks']),
      baseSticker('fiun', 'ok', 'OK', ['vale', 'perfecto', 'listo']),
      baseSticker('fiun', 'wow', 'Wow', ['sorpresa', 'increible', 'estrella']),
      baseSticker('fiun', 'abrazo', 'Abrazo', ['cariño', 'apoyo', 'animo']),
    ],
  },
  {
    id: 'reacciones',
    title: 'Reacciones',
    icon: '🔥',
    source: 'base',
    builtIn: true,
    stickers: [
      baseSticker('reacciones', 'fuego', 'Fuego', ['caliente', 'top', 'increible']),
      baseSticker('reacciones', 'corazon-roto', 'Corazón roto', ['triste', 'pena', 'desamor']),
      baseSticker('reacciones', 'enojado', 'Enojado', ['molesto', 'rabia', 'enfado']),
      baseSticker('reacciones', 'pensando', 'Pensando', ['idea', 'duda', 'quizas']),
      baseSticker('reacciones', 'sorpresa', 'Sorpresa', ['asombro', 'shock', 'wow']),
      baseSticker('reacciones', 'fiesta', 'Fiesta', ['celebrar', 'cumpleaños', 'genial']),
      baseSticker('reacciones', 'dormir', 'Dormir', ['sueño', 'cansado', 'buenas noches']),
      baseSticker('reacciones', 'cafe', 'Café', ['cafecito', 'mañana', 'desayuno']),
    ],
  },
  {
    id: 'animales',
    title: 'Animales',
    icon: '🐾',
    source: 'base',
    builtIn: true,
    stickers: [
      baseSticker('animales', 'gato', 'Gato', ['michi', 'gatito']),
      baseSticker('animales', 'perro', 'Perro', ['cachorro', 'guau']),
      baseSticker('animales', 'oso', 'Oso', ['osito', 'abrazos']),
      baseSticker('animales', 'conejo', 'Conejo', ['conejito', 'pascua']),
      baseSticker('animales', 'zorro', 'Zorro', ['astuto', 'zorrillo']),
      baseSticker('animales', 'panda', 'Panda', ['osito panda', 'bambu']),
      baseSticker('animales', 'rana', 'Rana', ['sapo', 'croac']),
      baseSticker('animales', 'pinguino', 'Pingüino', ['pinguino', 'frio', 'invierno']),
    ],
  },
]

/** Colecciones gratuitas de la tienda KLIPY que se pueden instalar completas. */
export const STORE_PACK_SUGGESTIONS = [
  {
    id: 'klipy-feliz',
    title: 'Feliz',
    icon: '😄',
    query: 'feliz',
    stickers: 8,
  },
  {
    id: 'klipy-amor',
    title: 'Amor',
    icon: '💖',
    query: 'amor',
    stickers: 8,
  },
  {
    id: 'klipy-reacciones',
    title: 'Reacciones',
    icon: '🤩',
    query: 'reacciones',
    stickers: 8,
  },
  {
    id: 'klipy-fiesta',
    title: 'Fiesta',
    icon: '🎉',
    query: 'fiesta',
    stickers: 8,
  },
]

export const SAVED_PACK_META = {
  id: 'saved',
  title: 'Guardados',
  icon: '🔖',
  source: 'saved',
}

export const LINKED_FOLDER_PACK_META = {
  id: 'folder',
  title: 'Carpeta',
  icon: '📁',
  source: 'folder',
}

export const CUSTOM_PACK_META = {
  id: 'custom',
  title: 'Mis stickers',
  icon: '✨',
  source: 'custom',
}

export const MAX_SAVED_STICKERS = 80
export const MAX_CUSTOM_STICKERS = 40
export const MAX_INSTALLED_PACKS = 6
export const STORE_RESULTS_PER_PAGE = 24
