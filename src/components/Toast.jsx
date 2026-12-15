import { useEffect, useRef } from 'react'
import { Check } from 'lucide-react'

// Debe coincidir con la duración de `toast-life` en App.css.
export const TOAST_DURATION_MS = 2800

export default function Toast({ toast, onDismiss }) {
  const onDismissRef = useRef(onDismiss)
  const toastId = toast?.id ?? null

  useEffect(() => {
    onDismissRef.current = onDismiss
  }, [onDismiss])

  useEffect(() => {
    if (!toastId) return undefined

    // Si llega otro aviso el componente se reinicia con su nueva clave: el
    // temporizador anterior se limpia y este empieza de cero.
    const timer = window.setTimeout(() => {
      onDismissRef.current?.()
    }, TOAST_DURATION_MS)

    return () => window.clearTimeout(timer)
  }, [toastId])

  if (!toast) return null

  return (
    <div
      className="toast"
      role="status"
      aria-live="polite"
      title={toast.message}
    >
      <span className="toast__icon" aria-hidden="true">
        <Check size={15} strokeWidth={3} />
      </span>
      <span className="toast__text">{toast.message}</span>
    </div>
  )
}
