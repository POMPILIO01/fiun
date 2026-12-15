/**
 * Utilidades ligeras para diferir trabajo que no es necesario en el primer
 * frame. Así el hilo principal pinta y responde al toque antes de abrir
 * canales de Realtime, descargar medios o escribir la caché local.
 */

export function scheduleIdle(callback, { delay = 0, timeout = 1500 } = {}) {
  let cancelled = false
  let delayTimer = 0
  let fallbackTimer = 0
  let idleId = 0

  function run() {
    if (cancelled) return

    if (
      typeof window !== 'undefined' &&
      typeof window.requestIdleCallback === 'function'
    ) {
      idleId = window.requestIdleCallback(
        () => {
          if (!cancelled) callback()
        },
        { timeout },
      )
      return
    }

    fallbackTimer = window.setTimeout(
      () => {
        if (!cancelled) callback()
      },
      Math.min(48, Math.max(1, timeout)),
    )
  }

  if (delay > 0) {
    delayTimer = window.setTimeout(run, delay)
  } else {
    run()
  }

  return () => {
    cancelled = true
    if (delayTimer) window.clearTimeout(delayTimer)
    if (fallbackTimer) window.clearTimeout(fallbackTimer)
    if (
      idleId &&
      typeof window !== 'undefined' &&
      typeof window.cancelIdleCallback === 'function'
    ) {
      window.cancelIdleCallback(idleId)
    }
  }
}

/** Ejecuta la tarea después de que el navegador haya pintado dos frames. */
export function afterPaint(callback, options = {}) {
  let cancelled = false
  let first = 0
  let second = 0
  let cancelIdle = null

  first = window.requestAnimationFrame(() => {
    if (cancelled) return
    second = window.requestAnimationFrame(() => {
      if (cancelled) return
      cancelIdle = scheduleIdle(callback, options)
    })
  })

  return () => {
    cancelled = true
    window.cancelAnimationFrame(first)
    window.cancelAnimationFrame(second)
    cancelIdle?.()
  }
}
