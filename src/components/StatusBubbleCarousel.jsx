import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Play,
  Type,
} from 'lucide-react'
import { getStatusBackground } from '../config/statusPalettes'
import { STATUS_PREVIEW_INTERVAL_MS } from '../config/statusConfig'
import useStatusMediaUrl from '../hooks/useStatusMediaUrl'
import useVideoPoster from '../hooks/useVideoPoster'
import {
  STATUS_DEFAULT_FRAMING,
  framingStyle,
  resolveFraming,
} from '../utils/framing'
import { formatChatListTime } from '../utils/format'
import { afterPaint } from '../utils/scheduling'
import {
  formatStatusRelativeTime,
  groupStatusesByAuthor,
} from '../utils/status'

const DECO_BUBBLES = ['a', 'b', 'c', 'd', 'e']
const EMPTY_SEEN_STATUS_IDS = new Set()
const EMPTY_CONTACT_ACCENTS = new Map()
const DEFAULT_RING_ACCENT = '#0b6fd1'
const RING_RADIUS = 44.5
const RING_STROKE = 5.2

function statusTime(status) {
  const time = new Date(status?.createdAt ?? 0).getTime()
  return Number.isFinite(time) ? time : 0
}

function isVideoStatus(status) {
  return status.mediaType === 'video' || Boolean(status.video)
}

function isImageStatus(status) {
  return (
    !isVideoStatus(status) &&
    (status.mediaType === 'image' || Boolean(status.image))
  )
}

function parseHexColor(value) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value ?? '').trim())

  if (!match) return null

  const hex =
    match[1].length === 3
      ? match[1]
          .split('')
          .map((char) => char + char)
          .join('')
      : match[1]

  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  }
}

function mixChannel(from, to, weight) {
  return Math.round(from + (to - from) * weight)
}

function rgbToHex({ r, g, b }) {
  return `#${[r, g, b]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`
}

function mixRgb(rgb, channel, weight) {
  return mixChannelRgb(rgb, { r: channel, g: channel, b: channel }, weight)
}

function mixChannelRgb(from, to, weight) {
  return {
    r: mixChannel(from.r, to.r, weight),
    g: mixChannel(from.g, to.g, weight),
    b: mixChannel(from.b, to.b, weight),
  }
}

const SEEN_TINT_LIGHT = { r: 169, g: 189, b: 210 }
const SEEN_TINT_DARK = { r: 95, g: 122, b: 150 }

/**
 * Tema del anillo y de la insignia de tipo a partir del color elegido en
 * Personalizar → Interfaz. Devuelve `null` para el azul Neo-Aero por defecto
 * de CSS. Cada modo tiene su propia variante: en claro el anillo aclara hacia
 * blanco y en oscuro se aviva para destacar sobre fondos profundos. Los
 * estados vistos conservan el tono del tema, más apagado.
 */
function ringPaletteForAccent(accent) {
  const rgb = parseHexColor(accent)

  if (!rgb) return null

  const mid = rgbToHex(rgb)
  if (mid === DEFAULT_RING_ACCENT) return null

  return {
    '--ring-hi': rgbToHex(mixRgb(rgb, 255, 0.68)),
    '--ring-mid': mid,
    '--ring-deep': rgbToHex(mixRgb(rgb, 0, 0.3)),
    '--ring-glow': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.5)`,
    '--ring-hi-dark': rgbToHex(mixRgb(rgb, 255, 0.45)),
    '--ring-mid-dark': rgbToHex(mixRgb(rgb, 255, 0.1)),
    '--ring-deep-dark': rgbToHex(mixRgb(rgb, 0, 0.14)),
    '--ring-glow-dark': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.62)`,
    '--ring-seen-tint': rgbToHex(
      mixChannelRgb(rgb, SEEN_TINT_LIGHT, 0.5),
    ),
    '--ring-seen-tint-dark': rgbToHex(
      mixChannelRgb(rgb, SEEN_TINT_DARK, 0.62),
    ),
    '--badge-hi': rgbToHex(mixRgb(rgb, 255, 0.28)),
    '--badge-mid': mid,
    '--badge-lo': rgbToHex(mixRgb(rgb, 0, 0.18)),
    '--badge-glow': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.55)`,
    '--badge-hi-dark': rgbToHex(mixRgb(rgb, 255, 0.28)),
    '--badge-mid-dark': rgbToHex(mixRgb(rgb, 255, 0.08)),
    '--badge-lo-dark': rgbToHex(mixRgb(rgb, 0, 0.04)),
    '--badge-glow-dark': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.62)`,
  }
}

