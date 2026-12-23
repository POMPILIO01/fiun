import { inflateSync } from 'fflate'

/**
 * Utilidades ligeras para reconocer e importar stickers de WhatsApp:
 * - imágenes sueltas (WebP, PNG, GIF, JPG…)
 * - packs `.wastickers` (ZIP con archivos `.webp` dentro)
 *
 * El ZIP se lee por su directorio central y se descomprime un único `.webp`
 * cada vez, para no inflar el pack completo en memoria en teléfonos de gama
 * baja. El límite de tamaño evita que un archivo enorme bloquee la WebView.
 */

export const STICKER_SHARE_TYPES = [
  'image/webp',
  'image/png',
  'image/gif',
]

const STICKER_TYPE_SET = new Set(STICKER_SHARE_TYPES)

const IMAGE_MIME_BY_EXTENSION = {
  webp: 'image/webp',
  png: 'image/png',
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  bmp: 'image/bmp',
  avif: 'image/avif',
}

const MAX_PACK_BYTES = 25 * 1024 * 1024
const MAX_PACK_ENTRY_BYTES = 8 * 1024 * 1024
const MAX_PACK_ENTRIES = 120

export function extensionOf(name) {
  const clean = String(name ?? '').trim()
  const dot = clean.lastIndexOf('.')
  if (dot < 0 || dot === clean.length - 1) return ''
  return clean.slice(dot + 1).toLowerCase()
}

function normalizeMime(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .split(';')[0]
    .trim()
}

/** true para WebP, PNG y GIF (los formatos típicos de stickers compartidos). */
export function isStickerFile(file) {
  if (!file || typeof file !== 'object') return false
  const type = normalizeMime(file.type)
  const ext = extensionOf(file.name)
  if (STICKER_TYPE_SET.has(type)) return true
  if (!type || type === 'application/octet-stream') {
    return STICKER_TYPE_SET.has(IMAGE_MIME_BY_EXTENSION[ext] ?? '')
  }
  return false
}

export function isImageFile(file) {
  if (!file || typeof file !== 'object') return false
  const type = normalizeMime(file.type)
  if (type.startsWith('image/')) return true
  if (!type || type === 'application/octet-stream') {
    return Boolean(IMAGE_MIME_BY_EXTENSION[extensionOf(file.name)])
  }
  return false
}

export function isWastickersFile(file) {
  if (!file || typeof file !== 'object') return false
  const name = String(file.name ?? '').toLowerCase()
  if (name.endsWith('.wastickers')) return true
  const type = normalizeMime(file.type)
  if (type === 'application/zip' || type === 'application/x-zip-compressed') {
    return true
  }
  return false
}

/** Corrige el MIME cuando Android entrega un WebP como octet-stream. */
export function normalizeImageFile(file) {
  if (!file || typeof file !== 'object') return null
  const type = normalizeMime(file.type)
  const ext = extensionOf(file.name)
  const guessed = IMAGE_MIME_BY_EXTENSION[ext] ?? ''

  if (type.startsWith('image/')) {
    if (guessed && type !== guessed && type !== 'image/jpg' && guessed !== 'image/jpeg') {
      try {
        return new File([file], file.name || `sticker.${ext}`, {
          type: guessed,
          lastModified: file.lastModified ?? Date.now(),
        })
      } catch {
        return file
      }
    }
    return file
  }

  if (!guessed) return null

  try {
    return new File([file], file.name || `sticker.${ext}`, {
      type: guessed,
      lastModified: file.lastModified ?? Date.now(),
    })
  } catch {
    try {
      file.type = guessed
    } catch {
      // Sin constructor File se conserva el Blob original.
    }
    return file
  }
}

/** true para GIF (por MIME o extensión), que puede ser animado. */
export function isGifFile(file) {
  if (!file || typeof file !== 'object') return false
  if (normalizeMime(file.type) === 'image/gif') return true
  return extensionOf(file.name) === 'gif'
}

/**
 * Detecta un WebP animado sin decodificarlo ni pasarlo por canvas leyendo solo
 * la cabecera RIFF y sus chunks iniciales (VP8X/ANIM/ANMF).
 */
export async function isAnimatedWebpFile(file) {
  if (!file || typeof file !== 'object') return false
  const isWebp =
    normalizeMime(file.type) === 'image/webp' ||
    extensionOf(file.name) === 'webp'
  if (!isWebp) return false
  if (typeof file.slice !== 'function') return false

  try {
    const head = new Uint8Array(
      await file.slice(0, Math.min(Number(file.size) || 0, 256 * 1024)).arrayBuffer(),
    )
    if (
      head.length < 16 ||
      head[0] !== 0x52 ||
      head[1] !== 0x49 ||
      head[2] !== 0x46 ||
      head[3] !== 0x46 ||
      head[8] !== 0x57 ||
      head[9] !== 0x45 ||
      head[10] !== 0x42 ||
      head[11] !== 0x50
    ) {
      return false
    }

    for (let index = 12; index + 4 <= head.length; index += 1) {
      // «ANIM» o «ANMF» indican animación en el contenedor WebP.
      if (
        head[index] === 0x41 &&
        head[index + 1] === 0x4e &&
        head[index + 2] === 0x49 &&
        head[index + 3] === 0x4d
      ) {
        return true
      }
      if (
        head[index] === 0x41 &&
        head[index + 1] === 0x4e &&
        head[index + 2] === 0x4d &&
        head[index + 3] === 0x46
      ) {
        return true
      }
    }
  } catch {
    // Si no se puede leer la cabecera se trata como imagen normal.
  }

  return false
}

