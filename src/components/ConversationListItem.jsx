import { memo } from 'react'
import { BellOff } from 'lucide-react'
import ContactAvatar from './ContactAvatar'
import { getChatColor, getChatSticker } from '../config/chatDecorations'
import { formatChatListTime } from '../utils/format'
import { getLastMessage, isVideoMessage } from '../utils/chat'
import {
  presenceDotClass,
  presenceStateLabel,
  presenceStateLongLabel,
  resolveContactPresence,
} from '../utils/presence'
import { statusReactionSentence } from '../utils/status'
import { useLongPress } from '../hooks/useLongPress'

function ConversationListItem({
  conversation,
  store,
  isActive,
  currentUserId,
  decoration,
  muted = false,
  onSelect,
  onLongPress,
}) {
  const { isPressing, shouldSuppressClick, handlers } = useLongPress(
    onLongPress ? () => onLongPress(conversation) : null,
  )

  const lastMessage = getLastMessage(conversation)
  const isOwnLastMessage = lastMessage?.senderId === currentUserId
  const unreadCount = conversation.messages.filter(
    (message) =>
      message.senderId !== currentUserId && message.status !== 'read',
  ).length
  const isNudge = lastMessage?.kind === 'nudge'
  const isAudio = lastMessage?.kind === 'audio'
  const isSticker =
    lastMessage?.kind === 'image' && lastMessage?.statusMeta?.mediaType === 'sticker'
  const isImage = lastMessage?.kind === 'image'
  const isVideo = isVideoMessage(lastMessage)
  const isStatusReaction = lastMessage?.kind === 'status_reaction'
  const statusReactionPreview = isStatusReaction
    ? statusReactionSentence(lastMessage, {
        isOwn: isOwnLastMessage,
        contactName: store.name,
      })
    : ''
  const preview = lastMessage
    ? isNudge
      ? isOwnLastMessage
        ? 'Has enviado un zumbido'
        : `${store.name} te ha enviado un zumbido`
      : isStatusReaction
        ? statusReactionPreview
        : `${isOwnLastMessage ? 'Tú: ' : ''}${
            isAudio
              ? 'Nota de voz'
              : isSticker
                ? 'Sticker'
                : isImage
                  ? 'Foto'
                  : isVideo
                    ? 'Vídeo'
                    : lastMessage.text
          }`
    : 'Inicia la conversación'

  const presence = resolveContactPresence(store)
  const color = getChatColor(decoration?.colorId)
  const sticker = getChatSticker(decoration?.stickerId)
  const hasColor = Boolean(
    decoration?.colorId && decoration.colorId !== 'original',
  )
  const decorationStyle = hasColor
    ? {
        '--chat-deco-top': color.top,
        '--chat-deco-bottom': color.bottom,
        '--chat-deco-border': color.border,
        '--chat-deco-accent': color.accent,
      }
    : undefined

  function handleClick() {
    if (shouldSuppressClick()) return

    onSelect(conversation.id)
  }

  return (
    <li>
      <button
        type="button"
        className={`chat-item ${isActive ? 'is-active' : ''} ${
          isPressing ? 'is-pressing' : ''
        } ${hasColor ? 'has-color' : ''} ${
          sticker ? 'has-sticker' : ''
        }`.trim()}
        style={decorationStyle}
        onClick={handleClick}
        {...handlers}
        aria-current={isActive ? 'true' : undefined}
        aria-label={`${store.name}. Mantén presionado para más opciones.`}
        title="Mantén presionado para decorar o eliminar"
      >
        {sticker && (
          <span
            className="chat-item__sticker"
            aria-hidden="true"
            title={sticker.label}
          >
            {sticker.value}
          </span>
        )}

        <span className="chat-item__info">
          <span className="chat-item__top">
            <span className="chat-item__name">{store.name}</span>
            {muted && (
              <BellOff
                size={13}
                className="chat-item__muted"
                aria-label="Notificaciones silenciadas"
              />
            )}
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
            className={`presence-dot chat-item__presence ${presenceDotClass(
              presence,
            )}`}
            role="img"
            aria-label={presenceStateLabel(presence)}
            title={presenceStateLongLabel(presence)}
          />
          {unreadCount > 0 && (
            <span
              className="chat-item__unread"
              aria-label={`${unreadCount} ${
                unreadCount === 1
                  ? 'mensaje sin leer'
                  : 'mensajes sin leer'
              }`}
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

// Memo: la lista se repinta solo cuando cambia esta conversación, no cuando
// se abre un panel, un aviso o se actualiza otra parte de la pantalla.
export default memo(ConversationListItem)
