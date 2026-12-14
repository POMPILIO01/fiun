import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

function isNative() {
  return Capacitor.isNativePlatform()
}

export function imageExtension(src, mimeType) {
  const type = String(mimeType ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()

  if (MIME_EXTENSIONS[type]) return MIME_EXTENSIONS[type]

  const clean = String(src ?? '').split(/[?#]/)[0]
  const fromUrl = clean.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase()

  if (fromUrl && ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(fromUrl)) {
    return fromUrl === 'jpeg' ? 'jpg' : fromUrl
  }

  return 'jpg'
}

export function buildImageFileName(src, mimeType, prefix = 'fiun-foto') {
  const stamp = new Date()
    .toISOString()
    .replace(/[:.]/g, '-')
    .slice(0, 19)

  return `${prefix}-${stamp}.${imageExtension(src, mimeType)}`
}

async function fetchImageBlob(src) {
  const response = await fetch(src)
  if (!response.ok) throw new Error('No se pudo descargar la foto.')
  const blob = await response.blob()
  if (!blob || blob.size === 0) throw new Error('La foto está vacía.')
  return blob
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      resolve(result.includes(',') ? result.slice(result.indexOf(',') + 1) : result)
    }
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer la foto.'))
    reader.readAsDataURL(blob)
  })
}

function triggerBrowserDownload(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}

async function writeNativeFile(directory, path, base64) {
  return Filesystem.writeFile({
    path,
    data: base64,
    directory,
    recursive: true,
  })
}

async function saveNativeImage(blob, fileName) {
  const base64 = await blobToBase64(blob)
  const path = `Fiun/${fileName}`

  try {
    await writeNativeFile(Directory.Documents, path, base64)
    return path
  } catch (error) {
    // En Android 10 o anterior el almacenamiento público pide permiso.
    try {
      const asked = await Filesystem.requestPermissions()
      if (asked?.publicStorage === 'granted') {
        await writeNativeFile(Directory.Documents, path, base64)
        return path
      }
    } catch {
      // Se devuelve el error original.
    }
    throw error
  }
}

async function openExternally(src) {
  if (isNative()) {
    try {
      await Browser.open({ url: src })
      return true
    } catch {
      return false
    }
  }

  const opened = window.open(src, '_blank', 'noopener,noreferrer')
  if (!opened) {
    window.location.assign(src)
  }
  return true
}

/**
 * Descarga una foto al dispositivo. En Android la guarda en
 * Documentos/Fiun; en la web usa la descarga del navegador. Si el origen de la
 * imagen bloquea la lectura directa, la abre para poder guardarla a mano.
 */
export async function downloadImage(src, { fileName, prefix = 'fiun-foto' } = {}) {
  if (!src) {
    return { ok: false, message: 'No hay ninguna foto para descargar.' }
  }

  let blob = null
  try {
    blob = await fetchImageBlob(src)
  } catch {
    blob = null
  }

  const finalName = fileName || buildImageFileName(src, blob?.type, prefix)

  if (isNative()) {
    if (blob) {
      try {
        await saveNativeImage(blob, finalName)
        return {
          ok: true,
          message: 'Foto guardada en Documentos/Fiun.',
        }
      } catch {
        // Si el almacenamiento falla, se intenta abrir en el navegador.
      }
    }

    const opened = await openExternally(src)
    return opened
      ? {
          ok: true,
          message: 'Se abrió la foto en el navegador; mantenla pulsada para guardarla.',
        }
      : { ok: false, message: 'No se pudo guardar la foto en este dispositivo.' }
  }

  if (blob) {
    triggerBrowserDownload(blob, finalName)
    return { ok: true, message: 'Foto descargada.' }
  }

  const opened = await openExternally(src)
  return opened
    ? {
        ok: true,
        message: 'Se abrió la foto en otra pestaña para que puedas guardarla.',
      }
    : { ok: false, message: 'No se pudo descargar la foto.' }
}

export async function copyToClipboard(text) {
  const value = String(text ?? '')
  if (!value) return false

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // Se intenta el respaldo con textarea.
  }

  try {
    const area = document.createElement('textarea')
    area.value = value
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const copied = document.execCommand('copy')
    area.remove()
    return copied
  } catch {
    return false
  }
}

function isShareCancel(error) {
  const message = String(error?.message ?? '').toLowerCase()
  return (
    error?.name === 'AbortError' ||
    message.includes('cancel') ||
    message.includes('cancelado')
  )
}

/**
 * Comparte una foto con las apps del sistema (WhatsApp, Instagram, etc.).
 * En la web usa Web Share con archivos si el navegador lo permite y, como
 * respaldo, copia el enlace de la foto.
 */
export async function shareImage(src, { title = 'Foto', text = '', fileName } = {}) {
  if (!src) {
    return { ok: false, message: 'No hay ninguna foto para compartir.' }
  }

  let blob = null
  try {
    blob = await fetchImageBlob(src)
  } catch {
    blob = null
  }

  const finalName = fileName || buildImageFileName(src, blob?.type, 'fiun-compartir')

  if (isNative()) {
    if (blob) {
      try {
        const base64 = await blobToBase64(blob)
        const saved = await writeNativeFile(
          Directory.Cache,
          `fiun-share/${finalName}`,
          base64,
        )
        await Share.share({
          title,
          text: text || undefined,
          files: [saved.uri],
          dialogTitle: 'Compartir foto',
        })
        return { ok: true, message: 'Foto compartida.' }
      } catch (error) {
        if (isShareCancel(error)) return { ok: false, cancelled: true }
        // Sin archivo compartible se comparte el enlace como texto.
      }
    }

    try {
      await Share.share({
        title,
        text: text ? `${text}\n${src}` : src,
        dialogTitle: 'Compartir foto',
      })
      return { ok: true, message: 'Foto compartida.' }
    } catch (error) {
      if (isShareCancel(error)) return { ok: false, cancelled: true }
      return { ok: false, message: 'No se pudo abrir el menú para compartir.' }
    }
  }

  if (typeof navigator.share === 'function') {
    if (blob && typeof File !== 'undefined') {
      try {
        const file = new File([blob], finalName, {
          type: blob.type || 'image/jpeg',
        })
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ title, text: text || undefined, files: [file] })
          return { ok: true, message: 'Foto compartida.' }
        }
      } catch (error) {
        if (isShareCancel(error)) return { ok: false, cancelled: true }
        // Se intenta compartir solo el enlace.
      }
    }

    if (!String(src).startsWith('blob:') && !String(src).startsWith('data:')) {
      try {
        await navigator.share({ title, text: text || undefined, url: src })
        return { ok: true, message: 'Foto compartida.' }
      } catch (error) {
        if (isShareCancel(error)) return { ok: false, cancelled: true }
        // Se copia el enlace como último recurso.
      }
    }
  }

  const isLocalBlob =
    String(src).startsWith('blob:') || String(src).startsWith('data:')

  if (!isLocalBlob) {
    const copied = await copyToClipboard(src)
    if (copied) {
      return { ok: true, message: 'Enlace de la foto copiado al portapapeles.' }
    }
  }

  return {
    ok: false,
    message: 'Este navegador no permite compartir la foto directamente.',
  }
}
