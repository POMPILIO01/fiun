import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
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
import {
  presenceDotClass,
  presenceStateLabel,
  presenceStateLongLabel,
  resolveContactPresence,
} from '../utils/presence'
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
const BUBBLE_BASE_SCALE = 0.64
const BUBBLE_BASE_OPACITY = 0.88
const BUBBLE_SCROLL_IDLE_MS = 160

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
  accent,
  seenStatusIds,
  registerItem,
  onPick,
}) {
  const status = group.latest
  const total = group.statuses.length
  const hasUnseen = group.unseenCount > 0
  const presence = resolveContactPresence(status)
  const presenceLabel = presenceStateLabel(presence)
  const ringPalette = ringPaletteForAccent(accent)
  const place = String(status.location ?? '').trim()
  const music = String(status.music ?? '').trim()
  // Las dos variantes de hora y música se pintan siempre superpuestas: el
  // cambio de burbuja activa solo alterna opacidad/transform (GPU) y nunca
  // provoca un reflujo durante el desplazamiento.
  const idleTime = formatStatusRelativeTime(status.createdAt)
  const activeTime = `${total > 1 ? `${total} estados · ` : ''}${formatChatListTime(
    status.createdAt,
  )}`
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
      }, ${presenceStateLongLabel(presence)}${
        isVideoStatus(status) ? ', vídeo' : ''
      }${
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
                  isCurrent={index === 0}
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
          <span
            className={`status-bubble__presence presence-dot ${presenceDotClass(
              presence,
            )}`}
            title={`${status.author}: ${presenceLabel}`}
            aria-hidden="true"
          />
        </span>
      </span>

      <span className="status-bubble__info">
        <span className="status-bubble__name">{status.author}</span>
        <span
          className={`status-bubble__presence-row status-bubble__presence-row--${presence}`}
        >
          {presenceLabel}
        </span>
        <span className="status-bubble__time">
          <span className="status-bubble__time-idle">{idleTime}</span>
          <span className="status-bubble__time-active">{activeTime}</span>
        </span>

        {place && (
          <span className="status-bubble__extra">
            <span className="status-bubble__extra-row">
              <span className="status-bubble__extra-icon" aria-hidden="true">
                🌤️
              </span>
              <span className="status-bubble__extra-text">{place}</span>
            </span>
          </span>
        )}

        {music && (
          <span className="status-bubble__extra status-bubble__extra--music">
            <span className="status-bubble__extra-row status-bubble__extra-idle">
              <span className="status-bubble__extra-icon" aria-hidden="true">
                🎵
              </span>
              <span className="status-bubble__extra-text">{music}</span>
            </span>
            <span className="status-bubble__extra-row status-bubble__extra-active">
              <span className="status-bubble__extra-icon" aria-hidden="true">
                🎵
              </span>
              <span className="status-bubble__extra-text">
                Escuchando: {music}
              </span>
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
  // de las vistas previas ni por el desplazamiento.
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
  const dotRefs = useRef(new Map())
  const metricsRef = useRef([])
  const metricsDirtyRef = useRef(true)
  const rangeRef = useRef(138.6)
  const scrollFrameRef = useRef(0)
  const settleTimerRef = useRef(0)
  const scrollIdleTimerRef = useRef(0)
  const programmaticUntilRef = useRef(0)
  const scrollingRef = useRef(false)
  const currentIdRef = useRef(groups[0]?.id ?? null)
  // Solo se usa para el primer render; los cambios de burbuja central durante
  // el scroll se aplican directamente al DOM sin pasar por estado.
  const [renderActiveId] = useState(groups[0]?.id ?? null)
  const [isReady, setIsReady] = useState(false)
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
  const orderSigRef = useRef(orderSignature)
  const statusSigRef = useRef(statusSignature)

  const scrollToItem = useCallback((id, behavior = 'smooth') => {
    const scroller = scrollerRef.current
    const item = itemRefs.current.get(id)?.element

    if (!scroller || !item || scroller.clientWidth === 0) return

    const left =
      item.offsetLeft + item.offsetWidth / 2 - scroller.clientWidth / 2

    // Mientras dura el desplazamiento suave automático ignoramos los eventos
    // de scroll para que no cambien el círculo activo a mitad de camino. Los
    // saltos instantáneos (centrar, reordenar o redimensionar) no necesitan
    // bloqueo: así un gesto manual inmediato siempre actualiza la burbuja.
    window.clearTimeout(settleTimerRef.current)

    if (behavior === 'smooth') {
      programmaticUntilRef.current = Date.now() + 780
      settleTimerRef.current = window.setTimeout(() => {
        programmaticUntilRef.current = 0
      }, 780)
    } else {
      programmaticUntilRef.current = 0
    }

    scroller.scrollTo({ left: Math.max(0, left), behavior })
  }, [])

  const cancelProgrammaticScroll = useCallback(() => {
    programmaticUntilRef.current = 0
    window.clearTimeout(settleTimerRef.current)
  }, [])

  /**
   * Mide una sola vez (al montar, al redimensionar o al reordenar) la posición
   * de cada burbuja. Así el scroll nunca lee offsetLeft/offsetWidth por frame:
   * solo aplica transform/opacity a las burbujas cercanas al centro.
   */
  const measureMetrics = useCallback(() => {
    const scroller = scrollerRef.current

    if (!scroller || scroller.clientWidth === 0) {
      metricsDirtyRef.current = true
      return
    }

    const scrollerRect = scroller.getBoundingClientRect()
    const scrollLeft = scroller.scrollLeft
    const previousById = new Map(
      metricsRef.current.map((node) => [node.id, node]),
    )
    const nodes = []
    let maxWidth = 0

    itemRefs.current.forEach((item, id) => {
      const { element, orb, info } = item
      if (!element || !orb || !info) return

      const rect = element.getBoundingClientRect()
      if (rect.width <= 0) return

      const previous = previousById.get(id)
      const sameElement = previous?.element === element

      nodes.push({
        id,
        element,
        orb,
        info,
        orbSize: orb.offsetWidth || 148,
        center: rect.left - scrollerRect.left + scrollLeft + rect.width / 2,
        near: sameElement ? previous.near : false,
        scale: sameElement ? previous.scale : null,
        light: sameElement ? previous.light : null,
      })

      if (rect.width > maxWidth) maxWidth = rect.width
    })

    rangeRef.current = Math.max(110, (maxWidth || 126) * 1.1)
    metricsRef.current = nodes
    metricsDirtyRef.current = false
  }, [])

  const resetBubbleMotion = useCallback((node) => {
    node.scale = BUBBLE_BASE_SCALE
    node.light = 0

    if (node.orb) {
      node.orb.style.transform = `translate3d(0, 0, 0) scale(${BUBBLE_BASE_SCALE})`
      node.orb.style.opacity = String(BUBBLE_BASE_OPACITY)
    }

    if (node.info) {
      const offset = (node.orbSize * (BUBBLE_BASE_SCALE - 1)) / 2
      node.info.style.transform = `translate3d(0, ${offset.toFixed(2)}px, 0)`
    }
  }, [])

  /**
   * Escala y brillo continuos: cada círculo crece según su cercanía al centro
   * visible. No usamos estado de React ni variables CSS heredadas; escribimos
   * directamente transform/opacity (GPU) solo en las burbujas dentro del rango
   * de influencia y marcamos con `is-near` únicamente a las que se mueven.
   */
  const updateBubbleScales = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller) return null

    if (metricsDirtyRef.current) measureMetrics()

    const nodes = metricsRef.current
    if (!nodes.length) return null

    const center = scroller.scrollLeft + scroller.clientWidth / 2
    const range = rangeRef.current
    let nearestId = null
    let nearestDistance = Number.POSITIVE_INFINITY

    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index]
      const distance = Math.abs(node.center - center)

      if (distance < nearestDistance) {
        nearestDistance = distance
        nearestId = node.id
      }

      if (distance < range) {
        if (!node.near) {
          node.near = true
          node.element.classList.add('is-near')
        }

        const proximity = Math.max(0, Math.min(1, 1 - distance / range))
        const eased = proximity * proximity * (3 - 2 * proximity)
        const scale =
          Math.round(
            (BUBBLE_BASE_SCALE + eased * (1 - BUBBLE_BASE_SCALE)) * 1000,
          ) / 1000
        const light = Math.round(eased * 1000) / 1000

        if (scale !== node.scale || light !== node.light) {
          node.scale = scale
          node.light = light

          if (node.orb) {
            node.orb.style.transform = `translate3d(0, 0, 0) scale(${scale})`
            node.orb.style.opacity = (
              BUBBLE_BASE_OPACITY +
              light * (1 - BUBBLE_BASE_OPACITY)
            ).toFixed(3)
          }

          if (node.info) {
            const offset = (node.orbSize * (scale - 1)) / 2
            node.info.style.transform = `translate3d(0, ${offset.toFixed(2)}px, 0)`
          }
        }
      } else if (node.near) {
        node.near = false
        node.element.classList.remove('is-near')
        resetBubbleMotion(node)
      }
    }

    return nearestId
  }, [measureMetrics, resetBubbleMotion])

  const syncActiveDom = useCallback(() => {
    let activeId = currentIdRef.current

    if (!activeId || !groups.some((group) => group.id === activeId)) {
      activeId = groups[0]?.id ?? null
      currentIdRef.current = activeId
    }

    const signatureChanged = statusSigRef.current !== statusSignature
    if (signatureChanged) statusSigRef.current = statusSignature

    itemRefs.current.forEach((item, id) => {
      const isActive = id === activeId
      item.element.classList.toggle('is-active', isActive)

      if (isActive) item.element.setAttribute('aria-current', 'true')
      else item.element.removeAttribute('aria-current')

      if (signatureChanged) item.element.dataset.previewIndex = '0'

      const layers = item.element.querySelectorAll(
        '.status-bubble__preview-layer',
      )
      if (layers.length > 0) {
        const previewIndex =
          Number(item.element.dataset.previewIndex || 0) % layers.length
        layers.forEach((layer, index) => {
          layer.classList.toggle('is-current', index === previewIndex)
        })
      }
    })

    dotRefs.current.forEach((dot, id) => {
      dot.classList.toggle('is-active', id === activeId)
    })
  }, [groups, statusSignature])

  // Tras cualquier render de React (cambios de estados, vistos u orden) se
  // reafirma la burbuja activa real sin provocar un render adicional.
  useLayoutEffect(() => {
    syncActiveDom()
  })

  const registerItem = useCallback((id, element) => {
    if (!element) {
      itemRefs.current.delete(id)
      metricsDirtyRef.current = true
      return
    }

    const existing = itemRefs.current.get(id)
    if (existing?.element === element) return

    itemRefs.current.set(id, {
      element,
      orb: element.querySelector('.status-bubble__orb'),
      info: element.querySelector('.status-bubble__info'),
    })

    if (id === currentIdRef.current) {
      element.classList.add('is-active')
      element.setAttribute('aria-current', 'true')
    }

    metricsDirtyRef.current = true
  }, [])

  /**
   * Cambia la burbuja central directamente en el DOM: sin setState ni render
   * de React durante el gesto. Solo alterna clases (opacidad/transform) en la
   * burbuja anterior, la nueva y sus puntos indicadores.
   */
  const setActiveBubble = useCallback((id) => {
    if (!id || id === currentIdRef.current) return

    const previousId = currentIdRef.current
    const previous = itemRefs.current.get(previousId)
    const next = itemRefs.current.get(id)

    if (previous?.element) {
      previous.element.classList.remove('is-active')
      previous.element.removeAttribute('aria-current')
    }

    if (next?.element) {
      next.element.classList.add('is-active')
      next.element.setAttribute('aria-current', 'true')
    }

    dotRefs.current.get(previousId)?.classList.remove('is-active')
    dotRefs.current.get(id)?.classList.add('is-active')
    currentIdRef.current = id
  }, [])

  const handlePick = useCallback(
    (group) => {
      setActiveBubble(group.id)
      scrollToItem(group.id)
      const target =
        group.unseenCount > 0
          ? (group.statuses[group.firstUnseenIndex] ?? group.latest)
          : group.latest
      onOpen?.(target)
    },
    [onOpen, scrollToItem, setActiveBubble],
  )

  // El primer render ya muestra los globos con la caché local centrados por
  // CSS; la medición fina y las transiciones se activan tras el primer pintado.
  useEffect(() => {
    let readyFrame = 0
    const cancel = afterPaint(
      () => {
        metricsDirtyRef.current = true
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
      window.clearTimeout(scrollIdleTimerRef.current)
      window.cancelAnimationFrame(scrollFrameRef.current)
    }
  }, [scrollToItem, updateBubbleScales])

  // Al reordenarse la lista (por ejemplo, al completar los estados de un
  // contacto) mantenemos centrado el círculo activo en su nueva posición.
  useEffect(() => {
    if (orderSigRef.current === orderSignature) return undefined
    orderSigRef.current = orderSignature
    if (!isReady) return undefined

    const frame = window.requestAnimationFrame(() => {
      metricsDirtyRef.current = true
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
            metricsDirtyRef.current = true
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
  // o el usuario prefiere movimiento reducido. El cambio se aplica al DOM sin
  // re-renderizar la vista y se salta si hay un gesto de scroll en curso.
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

  const live =
    active && isReady && inView && pageVisible && !paused && !reduceMotion
  const cycleEnabled = live && hasMultiple
  // El destello del anillo solo se mueve mientras la vista de Estados está
  // realmente visible: fuera de pantalla, con la pestaña oculta, con el visor
  // abierto o con movimiento reducido se detiene por completo.
  const glintEnabled = live && hasUnseen

  // Al volver a la pestaña (montada en caché mientras estaba oculta) se
  // recentra el círculo activo y se recalculan las escalas en el primer frame
  // visible, sin esperar a mediciones perezosas.
  useEffect(() => {
    if (!active) return undefined

    const frame = window.requestAnimationFrame(() => {
      metricsDirtyRef.current = true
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
      if (scrollingRef.current) return

      itemRefs.current.forEach((item) => {
        const layers = item.element.querySelectorAll(
          '.status-bubble__preview-layer',
        )
        if (layers.length <= 1) return

        const current = Number(item.element.dataset.previewIndex || 0)
        const next = (current + 1) % layers.length
        item.element.dataset.previewIndex = String(next)
        layers.forEach((layer, index) => {
          layer.classList.toggle('is-current', index === next)
        })
      })
    }, STATUS_PREVIEW_INTERVAL_MS)

    return () => window.clearInterval(timer)
  }, [cycleEnabled])

  function handleScroll() {
    scrollingRef.current = true
    window.clearTimeout(scrollIdleTimerRef.current)
    scrollIdleTimerRef.current = window.setTimeout(() => {
      scrollingRef.current = false
      metricsRef.current.forEach((node) => {
        if (!node.near) return
        node.near = false
        node.element.classList.remove('is-near')
      })
    }, BUBBLE_SCROLL_IDLE_MS)

    window.cancelAnimationFrame(scrollFrameRef.current)

    scrollFrameRef.current = window.requestAnimationFrame(() => {
      const nearestId = updateBubbleScales()

      // Mientras el carrusel se desplaza solo mantenemos el círculo elegido,
      // pero la escala de todos sigue respondiendo al movimiento.
      if (Date.now() < programmaticUntilRef.current) return
      if (nearestId && nearestId !== currentIdRef.current) {
        setActiveBubble(nearestId)
      }
    })
  }

  function moveBy(direction) {
    if (count < 2) return

    const currentIndex = Math.max(
      0,
      groups.findIndex((group) => group.id === currentIdRef.current),
    )
    const next =
      groups[(currentIndex + direction + count) % count] ?? groups[0]
    if (!next) return

    setActiveBubble(next.id)
    scrollToItem(next.id)
  }

  if (count === 0) return null

  return (
    <section
      ref={sectionRef}
      className={`status-bubbles ${isReady ? 'is-ready' : ''} ${
        live ? 'is-live' : ''
      } ${glintEnabled ? 'is-glinting' : ''}`.trim()}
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
          onPointerDown={cancelProgrammaticScroll}
          onWheel={cancelProgrammaticScroll}
        >
          {groups.map((group) => (
            <StatusBubble
              key={group.id}
              group={group}
              isActive={group.id === renderActiveId}
              accent={contactAccents.get(group.id)}
              seenStatusIds={seenStatusIds}
              registerItem={registerItem}
              onPick={handlePick}
            />
          ))}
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
                ref={(element) => {
                  if (element) dotRefs.current.set(group.id, element)
                  else dotRefs.current.delete(group.id)
                }}
                className={`status-bubbles__dot ${
                  group.id === renderActiveId ? 'is-active' : ''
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
