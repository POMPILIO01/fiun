import { useEffect, useState } from 'react'
import {
  acquireStatusMediaUrl,
  getRecentStatusMediaUrl,
  readStatusMedia,
} from '../services/statusMediaCache'

function resolveRemoteUrl(status, kind) {
  if (!status) return ''
  if (kind === 'video') return status.video || ''
  if (kind === 'image') return status.image || ''
  return status.video || status.image || ''
}

function resolveMediaKind(status, kind) {
  if (kind === 'video' || kind === 'image') return kind
  if (kind !== 'auto') return null
  if (status?.video) return 'video'
  if (status?.image) return 'image'
  return null
}

/**
 * Devuelve la URL que debe usar un `<img>` o `<video>` para un estado.
 *
 * Primero usa el Blob que ya está en memoria (apertura instantánea), luego la
 * caché multimedia completa en disco y, por último, la URL remota de Supabase.
 * Los ObjectURL temporales se revocan al desmontar el componente.
 */
export default function useStatusMediaUrl(status, kind = 'auto', enabled = true) {
  const statusId = status?.id ?? null
  const mediaKind = resolveMediaKind(status, kind)
  const remoteUrl = resolveRemoteUrl(status, mediaKind)
  const mediaKey =
    enabled && statusId && mediaKind && remoteUrl
      ? `${statusId}|${mediaKind}|${remoteUrl}`
      : null
  // Los assets empaquetados o data: no necesitan pasar por la caché. Las URL
  // remotas y los blob: (que caducan al recargar) sí: así un estado propio
  // guardado en caché se sigue viendo tras cerrar y abrir la app.
  const cacheableMedia = /^(https?:|blob:)/i.test(remoteUrl)
  const needsCache = Boolean(mediaKey && cacheableMedia)
  const syncUrl = needsCache ? getRecentStatusMediaUrl(statusId) : ''
  const [resolved, setResolved] = useState(null)
  const source =
    syncUrl || (resolved && resolved.key === mediaKey ? resolved.url : null)

  useEffect(() => {
    let cancelled = false
    let acquired = null

    if (!needsCache || syncUrl) return undefined

    readStatusMedia(statusId)
      .then((blob) => {
        if (cancelled) return

        if (blob) {
          acquired = acquireStatusMediaUrl(statusId, blob)
          if (acquired?.url) {
            setResolved({ key: mediaKey, url: acquired.url })
            return
          }
        }

        setResolved({ key: mediaKey, url: remoteUrl })
      })
      .catch(() => {
        if (!cancelled) setResolved({ key: mediaKey, url: remoteUrl })
      })

    return () => {
      cancelled = true
      acquired?.release()
    }
  }, [mediaKey, needsCache, remoteUrl, statusId, syncUrl])

  if (!enabled || !mediaKey) return null
  if (!cacheableMedia) return remoteUrl
  return source ?? remoteUrl
}
