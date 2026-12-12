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
import {
  downloadAndInstallApk,
  getApkDownloadStatus,
  installDownloadedApk,
  requestInstallPermission,
} from '../services/nativeAlerts'
import { fetchDeployedVersion, isNewerVersion } from '../services/updates'
import { UpdateContext } from './update'

/**
 * Comprueba si hay una versión nueva. En Android la descarga empieza sola y se
 * mantiene en segundo plano; al terminar solo queda confirmar la instalación en
 * el diálogo del sistema. Los permisos se conservan porque el APK se instala
 * encima con la misma firma.
 */
export function UpdateProvider({ children }) {
  const native = Capacitor.isNativePlatform()
  const [available, setAvailable] = useState(false)
  const [version, setVersion] = useState('')
  const [postponed, setPostponed] = useState(false)
  const [downloadUrl, setDownloadUrl] = useState('')
  const [fallbackDownloadUrl, setFallbackDownloadUrl] = useState('')
  const [source, setSource] = useState('web')
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState('')
  const [downloaded, setDownloaded] = useState(false)
  const [downloadState, setDownloadState] = useState('idle')
  const [progress, setProgress] = useState(0)
  const checkingRef = useRef(false)
  const versionRef = useRef('')
  const autoDownloadRef = useRef('')
  const installWhenReadyRef = useRef(false)
  const installStartedRef = useRef('')
  const installingRef = useRef(false)

  const check = useCallback(async () => {
    if (checkingRef.current) return
    checkingRef.current = true

    try {
      const remote = await fetchDeployedVersion()

      if (isNewerVersion(remote)) {
        if (versionRef.current !== remote.version) {
          versionRef.current = remote.version
          autoDownloadRef.current = ''
          installWhenReadyRef.current = false
          installStartedRef.current = ''
          installingRef.current = false
          setDownloaded(false)
          setDownloadState('idle')
          setProgress(0)
          setApplying(false)
          setError('')
        }

        setAvailable(true)
        setVersion(remote.version)
        setDownloadUrl(remote.downloadUrl ?? '')
        setFallbackDownloadUrl(remote.fallbackDownloadUrl ?? '')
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

  const startDownload = useCallback(async () => {
    if (!native || !downloadUrl) return false

    setError('')
    setApplying(true)

    try {
      const result = await downloadAndInstallApk(
        downloadUrl,
        version,
        fallbackDownloadUrl,
      )

      if (result?.started === false) {
        setApplying(false)
        setDownloadState('failed')
        setError(
          result?.reason ||
            'No se pudo iniciar la descarga. Inténtalo de nuevo.',
        )
        return false
      }

      setDownloadState(result?.status ?? 'downloading')
      setProgress(Number(result?.progress) || 0)
      return true
    } catch (downloadError) {
      setApplying(false)
      setDownloadState('failed')
      setError(
        downloadError?.message ||
          'No se pudo descargar la actualización. Inténtalo de nuevo.',
      )
      return false
    }
  }, [downloadUrl, fallbackDownloadUrl, native, version])

  // La descarga empieza automáticamente en cuanto aparece una versión nueva.
  useEffect(() => {
    if (!native || !available || !downloadUrl) return
    if (downloaded || downloadState === 'ready') return
    if (downloadState === 'downloading') return
    if (autoDownloadRef.current === version) return

    autoDownloadRef.current = version
    startDownload()
  }, [available, downloadState, downloaded, downloadUrl, native, startDownload, version])

  // Sondea el progreso de la descarga nativa sin bloquear la interfaz.
  useEffect(() => {
    if (!native || !available) return undefined

    let active = true
    let timer = 0

    async function poll() {
      try {
        const status = await getApkDownloadStatus()
        if (!active || !status) return

        setDownloadState(status.status ?? 'idle')
        setProgress(Number(status.progress) || 0)

        if (status.status === 'downloading') {
          setApplying(true)
        }

        if (status.status === 'ready') {
          setApplying(false)
          setDownloaded(true)
          setError('')

          if (
            installWhenReadyRef.current &&
            status.canInstall &&
            !installingRef.current &&
            installStartedRef.current !== version
          ) {
            installStartedRef.current = version
            installingRef.current = true

            try {
              const installed = await installDownloadedApk()

              if (installed?.installed) {
                installWhenReadyRef.current = false
              } else {
                installStartedRef.current = ''
                setError(
                  installed?.reason ||
                    'Android no pudo abrir el instalador. Inténtalo otra vez.',
                )
              }
            } finally {
              installingRef.current = false
            }
          }
        }

        if (status.status === 'failed') {
          setApplying(false)
          setDownloaded(false)
          setError(
            status.error ||
              'No se pudo descargar la actualización. Inténtalo de nuevo.',
          )
        }
      } catch {
        // Se reintenta en el siguiente sondeo.
      }
    }

    poll()
    timer = window.setInterval(poll, 900)

    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [available, native, version])

  const installNow = useCallback(async () => {
    if (installingRef.current) return

    installingRef.current = true
    setError('')

    try {
      const status = await getApkDownloadStatus()

      if (!status?.canInstall) {
        installWhenReadyRef.current = true
        await requestInstallPermission()
        setError(
          'Permite que Fiun instale actualizaciones. Al volver, la instalación continuará sola.',
        )
        return
      }

      const result = await installDownloadedApk()

      if (result?.installed) {
        installWhenReadyRef.current = false
        setDownloaded(true)
      } else {
        installWhenReadyRef.current = Boolean(
          result?.needInstallPermission,
        )
        setError(
          result?.reason ||
            'Android no pudo abrir el instalador. Inténtalo otra vez.',
        )
      }
    } catch (installError) {
      setError(
        installError?.message ||
          'Android no pudo abrir el instalador. Inténtalo otra vez.',
      )
    } finally {
      installingRef.current = false
    }
  }, [])

  const applyUpdate = useCallback(async () => {
    setError('')

    // En el APK descargamos el APK y abrimos el instalador del sistema.
    if (native) {
      if (!downloadUrl) {
        setError('No encontramos el APK de la nueva versión.')
        return
      }

      if (downloaded || downloadState === 'ready') {
        installWhenReadyRef.current = true
        await installNow()
        return
      }

      if (downloadState === 'downloading') {
        installWhenReadyRef.current = true
        return
      }

      installWhenReadyRef.current = true
      autoDownloadRef.current = version

      if (downloadState === 'failed' || downloadState === 'idle') {
        await startDownload()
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
  }, [
    downloadState,
    downloaded,
    downloadUrl,
    installNow,
    native,
    startDownload,
    version,
  ])

  const value = useMemo(
    () => ({
      applying,
      available,
      downloaded,
      downloadState,
      downloadUrl,
      error,
      native,
      postponed,
      progress,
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
      downloadState,
      downloadUrl,
      error,
      native,
      postpone,
      postponed,
      progress,
      source,
      version,
    ],
  )

  return (
    <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>
  )
}
