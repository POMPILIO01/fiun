import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Play,
  Type,
} from 'lucide-react'
import { formatChatListTime } from '../utils/format'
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

export default function StatusBubbleCarousel({ statuses, onOpen }) {
  const scrollerRef = useRef(null)
  const itemRefs = useRef(new Map())
  const scrollFrameRef = useRef(0)
  const settleTimerRef = useRef(0)
  const programmaticUntilRef = useRef(0)
  const currentIdRef = useRef(statuses[0]?.id ?? null)
  const [activeId, setActiveId] = useState(statuses[0]?.id ?? null)
  const count = statuses.length

  // Si la lista cambió y el globo elegido ya no existe, el primero (el más
  // reciente) pasa a ser el del frente sin duplicar estado.
  const activeStatus =
    statuses.find((status) => status.id === activeId) ?? statuses[0] ?? null
  const currentId = activeStatus?.id ?? null

  function scrollToItem(id, behavior = 'smooth') {
    const scroller = scrollerRef.current
    const item = itemRefs.current.get(id)

    if (!scroller || !item) return

    const left =
      item.offsetLeft + item.offsetWidth / 2 - scroller.clientWidth / 2

    // Mientras dura el desplazamiento automático ignoramos los eventos de
    // scroll para que no cambien el globo activo a mitad de camino.
    programmaticUntilRef.current = Date.now() + 780
    window.clearTimeout(settleTimerRef.current)
    settleTimerRef.current = window.setTimeout(() => {
      programmaticUntilRef.current = 0
    }, 780)

    scroller.scrollTo({ left: Math.max(0, left), behavior })
  }

  useEffect(() => {
    currentIdRef.current = currentId
  }, [currentId])

  // Centra el globo más reciente al abrir el carrusel.
  useEffect(() => {
    if (!currentIdRef.current) return undefined

    scrollToItem(currentIdRef.current, 'auto')

    return () => window.clearTimeout(settleTimerRef.current)
  }, [])

  // Al girar el teléfono o cambiar el tamaño de la ventana, vuelve a centrar
  // el globo activo para que nunca quede fuera de vista.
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
    if (Date.now() < programmaticUntilRef.current) return

    window.cancelAnimationFrame(scrollFrameRef.current)

    scrollFrameRef.current = window.requestAnimationFrame(() => {
      const scroller = scrollerRef.current
      if (!scroller) return

      const center = scroller.scrollLeft + scroller.clientWidth / 2
      let nearestId = null
      let nearestDistance = Number.POSITIVE_INFINITY

      itemRefs.current.forEach((element, id) => {
        const itemCenter = element.offsetLeft + element.offsetWidth / 2
        const distance = Math.abs(itemCenter - center)

        if (distance < nearestDistance) {
          nearestDistance = distance
          nearestId = id
        }
      })

      if (nearestId && nearestId !== currentId) setActiveId(nearestId)
    })
  }

  function handlePick(status) {
    if (status.id === currentId) {
      onOpen(status)
      return
    }

    setActiveId(status.id)
    scrollToItem(status.id)
  }

  function moveBy(direction) {
    if (count < 2) return

    const currentIndex = Math.max(
      0,
      statuses.findIndex((status) => status.id === currentId),
    )
    const next =
      statuses[(currentIndex + direction + count) % count] ?? statuses[0]

    setActiveId(next.id)
    scrollToItem(next.id)
  }

  if (count === 0) return null

  return (
    <section className="status-bubbles" aria-label="Carrusel de estados">
      <header className="status-bubbles__head">
        <div>
          <h3>Estados</h3>
          <p>
            {count === 1 ? '1 publicación' : `${count} publicaciones`} · el más
            reciente primero
          </p>
        </div>

        {count > 1 && (
          <div className="status-bubbles__nav">
            <button
              type="button"
              onClick={() => moveBy(-1)}
              aria-label="Estado anterior"
            >
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => moveBy(1)}
              aria-label="Estado siguiente"
            >
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
        )}
      </header>

      <div
        className="status-bubbles__viewport"
        ref={scrollerRef}
        onScroll={handleScroll}
      >
        {statuses.map((status, index) => {
          const isActive = status.id === currentId

          return (
            <button
              key={status.id}
              type="button"
              ref={(element) => {
                if (element) itemRefs.current.set(status.id, element)
                else itemRefs.current.delete(status.id)
              }}
              className={`status-bubble ${isActive ? 'is-active' : ''} ${
                isVideoStatus(status) ? 'is-video' : ''
              }`.trim()}
              style={{ '--bubble-accent': status.accent ?? '#0b6fd1' }}
              onClick={() => handlePick(status)}
              aria-current={isActive ? 'true' : undefined}
              aria-label={`Ver estado ${index + 1} de ${count}: ${
                status.author
              }${isVideoStatus(status) ? ', vídeo' : ''}`}
            >
              <span className="status-bubble__ring">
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

                <span className="status-bubble__type" aria-hidden="true">
                  <BubbleTypeIcon status={status} />
                </span>
              </span>

              <span className="status-bubble__name">{status.author}</span>
              <span className="status-bubble__time">
                {formatChatListTime(status.createdAt)}
              </span>
            </button>
          )
        })}
      </div>

      <p className="status-bubbles__hint">
        Desliza o toca un globo para abrirlo · el globo del frente se agranda
      </p>
    </section>
  )
}
