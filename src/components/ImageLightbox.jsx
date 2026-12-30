import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBackOverlay } from '../hooks/useBackOverlay'
import {
  ArrowDown,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Forward,
  Info,
  Loader2,
  Maximize2,
  MessageCircle,
  MessageSquare,
  Minimize2,
  MoreVertical,
  Reply,
  Share,
  X,
} from 'lucide-react'
import useChatMediaSrc from '../hooks/useChatMediaSrc'
import { useVideoMedia } from '../hooks/useVideoPoster'
import { isChatMediaCachedSync } from '../services/chatMediaCache'
import { downloadImage, downloadMedia, shareImage } from '../utils/media'
import { isBrowserOnline } from '../utils/network'
import { VIDEO_PLACEHOLDER_POSTER } from '../utils/videoPoster'
import '../styles/media-viewer.css'

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '⚡']
const MIN_ZOOM = 1
const MAX_ZOOM = 16
const DOUBLE_TAP_ZOOM = 2.5
const DOUBLE_TAP_MS = 320

function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

const REACTION_LABELS = {
  '👍': 'Me gusta',
  '❤️': 'Me encanta',
  '😂': 'Me divierte',
  '😮': 'Me sorprende',
  '⚡': 'Me encanta la foto',
}

function normalizeItems({ items, image, kind, alt, title, subtitle }) {
  if (Array.isArray(items) && items.length > 0) {
    return items.map((item, index) => ({
      ...item,
      id: item.id ?? `media-${index}`,
      kind: item.kind === 'video' ? 'video' : 'image',
    }))
  }

  if (!image) return []

  const itemKind = kind === 'video' ? 'video' : 'image'

  return [
    {
      id: 'single',
      kind: itemKind,
      src: image,
      alt,
      title: title || alt || (itemKind === 'video' ? 'Vídeo' : 'Foto'),
      subtitle: subtitle || '',
    },
  ]
}

/** Vídeo del visor con póster real y controles nativos integrados. */
function ViewerVideo({ item, src, title, onMeta }) {
  const media = useVideoMedia(`chat:${item.id || item.src}`, src)

  return (
    <div
      className="media-viewer__video-frame"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <video
        className="media-viewer__video"
        src={src || undefined}
        poster={media.poster || VIDEO_PLACEHOLDER_POSTER}
        controls
        autoPlay
        playsInline
        preload="auto"
        aria-label={`Vídeo: ${title}`}
        onLoadedMetadata={(event) => {
          const video = event.currentTarget
          if (video.videoWidth && video.videoHeight) {
            onMeta?.({
              width: video.videoWidth,
              height: video.videoHeight,
            })
          }
        }}
      />
    </div>
  )
}

/**
 * Visor de fotos a pantalla completa estilo WhatsApp: imagen a pantalla
 * completa, barra superior con volver, descargar, reenviar/compartir y más
 * opciones; contador de fotos, gesto de deslizar para cerrar y barra inferior
 * para responder o reaccionar. Se monta en <body> para que ningún contenedor
 * con overflow o transform del chat pueda recortarlo.
 */
