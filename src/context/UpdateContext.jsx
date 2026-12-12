import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Capacitor } from '@capacitor/core'
import {
  NATIVE_UPDATE_CHECK_INTERVAL_MS,
  UPDATE_CHECK_INTERVAL_MS,
} from '../config/update'
import { downloadAndInstallApk } from '../services/nativeAlerts'
import { fetchDeployedVersion, isNewerVersion } from '../services/updates'
import { UpdateContext } from './update'

/**
 * Comprueba cada minuto (web) o cada diez minutos (Android) si hay una versión
 * nueva. Nunca recarga sola: el usuario decide cuándo actualizar.
 */
export function UpdateProvider({ children }) {
  const native = Capacitor.isNativePlatform()
  const [available, setAvailable] = useState(false)
  const [version, setVersion] = useState('')
  const [postponed, setPostponed] = useState(false)
  const [downloadUrl, setDownloadUrl] = useState('')
  const [source, setSource] = useState('web')
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState('')
  const [downloaded, setDownloaded] = useState(false)
  const checkingRef = useRef(false)

  const check = useCallback(async () => {
    if (checkingRef.current) return
    checkingRef.current = true

    try {
      const remote = await fetchDeployedVersion()

      if (isNewerVersion(remote)) {
        setAvailable(true)
        setVersion(remote.version)
        setDownloadUrl(remote.downloadUrl ?? '')
        setSource(remote.source ?? 'web')
      }
    } catch {
      // Sin conexión o version.json todavía no publicado: se reintenta luego.
    } finally {
      checkingRef.current = false
    }
  }, [])

  useEffect(() => {
    const intervalMs = native
      ? NATIVE_UPDATE_CHECK_INTERVAL_MS
      : UPDATE_CHECK_INTERVAL_MS
    const initial = window.setTimeout(check, 1200)
    const interval = window.setInterval(check, intervalMs)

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
  }, [check, native])

  const postpone = useCallback(() => {
    setPostponed(true)
  }, [])

  const applyUpdate = useCallback(async () => {
    if (applying) return

    setError('')

    // En el APK descargamos la release de GitHub y abrimos el instalador.
    if (native) {
      if (!downloadUrl) {
        setError('No encontramos el APK de la nueva versión.')
        return
      }

      setApplying(true)

      try {
        const result = await downloadAndInstallApk(downloadUrl, version)

        if (result?.started === false) {
          setError(
            result?.reason ||
              'No se pudo iniciar la descarga. Abre la release de GitHub para actualizar.',
          )
          return
        }

        setDownloaded(true)
      } catch (downloadError) {
        setError(
          downloadError?.message ||
            'No se pudo descargar la actualización. Inténtalo de nuevo.',
        )
      } finally {
        setApplying(false)
      }

      return
    }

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
  }, [applying, downloadUrl, native, version])

  const value = useMemo(
    () => ({
      applying,
      available,
      downloaded,
      downloadUrl,
      error,
      native,
      postponed,
      showNotice: available && !postponed,
      source,
      version,
      applyUpdate,
      check,
      postpone,
    }),
    [
      applying,
      applyUpdate,
      available,
      check,
      downloaded,
      downloadUrl,
      error,
      native,
      postpone,
      postponed,
      source,
      version,
    ],
  )

  return (
    <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>
  )
}