function polarPoint(angleDeg, radius = RING_RADIUS) {
  const radians = ((angleDeg - 90) * Math.PI) / 180

  return {
    x: (50 + Math.cos(radians) * radius).toFixed(2),
    y: (50 + Math.sin(radians) * radius).toFixed(2),
  }
}

/**
 * Convierte la circunferencia en arcos separados (uno por estado). Cada arco
 * empieza arriba y avanza en sentido horario, de modo que el estado más
 * reciente ocupa siempre el primer segmento.
 */
function buildRingSegments(count) {
  if (count <= 1) return [{ full: true, d: '' }]

  const step = 360 / count
  const gap = Math.min(14, step * 0.4)
  const segments = []

  for (let index = 0; index < count; index += 1) {
    const start = index * step + gap / 2
    const end = (index + 1) * step - gap / 2
    const from = polarPoint(start)
    const to = polarPoint(end)
    const largeArc = end - start > 180 ? 1 : 0

    segments.push({
      full: false,
      d: `M ${from.x} ${from.y} A ${RING_RADIUS} ${RING_RADIUS} 0 ${largeArc} 1 ${to.x} ${to.y}`,
    })
  }

  return segments
}

function BubbleTypeIcon({ status }) {
  if (isVideoStatus(status)) {
    return <Play size={13} fill="currentColor" aria-hidden="true" />
  }

  if (isImageStatus(status)) {
    return <ImageIcon size={13} aria-hidden="true" />
  }

  return <Type size={13} aria-hidden="true" />
}

/**
 * Anillo SVG segmentado: cada estado del contacto pinta su propio arco.
 * Los no vistos usan el degradado brillante Neo-Aero y los ya vistos quedan
 * apagados en gris azulado. No usa filtros ni backdrop-filter.
 */
const StatusRing = memo(function StatusRing({ statuses, seenStatusIds }) {
  const rawId = useId()
  const gradientId = `fiun-ring-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const segments = useMemo(
    () => buildRingSegments(statuses.length),
    [statuses.length],
  )
  const lineCap = statuses.length > 12 ? 'butt' : 'round'

  return (
    <svg
      className="status-bubble__ring-svg"
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient
          id={gradientId}
          gradientUnits="userSpaceOnUse"
          x1="8"
          y1="4"
          x2="92"
          y2="96"
        >
          <stop offset="0%" style={{ stopColor: 'var(--ring-top)' }} />
          <stop offset="48%" style={{ stopColor: 'var(--ring-core)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--ring-bottom)' }} />
        </linearGradient>
      </defs>

      {statuses.map((status, index) => {
        const unseen = !seenStatusIds.has(status.id)
        const segment = segments[index]
        const stroke = unseen
          ? `url(#${gradientId})`
          : 'var(--ring-seen-color)'
        const common = {
          fill: 'none',
          strokeLinecap: lineCap,
        }

        if (segment.full) {
          return (
            <g key={status.id}>
              {unseen && (
                <circle
                  cx="50"
                  cy="50"
                  r={RING_RADIUS}
                  {...common}
                  stroke="var(--ring-halo)"
                  strokeWidth="9"
                  opacity="0.34"
                />
              )}
              <circle
                cx="50"
                cy="50"
                r={RING_RADIUS}
                {...common}
                stroke={stroke}
                strokeWidth={RING_STROKE}
              />
            </g>
          )
        }

        return (
          <g key={status.id}>
            {unseen && (
              <path
                d={segment.d}
                {...common}
                stroke="var(--ring-halo)"
                strokeWidth="9"
                opacity="0.34"
              />
            )}
            <path
              d={segment.d}
              {...common}
              stroke={stroke}
              strokeWidth={RING_STROKE}
            />
          </g>
        )
      })}
    </svg>
  )
})

