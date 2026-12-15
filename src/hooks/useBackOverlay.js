import { useLayoutEffect, useRef } from 'react'
import { pushBackOverlay } from '../utils/backNavigation'

/**
 * Registra una capa (hoja, visor, panel, menú) en la pila de retroceso.
 * El handler y el elemento se leen por ref: cambiar el estado interno de la
 * capa no vuelve a registrarla ni provoca renders extra.
 */
export function useBackOverlay(active, handler, options = {}) {
  const handlerRef = useRef(handler)
  const getElementRef = useRef(options.getElement)
  const canBackRef = useRef(options.canBack)

  const kind = options.kind ?? 'sheet'
  const animate = options.animate !== false
  const swipe = options.swipe !== false

  useLayoutEffect(() => {
    handlerRef.current = handler
    getElementRef.current = options.getElement
    canBackRef.current = options.canBack
  })

  useLayoutEffect(() => {
    if (!active) return undefined

    return pushBackOverlay({
      kind,
      animate,
      swipe,
      handler: () => handlerRef.current?.(),
      getElement: () => getElementRef.current?.() ?? null,
      canBack: () =>
        canBackRef.current ? canBackRef.current() !== false : true,
    })
  }, [active, kind, animate, swipe])
}
