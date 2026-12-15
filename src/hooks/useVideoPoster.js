import { useEffect, useState } from 'react'
import {
  getCachedVideoInfo,
  getVideoMedia,
} from '../utils/videoPoster'

/**
 * Devuelve la miniatura (data URL), duración y dimensiones de un vídeo.
 * Primero intenta la caché síncrona para pintarla en el primer render y, si no
 * existe, la genera a partir del vídeo y actualiza el estado cuando está lista.
 */
export function useVideoMedia(key, src, enabled = true) {
  const safeKey = key ? String(key) : ''
  const [state, setState] = useState(() => ({
    key: safeKey,
    media: getCachedVideoInfo(safeKey),
  }))

  const cached = getCachedVideoInfo(safeKey)
  const visible =
    state.key === safeKey && state.media.poster ? state.media : cached

  useEffect(() => {
    let cancelled = false

    if (!enabled || !safeKey || !src || getCachedVideoInfo(safeKey).poster) {
      return undefined
    }

    getVideoMedia(safeKey, src).then((media) => {
      if (cancelled) return
      if (media?.poster) setState({ key: safeKey, media })
    })

    return () => {
      cancelled = true
    }
  }, [enabled, safeKey, src])

  return visible
}

/**
 * Devuelve solo la miniatura (data URL) de un vídeo. Se mantiene como API
 * principal para los estados y SafeVideo.
 */
export default function useVideoPoster(key, src, enabled = true) {
  return useVideoMedia(key, src, enabled).poster
}
