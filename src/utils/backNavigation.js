/**
 * Pila ligera de capas de Fiun (hojas, visores, paneles y menús).
 *
 * Vive fuera de React a propósito: abrir o cerrar un subpanel no debe
 * re-renderizar la aplicación, y el gesto de borde puede consultar la capa
 * superior en cualquier momento sin provocar estados intermedios.
 */

const overlayStack = []
let overlaySequence = 0
let overlayAnimating = false

// Eventos popstate ya procesados por el controlador de capas. Se guardan en
// un WeakSet para que los distintos listeners de la app no se pisen entre sí.
const handledPopEvents = new WeakSet()
const programmaticPopEvents = new WeakSet()
let pendingProgrammaticPops = 0

const SLIDE_EASE = 'cubic-bezier(0.22, 0.85, 0.25, 1)'
const OVERLAY_EXIT_MS = 172
const OVERLAY_ENTER_MS = 186

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function captureInlineStyles(element) {
  if (!element) return null

  return {
    transition: element.style.transition,
    transform: element.style.transform,
    opacity: element.style.opacity,
    willChange: element.style.willChange,
  }
}

function restoreInlineStyles(element, previous) {
  if (!element || !previous) return

  element.style.transition = previous.transition
  element.style.transform = previous.transform
  element.style.opacity = previous.opacity
  element.style.willChange = previous.willChange
}

function getSlideDistance(element) {
  if (!element) return typeof window !== 'undefined' ? window.innerWidth || 360 : 360

  const rect = element.getBoundingClientRect()
  return Math.max(rect.width, typeof window !== 'undefined' ? window.innerWidth || 0 : 0, 1)
}

/** Marca un history.back()/history.go() lanzado por la propia app. */
export function markProgrammaticHistoryBack() {
  pendingProgrammaticPops += 1
}

function isProgrammaticPop(event) {
  if (programmaticPopEvents.has(event)) return true
  if (pendingProgrammaticPops <= 0) return false

  pendingProgrammaticPops -= 1
  programmaticPopEvents.add(event)
  return true
}

/**
 * Registra una capa en la cima de la pila. Devuelve su función de limpieza.
 * `savedState` permite restaurar la entrada del historial si el usuario pulsa
 * Atrás del navegador mientras hay un subpanel abierto.
 */
export function pushBackOverlay(entry) {
  overlaySequence += 1

  const record = {
    id: `fiun-overlay-${overlaySequence}`,
    handler: entry.handler,
    getElement: entry.getElement,
    canBack: entry.canBack,
    kind: entry.kind === 'popover' ? 'popover' : entry.kind === 'viewer' ? 'viewer' : 'sheet',
    animate: entry.animate !== false,
    swipe: entry.swipe !== false,
    savedState:
      typeof window !== 'undefined' && window.history
        ? window.history.state
        : null,
  }

  overlayStack.push(record)

  let removed = false

  return function removeBackOverlay() {
    if (removed) return
    removed = true

    const index = overlayStack.indexOf(record)
    if (index >= 0) overlayStack.splice(index, 1)
  }
}

export function getTopBackOverlay() {
  return overlayStack[overlayStack.length - 1] ?? null
}

export function hasBackOverlay() {
  return overlayStack.length > 0
}

export function isOverlayAnimating() {
  return overlayAnimating
}

/**
 * Tras cerrar o cambiar la vista de una capa, decide si la capa sigue activa:
 * - Si se desmontó, solo limpia los estilos.
 * - Si sigue siendo la misma (por ejemplo, un submenú dentro de la hoja), la
 *   hace entrar suavemente desde la izquierda usando solo transform/opacity.
 */
function settleOverlayAfterAction(entry, element, previousStyles) {
  const stillActive = overlayStack.includes(entry)

  if (!stillActive) {
    if (element?.isConnected) restoreInlineStyles(element, previousStyles)
    overlayAnimating = false
    return
  }

  const currentElement = entry.getElement ? entry.getElement() : null

  if (!element?.isConnected || currentElement !== element) {
    if (element?.isConnected) restoreInlineStyles(element, previousStyles)
    overlayAnimating = false
    return
  }

  element.style.transition = 'none'
  element.style.willChange = 'transform, opacity'
  element.style.transform = 'translate3d(-14%, 0, 0)'
  element.style.opacity = '0.72'

  window.requestAnimationFrame(() => {
    if (!element.isConnected) {
      overlayAnimating = false
      return
    }

    element.style.transition = `transform ${OVERLAY_ENTER_MS}ms ${SLIDE_EASE}, opacity ${OVERLAY_ENTER_MS}ms ease`
    element.style.transform = 'translate3d(0, 0, 0)'
    element.style.opacity = '1'

    window.setTimeout(() => {
      if (element.isConnected) restoreInlineStyles(element, previousStyles)
      overlayAnimating = false
    }, OVERLAY_ENTER_MS + 24)
  })
}

