import { useEffect, useRef, useState } from 'react'

const DEFAULT_DURATION = 500
const DEFAULT_TOLERANCE = 10
const CLICK_SUPPRESS_MS = 600

/**
 * Mantener presionado con ratón, lápiz o dedo.
 *
 * Devuelve `handlers` para el elemento interactivo y `shouldSuppressClick`
 * para ignorar el clic que el navegador dispara justo después del gesto.
 */
export function useLongPress(
  onLongPress,
  { duration = DEFAULT_DURATION, tolerance = DEFAULT_TOLERANCE } = {},
) {
  const timer = useRef(null)
  const pressStart = useRef({ x: 0, y: 0 })
  const triggered = useRef(false)
  const suppressClickUntil = useRef(0)
  const [isPressing, setIsPressing] = useState(false)

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
    },
    [],
  )

  function clearTimer() {
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  function cancelPress() {
    clearTimer()
    setIsPressing(false)
  }

  function handlePointerDown(event) {
    if (!onLongPress) return
    if (event.button !== undefined && event.button !== 0) return

    pressStart.current = { x: event.clientX, y: event.clientY }
    triggered.current = false
    setIsPressing(true)
    clearTimer()

    timer.current = window.setTimeout(() => {
      timer.current = null
      triggered.current = true
      suppressClickUntil.current = Date.now() + CLICK_SUPPRESS_MS
      setIsPressing(false)
      onLongPress()
    }, duration)
  }

  function handlePointerMove(event) {
    if (!timer.current) return

    const distance = Math.hypot(
      event.clientX - pressStart.current.x,
      event.clientY - pressStart.current.y,
    )

    if (distance > tolerance) cancelPress()
  }

  function handleContextMenu(event) {
    if (!onLongPress) return

    event.preventDefault()
    if (triggered.current) return

    clearTimer()
    triggered.current = true
    suppressClickUntil.current = Date.now() + CLICK_SUPPRESS_MS
    setIsPressing(false)
    onLongPress()
  }

  return {
    isPressing,
    shouldSuppressClick: () => Date.now() < suppressClickUntil.current,
    handlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: cancelPress,
      onPointerCancel: cancelPress,
      onPointerLeave: cancelPress,
      onContextMenu: handleContextMenu,
    },
  }
}
