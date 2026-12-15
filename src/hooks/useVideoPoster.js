import { useEffect, useState } from 'react'
import {
  getCachedVideoPoster,
  getStatusVideoPoster,
} from '../utils/videoPoster'

/**
 * Devuelve la miniatura (data URL) de un vídeo. Primero intenta la caché
 * síncrona para pintarla en el primer render y, si no existe, la genera a
 * partir del vídeo y actualiza el estado cuando está lista.
 */
export default function useVideoPoster(key, src) {
  const safeKey = key ? String(key) : ''
  const [state, setState] = useState(() => ({
    key: safeKey,
    poster: getCachedVideoPoster(safeKey),
  }))

  const visiblePoster =
    (state.key === safeKey ? state.poster : '') ||
    getCachedVideoPoster(safeKey)

  useEffect(() => {
    let cancelled = false

    if (!safeKey || !src || getCachedVideoPoster(safeKey)) {
      return undefined
    }

    getStatusVideoPoster(safeKey, src).then((poster) => {
      if (cancelled) return
      setState({ key: safeKey, poster: poster || '' })
    })

    return () => {
      cancelled = true
    }
  }, [safeKey, src])

  return visiblePoster
}
