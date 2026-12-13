import { useEffect, useRef, useState } from 'react'
import ContactAvatar from './ContactAvatar'
import { formatChatListTime } from '../utils/format'
import { getLastMessage } from '../utils/chat'

const LONG_PRESS_DURATION = 500
const LONG_PRESS_TOLERANCE = 10

export default function ConversationListItem({
  conversation,
  store,
  isActive,
  currentUserId,
  onSelect,
  onLongPress,
}) {
  const longPressTimer = useRef(null)
  const pressStart = useRef({ x: 0, y: 0 })
  const longPressTriggered = useRef(false)
  const suppressClickUntil = useRef(0)
  const [isPressing, setIsPressing] = useState(false)

  const lastMessage = getLastMessage(conversation)
  const isOwnLastMessage = lastMessage?.senderId === currentUserId
  const isNudge = lastMessage?.kind === 'nudge'
  const isAudio = lastMessage?.kind === 'audio'
  const preview = lastMessage
    ? isNudge
      ? isOwnLastMessage
        ? 'Has enviado un zumbido'
        : `${store.name} te ha enviado un zumbido`
      : `${isOwnLastMessage ? 'Tú: ' : ''}${
          isAudio ? 'Nota de voz' : lastMessage.text
        }`
    : 'Inicia la conversación'

  useEffect(
    () => () => {
      if (longPressTimer.current) window.clearTimeout(longPressTimer.current)
    },
    [],
  )

  function clearLongPressTimer() {
    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
  }

  function cancelPress() {
    clearLongPressTimer()
    setIsPressing(false)
  }

  function handlePointerDown(event) {
    if (!onLongPress || event.button !== 0) return

    pressStart.current = { x: event.clientX, y: event.clientY }
    longPressTriggered.current = false
    setIsPressing(true)
    clearLongPressTimer()

    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null
      longPressTriggered.current = true
      suppressClickUntil.current = Date.now() + 600
      setIsPressing(false)
      onLongPress(conversation)
    }, LONG_PRESS_DURATION)
  }

  function handlePointerMove(event) {
    if (!longPressTimer.current) return

    const distance = Math.hypot(
      event.clientX - pressStart.current.x,
      event.clientY - pressStart.current.y,
    )

    if (distance > LONG_PRESS_TOLERANCE) cancelPress()
  }

  function handlePointerUp() {
    cancelPress()
  }

  function handleClick() {
    if (Date.now() < suppressClickUntil.current) return

    onSelect()
  }

  function handleContextMenu(event) {
    if (!onLongPress) return

    event.preventDefault()

    if (longPressTriggered.current) return

    clearLongPressTimer()
    longPressTriggered.current = true
    suppressClickUntil.current = Date.now() + 600
    setIsPressing(false)
    onLongPress(conversation)
  }

  return (
    <li>
      <button
        type="button"
        className={`chat-item ${isActive ? 'is-active' : ''} ${
          isPressing ? 'is-pressing' : ''
        }`}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={cancelPress}
        onPointerLeave={cancelPress}
        onContextMenu={handleContextMenu}
        aria-current={isActive ? 'true' : undefined}
        aria-label={`${store.name}. Mantén presionado para más opciones.`}
        title="Mantén presionado para más opciones"
      >
        <span className="chat-item__info">
          <span className="chat-item__top">
            <span className="chat-item__name">{store.name}</span>
            {lastMessage && (
              <time
                className="chat-item__time"
                dateTime={lastMessage.sentAt}
              >
                {formatChatListTime(lastMessage.sentAt)}
              </time>
            )}
          </span>
          <span className="chat-item__snippet">{preview}</span>
        </span>

        <span className="chat-item__avatar">
          <ContactAvatar contact={store} size="lg" />
          <span
            className={`presence-dot chat-item__presence ${
              store.online ? 'is-online' : 'is-offline'
            }`}
            aria-label={store.online ? 'En línea' : 'Desconectado'}
          />
        </span>
      </button>
    </li>
  )
}
