import { useEffect, useRef, useState } from 'react'
import { isBrowserOnline } from '../utils/network'

/**
 * Sigue el estado de conexión del navegador/WebView. Además de `online`
 * devuelve `reconnected` durante unos segundos para poder mostrar un aviso
 * discreto cuando la conexión vuelve.
 */
export default function useOnlineStatus() {
  const [online, setOnline] = useState(isBrowserOnline)
  const [reconnected, setReconnected] = useState(false)
  const timerRef = useRef(0)

  useEffect(() => {
    function handleOnline() {
      window.clearTimeout(timerRef.current)
      setOnline(true)
      setReconnected(true)
      timerRef.current = window.setTimeout(() => {
        setReconnected(false)
      }, 3200)
    }

    function handleOffline() {
      window.clearTimeout(timerRef.current)
      setReconnected(false)
      setOnline(false)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.clearTimeout(timerRef.current)
    }
  }, [])

  return { online, reconnected }
}