/**
 * Vista previa real de un estado dentro del círculo. Las capas se apilan y
 * solo la activa tiene opacidad completa; el cambio se anima con transform y
 * opacity (acelerado por GPU). Los vídeos nunca pintan el cuadro gris nativo:
 * se usa el fotograma congelado extraído por canvas o un respaldo degradado.
 */
const BubblePreviewLayer = memo(function BubblePreviewLayer({
  status,
  isCurrent,
}) {
  const video = isVideoStatus(status)
  const image = isImageStatus(status)
  const imageSrc = useStatusMediaUrl(status, 'image', image)
  const videoSrc = useStatusMediaUrl(status, 'video', video)
  const videoPoster = useVideoPoster(status.id ?? '', videoSrc, video)
  let content = null

  if (video) {
    if (videoPoster) {
      content = (
        <img
          className="status-bubble__preview-media"
          src={videoPoster}
          alt=""
          aria-hidden="true"
          draggable="false"
          decoding="async"
        />
      )
    } else {
      content = (
        <span
          className="status-bubble__preview-video-pending"
          style={{ background: getStatusBackground(status) }}
        >
          <span className="status-bubble__preview-face">
            {status.emoji ||
              String(status.author ?? '').trim().charAt(0).toUpperCase() ||
              '▶'}
          </span>
          <span className="status-bubble__preview-play" aria-hidden="true">
            <Play size={14} fill="currentColor" />
          </span>
        </span>
      )
    }
  } else if (image) {
    const framing = resolveFraming(
      status.framing,
      status.image,
      STATUS_DEFAULT_FRAMING,
    )

    content = (
      <>
        <span
          className="status-bubble__preview-base"
          style={{ background: getStatusBackground(status) }}
          aria-hidden="true"
        />
        <img
          className="status-bubble__preview-media"
          src={imageSrc ?? undefined}
          alt=""
          aria-hidden="true"
          draggable="false"
          decoding="async"
          loading="lazy"
          style={framingStyle(framing)}
          onError={(event) => {
            event.currentTarget.style.opacity = '0'
          }}
        />
      </>
    )
  } else {
    const rawText = String(status.text ?? '').trim()
    const quote =
      rawText.length > 64
        ? `${rawText.slice(0, 64).trim()}…`
        : rawText || status.author || 'Estado'

    content = (
      <span
        className="status-bubble__preview-text"
        style={{ background: getStatusBackground(status) }}
      >
        <span className="status-bubble__preview-quote">{quote}</span>
      </span>
    )
  }

  return (
    <span
      className={`status-bubble__preview-layer ${
        isCurrent ? 'is-current' : ''
      }`.trim()}
      aria-hidden="true"
    >
      {content}
    </span>
  )
})

