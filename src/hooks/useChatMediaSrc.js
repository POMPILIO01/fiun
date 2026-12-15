import { useEffect, useState } from 'react'
import {
  acquireChatMediaUrl,
  ensureChatMediaCached,
  isChatMediaCachedSync,
  isRemoteChatMediaUrl,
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
function initialUrl(src, cacheable) {
  if (!cacheable) return src
  // Si el índice sincrónico dice que está en el teléfono se espera la lectura
  // local (unos milisegundos) para no descargarlo de nuevo. Si no, se usa la
  // URL remota al instante cuando hay red.
  if (isChatMediaCachedSync(src)) return ''
  return isBrowserOnline() ? src : ''
}

export default function useChatMediaSrc(
  rawSrc,
  { kind = 'file', mode = 'auto' } = {},
) {
  const src = String(rawSrc ?? '').trim()
  const cacheable = isRemoteChatMediaUrl(src)
  const [state, setState] = useState(() => ({
    src,
    url: initialUrl(src, cacheable),
  }))
  const [retryTick, setRetryTick] = useState(0)

  const current =
    state.src === src
      ? state
      : { src, url: initialUrl(src, cacheable) }
  const resolvedUrl = current.url

  // Resuelve la fuente una vez por archivo: caché local primero, red después.
  useEffect(() => {
    if (!cacheable) return undefined

    let cancelled = false
    let acquired = null

    async function resolve() {
      const knownCached = isChatMediaCachedSync(src)

      if (!knownCached) {
        // No hay copia local conocida: se usa la URL remota al instante (si
        // hay red) y se guarda una copia en segundo plano.
        const nextUrl = isBrowserOnline() ? src : ''
        if (!cancelled) setState({ src, url: nextUrl })
        return
      }

      const blob = await readChatMediaBlob(src).catch(() => null)
      if (cancelled) return

      if (blob) {
        acquired = acquireChatMediaUrl(src, blob)
        if (acquired?.url) {
          setState({ src, url: acquired.url })
          return
        }
      }

      // El índice estaba desactualizado o la caché se borró: se usa la red.
      setState({ src, url: isBrowserOnline() ? src : '' })
    }

    resolve().catch(() => {
      if (!cancelled) setState({ src, url: isBrowserOnline() ? src : '' })
    })

    return () => {
      cancelled = true
      acquired?.release()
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
