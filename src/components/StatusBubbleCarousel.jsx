import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Play,
  Type,
} from 'lucide-react'
import { formatChatListTime } from '../utils/format'
import { groupStatusesByAuthor } from '../utils/status'
import ContactAvatar from './ContactAvatar'

function BubbleTypeIcon({ status }) {
  if (status.mediaType === 'video' || status.video) {
    return <Play size={10} fill="currentColor" aria-hidden="true" />
  }

  if (status.mediaType === 'image' || status.image) {
    return <ImageIcon size={10} aria-hidden="true" />
  }

  return <Type size={10} aria-hidden="true" />
}

function isVideoStatus(status) {
  return status.mediaType === 'video' || Boolean(status.video)
}

const EMPTY_SEEN_STATUS_IDS = new Set()

export default function StatusBubbleCarousel({
  statuses,
  seenStatusIds = EMPTY_SEEN_STATUS_IDS,
  onOpen,
}) {
  const groups = useMemo(() => {
    const allGroups = groupStatusesByAuthor(statuses)

    return allGroups
      .map((group, index) => ({
        ...group,
        seen: group.statuses.every((status) => seenStatusIds.has(status.id)),
        order: index,
      }))
      .sort(
        (first, second) =>
          Number(first.seen) - Number(second.seen) ||
          first.order - second.order,
      )
  }, [seenStatusIds, statuses])
  const scrollerRef = useRef(null)
  const itemRefs = useRef(new Map())
  const scrollFrameRef = useRef(0)
  const settleTimerRef = useRef(0)
  const programmaticUntilRef = useRef(0)
  const currentIdRef = useRef(groups[0]?.id ?? null)
  const [activeId, setActiveId] = useState(groups[0]?.id ?? null)
  const count = groups.length

  // Si la lista cambió y el círculo elegido ya no existe, el primero (el más
  // reciente) pasa a ser el del frente.
  const activeGroup =
    groups.find((group) => group.id === activeId) ?? groups[0] ?? null
  const currentId = activeGroup?.id ?? null

  function scrollToItem(id, behavior = 'smooth') {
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
  }

  /**
   * Escala continua: cada círculo crece según su cercanía al centro visible.
   * No usamos estado de React para esto (sería un render por píxel); escribimos
   * una variable CSS directamente en cada nodo para que el movimiento sea
   * fluido incluso en Android.
   */
  function updateBubbleScales() {
    const scroller = scrollerRef.current
    if (!scroller) return

    const center = scroller.scrollLeft + scroller.clientWidth / 2
    const range = Math.min(
      360,
      Math.max(236, scroller.clientWidth * 0.68),
    )
    let nearestId = null
    let nearestDistance = Number.POSITIVE_INFINITY

    itemRefs.current.forEach((element, id) => {
      const itemCenter = element.offsetLeft + element.offsetWidth / 2
      const distance = Math.abs(itemCenter - center)
      const proximity = Math.max(0, Math.min(1, 1 - distance / range))
      const eased = proximity * proximity * (3 - 2 * proximity)

      element.style.setProperty(
        '--bubble-scale',
        (0.56 + eased * 0.5).toFixed(3),
      )
      element.style.setProperty('--bubble-light', eased.toFixed(3))

      if (distance < nearestDistance) {
        nearestDistance = distance
        nearestId = id
      }
    })

    return nearestId
  }

  useEffect(() => {
    currentIdRef.current = currentId
  }, [currentId])

  // Centra el círculo más reciente y calcula la primera escala antes de pintar.
  useLayoutEffect(() => {
    if (!currentIdRef.current) return undefined

    scrollToItem(currentIdRef.current, 'auto')
    const frame = window.requestAnimationFrame(updateBubbleScales)

    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(settleTimerRef.current)
    }
  }, [])

  // Al girar el teléfono o cambiar el tamaño de la ventana, vuelve a centrar
  // el círculo activo para que nunca quede fuera de vista.
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || typeof ResizeObserver === 'undefined') return undefined

    let timer = 0
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (currentIdRef.current) {
          scrollToItem(currentIdRef.current, 'auto')
        }
        updateBubbleScales()
      }, 120)
    })

    observer.observe(scroller)

    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [])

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

  function handlePick(group) {
    setActiveId(group.id)
    scrollToItem(group.id)
    onOpen(group.latest)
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
    <section className="status-bubbles" aria-label="Carrusel de estados">
      <div className="status-bubbles__stage">
        <div
          className="status-bubbles__viewport"
          ref={scrollerRef}
          onScroll={handleScroll}
        >
          {groups.map((group, index) => {
            const status = group.latest
            const isActive = group.id === currentId
            const total = group.statuses.length

            return (
              <button
                key={group.id}
                type="button"
                ref={(element) => {
                  if (element) itemRefs.current.set(group.id, element)
                  else itemRefs.current.delete(group.id)
                }}
                className={`status-bubble ${isActive ? 'is-active' : ''} ${
                  group.seen ? 'is-seen' : ''
                } ${isVideoStatus(status) ? 'is-video' : ''}`.trim()}
                style={{
                  '--bubble-accent': status.accent ?? '#0b6fd1',
                  '--bubble-float-duration': `${5.4 + (index % 4) * 0.55}s`,
                  '--bubble-float-delay': `${(index % 6) * -0.72}s`,
                }}
                onClick={() => handlePick(group)}
                aria-current={isActive ? 'true' : undefined}
                aria-label={`Ver ${total === 1 ? 'el estado' : `los ${total} estados`} de ${
                  status.author
                }${isVideoStatus(status) ? ', vídeo' : ''}${
                  group.seen ? ', ya visto' : ''
                }`}
              >
                <span className="status-bubble__lift" aria-hidden="true">
                  <span className="status-bubble__orb">
                    <span className="status-bubble__aura" />
                    <span
                      className={`status-bubble__ring ${
                        status.image ? 'has-image' : ''
                      } ${status.video ? 'has-video' : ''}`.trim()}
                    >
                      <ContactAvatar
                        contact={{
                          name: status.author,
                          photo: status.photo,
                          emoji: status.emoji,
                          accent: status.accent,
                        }}
                        size="lg"
                        className="status-bubble__avatar"
                      />

                      <span className="status-bubble__shine" />

                      <span className="status-bubble__type">
                        <BubbleTypeIcon status={status} />
                      </span>

                      {total > 1 && (
                        <span className="status-bubble__count">{total}</span>
                      )}
                    </span>
                  </span>
                </span>

                <span className="status-bubble__name">{status.author}</span>
                <span className="status-bubble__time">
                  {total > 1 ? `${total} estados · ` : ''}
                  {formatChatListTime(status.createdAt)}
                </span>
              </button>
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
      </div>

      <p className="status-bubbles__hint">
        Desliza y toca un círculo para ver todos sus estados
      </p>
    </section>
  )
}