const StatusBubble = memo(function StatusBubble({
  group,
  isActive,
  previewIndex,
  accent,
  seenStatusIds,
  registerItem,
  onPick,
}) {
  const status = group.latest
  const total = group.statuses.length
  const hasUnseen = group.unseenCount > 0
  const ringPalette = ringPaletteForAccent(accent)
  const place = String(status.location ?? '').trim()
  const music = String(status.music ?? '').trim()
  const timeLabel = isActive
    ? `${total > 1 ? `${total} estados · ` : ''}${formatChatListTime(
        status.createdAt,
      )}`
    : formatStatusRelativeTime(status.createdAt)
  const setRef = useCallback(
    (element) => {
      registerItem(group.id, element)
    },
    [group.id, registerItem],
  )

  return (
    <button
      type="button"
      ref={setRef}
      className={`status-bubble ${isActive ? 'is-active' : ''} ${
        group.seen ? 'is-seen' : ''
      } ${hasUnseen ? 'has-unseen' : ''} ${
        isVideoStatus(status) ? 'is-video' : ''
      }`.trim()}
      style={{
        '--bubble-accent': accent ?? DEFAULT_RING_ACCENT,
        ...(ringPalette ?? {}),
      }}
      onClick={() => onPick(group)}
      aria-current={isActive ? 'true' : undefined}
      aria-label={`Ver ${total === 1 ? 'el estado' : `los ${total} estados`} de ${
        status.author
      }${isVideoStatus(status) ? ', vídeo' : ''}${
        group.unseenCount > 0 && group.unseenCount < total
          ? `, ${group.unseenCount} sin ver`
          : ''
      }${group.seen ? ', ya visto' : ''}`}
    >
      <span className="status-bubble__lift" aria-hidden="true">
        <span className="status-bubble__orb">
          <span className="status-bubble__aura" />
          <span className="status-bubble__ring">
            <StatusRing
              statuses={group.statuses}
              seenStatusIds={seenStatusIds}
            />
            <span className="status-bubble__preview">
              {group.statuses.map((item, index) => (
                <BubblePreviewLayer
                  key={item.id}
                  status={item}
                  isCurrent={index === previewIndex}
                />
              ))}
            </span>
            <span className="status-bubble__shine" />
            <span className="status-bubble__rim" />
            {hasUnseen && (
              <span className="status-bubble__glint" aria-hidden="true" />
            )}
          </span>

          <span className="status-bubble__type">
            <BubbleTypeIcon status={status} />
          </span>
        </span>
      </span>

      <span className="status-bubble__info">
        <span className="status-bubble__name">{status.author}</span>
        <span className="status-bubble__time">{timeLabel}</span>

        {place && (
          <span className="status-bubble__extra">
            <span className="status-bubble__extra-icon" aria-hidden="true">
              🌤️
            </span>
            <span>{place}</span>
          </span>
        )}

        {music && (isActive || !place) && (
          <span className="status-bubble__extra">
            <span className="status-bubble__extra-icon" aria-hidden="true">
              🎵
            </span>
            <span>
              {isActive ? `Escuchando: ${music}` : music}
            </span>
          </span>
        )}
      </span>
    </button>
  )
})

