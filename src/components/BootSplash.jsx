import { useEffect, useState } from 'react'
import { DEV_MODE } from '../config/devAuth'
import { AUTH_STORAGE_KEY } from '../config/supabase'
import SplashScreen from './SplashScreen'

const MIN_VISIBLE_MS = 320
const FADE_MS = 240
const SAFETY_MS = 1400
const FORCE_AUTH_KEY = 'fiun-force-auth'

/** Hay una sesión guardada: la app puede abrir directamente el bloqueo o la interfaz. */
function hasStoredSession() {
  if (typeof window === 'undefined' || !AUTH_STORAGE_KEY) return false

  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return false

    const parsed = JSON.parse(raw)

    return Boolean(
      parsed?.user?.id && parsed?.access_token && parsed?.refresh_token,
    )
  } catch {
    return false
  }
}

/**
 * En modo desarrollo siempre hay un usuario de prueba, salvo que se haya
 * pedido expresamente la pantalla de login con ?auth=1.
 */
function hasDevSession() {
  if (!DEV_MODE || typeof window === 'undefined') return false

  try {
    return window.sessionStorage.getItem(FORCE_AUTH_KEY) !== '1'
  } catch {
    return true
  }
}

/**
 * Se muestra una sola vez al abrir Fiun (carga en frío). Espera a que el
 * documento esté listo y se desvanece con la misma estética que la ventana
 * nativa de Android, para que no haya saltos visuales.
 *
 * Si ya hay una sesión abierta no se muestra: el usuario debe ver de inmediato
 * el bloqueo (PIN o huella) o entrar directo a la interfaz si no tiene bloqueo.
 */
export default function BootSplash() {
  const showSplash = !hasStoredSession() && !hasDevSession()
  const [phase, setPhase] = useState(showSplash ? 'visible' : 'gone')

  useEffect(() => {
    if (!showSplash) return undefined

    const startedAt = performance.now()
    let fadeTimer = 0
    let removeTimer = 0
    let safetyTimer = 0
    let frame = 0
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

    // No esperamos al evento «load» (fuentes o imágenes lentas en la PWA):
    // basta con el primer frame pintado para iniciar el fundido.
    frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(schedule)
    })

    safetyTimer = window.setTimeout(schedule, SAFETY_MS)

    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(fadeTimer)
      window.clearTimeout(removeTimer)
      window.clearTimeout(safetyTimer)
    }
  }, [showSplash])

  if (phase === 'gone') return null

  return (
    <SplashScreen
      message="Conectando…"
      leaving={phase === 'leaving'}
      overlay
    />
  )
}
