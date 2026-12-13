import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import { Share } from '@capacitor/share'

const FALLBACK_APP_URL =
  'https://github.com/POMPILIO01/fiun/releases/latest'

function configuredAppUrl() {
  const configured = String(
    import.meta.env.VITE_PUBLIC_APP_URL ?? '',
  ).trim()

  return configured ? configured.replace(/\/+$/, '') : ''
}

/**
 * URL pública que se comparte. En la web usa el origen donde está alojada la
 * app; en Android usa VITE_PUBLIC_APP_URL y, si no existe, la release de Fiun.
 */
export function getPublicAppUrl() {
  const configured = configuredAppUrl()
  if (configured) return configured

  if (typeof window !== 'undefined') {
    const { protocol, hostname, origin, pathname } = window.location
    const isLocalhost =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1'

    if (
      (protocol === 'http:' || protocol === 'https:') &&
      !isLocalhost &&
      hostname !== 'localhost'
    ) {
      return new URL('.', `${origin}${pathname}`).href.replace(/\/+$/, '')
    }
  }

  return FALLBACK_APP_URL
}

export function buildStatusShareUrl(status) {
  const base = getPublicAppUrl()

  try {
    const url = new URL(base)
    const isGithub = url.hostname.toLowerCase().endsWith('github.com')

    if (!isGithub && status?.id) {
      url.searchParams.set('status', status.id)
    }

    return url.toString()
  } catch {
    return base
  }
}

export function buildStatusShareText(status) {
  const author = String(status?.author ?? '').trim() || 'un contacto'
  const text = String(status?.text ?? '').trim()

  if (text) {
    return `“${text}” — Estado de ${author} en Fiun`
  }

  if (status?.video) {
    return `Mira este estado en vídeo de ${author} en Fiun`
  }

  if (status?.image) {
    return `Mira este estado de ${author} en Fiun`
  }

  return 'Mira este estado en Fiun'
}

export async function openExternalUrl(url) {
  if (!url) return false

  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({ url })
      return true
    } catch {
      return false
    }
  }

  const opened = window.open(url, '_blank', 'noopener,noreferrer')

  if (!opened) {
    window.location.assign(url)
  }

  return true
}

export async function shareStatusToFacebook(status) {
  const url = buildStatusShareUrl(status)
  const quote = buildStatusShareText(status)
  const sharer = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
    url,
  )}&quote=${encodeURIComponent(quote)}`

  return openExternalUrl(sharer)
}

async function buildShareFiles(status) {
  if (!status?.image || typeof File === 'undefined') return []

  try {
    const response = await fetch(status.image)
    if (!response.ok) return []

    const blob = await response.blob()
    if (!blob.type.startsWith('image/') || blob.size > 8 * 1024 * 1024) {
      return []
    }

    const extension = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')
    const file = new File([blob], `fiun-estado.${extension}`, {
      type: blob.type,
    })

    if (!navigator.canShare?.({ files: [file] })) return []
    return [file]
  } catch {
    return []
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fallback con un textarea temporal.
  }

  try {
    const area = document.createElement('textarea')
    area.value = text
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

/**
 * Abre la hoja de compartir del sistema (Facebook, TikTok, Instagram y el
 * resto de apps) con el texto y el enlace de Fiun.
 */
export async function shareStatusToSocial(status) {
  const title = 'Fiun'
  const text = buildStatusShareText(status)
  const url = buildStatusShareUrl(status)

  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({
        title,
        text: `${text}\n${url}`,
        url,
        dialogTitle: 'Compartir estado de Fiun',
      })
      return 'shared'
    } catch (error) {
      if (String(error?.message ?? '').toLowerCase().includes('cancel')) {
        return 'cancelled'
      }
      // Si no hay hoja nativa, copiamos el enlace.
    }
  } else if (typeof navigator.share === 'function') {
    try {
      const files = await buildShareFiles(status)
      const payload = {
        title,
        text,
        url,
      }

      if (files.length && navigator.canShare?.({ files })) {
        payload.files = files
      }

      await navigator.share(payload)
      return 'shared'
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled'
      // Sin Web Share: copiamos el enlace como respaldo.
    }
  }

  const copied = await copyText(`${text}\n${url}`)
  return copied ? 'copied' : 'failed'
}

export async function copyStatusShareLink(status) {
  const text = `${buildStatusShareText(status)}\n${buildStatusShareUrl(status)}`
  return copyText(text)
}
