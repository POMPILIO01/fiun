import {
  dismissOverlayFromDrag,
  getTopBackOverlay,
  isOverlayAnimating,
} from './backNavigation'

/**
 * Gesto de retroceso desde el borde izquierdo.
 *
 * - Escucha en fase de captura para decidir antes que los gestos internos
 *   (burbujas del chat, visor de fotos, estados, etc.).
 * - Durante el arrastre solo escribe transform/opacity por requestAnimationFrame:
 *   cero setState y cero re-renders de React.
 * - Si el primer movimiento es vertical, suelta el gesto y deja hacer scroll.
 */

const EDGE_ZONE_PX = 28
const ACTIVATE_DISTANCE_PX = 7
const MIN_COMMIT_PX = 56
const MAX_COMMIT_PX = 120
const COMMIT_RATIO = 0.25
const COMMIT_VELOCITY = 0.38 // px/ms
const SLIDE_EASE = 'cubic-bezier(0.22, 0.85, 0.25, 1)'

function isGestureEnabled() {
  if (typeof window === 'undefined') return false
  if (window.matchMedia?.('(pointer: coarse)').matches) return true
  return window.innerWidth <= 900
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

function stopEvent(event, preventDefault = true) {
  event.stopPropagation()
  if (preventDefault && event.cancelable) event.preventDefault()
}

function dispatchPointerCancel(gesture, event) {
  const target = gesture.target
  if (!target?.dispatchEvent) return

  try {
    target.dispatchEvent(
      new PointerEvent('pointercancel', {
        bubbles: true,
        cancelable: false,
        pointerId: gesture.pointerId,
        pointerType: gesture.pointerType,
        isPrimary: true,
        clientX: event.clientX,
        clientY: event.clientY,
      }),
    )
  } catch {
    // Sin PointerEvent el gesto sigue funcionando igualmente.
  }
}

function getInitialCandidate(event, { canAppBack, getAppBackElement }) {
  if (event.pointerType === 'mouse' && event.button !== 0) return null
  if (event.isPrimary === false) return null
  if (!isGestureEnabled()) return null
  if (event.clientX > EDGE_ZONE_PX + 6) return null

  const overlay = getTopBackOverlay()

  if (overlay) {
    if (overlay.swipe === false) return null
    if (overlay.canBack && overlay.canBack() === false) return null
    if (isOverlayAnimating()) return null

    const element = overlay.getElement ? overlay.getElement() : null
    if (!element || !element.isConnected) return null
    if (event.clientX > EDGE_ZONE_PX) return null

    return {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      startTime: performance.now(),
      target: event.target,
      mode: 'overlay',
      entry: overlay,
      element,
    }
  }

  if (!canAppBack()) return null

  const element =
    (typeof getAppBackElement === 'function' && getAppBackElement()) ||
    document.querySelector('.app-shell')
  if (!element?.isConnected) return null

  const rect = element.getBoundingClientRect()
  if (rect.left <= 2) {
    if (event.clientX > EDGE_ZONE_PX) return null
  } else if (
    event.clientX < rect.left ||
    event.clientX > rect.left + EDGE_ZONE_PX
  ) {
    return null
  }

  return {
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    startX: event.clientX,
    startY: event.clientY,
    startTime: performance.now(),
    target: event.target,
    mode: 'app',
    entry: null,
    element,
  }
}

export function installEdgeBackGesture({
  canAppBack,
  onAppBack,
  getAppBackElement,
}) {
  if (typeof window === 'undefined') return () => {}

  let candidate = null
  let active = null
  let rafId = 0
  let suppressClickUntil = 0
  let blockTouchUntil = 0
  let ignoringSyntheticCancel = false
  let finishTimer = 0
  let finishing = false
  let pendingFinish = null
  let installed = true

  function clearRaf() {
    if (rafId) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
  }

  function paint(dx) {
    if (!active) return

    const element = active.element
    if (!element?.isConnected) return

    const progress = Math.min(1, dx / Math.max(active.width, 1))
    const isPopover = active.entry?.kind === 'popover'
    const opacity = isPopover
      ? Math.max(0.15, 1 - progress * 1.15)
      : Math.max(0.68, 1 - progress * 0.28)

    element.style.transform = `translate3d(${dx}px, 0, 0)`
    element.style.opacity = String(opacity)
  }

  function schedulePaint(dx) {
    if (!active) return
    active.dx = dx

    if (rafId) return

    rafId = window.requestAnimationFrame(() => {
      rafId = 0
      if (!active) return
      paint(active.dx)
    })
  }

  function activateGesture(nextCandidate, event) {
    const element = nextCandidate.element
    if (!element?.isConnected) return

    const previousStyles = captureInlineStyles(element)
    const rect = element.getBoundingClientRect()

    // Cancela el gesto interno que ya hubiera empezado con el pointerdown
    // (mantener presionado, arrastrar burbuja, arrastrar visor, etc.).
    ignoringSyntheticCancel = true
    dispatchPointerCancel(nextCandidate, event)
    ignoringSyntheticCancel = false

    element.style.transition = 'none'
    element.style.willChange = 'transform, opacity'

    active = {
      ...nextCandidate,
      element,
      previousStyles,
      width: Math.max(rect.width, window.innerWidth || 0, 1),
      dx: 0,
      lastX: event.clientX,
      lastY: event.clientY,
    }
    candidate = null

    suppressClickUntil = performance.now() + 600
    schedulePaint(Math.max(0, event.clientX - active.startX))
  }

  function snapBack(gesture) {
    const element = gesture.element

    if (!element?.isConnected) {
      restoreInlineStyles(element, gesture.previousStyles)
      return
    }

    const previous = gesture.previousStyles
    element.style.transition = `transform 170ms ${SLIDE_EASE}, opacity 170ms ease`
    element.style.transform = 'translate3d(0, 0, 0)'
    element.style.opacity = '1'

    window.setTimeout(() => {
      if (element.isConnected) restoreInlineStyles(element, previous)
    }, 188)
  }

  function finishAppBack(gesture) {
    const element = gesture.element
    const previous = gesture.previousStyles
    const distance = Math.max(gesture.width, window.innerWidth || 0, 1)

    finishing = true
    pendingFinish = { element, previous }
    element.style.transition = `transform 170ms ${SLIDE_EASE}, opacity 170ms ease`
    element.style.transform = `translate3d(${distance}px, 0, 0)`
    element.style.opacity = '0.82'

    window.clearTimeout(finishTimer)
    finishTimer = window.setTimeout(() => {
      if (!installed) return
      const pending = pendingFinish
      pendingFinish = null
      // Primero se sincroniza el estado de navegación: la vista destino ya
      // está pintada debajo y la capa activa se desmonta sin volver a saltar.
      if (typeof onAppBack === 'function') onAppBack()
      window.requestAnimationFrame(() => {
        if (!installed) return
        if (pending?.element?.isConnected) {
          restoreInlineStyles(pending.element, pending.previous)
        }
        finishing = false
      })
    }, 176)
  }

  function finishGesture(event) {
    const gesture = active
    if (!gesture) return

    const dx = Math.max(
      0,
      (event?.clientX ?? gesture.lastX) - gesture.startX,
    )
    const elapsed = Math.max(performance.now() - gesture.startTime, 1)
    const velocity = dx / elapsed
    const width = gesture.width
    const commitDistance = Math.min(
      MAX_COMMIT_PX,
      Math.max(MIN_COMMIT_PX, width * COMMIT_RATIO),
    )
    const shouldCommit =
      dx >= commitDistance || (velocity >= COMMIT_VELOCITY && dx >= 24)

    const now = performance.now()
    blockTouchUntil = now + 180
    suppressClickUntil = now + 300

    const entry = gesture.entry
    const entryStillTop =
      gesture.mode === 'overlay' &&
      entry &&
      getTopBackOverlay() === entry &&
      (!entry.canBack || entry.canBack() !== false)

    active = null
    clearRaf()

    if (!gesture.element?.isConnected) return

    if (!shouldCommit) {
      snapBack(gesture)
      return
    }

    if (gesture.mode === 'overlay' && entryStillTop) {
      dismissOverlayFromDrag(entry, gesture.element, gesture.previousStyles)
      return
    }

    if (gesture.mode === 'app') {
      finishAppBack(gesture)
      return
    }

    snapBack(gesture)
  }

  function cancelGesture() {
    const gesture = active
    if (!gesture) return

    active = null
    clearRaf()
    snapBack(gesture)
  }

  function handlePointerDown(event) {
    if (active || candidate || finishing) return
    candidate = getInitialCandidate(event, {
      canAppBack,
      getAppBackElement,
    })
    if (!candidate) return

    // En menús flotantes el borde evita que el "toque fuera" los cierre antes
    // de poder arrastrarlos. En hojas, visores y pantallas normales dejamos
    // pasar el pointerdown para no romper pulsaciones largas ni botones; si
    // el gesto avanza, se cancela el gesto interno con pointercancel.
    if (candidate.mode === 'overlay' && candidate.entry?.kind === 'popover') {
      event.stopPropagation()
    }
  }

  function handlePointerMove(event) {
    if (ignoringSyntheticCancel) return
    if (active) {
      if (event.pointerId !== active.pointerId) return
      stopEvent(event)
      active.lastX = event.clientX
      active.lastY = event.clientY
      schedulePaint(Math.max(0, event.clientX - active.startX))
      return
    }

    if (!candidate || event.pointerId !== candidate.pointerId) return

    const dx = event.clientX - candidate.startX
    const dy = event.clientY - candidate.startY
    const absX = Math.abs(dx)
    const absY = Math.abs(dy)

    if (absX < ACTIVATE_DISTANCE_PX && absY < ACTIVATE_DISTANCE_PX) return

    // Deslizamiento vertical o hacia la izquierda: no es retroceso; se
    // libera el gesto para que el scroll o el gesto interno sigan normales.
    if (dx <= 0 || absY > absX * 1.15) {
      candidate = null
      return
    }

    stopEvent(event)
    candidate.lastX = event.clientX
    candidate.lastY = event.clientY
    activateGesture(candidate, event)
  }

  function handlePointerEnd(event) {
    if (ignoringSyntheticCancel) return
    if (candidate && event.pointerId === candidate.pointerId) {
      candidate = null
      return
    }

    if (!active || event.pointerId !== active.pointerId) return

    stopEvent(event)

    if (event.type === 'pointercancel') {
      cancelGesture()
      return
    }

    finishGesture(event)
  }

  function handleTouchStart(event) {
    if (ignoringSyntheticCancel) return
    if (!candidate && !active) return
    if (event.touches.length > 1) {
      candidate = null
      if (active) cancelGesture()
      return
    }
    // Evita que los manejadores táctiles internos (visor de estados, etc.)
    // registren el mismo gesto mientras el borde ya lo controla.
    event.stopPropagation()
  }

  function handleTouchMove(event) {
    if (ignoringSyntheticCancel) return
    if (!active) return

    stopEvent(event, true)
  }

  function handleTouchEnd(event) {
    if (ignoringSyntheticCancel) return
    const now = performance.now()

    if (active || now < blockTouchUntil) {
      event.stopPropagation()
      if (now < blockTouchUntil && event.cancelable) event.preventDefault()
    }
  }

  function handleClick(event) {
    if (performance.now() >= suppressClickUntil) return

    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
  }

  const capturePassiveFalse = { capture: true, passive: false }
  const capturePassiveTrue = { capture: true, passive: true }

  window.addEventListener('pointerdown', handlePointerDown, capturePassiveTrue)
  window.addEventListener('pointermove', handlePointerMove, capturePassiveFalse)
  window.addEventListener('pointerup', handlePointerEnd, capturePassiveFalse)
  window.addEventListener('pointercancel', handlePointerEnd, capturePassiveFalse)
  window.addEventListener('touchstart', handleTouchStart, capturePassiveTrue)
  window.addEventListener('touchmove', handleTouchMove, capturePassiveFalse)
  window.addEventListener('touchend', handleTouchEnd, capturePassiveFalse)
  window.addEventListener('touchcancel', handleTouchEnd, capturePassiveFalse)
  window.addEventListener('click', handleClick, true)

  return () => {
    installed = false
    window.clearTimeout(finishTimer)
    window.removeEventListener('pointerdown', handlePointerDown, true)
    window.removeEventListener('pointermove', handlePointerMove, true)
    window.removeEventListener('pointerup', handlePointerEnd, true)
    window.removeEventListener('pointercancel', handlePointerEnd, true)
    window.removeEventListener('touchstart', handleTouchStart, true)
    window.removeEventListener('touchmove', handleTouchMove, true)
    window.removeEventListener('touchend', handleTouchEnd, true)
    window.removeEventListener('touchcancel', handleTouchEnd, true)
    window.removeEventListener('click', handleClick, true)

    clearRaf()

    if (active?.element?.isConnected) {
      restoreInlineStyles(active.element, active.previousStyles)
    }

    if (pendingFinish?.element?.isConnected) {
      restoreInlineStyles(pendingFinish.element, pendingFinish.previous)
    }

    pendingFinish = null
    finishing = false
    active = null
    candidate = null
  }
}