function finishOverlayExit(entry, element, previousStyles) {
  entry.handler()
  // Un frame es suficiente para que React aplique el cambio de estado y así
  // liberar el bloqueo de gestos cuanto antes en teléfonos de gama baja.
  window.requestAnimationFrame(() => {
    settleOverlayAfterAction(entry, element, previousStyles)
  })
}

/**
 * Cierra la capa superior con una salida breve por GPU (transform/opacity).
 * Si no hay elemento animable, ejecuta el retroceso al instante.
 */
export function runTopOverlayBack({ animated = true } = {}) {
  const entry = getTopBackOverlay()
  if (!entry) return false

  if (entry.canBack && entry.canBack() === false) {
    return true
  }

  if (overlayAnimating) return true

  const element = entry.getElement ? entry.getElement() : null
  const shouldAnimate =
    animated &&
    entry.animate !== false &&
    !prefersReducedMotion() &&
    element &&
    element.isConnected

  if (!shouldAnimate) {
    entry.handler()
    return true
  }

  overlayAnimating = true
  const previousStyles = captureInlineStyles(element)
  const distance = getSlideDistance(element)

  element.style.transition = 'none'
  element.style.willChange = 'transform, opacity'
  element.style.transform = 'translate3d(0, 0, 0)'

  window.requestAnimationFrame(() => {
    if (!element.isConnected) {
      finishOverlayExit(entry, element, previousStyles)
      return
    }

    element.style.transition = `transform ${OVERLAY_EXIT_MS}ms ${SLIDE_EASE}, opacity ${OVERLAY_EXIT_MS}ms ease`
    element.style.transform = `translate3d(${distance}px, 0, 0)`
    element.style.opacity = '0'
  })

  window.setTimeout(() => {
    finishOverlayExit(entry, element, previousStyles)
  }, OVERLAY_EXIT_MS + 6)

  return true
}

/**
 * Continúa el gesto de borde cuando ya se arrastró la capa hacia la derecha:
 * completa la salida desde la posición actual y ejecuta el retroceso.
 */
export function dismissOverlayFromDrag(entry, element, previousStyles) {
  if (!entry) return

  if (entry.canBack && entry.canBack() === false) {
    if (element?.isConnected) restoreInlineStyles(element, previousStyles)
    return
  }

  if (!element || !element.isConnected) {
    entry.handler()
    return
  }

  if (overlayAnimating) return

  overlayAnimating = true
  const distance = getSlideDistance(element)

  element.style.transition = `transform ${OVERLAY_EXIT_MS}ms ${SLIDE_EASE}, opacity ${OVERLAY_EXIT_MS}ms ease`
  element.style.transform = `translate3d(${distance}px, 0, 0)`
  element.style.opacity = '0'

  window.setTimeout(() => {
    finishOverlayExit(entry, element, previousStyles)
  }, OVERLAY_EXIT_MS + 6)
}

/**
 * En web, el botón Atrás del navegador dispara popstate antes de que podamos
 * cerrar el subpanel. Restauramos la entrada actual y cerramos la capa
 * superior; AppProvider y App.jsx consultan esta función para no navegar.
 */
export function handleOverlayPopState(event) {
  if (handledPopEvents.has(event)) return true
  if (isProgrammaticPop(event)) return false

  const entry = getTopBackOverlay()
  if (!entry) return false

  handledPopEvents.add(event)

  if (typeof window !== 'undefined' && window.history) {
    try {
      window.history.pushState(entry.savedState, '')
    } catch {
      // Si el navegador bloquea pushState, al menos cerramos el subpanel.
    }
  }

  runTopOverlayBack({ animated: true })
  return true
}
