import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { UPDATE_CHECK_INTERVAL_MS } from '../config/update'
import { fetchDeployedVersion, isNewerVersion } from '../services/updates'
import { UpdateContext } from './update'

/**
 * Comprueba cada minuto (y al recuperar el foco) si hay una versión nueva.
 * Nunca recarga sola: el usuario decide cuándo actualizar.
 */
export function UpdateProvider({ children }) {
  const [available, setAvailable] = useState(false)
  const [version, setVersion] = useState('')
  const [postponed, setPostponed] = useState(false)
  const checkingRef = useRef(false)

  const check = useCallback(async () => {
    if (checkingRef.current) return
    checkingRef.current = true

    try {
      const remote = await fetchDeployedVersion()

      if (isNewerVersion(remote)) {
        setAvailable(true)
        setVersion(remote.version)
      }
    } catch {
      // Sin conexión o version.json todavía no publicado: se reintenta luego.
    } finally {
      checkingRef.current = false
    }
  }, [])

  useEffect(() => {
    const initial = window.setTimeout(check, 1200)
    const interval = window.setInterval(check, UPDATE_CHECK_INTERVAL_MS)

    const handleFocus = () => check()
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') check()
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      window.clearTimeout(initial)
      window.clearInterval(interval)
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [check])

  const postpone = useCallback(() => {
    setPostponed(true)
  }, [])

  const applyUpdate = useCallback(async () => {
    // Recarga limpia: vacía la Cache Storage si existe (service workers,
    // precargas, etc.). La sesión vive en localStorage y no se toca.
    try {
      if ('caches' in window) {
        const keys = await window.caches.keys()
        await Promise.all(keys.map((key) => window.caches.delete(key)))
      }
    } catch {
      // Cache API no disponible: se recarga igualmente.
    }

    window.location.reload()
  }, [])

  const value = useMemo(
    () => ({
      available,
      postponed,
      showNotice: available && !postponed,
      version,
      applyUpdate,
      check,
      postpone,
    }),
    [applyUpdate, available, check, postpone, postponed, version],
  )

  return (
    <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>
  )
}