export default function ImageLightbox({
  image,
  kind = 'image',
  alt = '',
  title = '',
  subtitle = '',
  items: itemsProp,
  index: indexProp,
  initialIndex = 0,
  onIndexChange,
  onClose,
  onReply = null,
  onReact = null,
  onForward = null,
  onOpenMessage = null,
  myReaction = null,
  backLabel = 'Volver',
}) {
  const items = useMemo(
    () =>
      normalizeItems({
        items: itemsProp,
        image,
        kind,
        alt,
        title,
        subtitle,
      }),
    [itemsProp, image, kind, alt, title, subtitle],
  )

  const [internalIndex, setInternalIndex] = useState(initialIndex)
  const controlled = typeof indexProp === 'number'
  const rawIndex = controlled ? indexProp : internalIndex
  const activeIndex = Math.min(Math.max(rawIndex, 0), Math.max(items.length - 1, 0))
  const activeItem = items[activeIndex] ?? null
  const activeKind = activeItem?.kind === 'video' ? 'video' : 'image'
  // Primero la copia guardada en el teléfono. Las fotos se cachean al verse y
  // los vídeos al abrirlos en el visor (hasta el tope de la caché).
  const localSrc = useChatMediaSrc(activeItem?.src ?? '', {
    kind: activeKind,
    mode: activeKind === 'video' ? 'force' : 'auto',
  })

  const [menuOpen, setMenuOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  // La foto se abre a pantalla completa sin controles; un toque los muestra
  // u oculta sin afectar al zoom, al deslizamiento ni a las reacciones.
  const [controlsVisible, setControlsVisible] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [reacting, setReacting] = useState(null)
  const [notice, setNotice] = useState('')
  const [burst, setBurst] = useState(null)
  const [naturalSize, setNaturalSize] = useState(null)
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const activeSrc = activeItem?.src ?? ''
  const [zoomState, setZoomState] = useState({
    src: activeSrc,
    scale: MIN_ZOOM,
    x: 0,
    y: 0,
  })
  // El zoom pertenece a la foto activa: al cambiar de foto se reinicia solo.
  const zoom = useMemo(
    () =>
      zoomState.src === activeSrc
        ? zoomState
        : { src: activeSrc, scale: MIN_ZOOM, x: 0, y: 0 },
    [activeSrc, zoomState],
  )

  const rootRef = useRef(null)
  const trackRef = useRef(null)
  const backRef = useRef(null)
  const actionsRef = useRef(null)
  const dragRef = useRef(null)
  const pointersRef = useRef(new Map())
  const activeSrcRef = useRef(activeSrc)
  const zoomRef = useRef(zoom)
  const lastTapRef = useRef({ time: 0, x: 0, y: 0 })
  const tapToggleTimerRef = useRef(0)
  const controlsVisibleRef = useRef(false)
  const noticeTimerRef = useRef(0)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    activeSrcRef.current = activeSrc
    zoomRef.current = zoom
  }, [activeSrc, zoom])

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const applyZoom = useCallback((next) => {
    const nextZoom = { src: activeSrcRef.current, ...next }
    zoomRef.current = nextZoom
    setZoomState(nextZoom)
  }, [])

  function flashNotice(message) {
    if (!message) return
    setNotice(message)
    window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 2800)
  }

  function toggleViewerControls() {
    const next = !controlsVisibleRef.current
    controlsVisibleRef.current = next
    setControlsVisible(next)
    if (!next) {
      setMenuOpen(false)
      setDetailsOpen(false)
      setNotice('')
    }
  }

  const goTo = useCallback(
    (nextIndex) => {
      if (nextIndex < 0 || nextIndex >= items.length) return
      if (nextIndex === activeIndex) return

      if (!controlled) setInternalIndex(nextIndex)
      onIndexChange?.(nextIndex)
      applyZoom({ scale: MIN_ZOOM, x: 0, y: 0 })
      setMenuOpen(false)
      setDetailsOpen(false)
      setBurst(null)
    },
    [activeIndex, applyZoom, controlled, items.length, onIndexChange],
  )

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null

    document.body.style.overflow = 'hidden'
    backRef.current?.focus({ preventScroll: true })

    return () => {
      document.body.style.overflow = previousOverflow
      window.clearTimeout(noticeTimerRef.current)
      window.clearTimeout(tapToggleTimerRef.current)

      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [])

  // El botón Atrás de Android, el atrás del navegador y el gesto de borde
  // cierran primero el menú/detalles del visor y después el visor completo.
  const handleLightboxBack = useCallback(() => {
    if (menuOpen) {
      setMenuOpen(false)
      return
    }

    if (detailsOpen) {
      setDetailsOpen(false)
      return
    }

    onCloseRef.current?.()
  }, [detailsOpen, menuOpen])

  useBackOverlay(true, handleLightboxBack, {
    getElement: () => rootRef.current,
    kind: 'viewer',
  })

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        // El visor está por encima de cualquier hoja o panel: Escape solo
        // debe cerrar la imagen, no también la pantalla que la abrió.
        event.stopPropagation()
        if (menuOpen) {
          setMenuOpen(false)
          return
        }
        onCloseRef.current?.()
        return
      }

      if (event.key === 'ArrowLeft' && activeIndex > 0) {
        goTo(activeIndex - 1)
      }
      if (event.key === 'ArrowRight' && activeIndex < items.length - 1) {
        goTo(activeIndex + 1)
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [activeIndex, goTo, items.length, menuOpen])

  useEffect(() => {
    if (!menuOpen) return undefined

    function handleOutside(event) {
      if (actionsRef.current?.contains(event.target)) return
      if (event.target.closest?.('.media-viewer__menu')) return
      setMenuOpen(false)
    }

    document.addEventListener('pointerdown', handleOutside, true)
    return () =>
      document.removeEventListener('pointerdown', handleOutside, true)
  }, [menuOpen])

  // Precarga las fotos vecinas para que el cambio sea instantáneo (solo con
  // red; sin conexión cada archivo se resuelve desde la caché local).
  useEffect(() => {
    if (items.length < 2 || !isBrowserOnline()) return
    ;[activeIndex - 1, activeIndex + 1].forEach((neighbor) => {
      const src = items[neighbor]?.src
      // Las que ya están en el teléfono se abren desde la caché al deslizar:
      // no hace falta gastar datos descargándolas otra vez.
      if (!src || isChatMediaCachedSync(src)) return
      const preload = new window.Image()
      preload.decoding = 'async'
      preload.src = src
    })
  }, [activeIndex, items])

  if (!activeItem) return null

  const isVideo = activeItem.kind === 'video'
  const mediaWord = isVideo ? 'vídeo' : 'foto'
  const mediaWordCap = isVideo ? 'Vídeo' : 'Foto'
  const displayTitle =
    activeItem.title || activeItem.alt || alt || mediaWordCap
  const displaySubtitle = activeItem.subtitle || ''
  const showCounter = items.length > 1 || Boolean(displaySubtitle)
  const canReply = typeof onReply === 'function'
  const canReact = typeof onReact === 'function'
  const canForward = typeof onForward === 'function'

  async function runDownload() {
    if (downloading) return
    setMenuOpen(false)
    setDownloading(true)
    flashNotice('Preparando descarga…')
    try {
      const downloadSrc = localSrc || activeItem.src
      const result = isVideo
        ? await downloadMedia(downloadSrc, {
            fileName: activeItem.fileName,
            prefix: 'fiun-video',
            kind: 'video',
          })
        : await downloadImage(downloadSrc, {
            fileName: activeItem.fileName,
          })
      flashNotice(result?.message || `${mediaWordCap} descargada.`)
    } catch {
      flashNotice(`No se pudo descargar el ${mediaWord}.`)
    } finally {
      setDownloading(false)
    }
  }

  async function runShare() {
    if (sharing) return
    setMenuOpen(false)
    setSharing(true)
    try {
      const result = await shareImage(localSrc || activeItem.src, {
        title:
          displayTitle === 'Tú'
            ? `${mediaWordCap} enviado en Fiun`
            : `${mediaWordCap} de ${displayTitle}`,
        text: activeItem.shareText || '',
        fileName: activeItem.fileName,
      })
      if (!result?.cancelled) {
        flashNotice(result?.message || `${mediaWordCap} compartida.`)
      }
    } catch {
      flashNotice(`No se pudo compartir el ${mediaWord}.`)
    } finally {
      setSharing(false)
    }
  }

  function handleTopShare() {
    if (canForward) {
      setMenuOpen(false)
      onForward(activeItem)
      return
    }
    runShare()
  }

  async function handleReact(emoji) {
    if (!canReact || reacting) return
    setReacting(emoji)
    try {
      const result = await onReact(emoji, activeItem)
      if (result && result.ok === false) return
      setBurst({ emoji, key: Date.now() })
      if (result?.removed) {
        flashNotice(`Reacción ${emoji} quitada.`)
      } else {
        flashNotice(`Reaccionaste con ${emoji}`)
      }
    } catch {
      flashNotice('No se pudo enviar la reacción.')
    } finally {
      setReacting(null)
    }
  }

  function getViewportSize() {
    const rect = trackRef.current?.getBoundingClientRect()
    return {
      width: rect?.width || window.innerWidth || 1,
      height: rect?.height || window.innerHeight || 1,
    }
  }

  /** Escala a la que la imagen se ve con sus píxeles reales (100 %). */
  function getRealZoomScale() {
    if (!imageSize?.width || !imageSize?.height) return 1
    const { width: viewW, height: viewH } = getViewportSize()
    const fitRatio = Math.min(
      viewW / imageSize.width,
      viewH / imageSize.height,
    )
    return fitRatio > 0 ? 1 / fitRatio : 1
  }

  function getMaxZoomScale() {
    return clampNumber(
      Math.max(4, getRealZoomScale()),
      MIN_ZOOM,
      MAX_ZOOM,
    )
  }

  function clampZoom(next) {
    const { width: viewW, height: viewH } = getViewportSize()
    const naturalWidth = imageSize?.width || viewW
    const naturalHeight = imageSize?.height || viewH
    const fitRatio = Math.min(
      viewW / naturalWidth,
      viewH / naturalHeight,
    )
    const fitWidth = naturalWidth * fitRatio
    const fitHeight = naturalHeight * fitRatio
    const maxX = Math.max(0, (fitWidth * next.scale - viewW) / 2)
    const maxY = Math.max(0, (fitHeight * next.scale - viewH) / 2)

    return {
      scale: clampNumber(next.scale, MIN_ZOOM, getMaxZoomScale()),
      x: clampNumber(next.x, -maxX, maxX),
      y: clampNumber(next.y, -maxY, maxY),
    }
  }

  function setZoomAround(nextScale, clientX, clientY) {
    const current = zoomRef.current
    const rect = trackRef.current?.getBoundingClientRect()
    const targetScale = clampNumber(nextScale, MIN_ZOOM, getMaxZoomScale())

    if (targetScale <= MIN_ZOOM + 0.01) {
      applyZoom({ scale: MIN_ZOOM, x: 0, y: 0 })
      return
    }

    const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
    const centerY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
    const oldScale = Math.max(current.scale, 0.001)
    const localX = (clientX - centerX - current.x) / oldScale
    const localY = (clientY - centerY - current.y) / oldScale

    applyZoom(
      clampZoom({
        scale: targetScale,
        x: clientX - centerX - targetScale * localX,
        y: clientY - centerY - targetScale * localY,
      }),
    )
  }

  function toggleZoomAt(clientX, clientY) {
    if (zoomRef.current.scale > MIN_ZOOM + 0.02) {
      applyZoom({ scale: MIN_ZOOM, x: 0, y: 0 })
      return
    }

    setZoomAround(
      Math.min(getMaxZoomScale(), DOUBLE_TAP_ZOOM),
      clientX,
      clientY,
    )
  }

  function toggleRealSize() {
    setMenuOpen(false)
    if (isVideo) return

    if (zoomRef.current.scale > MIN_ZOOM + 0.02) {
      applyZoom({ scale: MIN_ZOOM, x: 0, y: 0 })
      return
    }

    const realScale = clampNumber(
      getRealZoomScale(),
      MIN_ZOOM,
      MAX_ZOOM,
    )
    if (realScale <= MIN_ZOOM + 0.02) return
    applyZoom({ scale: realScale, x: 0, y: 0 })
  }

  function registerTap(event) {
    const now = performance.now()
    const last = lastTapRef.current

    if (
      now - last.time < DOUBLE_TAP_MS &&
      Math.hypot(event.clientX - last.x, event.clientY - last.y) < 28
    ) {
      lastTapRef.current = { time: 0, x: 0, y: 0 }
      window.clearTimeout(tapToggleTimerRef.current)
      tapToggleTimerRef.current = 0
      toggleZoomAt(event.clientX, event.clientY)
      return
    }

    lastTapRef.current = { time: now, x: event.clientX, y: event.clientY }
    // Espera breve para distinguir un toque simple de un doble toque de zoom.
    window.clearTimeout(tapToggleTimerRef.current)
    tapToggleTimerRef.current = window.setTimeout(() => {
      tapToggleTimerRef.current = 0
      lastTapRef.current = { time: 0, x: 0, y: 0 }
      toggleViewerControls()
    }, DOUBLE_TAP_MS)
  }

  function startSinglePointerDrag(pointerId, clientX, clientY, pointerType) {
    const current = zoomRef.current
    return {
      id: pointerId,
      startX: clientX,
      startY: clientY,
      startTime: performance.now(),
      axis: null,
      dx: 0,
      dy: 0,
      moved: false,
      pointerType,
      startZoom: current.scale,
      startPanX: current.x,
      startPanY: current.y,
    }
  }

  function handlePointerDown(event) {
    if (isVideo) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    window.clearTimeout(tapToggleTimerRef.current)
    tapToggleTimerRef.current = 0
    if (
      event.target.closest?.(
        'button, a, video, .media-viewer__video-frame, .media-viewer__menu, .media-viewer__details',
      )
    ) {
      return
    }

    const pointers = pointersRef.current
    if (pointers.size >= 2 || pointers.has(event.pointerId)) return

    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Algunos navegadores no permiten capturar el puntero.
    }

    if (pointers.size === 1) {
      dragRef.current = startSinglePointerDrag(
        event.pointerId,
        event.clientX,
        event.clientY,
        event.pointerType,
      )
      return
    }

    const [first, second] = [...pointers.values()]
    const current = zoomRef.current
    dragRef.current = {
      pinch: true,
      startDistance: Math.max(
        1,
        Math.hypot(first.x - second.x, first.y - second.y),
      ),
      startZoom: current.scale,
      startPanX: current.x,
      startPanY: current.y,
      startMidX: (first.x + second.x) / 2,
      startMidY: (first.y + second.y) / 2,
    }
    setDragOffset({ x: 0, y: 0 })
    setDragging(true)
  }

  function handlePointerMove(event) {
    const pointers = pointersRef.current
    if (!pointers.has(event.pointerId)) return
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

    const drag = dragRef.current
    if (!drag) return

    if (drag.pinch) {
      if (pointers.size < 2) return
      const [first, second] = [...pointers.values()]
      const distance = Math.max(
        1,
        Math.hypot(first.x - second.x, first.y - second.y),
      )
      const nextScale = clampNumber(
        drag.startZoom * (distance / drag.startDistance),
        MIN_ZOOM,
        getMaxZoomScale(),
      )
      const midX = (first.x + second.x) / 2
      const midY = (first.y + second.y) / 2

      applyZoom(
        clampZoom({
          scale: nextScale,
          x: drag.startPanX + (midX - drag.startMidX),
          y: drag.startPanY + (midY - drag.startMidY),
        }),
      )
      return
    }

    if (drag.id !== event.pointerId) return

    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.hypot(dx, dy) > 6) drag.moved = true

    // Con la imagen ampliada, arrastrar sirve para recorrerla.
    if (drag.startZoom > MIN_ZOOM + 0.01) {
      if (!drag.moved) return
      setDragging(true)
      applyZoom(
        clampZoom({
          scale: zoomRef.current.scale,
          x: drag.startPanX + dx,
          y: drag.startPanY + dy,
        }),
      )
      return
    }

    if (!drag.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      setDragging(true)
    }

    if (drag.axis === 'x') {
      if (items.length < 2) {
        drag.dx = dx * 0.16
      } else {
        const atStart = activeIndex === 0 && dx > 0
        const atEnd = activeIndex === items.length - 1 && dx < 0
        drag.dx = atStart || atEnd ? dx * 0.28 : dx
      }
      drag.dy = 0
    } else {
      drag.dx = dx * 0.32
      drag.dy = dy < 0 ? dy * 0.28 : dy
    }

    setDragOffset({ x: drag.dx, y: drag.dy })
  }

  function finishDrag(event) {
    const pointers = pointersRef.current
    if (!pointers.has(event.pointerId)) return

    const isPointerUp = event.type === 'pointerup'
    pointers.delete(event.pointerId)
    const drag = dragRef.current

    if (drag?.pinch) {
      if (pointers.size === 1) {
        const [pointerId, point] = [...pointers.entries()][0]
        dragRef.current = {
          ...startSinglePointerDrag(
            pointerId,
            point.x,
            point.y,
            'touch',
          ),
          moved: true,
        }
        return
      }

      dragRef.current = null
      setDragging(false)
      setDragOffset({ x: 0, y: 0 })
      if (zoomRef.current.scale <= MIN_ZOOM + 0.01) {
        applyZoom({ scale: MIN_ZOOM, x: 0, y: 0 })
      }
      return
    }

    if (!drag || drag.id !== event.pointerId) return

    dragRef.current = null
    setDragging(false)

    if (drag.startZoom > MIN_ZOOM + 0.01) {
      setDragOffset({ x: 0, y: 0 })
      if (!drag.moved && isPointerUp) {
        registerTap({
          pointerType: drag.pointerType,
          clientX: event.clientX,
          clientY: event.clientY,
        })
      }
      return
    }

    setDragOffset({ x: 0, y: 0 })

    if (!drag.moved && isPointerUp) {
      registerTap({
        pointerType: drag.pointerType,
        clientX: event.clientX,
        clientY: event.clientY,
      })
    }

    const elapsed = Math.max(performance.now() - drag.startTime, 1)
    const speedY = drag.dy / elapsed

    if (drag.axis === 'y') {
      if (drag.dy > 110 || (drag.dy > 36 && speedY > 0.55)) {
        onCloseRef.current?.()
      }
      return
    }

    if (drag.axis === 'x' && items.length > 1) {
      if (drag.dx < -55) goTo(activeIndex + 1)
      else if (drag.dx > 55) goTo(activeIndex - 1)
    }
  }

  function handleImageLoad(event) {
    const img = event.currentTarget
    if (img.naturalWidth && img.naturalHeight) {
      setNaturalSize({
        src: activeItem.src,
        width: img.naturalWidth,
        height: img.naturalHeight,
      })
    }
  }

  const imageSize = naturalSize?.src === activeItem.src ? naturalSize : null

  const dragProgress = Math.min(1, Math.max(0, dragOffset.y / 320))
  const stageStyle = {
    '--media-drag-x': `${dragOffset.x}px`,
    '--media-drag-y': `${dragOffset.y}px`,
    '--media-drag-fade': String(1 - dragProgress * 0.55),
  }
  const zoomed = zoom.scale > MIN_ZOOM + 0.01
  const imageStyle = {
    transform: `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.scale})`,
    transition: dragging ? 'none' : undefined,
  }

  const hideViewerUi = !isVideo && !controlsVisible

  const viewer = (
    <div
      ref={rootRef}
      className={`media-viewer ${dragging ? 'is-dragging' : ''} ${
        zoomed ? 'is-zoomed' : ''
      } ${hideViewerUi ? 'is-ui-hidden' : ''} ${
        canReply || canReact ? 'has-actions' : ''
      }`.trim()}
      role="dialog"
      aria-modal="true"
      aria-label={`Visor de medios: ${displayTitle}`}
      style={stageStyle}
    >
      <div
        ref={trackRef}
        className={`media-viewer__track ${
          isVideo ? 'media-viewer__track--video' : ''
        }`.trim()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        {isVideo ? (
          <ViewerVideo
            key={activeItem.id ?? activeItem.src}
            item={activeItem}
            src={localSrc}
            title={displayTitle}
            onMeta={(size) =>
              setNaturalSize({ src: activeItem.src, ...size })
            }
          />
        ) : localSrc ? (
          <img
            key={activeItem.id ?? activeItem.src}
            className="media-viewer__image"
            src={localSrc}
            alt={activeItem.alt || displayTitle}
            draggable="false"
            decoding="async"
            fetchPriority="high"
            style={imageStyle}
            onLoad={handleImageLoad}
            onDragStart={(event) => event.preventDefault()}
          />
        ) : (
          <span
            className="media-viewer__image"
            aria-hidden="true"
            style={imageStyle}
          />
        )}
      </div>

      <header className="media-viewer__top">
        <div className="media-viewer__top-row">
          <button
            ref={backRef}
            type="button"
            className="media-viewer__icon-btn"
            onClick={() => onCloseRef.current?.()}
            aria-label={backLabel}
            title={backLabel}
          >
            <ArrowLeft size={22} aria-hidden="true" />
          </button>

          <div className="media-viewer__identity">
            <strong className="media-viewer__title">{displayTitle}</strong>
            {displaySubtitle && (
              <span className="media-viewer__subtitle">{displaySubtitle}</span>
            )}
          </div>

          <div className="media-viewer__actions" ref={actionsRef}>
            <button
              type="button"
              className="media-viewer__icon-btn"
              onClick={runDownload}
              disabled={downloading}
              aria-label={`Descargar ${mediaWord}`}
              title="Descargar"
            >
              {downloading ? (
                <Loader2 size={20} className="media-viewer__spin" aria-hidden="true" />
              ) : (
                <Download size={20} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="media-viewer__icon-btn"
              onClick={handleTopShare}
              disabled={sharing}
              aria-label={
                canForward ? `Reenviar ${mediaWord}` : `Compartir ${mediaWord}`
              }
              title={canForward ? 'Reenviar' : 'Compartir'}
            >
              {sharing ? (
                <Loader2 size={20} className="media-viewer__spin" aria-hidden="true" />
              ) : (
                <Share size={19} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className={`media-viewer__icon-btn ${
                menuOpen ? 'is-active' : ''
              }`.trim()}
              onClick={() => setMenuOpen((open) => !open)}
              aria-label="Más opciones"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              title="Más opciones"
            >
              <MoreVertical size={20} aria-hidden="true" />
            </button>
          </div>
        </div>

        {showCounter && (
          <div className="media-viewer__counter" aria-live="polite">
            {activeIndex + 1} / {items.length}
          </div>
        )}
      </header>

      {menuOpen && (
        <div
          className="media-viewer__menu"
          role="menu"
          aria-label={`Opciones del ${mediaWord}`}
        >
          {canForward && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                onForward(activeItem)
              }}
            >
              <Forward size={18} aria-hidden="true" />
              <span>Reenviar</span>
            </button>
          )}

          <button type="button" role="menuitem" onClick={runShare}>
            <Share size={18} aria-hidden="true" />
            <span>Compartir…</span>
          </button>

          <button type="button" role="menuitem" onClick={runDownload}>
            <Download size={18} aria-hidden="true" />
            <span>Descargar</span>
          </button>

          {canReply && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                onReply(activeItem)
              }}
            >
              <Reply size={18} aria-hidden="true" />
              <span>Responder</span>
            </button>
          )}

          {typeof onOpenMessage === 'function' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                onOpenMessage(activeItem)
              }}
            >
              <MessageSquare size={18} aria-hidden="true" />
              <span>Ir al mensaje</span>
            </button>
          )}

          {!isVideo && (
            <button type="button" role="menuitem" onClick={toggleRealSize}>
              {zoomed ? (
                <Minimize2 size={18} aria-hidden="true" />
              ) : (
                <Maximize2 size={18} aria-hidden="true" />
              )}
              <span>{zoomed ? 'Ajustar a pantalla' : 'Ver tamaño real'}</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              setDetailsOpen((open) => !open)
            }}
          >
            <Info size={18} aria-hidden="true" />
            <span>Detalles</span>
          </button>
        </div>
      )}

      {items.length > 1 && (
        <>
          <button
            type="button"
            className="media-viewer__nav media-viewer__nav--prev"
            onClick={() => goTo(activeIndex - 1)}
            disabled={activeIndex === 0}
            aria-label={isVideo ? 'Vídeo anterior' : 'Foto anterior'}
            title="Anterior"
          >
            <ChevronLeft size={26} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="media-viewer__nav media-viewer__nav--next"
            onClick={() => goTo(activeIndex + 1)}
            disabled={activeIndex === items.length - 1}
            aria-label={isVideo ? 'Vídeo siguiente' : 'Foto siguiente'}
            title="Siguiente"
          >
            <ChevronRight size={26} aria-hidden="true" />
          </button>
        </>
      )}

      {notice && (
        <div className="media-viewer__notice" role="status" aria-live="polite">
          {notice}
        </div>
      )}

      {burst && (
        <div
          key={burst.key}
          className="media-viewer__burst"
          aria-hidden="true"
          onAnimationEnd={() => setBurst(null)}
        >
          {burst.emoji}
        </div>
      )}

      <footer className="media-viewer__bottom">
        {detailsOpen && (
          <section
            className="media-viewer__details"
            aria-label={`Detalles del ${mediaWord}`}
          >
            <header className="media-viewer__details-head">
              <div>
                <strong>Detalles del {mediaWord}</strong>
                <span>
                  {displaySubtitle
                    ? `${displayTitle} · ${displaySubtitle}`
                    : displayTitle}
                </span>
              </div>
              <button
                type="button"
                className="media-viewer__details-close"
                onClick={() => setDetailsOpen(false)}
                aria-label="Cerrar detalles"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>
            <dl className="media-viewer__details-grid">
              <div>
                <dt>Enviada por</dt>
                <dd>{displayTitle}</dd>
              </div>
              {displaySubtitle && (
                <div>
                  <dt>Hora</dt>
                  <dd>{displaySubtitle}</dd>
                </div>
              )}
              <div>
                <dt>Tipo</dt>
                <dd>{isVideo ? 'Vídeo' : 'Imagen'}</dd>
              </div>
              <div>
                <dt>Dimensiones</dt>
                <dd>
                  {imageSize
                    ? `${imageSize.width} × ${imageSize.height} px`
                    : 'Cargando…'}
                </dd>
              </div>
            </dl>
          </section>
        )}

        {(canReply || canReact) && (
          <div className="media-viewer__replybar">
            {canReply && (
              <button
                type="button"
                className="media-viewer__reply"
                onClick={() => onReply(activeItem)}
              >
                <MessageCircle size={19} aria-hidden="true" />
                <span>Responder</span>
              </button>
            )}

            {canReply && canReact && (
              <span className="media-viewer__divider" aria-hidden="true" />
            )}

            {canReact && (
              <div
                className="media-viewer__reactions"
                role="group"
                aria-label={`Reaccionar al ${mediaWord}`}
              >
                {REACTION_EMOJIS.map((emoji) => {
                  const active = myReaction === emoji
                  return (
                    <button
                      key={emoji}
                      type="button"
                      className={`media-viewer__reaction ${
                        active ? 'is-active' : ''
                      } ${reacting === emoji ? 'is-busy' : ''}`.trim()}
                      onClick={() => handleReact(emoji)}
                      disabled={Boolean(reacting)}
                      aria-label={
                        active
                          ? `Quitar reacción ${REACTION_LABELS[emoji]}`
                          : `Reaccionar con ${REACTION_LABELS[emoji]}`
                      }
                      aria-pressed={active}
                      title={
                        active
                          ? `${REACTION_LABELS[emoji]} (toca para quitar)`
                          : REACTION_LABELS[emoji]
                      }
                    >
                      {emoji}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        <div className="media-viewer__hint" aria-hidden="true">
          <ArrowDown size={15} aria-hidden="true" />
          <span>Desliza para cerrar</span>
        </div>
      </footer>
    </div>
  )

  return createPortal(viewer, document.body)
}
