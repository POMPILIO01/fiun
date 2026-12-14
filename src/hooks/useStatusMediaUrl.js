import { useEffect, useState } from 'react'
import {
  acquireStatusMediaUrl,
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
 * Primero intenta leer el archivo completo de la caché multimedia y crea un
 * ObjectURL temporal; si no está cacheado, usa la URL remota de Supabase. El
 * ObjectURL se revoca al desmontar el componente o al cambiar de estado.
 */
export default function useStatusMediaUrl(status, kind = 'auto') {
  const statusId = status?.id ?? null
  const mediaKind = resolveMediaKind(status, kind)
  const remoteUrl = resolveRemoteUrl(status, mediaKind)
  const mediaKey =
    statusId && mediaKind && remoteUrl
      ? `${statusId}|${mediaKind}|${remoteUrl}`
      : null
  const [resolved, setResolved] = useState(null)
  const source = resolved && resolved.key === mediaKey ? resolved.url : null

  useEffect(() => {
    let cancelled = false
    let acquired = null

    if (!mediaKey) return undefined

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
  }, [mediaKey, remoteUrl, statusId])

  return source
}
