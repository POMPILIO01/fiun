import { useEffect, useState } from 'react'
import { afterPaint } from '../utils/scheduling'

/**
 * Devuelve `false` en el primer render y pasa a `true` cuando el navegador ya
 * ha pintado la vista y tiene tiempo libre. Sirve para montar primero la
 * estructura con los datos cacheados y aplazar después vídeos, mediciones y
 * animaciones pesadas sin bloquear el cambio de pestaña ni el arranque.
 */
export default function usePaintSettled({
  delay = 0,
  timeout = 1200,
} = {}) {
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    if (settled) return undefined

    return afterPaint(() => setSettled(true), { delay, timeout })
  }, [delay, settled, timeout])

  return settled
}
