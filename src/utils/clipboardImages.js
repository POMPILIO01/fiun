import { Capacitor, registerPlugin } from '@capacitor/core'

const NativeFiunShare = registerPlugin('FiunShare')

const MIME_BY_EXTENSION = {
  webp: 'image/webp',
  png: 'image/png',
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  bmp: 'image/bmp',
}

const MAX_DATA_URL_LENGTH = 12 * 1024 * 1024

function extensionForMime(type) {
  const clean = String(type ?? '').toLowerCase()
  if (clean.includes('webp')) return 'webp'
  if (clean.includes('png')) return 'png'
  if (clean.includes('gif')) return 'gif'
  if (clean.includes('jpeg') || clean.includes('jpg')) return 'jpg'
  if (clean.includes('bmp')) return 'bmp'
  return 'png'
}

function makeImageFile(blob, baseName, fallbackType = '') {
  if (!blob || !blob.size) return null
  const type =
    String(blob.type || fallbackType || 'image/png')
      .toLowerCase()
      .split(';')[0]
      .trim() || 'image/png'
  const extension = extensionForMime(type)
  const cleanBase = String(baseName || 'pegado')
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .slice(0, 40) || 'pegado'
  const name = `${cleanBase}.${extension}`

  try {
    return new File([blob], name, {
      type,
      lastModified: Date.now(),
    })
  } catch {
    try {
      blob.name = name
    } catch {
      // Blob sin nombre: se usa igualmente.
    }
    return blob
  }
}

function dataUrlToBlob(dataUrl) {
  const match = /^data:([^;,]+)(;base64)?,([\s\S]*)$/i.exec(
    String(dataUrl ?? '').trim(),
  )
  if (!match) return null
  const type = match[1].toLowerCase()
  if (!type.startsWith('image/')) return null
  if (dataUrl.length > MAX_DATA_URL_LENGTH) return null

  try {
    if (match[2]) {
      const binary = atob(match[3].replace(/\s+/g, ''))
      if (!binary.length) return null
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index)
      }
      return new Blob([bytes], { type })
    }
    const decoded = decodeURIComponent(match[3])
    if (!decoded) return null
    return new Blob([decoded], { type })
  } catch {
    return null
  }
}

function imageFilesFromHtml(html) {
  const text = String(html ?? '')
  if (!text || !text.includes('data:image/')) return []
  const files = []
  const pattern = /data:image\/[a-zA-Z0-9.+-]+(?:;[a-zA-Z0-9=-]+)*,[^"')\s<>]+/g
  const matches = text.match(pattern) ?? []

  for (let index = 0; index < matches.length && files.length < 4; index += 1) {
    const blob = dataUrlToBlob(matches[index])
    if (!blob) continue
    const file = makeImageFile(blob, `pegado-${files.length + 1}`, blob.type)
    if (file) files.push(file)
  }
  return files
}

/**
 * Extrae imágenes de un evento `paste` (teclado del teléfono o Ctrl+V).
 * Devuelve archivos listos para guardar o enviar; si solo hay texto, [].
 */
export function extractClipboardImageFiles(clipboardData) {
  if (!clipboardData) return []
  const files = []
  const seen = new Set()

  const push = (file) => {
    if (!file) return
    const type = String(file.type ?? '').toLowerCase()
    const name = String(file.name ?? '')
    const looksImage =
      type.startsWith('image/') ||
      (!type && /\.(webp|png|gif|jpe?g|bmp)$/i.test(name)) ||
      (type === 'application/octet-stream' &&
        /\.(webp|png|gif|jpe?g|bmp)$/i.test(name))
    if (!looksImage) return

    let normalized = file
    if (!type.startsWith('image/')) {
      const ext = name.split('.').pop()?.toLowerCase() ?? ''
      const guessed = MIME_BY_EXTENSION[ext] || 'image/png'
      try {
        normalized = new File([file], name || 'pegado.png', {
          type: guessed,
          lastModified: Date.now(),
        })
      } catch {
        // Sin constructor File: se intenta con el archivo original.
      }
    }

    const key = `${normalized.name || name}:${normalized.size}:${normalized.type}`
    if (seen.has(key)) return
    seen.add(key)
    files.push(normalized)
  }

  try {
    for (const item of Array.from(clipboardData.items ?? [])) {
      if (item?.kind !== 'file') continue
      const type = String(item.type ?? '').toLowerCase()
      if (type.startsWith('image/') || !type) push(item.getAsFile())
    }
  } catch {
    // Algunos WebViews no exponen items; se intenta con files.
  }

  try {
    for (const file of Array.from(clipboardData.files ?? [])) push(file)
  } catch {
    // Sin lista de archivos.
  }

  if (files.length === 0) {
    try {
      const html = clipboardData.getData('text/html')
      for (const file of imageFilesFromHtml(html)) push(file)
    } catch {
      // getData puede no estar disponible.
    }
  }

  return files
}

function withTimeout(promise, ms) {
  let timer = 0
  return Promise.race([
    promise.finally(() => window.clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = window.setTimeout(() => reject(new Error('timeout')), ms)
    }),
  ])
}

