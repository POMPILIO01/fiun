import { useEffect, useState } from 'react'
import SplashScreen from './SplashScreen'

const MIN_VISIBLE_MS = 1150
const FADE_MS = 460
const SAFETY_MS = 2800

/**
 * Se muestra una sola vez al abrir Fiun (carga en frío). Espera a que el
 * documento esté listo y se desvanece con la misma estética que la ventana
 * nativa de Android, para que no haya saltos visuales.
 */
export default function BootSplash() {
  const [phase, setPhase] = useState('visible')

  useEffect(() => {
    const startedAt = performance.now()
    let fadeTimer = 0
    let removeTimer = 0
    let safetyTimer = 0
    let scheduled = false

    function schedule() {
      if (scheduled) return
      scheduled = true
      window.clearTimeout(safetyTimer)

      const elapsed = performance.now() - startedAt
      const wait = Math.max(0, MIN_VISIBLE_MS - elapsed)

      fadeTimer = window.setTimeout(() => {
        setPhase('leaving')
        removeTimer = window.setTimeout(() => setPhase('gone'), FADE_MS)
      }, wait)
    }

    if (document.readyState === 'complete') schedule()
    else window.addEventListener('load', schedule, { once: true })

    safetyTimer = window.setTimeout(schedule, SAFETY_MS)

    return () => {
      window.clearTimeout(fadeTimer)
      window.clearTimeout(removeTimer)
      window.clearTimeout(safetyTimer)
      window.removeEventListener('load', schedule)
    }
  }, [])

  if (phase === 'gone') return null

  return (
    <SplashScreen
      message="Conectando…"
      leaving={phase === 'leaving'}
      overlay
    />
  )
}
