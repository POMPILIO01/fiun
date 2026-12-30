import { useEffect, useState } from 'react'
import {
  getCachedImageUrlSync,
  isImageCachedSync,
  prefetchRemoteImage,
  readCachedImageUrl,
} from '../services/imageCache'

function isRemoteImage(src) {
  return /^https?:\/\//i.test(String(src ?? '').trim())
}

function initialSrc(src, remote) {
  if (!src) return ''
  if (!remote) return src
  return getCachedImageUrlSync(src) || src
}

/**
 * Fuente de imagen con caché local persistente. La primera vez usa la URL
 * remota y la guarda en segundo plano; las siguientes lecturas salen del
 * teléfono mediante un ObjectURL local, también sin conexión.
 */
export default function useCachedImageSrc(rawSrc, { prefetch = true } = {}) {
  const src = String(rawSrc ?? '').trim()
  const remote = isRemoteImage(src)
  const [state, setState] = useState(() => ({
    src,
    url: initialSrc(src, remote),
  }))

  const resolvedUrl =
    state.src === src ? state.url : initialSrc(src, remote)

  useEffect(() => {
    if (!src || !remote) return undefined
    if (getCachedImageUrlSync(src)) return undefined

    let cancelled = false

    if (isImageCachedSync(src)) {
      readCachedImageUrl(src)
        .then((cachedUrl) => {
          if (cancelled) return
          if (cachedUrl) {
            setState((previous) =>
              previous.src === src && previous.url === cachedUrl
                ? previous
                : { src, url: cachedUrl },
            )
            return
          }
          if (prefetch) prefetchRemoteImage(src)
        })
        .catch(() => {
          if (!cancelled && prefetch) prefetchRemoteImage(src)
        })
    } else if (prefetch) {
      prefetchRemoteImage(src)
    }

    return () => {
      cancelled = true
    }
  }, [src, remote, prefetch])

  return resolvedUrl
}
