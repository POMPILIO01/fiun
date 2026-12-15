import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Play,
  Type,
} from 'lucide-react'
import useStatusMediaUrl from '../hooks/useStatusMediaUrl'
import { formatChatListTime } from '../utils/format'
import { afterPaint } from '../utils/scheduling'
import {
  formatStatusRelativeTime,
  groupStatusesByAuthor,
} from '../utils/status'
import ContactAvatar from './ContactAvatar'

const RING_THEMES = ['gold', 'blue', 'green', 'violet', 'rose', 'teal']

const DECO_BUBBLES = ['a', 'b', 'c', 'd', 'e']

function BubbleTypeIcon({ status }) {
  if (status.mediaType === 'video' || status.video) {
    return <Play size={13} fill="currentColor" aria-hidden="true" />
  }

  if (status.mediaType === 'image' || status.image) {
    return <ImageIcon size={13} aria-hidden="true" />
  }

  return <Type size={13} aria-hidden="true" />
}

function isVideoStatus(status) {
  return status.mediaType === 'video' || Boolean(status.video)
}

/**
 * Retrato del círculo: primero la foto de perfil del autor, luego la foto de
 * la tienda (modo de prueba) y, si no existe, la imagen del propio estado. Así
 * los círculos muestran una foto real como en el diseño de referencia.
 */
function BubblePortrait({ status, storePhoto }) {
  // Solo se consulta la caché del estado si de verdad hace falta: la foto del
  // contacto o de la tienda ya pinta el retrato al instante.
  const statusImage = useStatusMediaUrl(
    status,
    'image',
    !status.photo && !storePhoto,
  )
  const photo = status.photo || storePhoto || statusImage || status.image || ''

  return (
    <ContactAvatar
      contact={{
        name: status.author,
        photo,
        emoji: status.emoji,
        accent: status.accent,
      }}
      size="lg"
      className="status-bubble__avatar"
    />
  )
}

const EMPTY_SEEN_STATUS_IDS = new Set()

export default function StatusBubbleCarousel({
  statuses,
  stores = [],
  seenStatusIds = EMPTY_SEEN_STATUS_IDS,
  onOpen,
}) {
  const storePhotos = useMemo(() => {
    const photos = new Map()

    for (const store of stores ?? []) {
      if (store?.id && store.photo) photos.set(store.id, store.photo)
    }

    return photos
  }, [stores])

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
  const [isReady, setIsReady] = useState(false)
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
    if (!scroller) return null

    const center = scroller.scrollLeft + scroller.clientWidth / 2

    // Primero se leen todas las medidas y después se escriben los estilos:
    // así el navegador hace un solo cálculo de layout en vez de uno por globo.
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
    // Un círculo vecino queda a una separación completa y debe verse pequeño;
    // el rango ligeramente mayor que la separación mantiene la transición suave.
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
  }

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
  }, [])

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
    <section
      className={`status-bubbles ${isReady ? 'is-ready' : ''}`.trim()}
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
          {groups.map((group, index) => {
            const status = group.latest
            const isActive = group.id === currentId
            const total = group.statuses.length
            const theme = RING_THEMES[index % RING_THEMES.length]
            const place = String(status.location ?? '').trim()
            const music = String(status.music ?? '').trim()
            const timeLabel = isActive
              ? `${total > 1 ? `${total} estados · ` : ''}${formatChatListTime(
                  status.createdAt,
                )}`
              : formatStatusRelativeTime(status.createdAt)

            return (
              <button
                key={group.id}
                type="button"
                ref={(element) => {
                  if (element) itemRefs.current.set(group.id, element)
                  else itemRefs.current.delete(group.id)
                }}
                className={`status-bubble status-bubble--${theme} ${
                  isActive ? 'is-active' : ''
                } ${group.seen ? 'is-seen' : ''} ${
                  isVideoStatus(status) ? 'is-video' : ''
                }`.trim()}
                style={{ '--bubble-accent': status.accent ?? '#0b6fd1' }}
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
                    <span className="status-bubble__ring">
                      <BubblePortrait
                        status={status}
                        storePhoto={storePhotos.get(group.id)}
                      />

                      <span className="status-bubble__rim" />
                      <span className="status-bubble__shine" />
                    </span>

                    <span className="status-bubble__index">{index + 1}</span>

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
                }`}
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