export default function StatusBubbleCarousel({
  statuses,
  seenStatusIds = EMPTY_SEEN_STATUS_IDS,
  contactAccents = EMPTY_CONTACT_ACCENTS,
  onOpen,
  paused = false,
  active = true,
}) {
  // Nuevos primero (por su estado más reciente) y vistos al final. El orden se
  // recalcula solo cuando cambian los estados o los vistos, nunca por el tick
  // de las vistas previas.
  const groups = useMemo(() => {
    const allGroups = groupStatusesByAuthor(statuses)

    return allGroups
      .map((group, order) => {
        const statusList = group.statuses
        const seenCount = statusList.reduce(
          (total, status) => total + (seenStatusIds.has(status.id) ? 1 : 0),
          0,
        )
        const unseenCount = statusList.length - seenCount
        const firstUnseen = statusList.findIndex(
          (status) => !seenStatusIds.has(status.id),
        )

        return {
          ...group,
          order,
          seen: unseenCount === 0,
          unseenCount,
          firstUnseenIndex: firstUnseen >= 0 ? firstUnseen : 0,
          latestTime: statusTime(statusList[0]),
        }
      })
      .sort((first, second) => {
        if (first.seen !== second.seen) {
          return Number(first.seen) - Number(second.seen)
        }

        return (
          second.latestTime - first.latestTime || first.order - second.order
        )
      })
  }, [seenStatusIds, statuses])

  const hasMultiple = useMemo(
    () => groups.some((group) => group.statuses.length > 1),
    [groups],
  )
  const hasUnseen = useMemo(
    () => groups.some((group) => group.unseenCount > 0),
    [groups],
  )
  const orderSignature = useMemo(
    () => groups.map((group) => group.id).join('|'),
    [groups],
  )
  // Firma independiente del orden: cambiar un visto no reinicia la animación.
  const statusSignature = useMemo(
    () =>
      groups
        .map(
          (group) =>
            `${group.id}:${group.statuses.map((status) => status.id).join(',')}`,
        )
        .sort()
        .join('|'),
    [groups],
  )

  const scrollerRef = useRef(null)
  const sectionRef = useRef(null)
  const itemRefs = useRef(new Map())
  const scrollFrameRef = useRef(0)
  const settleTimerRef = useRef(0)
  const programmaticUntilRef = useRef(0)
  const currentIdRef = useRef(groups[0]?.id ?? null)
  const [activeId, setActiveId] = useState(groups[0]?.id ?? null)
  const [isReady, setIsReady] = useState(false)
  const [previewCycle, setPreviewCycle] = useState(() => ({
    signature: statusSignature,
    tick: 0,
  }))
  const [inView, setInView] = useState(true)
  const [pageVisible, setPageVisible] = useState(
    () =>
      typeof document === 'undefined' || document.visibilityState !== 'hidden',
  )
  const [reduceMotion, setReduceMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const count = groups.length

  const activeGroup =
    groups.find((group) => group.id === activeId) ?? groups[0] ?? null
  const currentId = activeGroup?.id ?? null
  const orderSigRef = useRef(orderSignature)

  // Si aparece o desaparece un estado de cualquier contacto reiniciamos el
  // ciclo de vistas previas sin un efecto aparte (patrón de estado derivado).
  if (previewCycle.signature !== statusSignature) {
    setPreviewCycle({ signature: statusSignature, tick: 0 })
  }

  const previewTick =
    previewCycle.signature === statusSignature ? previewCycle.tick : 0

  const scrollToItem = useCallback((id, behavior = 'smooth') => {
    const scroller = scrollerRef.current
    const item = itemRefs.current.get(id)

    if (!scroller || !item) return

    const left =
      item.offsetLeft + item.offsetWidth / 2 - scroller.clientWidth / 2

    // Mientras dura el desplazamiento automático ignoramos los eventos de
    // scroll para que no cambien el círculo activo a mitad de camino.
    programmaticUntilRef.current = Date.now() + 780
    window.clearTimeout(settleTimerRef.current)
    settleTimerRef.current = window.setTimeout(() => {
      programmaticUntilRef.current = 0
    }, 780)

    scroller.scrollTo({ left: Math.max(0, left), behavior })
  }, [])

  /**
   * Escala continua: cada círculo crece según su cercanía al centro visible.
   * No usamos estado de React para esto (sería un render por píxel); escribimos
   * una variable CSS directamente en cada nodo para que el movimiento sea
   * fluido incluso en Android.
   */
  const updateBubbleScales = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller) return null

    const center = scroller.scrollLeft + scroller.clientWidth / 2
    const nodes = []

    itemRefs.current.forEach((element, id) => {
      nodes.push({
        element,
        id,
        left: element.offsetLeft,
        width: element.offsetWidth,
      })
    })

    const spacing = nodes[0]?.width || 126
    const range = Math.max(110, spacing * 1.1)
    let nearestId = null
    let nearestDistance = Number.POSITIVE_INFINITY

    for (const node of nodes) {
      const itemCenter = node.left + node.width / 2
      const distance = Math.abs(itemCenter - center)
      const proximity = Math.max(0, Math.min(1, 1 - distance / range))
      const eased = proximity * proximity * (3 - 2 * proximity)

      node.element.style.setProperty(
        '--bubble-scale',
        (0.64 + eased * 0.36).toFixed(3),
      )
      node.element.style.setProperty('--bubble-light', eased.toFixed(3))

      if (distance < nearestDistance) {
        nearestDistance = distance
        nearestId = node.id
      }
    }

    return nearestId
  }, [])

  const registerItem = useCallback((id, element) => {
    if (element) itemRefs.current.set(id, element)
    else itemRefs.current.delete(id)
  }, [])

  const handlePick = useCallback(
    (group) => {
      setActiveId(group.id)
      scrollToItem(group.id)
      const target =
        group.unseenCount > 0
          ? group.statuses[group.firstUnseenIndex] ?? group.latest
          : group.latest
      onOpen?.(target)
    },
    [onOpen, scrollToItem],
  )

  useEffect(() => {
    currentIdRef.current = currentId
  }, [currentId])

  // El primer render ya muestra los globos con la caché local centrados por
  // CSS; la medición fina y las transiciones se activan tras el primer pintado.
  useEffect(() => {
    let readyFrame = 0
    const cancel = afterPaint(
      () => {
        if (currentIdRef.current) {
          scrollToItem(currentIdRef.current, 'auto')
        }
        updateBubbleScales()
        readyFrame = window.requestAnimationFrame(() => setIsReady(true))
      },
      { timeout: 900 },
    )

    return () => {
      cancel()
      window.cancelAnimationFrame(readyFrame)
      window.clearTimeout(settleTimerRef.current)
    }
  }, [scrollToItem, updateBubbleScales])

  // Al reordenarse la lista (por ejemplo, al completar los estados de un
  // contacto) mantenemos centrado el círculo activo en su nueva posición.
  useEffect(() => {
    if (orderSigRef.current === orderSignature) return undefined
    orderSigRef.current = orderSignature
    if (!isReady) return undefined

    const frame = window.requestAnimationFrame(() => {
      if (currentIdRef.current) {
        scrollToItem(currentIdRef.current, 'auto')
      }
      updateBubbleScales()
    })

    return () => window.cancelAnimationFrame(frame)
  }, [isReady, orderSignature, scrollToItem, updateBubbleScales])

  // Al girar el teléfono o cambiar el tamaño de la ventana, vuelve a centrar
  // el círculo activo para que nunca quede fuera de vista. El observador se
  // conecta en tiempo libre para no añadir trabajo al cambio de pestaña.
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || typeof ResizeObserver === 'undefined') return undefined

    let observer = null
    let timer = 0

    const cancel = afterPaint(
      () => {
        observer = new ResizeObserver(() => {
          window.clearTimeout(timer)
          timer = window.setTimeout(() => {
            if (currentIdRef.current) {
              scrollToItem(currentIdRef.current, 'auto')
            }
            updateBubbleScales()
          }, 120)
        })

        observer.observe(scroller)
      },
      { delay: 120, timeout: 1400 },
    )

    return () => {
      cancel()
      observer?.disconnect()
      window.clearTimeout(timer)
    }
  }, [scrollToItem, updateBubbleScales])

  // Un solo intervalo controlado para alternar las vistas previas. Se detiene
  // si la sección sale de pantalla, la pestaña se oculta, hay un visor abierto
  // o el usuario prefiere movimiento reducido.
  useEffect(() => {
    function handleVisibility() {
      setPageVisible(document.visibilityState !== 'hidden')
    }

    document.addEventListener('visibilitychange', handleVisibility)
    return () =>
      document.removeEventListener('visibilitychange', handleVisibility)
  }, [])

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined

    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const handleChange = () => setReduceMotion(media.matches)

    handleChange()
    media.addEventListener?.('change', handleChange)

    return () => media.removeEventListener?.('change', handleChange)
  }, [])

  useEffect(() => {
    const node = sectionRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return undefined

    let observer = null
    const cancel = afterPaint(
      () => {
        observer = new IntersectionObserver(
          (entries) => {
            const entry = entries[entries.length - 1]
            const next = Boolean(entry?.isIntersecting)
            setInView((previous) => (previous === next ? previous : next))
          },
          { threshold: 0.05 },
        )
        observer.observe(node)
      },
      { delay: 120, timeout: 1200 },
    )

    return () => {
      cancel()
      observer?.disconnect()
    }
  }, [])

  const cycleEnabled =
    active &&
    hasMultiple &&
    isReady &&
    inView &&
    pageVisible &&
    !paused &&
    !reduceMotion
  // El destello del anillo solo se mueve mientras la vista de Estados está
  // realmente visible: fuera de pantalla, con la pestaña oculta, con el visor
  // abierto o con movimiento reducido se detiene por completo.
  const glintEnabled =
    active &&
    hasUnseen &&
    isReady &&
    inView &&
    pageVisible &&
    !paused &&
    !reduceMotion

  // Al volver a la pestaña (montada en caché mientras estaba oculta) se
  // recentra el círculo activo y se recalculan las escalas en el primer frame
  // visible, sin esperar a mediciones perezosas.
  useEffect(() => {
    if (!active) return undefined

    const frame = window.requestAnimationFrame(() => {
      if (currentIdRef.current) {
        scrollToItem(currentIdRef.current, 'auto')
      }
      updateBubbleScales()
    })

    return () => window.cancelAnimationFrame(frame)
  }, [active, scrollToItem, updateBubbleScales])

  useEffect(() => {
    if (!cycleEnabled) return undefined

    const timer = window.setInterval(() => {
      setPreviewCycle((previous) => ({
        ...previous,
        tick: previous.tick + 1,
      }))
    }, STATUS_PREVIEW_INTERVAL_MS)

    return () => window.clearInterval(timer)
  }, [cycleEnabled])

  useEffect(
    () => () => {
      window.cancelAnimationFrame(scrollFrameRef.current)
      window.clearTimeout(settleTimerRef.current)
    },
    [],
  )

  function handleScroll() {
    window.cancelAnimationFrame(scrollFrameRef.current)

    scrollFrameRef.current = window.requestAnimationFrame(() => {
      const nearestId = updateBubbleScales()

      // Mientras el carrusel se desplaza solo mantenemos el círculo elegido,
      // pero la escala de todos sigue respondiendo al movimiento.
      if (Date.now() < programmaticUntilRef.current) return
      if (nearestId && nearestId !== currentIdRef.current) {
        setActiveId(nearestId)
      }
    })
  }

  function moveBy(direction) {
    if (count < 2) return

    const currentIndex = Math.max(
      0,
      groups.findIndex((group) => group.id === currentId),
    )
    const next =
      groups[(currentIndex + direction + count) % count] ?? groups[0]

    setActiveId(next.id)
    scrollToItem(next.id)
  }

  if (count === 0) return null

  return (
    <section
      ref={sectionRef}
      className={`status-bubbles ${isReady ? 'is-ready' : ''} ${
        glintEnabled ? 'is-glinting' : ''
      }`.trim()}
      aria-label="Carrusel de estados"
    >
      <span className="status-bubbles__wave" aria-hidden="true" />

      {DECO_BUBBLES.map((variant) => (
        <span
          key={variant}
          className={`status-bubbles__bubble status-bubbles__bubble--${variant}`}
          aria-hidden="true"
        />
      ))}

      <div className="status-bubbles__stage">
        <div
          className="status-bubbles__viewport"
          ref={scrollerRef}
          onScroll={handleScroll}
        >
          {groups.map((group) => {
            const isActive = group.id === currentId
            const total = group.statuses.length
            const previewIndex =
              total > 1 ? previewTick % total : 0

            return (
              <StatusBubble
                key={group.id}
                group={group}
                isActive={isActive}
                previewIndex={previewIndex}
                accent={contactAccents.get(group.id)}
                seenStatusIds={seenStatusIds}
                registerItem={registerItem}
                onPick={handlePick}
              />
            )
          })}
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              className="status-bubbles__arrow status-bubbles__arrow--prev"
              onClick={() => moveBy(-1)}
              aria-label="Estado anterior"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="status-bubbles__arrow status-bubbles__arrow--next"
              onClick={() => moveBy(1)}
              aria-label="Estado siguiente"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </>
        )}

        <div className="status-bubbles__footer">
          <div className="status-bubbles__dots" aria-hidden="true">
            {groups.map((group) => (
              <span
                key={group.id}
                className={`status-bubbles__dot ${
                  group.id === currentId ? 'is-active' : ''
                } ${group.seen ? 'is-seen' : ''}`.trim()}
              />
            ))}
          </div>

          <p className="status-bubbles__hint">
            Desliza para explorar estados • Toca para abrir
          </p>
        </div>
      </div>
    </section>
  )
}
