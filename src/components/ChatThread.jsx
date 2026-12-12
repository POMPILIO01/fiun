import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BellRing, Send } from 'lucide-react'
import { useApp } from '../context/AppContext'
import ContactAvatar from './ContactAvatar'
import MessageBubble from './MessageBubble'
import ProfileCover from './ProfileCover'

export default function ChatThread({ conversation, store, onBack }) {
  const { currentUser, markChatRead, sendMessage, sendNudge } = useApp()
  const [draft, setDraft] = useState('')
  const bodyRef = useRef(null)

  useEffect(() => {
    function markIfVisible() {
      if (document.visibilityState !== 'visible') return
      if (
        !conversation.messages.some(
          (message) => message.senderId !== currentUser.id,
        )
      ) {
        return
      }

      markChatRead(conversation.id)
    }

    markIfVisible()
    document.addEventListener('visibilitychange', markIfVisible)
    window.addEventListener('focus', markIfVisible)

    return () => {
      document.removeEventListener('visibilitychange', markIfVisible)
      window.removeEventListener('focus', markIfVisible)
    }
  }, [conversation.id, conversation.messages, currentUser.id, markChatRead])

  useEffect(() => {
    const body = bodyRef.current
    if (!body) return undefined

    const frame = window.requestAnimationFrame(() => {
      body.scrollTop = body.scrollHeight
    })

    return () => window.cancelAnimationFrame(frame)
  }, [conversation.id, conversation.messages.length])

  // Al abrir el teclado la vista se encoge: mantenemos el último mensaje visible.
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return undefined

    let frame = 0
    let timer = 0

    function pinToBottom() {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      frame = window.requestAnimationFrame(() => {
        body.scrollTop = body.scrollHeight
      })
      timer = window.setTimeout(() => {
        body.scrollTop = body.scrollHeight
      }, 180)
    }

    const viewport = window.visualViewport
    window.addEventListener('resize', pinToBottom)
    viewport?.addEventListener('resize', pinToBottom)

    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      window.removeEventListener('resize', pinToBottom)
      viewport?.removeEventListener('resize', pinToBottom)
    }
  }, [])

  function handleSubmit(event) {
    event.preventDefault()

    if (!draft.trim()) return

    sendMessage(conversation.id, draft)
    setDraft('')
  }

  const contactProfile = {
    nombre: store.name,
    photo: store.photo ?? '',
    banner: store.banner ?? '',
    phrase: store.phrase ?? store.description ?? '',
    avatarEmoji: store.emoji,
    accent: store.accent,
  }

  const hasCover = Boolean(
    contactProfile.banner ||
      contactProfile.photo ||
      contactProfile.phrase.trim(),
  )

  return (
    <div className="chat-thread">
      <div className={`thread-cover ${hasCover ? '' : 'is-empty'}`.trim()}>
        <ProfileCover profile={contactProfile} />

        <button
          type="button"
          className="icon-btn thread-back"
          onClick={onBack}
          aria-label="Volver a la lista de chats"
          title="Volver a los chats"
        >
          <ArrowLeft size={21} aria-hidden="true" />
        </button>
      </div>

      <div
        ref={bodyRef}
        className="thread-body"
        role="log"
        aria-label={`Conversación con ${store.name}`}
      >
        {conversation.messages.length === 0 && (
          <div className="thread-empty">
            <ContactAvatar contact={store} size="lg" />
            <h3>Aún no hay mensajes</h3>
            <p>Envía el primero y empieza a conversar con {store.name}.</p>
          </div>
        )}

        {conversation.messages.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            isOwn={message.senderId === currentUser.id}
            senderName={store.name}
          />
        ))}
      </div>

      <form className="composer" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor="chat-message">
          Escribe un mensaje a {store.name}
        </label>
        <input
          id="chat-message"
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={`Escribe a ${store.name}…`}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button
          type="button"
          className="composer__nudge"
          onClick={() => sendNudge(conversation.id)}
          aria-label={`Enviar un zumbido a ${store.name}`}
          title="Enviar zumbido"
        >
          <BellRing size={19} aria-hidden="true" />
        </button>
        <button
          type="submit"
          className="composer__send"
          disabled={!draft.trim()}
          aria-label="Enviar mensaje"
        >
          <Send size={19} aria-hidden="true" />
        </button>
      </form>
    </div>
  )
}
