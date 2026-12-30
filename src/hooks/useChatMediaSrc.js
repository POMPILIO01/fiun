import { useEffect, useRef, useState } from 'react'
import {
  acquireChatMediaUrl,
  acquireChatMediaUrlSync,
  ensureChatMediaCached,
  isChatMediaCachedSync,
  isRemoteChatMediaUrl,
  peekChatMediaUrlSync,
  readChatMediaBlob,
} from '../services/chatMediaCache'
import { isBrowserOnline } from '../utils/network'

/**
 * Devuelve una URL utilizable para pintar o reproducir un archivo del chat,
 * leyendo primero desde el almacenamiento local del teléfono.
 *
 * - Si el archivo ya está en la caché local devuelve un ObjectURL local (se
 *   revoca al desmontar o al cambiar de archivo).
 * - Si no está y hay red, devuelve la URL remota y lo guarda en segundo plano
 *   según `mode`:
 *     · `auto`: fotos y notas de voz (hasta 22 MB).
 *     · `force`: también vídeos y archivos (al abrirlos o enviarlos).
 *     · `none`: no descarga nada (miniaturas o enlaces de archivo).
 * - Sin red y sin copia local devuelve cadena vacía para no lanzar peticiones
 *   fallidas; al volver la conexión se reintenta solo.
 */
function fallbackUrl(src, cacheable) {
  if (!cacheable) return src
  return isBrowserOnline() ? src : ''
}

function initialUrl(src, cacheable) {
  if (!cacheable) return src

  // Si el Blob ya está en memoria se pinta al instante desde su ObjectURL.
  const localUrl = peekChatMediaUrlSync(src)
  if (localUrl) return localUrl

  // Aunque exista copia local persistida, con red la URL remota permite pintar
  // el primer frame sin esperar a IndexedDB; luego se cambia a la copia local.
  return fallbackUrl(src, cacheable)
}

export default function useChatMediaSrc(
  rawSrc,
  { kind = 'file', mode = 'auto' } = {},
) {
  const src = String(rawSrc ?? '').trim()
  const cacheable = isRemoteChatMediaUrl(src)
  const acquiredRef = useRef(null)
  const acquiredSrcRef = useRef('')
  const [state, setState] = useState(() => ({
    src,
    url: initialUrl(src, cacheable),
  }))
  const [retryTick, setRetryTick] = useState(0)

  const current =
    state.src === src
      ? state
      : { src, url: fallbackUrl(src, cacheable) }
  const resolvedUrl = current.url

  // Resuelve la fuente una vez por archivo: caché local primero, red después.
  useEffect(() => {
    if (!cacheable) return undefined

    let cancelled = false
    let owned = null

    function adopt(entry) {
      if (!entry?.url) return false
      if (cancelled) {
        entry.release()
        return false
      }

      if (owned) owned.release()
      if (acquiredRef.current && acquiredRef.current !== owned) {
        acquiredRef.current.release()
      }

      owned = entry
      acquiredRef.current = entry
      acquiredSrcRef.current = src
      setState((previous) =>
        previous.src === src && previous.url === entry.url
          ? previous
          : { src, url: entry.url },
      )
      return true
    }

    async function resolve() {
      // Deja respirar al primer frame ya pintado con la URL síncrona/remota.
      await Promise.resolve()
      if (cancelled) return

      if (acquiredRef.current && acquiredSrcRef.current === src) return

      const sync = acquireChatMediaUrlSync(src)
      if (sync && adopt(sync)) return

      const knownCached = isChatMediaCachedSync(src)

      if (!knownCached) {
        // No hay copia local conocida: se usa la URL remota al instante (si
        // hay red) y se guarda una copia en segundo plano.
        const nextUrl = fallbackUrl(src, cacheable)
        if (!cancelled) {
          setState((previous) =>
            previous.src === src && previous.url === nextUrl
              ? previous
              : { src, url: nextUrl },
          )
        }
        return
      }

      const blob = await readChatMediaBlob(src).catch(() => null)
      if (cancelled) return

      if (blob) {
        const entry = acquireChatMediaUrl(src, blob)
        if (entry?.url && adopt(entry)) return
      }

      // El índice estaba desactualizado o la caché se borró: se usa la red.
      const nextUrl = fallbackUrl(src, cacheable)
      setState((previous) =>
        previous.src === src && previous.url === nextUrl
          ? previous
          : { src, url: nextUrl },
      )
    }

    resolve().catch(() => {
      if (!cancelled) {
        const nextUrl = fallbackUrl(src, cacheable)
        setState((previous) =>
          previous.src === src && previous.url === nextUrl
            ? previous
            : { src, url: nextUrl },
        )
      }
    })

    return () => {
      cancelled = true
      if (owned) {
        if (acquiredRef.current === owned) {
          acquiredRef.current = null
          acquiredSrcRef.current = ''
        }
        owned.release()
      }
    }
  }, [src, cacheable, retryTick])

  // Guarda en la caché local los archivos que se muestran o abren con red.
  useEffect(() => {
    if (!cacheable || mode === 'none' || !resolvedUrl) return
    if (resolvedUrl !== src) return
    if (!isBrowserOnline()) return

    ensureChatMediaCached(src, { kind, mode }).catch(() => {})
  }, [src, cacheable, kind, mode, resolvedUrl])

  // Sin conexión y sin copia local: al recuperar la red se reintenta.
  useEffect(() => {
    if (!cacheable || resolvedUrl) return undefined

    function handleOnline() {
      setRetryTick((value) => value + 1)
    }

    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [cacheable, resolvedUrl])

  return resolvedUrl
}