async function readBrowserClipboardImages() {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.read !== 'function'
  ) {
    return []
  }

  let items
  try {
    items = await withTimeout(navigator.clipboard.read(), 6000)
  } catch {
    return []
  }

  const files = []
  for (const item of Array.from(items ?? [])) {
    const types = Array.from(item?.types ?? [])
    const imageType = types.find((type) => type.startsWith('image/'))
    if (imageType) {
      try {
        const blob = await item.getType(imageType)
        const file = makeImageFile(
          blob,
          `pegado-${files.length + 1}`,
          imageType,
        )
        if (file) files.push(file)
      } catch {
        // Se intenta con el siguiente elemento del portapapeles.
      }
      continue
    }

    if (types.includes('text/html') && files.length < 4) {
      try {
        const htmlBlob = await item.getType('text/html')
        const html = await htmlBlob.text()
        for (const file of imageFilesFromHtml(html)) {
          if (files.length < 4) files.push(file)
        }
      } catch {
        // HTML no disponible.
      }
    }
  }
  return files
}

async function readNativeClipboardImages() {
  if (!Capacitor.isNativePlatform()) return []
  let payload
  try {
    payload = await NativeFiunShare.readClipboardFiles()
  } catch {
    return []
  }

  const files = []
  for (const [index, item] of Array.from(payload?.files ?? []).entries()) {
    if (!item?.uri) continue
    try {
      const response = await fetch(Capacitor.convertFileSrc(item.uri))
      if (!response.ok) continue
      const blob = await response.blob()
      const file = makeImageFile(
        blob,
        item.name || `pegado-${index + 1}`,
        item.mimeType || blob.type,
      )
      if (file) files.push(file)
    } catch {
      // Un elemento ilegible no impide usar los demás.
    }
  }
  return files
}

/**
 * Lee imágenes o stickers del portapapeles del sistema:
 * 1) En Android usa el portapapeles nativo (funciona con el teclado del
 *    teléfono y URI de contenido de WhatsApp/Galería).
 * 2) En web/escritorio usa la API asíncrona del portapapeles.
 */
export async function readClipboardImageFiles() {
  let files = []

  if (Capacitor.isNativePlatform()) {
    files = await readNativeClipboardImages()
    if (files.length > 0) return files
  }

  files = await readBrowserClipboardImages()
  if (files.length > 0) return files

  if (!Capacitor.isNativePlatform()) {
    files = await readNativeClipboardImages()
    if (files.length > 0) return files
  }

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.readText === 'function'
  ) {
    try {
      const text = await withTimeout(navigator.clipboard.readText(), 2500)
      const clean = String(text ?? '').trim()
      if (/^data:image\//i.test(clean)) {
        const blob = dataUrlToBlob(clean)
        if (blob) {
          const file = makeImageFile(blob, 'pegado-1', blob.type)
          if (file) files.push(file)
        }
      }
    } catch {
      // Sin permiso o sin texto: se devuelve lista vacía.
    }
  }

  return files
}