/**
 * Los GIF y WebP animados deben conservarse byte a byte para que la animación
 * siga funcionando de forma nativa en <img>. Nunca se pasan por canvas.
 */
export async function isAnimatedStickerFile(file) {
  if (!file || typeof file !== 'object') return false
  if (isGifFile(file)) return true
  return isAnimatedWebpFile(file)
}

export function cleanStickerLabel(name, fallback = 'Sticker') {
  const base = String(name ?? '')
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24)
  return base || fallback
}

function baseName(path) {
  return String(path ?? '').replace(/^.*[\\/]/, '')
}

function readZipEntries(buffer) {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)

  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('El archivo no es un pack .wastickers válido.')
  }

  // Busca el fin del directorio central (EOCD) en los últimos 64 KB.
  let eocd = -1
  const minEocd = Math.max(0, bytes.length - 65557)
  for (let i = bytes.length - 22; i >= minEocd; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) {
    throw new Error('El pack .wastickers está incompleto o dañado.')
  }

  const totalEntries = view.getUint16(eocd + 10, true)
  const centralSize = view.getUint32(eocd + 12, true)
  const centralOffset = view.getUint32(eocd + 16, true)

  if (
    centralOffset === 0xffffffff ||
    centralSize === 0xffffffff ||
    centralOffset + centralSize > bytes.length
  ) {
    throw new Error('Este pack usa un formato ZIP no compatible.')
  }

  const decoder = new TextDecoder()
  const entries = []
  let cursor = centralOffset

  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > bytes.length) break
    if (view.getUint32(cursor, true) !== 0x02014b50) break

    const method = view.getUint16(cursor + 10, true)
    const compressedSize = view.getUint32(cursor + 20, true)
    const uncompressedSize = view.getUint32(cursor + 24, true)
    const nameLength = view.getUint16(cursor + 28, true)
    const extraLength = view.getUint16(cursor + 30, true)
    const commentLength = view.getUint16(cursor + 32, true)
    const localOffset = view.getUint32(cursor + 42, true)

    const nameStart = cursor + 46
    const nameEnd = nameStart + nameLength
    const entryName =
      nameEnd <= bytes.length
        ? decoder.decode(bytes.subarray(nameStart, nameEnd))
        : ''
    cursor = nameEnd + extraLength + commentLength

    if (!entryName || entryName.endsWith('/')) continue
    if (!/\.webp$/i.test(entryName)) continue
    if (entryName.startsWith('__MACOSX/') || baseName(entryName).startsWith('.')) {
      continue
    }
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff
    ) {
      continue
    }
    if (
      compressedSize <= 0 ||
      uncompressedSize <= 0 ||
      compressedSize > MAX_PACK_ENTRY_BYTES ||
      uncompressedSize > MAX_PACK_ENTRY_BYTES
    ) {
      continue
    }
    if (localOffset + 30 > bytes.length) continue
    if (view.getUint32(localOffset, true) !== 0x04034b50) continue

    const localNameLength = view.getUint16(localOffset + 26, true)
    const localExtraLength = view.getUint16(localOffset + 28, true)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const dataEnd = dataStart + compressedSize
    if (dataEnd > bytes.length) continue

    entries.push({
      name: entryName,
      method,
      compressedSize,
      uncompressedSize,
      dataStart,
      dataEnd,
    })
    if (entries.length >= MAX_PACK_ENTRIES) break
  }

  return entries
}

function isWebpBytes(bytes) {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
}

function extractEntryBlob(buffer, entry) {
  const compressed = new Uint8Array(
    buffer,
    entry.dataStart,
    entry.compressedSize,
  )
  let bytes

  if (entry.method === 0) {
    bytes = compressed
  } else if (entry.method === 8) {
    try {
      bytes = inflateSync(compressed)
    } catch {
      throw new Error('No se pudo descomprimir un sticker del pack.')
    }
  } else {
    throw new Error('Compresión del pack no compatible.')
  }

  if (!bytes || bytes.length > MAX_PACK_ENTRY_BYTES) {
    throw new Error('Sticker del pack demasiado grande.')
  }
  if (!isWebpBytes(bytes)) {
    throw new Error('El archivo del pack no es un WebP válido.')
  }

  return new Blob([bytes], { type: 'image/webp' })
}

/**
 * Recorre los `.webp` de un pack `.wastickers` de uno en uno. El llamador
 * debe guardar u optimizar cada archivo antes de pedir el siguiente para
 * mantener baja la memoria.
 */
export async function* extractWastickersWebpFiles(file) {
  if (!file || typeof file !== 'object') return
  if (!file.size) {
    throw new Error('El pack está vacío.')
  }
  if (file.size > MAX_PACK_BYTES) {
    throw new Error(
      'El pack es demasiado grande. Usa un pack ligero de menos de 25 MB.',
    )
  }

  const buffer = await file.arrayBuffer()
  const entries = readZipEntries(buffer)
  if (entries.length === 0) {
    throw new Error('El pack no contiene stickers .webp compatibles.')
  }

  for (const entry of entries) {
    let blob
    try {
      blob = extractEntryBlob(buffer, entry)
    } catch {
      // Un sticker dañado no debe impedir importar el resto del pack.
      continue
    }

    const name = baseName(entry.name) || 'sticker.webp'
    let normalized
    try {
      normalized = new File([blob], name, { type: 'image/webp' })
    } catch {
      blob.name = name
      normalized = blob
    }
    yield { name, file: normalized }
  }
}
