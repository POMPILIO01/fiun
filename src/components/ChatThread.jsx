import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  Loader2,
  Mic,
  Send,
  Square,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import useVoiceRecorder from '../hooks/useVoiceRecorder'
import { formatAudioTime } from '../utils/audio'
import AudioMessagePlayer from './AudioMessagePlayer'
import ContactAvatar from './ContactAvatar'
import MessageBubble from './MessageBubble'
import ProfileCover from './ProfileCover'

export default function ChatThread({ conversation, store, onBack }) {
  const {
    currentUser,
    markChatRead,
    sendAudioMessage,
    sendMessage,
    sendNudge,
    showToast,
  } = useApp()
  const [draft, setDraft] = useState('')
  const bodyRef = useRef(null)

  const voice = useVoiceRecorder({
    onSend: (file, durationMs) =>
      sendAudioMessage(conversation.id, { file, durationMs }),
    onError: showToast,
  })

  const voiceActive = voice.status !== 'idle'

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

      <div className="thread-composer">
        {voice.error && (
          <div className="composer__voice-error" role="alert">
            <AlertCircle size={15} aria-hidden="true" />
            <span>{voice.error}</span>
            <button
              type="button"
              onClick={voice.clearError}
              aria-label="Descartar aviso de audio"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )}

        <form
          className={`composer ${voiceActive ? 'composer--voice' : ''}`.trim()}
          onSubmit={handleSubmit}
        >
          {voice.status === 'idle' ? (
            <>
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
                type="button"
                className="composer__mic"
                onClick={voice.start}
                aria-label="Grabar una nota de voz"
                title="Grabar nota de voz"
              >
                <Mic size={19} aria-hidden="true" />
              </button>
              <button
                type="submit"
                className="composer__send"
                disabled={!draft.trim()}
                aria-label="Enviar mensaje"
              >
                <Send size={19} aria-hidden="true" />
              </button>
            </>
          ) : voice.status === 'preview' && voice.draft ? (
            <div className="composer__voice-preview">
              <AudioMessagePlayer
                key={voice.draft.url}
                src={voice.draft.url}
                durationMs={voice.draft.durationMs}
                label="Vista previa"
              />
              <div className="composer__voice-actions">
                <button
                  type="button"
                  className="composer__voice-btn is-cancel"
                  onClick={voice.discard}
                  aria-label="Descartar nota de voz"
                  title="Descartar"
                >
                  <X size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="composer__voice-btn is-send"
                  onClick={voice.sendDraft}
                  aria-label="Enviar nota de voz"
                  title="Enviar nota de voz"
                >
                  <Send size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`composer__voice-status ${
                voice.status === 'recording' ? 'is-recording' : ''
              }`.trim()}
              aria-live="polite"
            >
              {voice.status === 'recording' ? (
                <>
                  <span className="composer__rec-dot" aria-hidden="true" />
                  <span className="composer__rec-time">
                    {formatAudioTime(voice.elapsedMs / 1000)}
                  </span>
                  <span className="composer__rec-hint">
                    Grabando nota de voz…
                  </span>
                  <button
                    type="button"
                    className="composer__voice-btn is-cancel"
                    onClick={voice.cancel}
                    aria-label="Cancelar la grabación"
                    title="Cancelar"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="composer__voice-btn is-stop"
                    onClick={() => voice.stop()}
                    aria-label="Detener y escuchar antes de enviar"
                    title="Detener y escuchar"
                  >
                    <Square size={15} fill="currentColor" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="composer__voice-btn is-send"
                    onClick={voice.sendNow}
                    aria-label="Enviar la nota de voz"
                    title="Enviar ahora"
                  >
                    <Send size={18} aria-hidden="true" />
                  </button>
                </>
              ) : (
                <>
                  <Loader2
                    size={17}
                    className="composer__voice-spin"
                    aria-hidden="true"
                  />
                  <span className="composer__rec-hint">
                    {voice.status === 'requesting'
                      ? 'Pidiendo permiso del micrófono…'
                      : voice.status === 'sending'
                        ? 'Enviando nota de voz…'
                        : 'Preparando nota de voz…'}
                  </span>
                  {voice.status === 'requesting' && (
                    <button
                      type="button"
                      className="composer__voice-btn is-cancel"
                      onClick={voice.cancel}
                      aria-label="Cancelar la solicitud del micrófono"
                    >
                      <X size={18} aria-hidden="true" />
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
