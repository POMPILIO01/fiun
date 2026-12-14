import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  Loader2,
  MapPin,
  Mic,
  Paperclip,
  Send,
  ShieldAlert,
  Smile,
  Square,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import useVoiceRecorder from '../hooks/useVoiceRecorder'
import { formatAudioTime } from '../utils/audio'
import { PRESENCE_LABELS, resolvePresence } from '../utils/chat'
import { formatTime } from '../utils/format'
import AudioMessagePlayer from './AudioMessagePlayer'
import ContactAvatar from './ContactAvatar'
import ImageLightbox from './ImageLightbox'
import MessageBubble from './MessageBubble'
import Sheet from './Sheet'

function vetoedBody(message) {
  if (message.kind === 'audio') return 'Nota de voz'
  if (message.kind === 'image') return 'Foto'
  if (message.kind === 'nudge') return 'Zumbido'
  return message.text
}

const QUICK_EMOJIS = [
  '😀',
  '😄',
  '😁',
  '😊',
  '😉',
  '😜',
  '😝',
  '🤪',
  '🥳',
  '😍',
  '😘',
  '🤗',
  '😎',
  '🤩',
  '😂',
  '🤭',
  '😇',
  '🙃',
  '🫶',
  '👋',
  '👍',
  '👏',
  '🙌',
  '💪',
  '🎉',
  '❤️',
  '💙',
  '🔥',
  '⭐',
  '🌟',
  '🍀',
  '🌙',
]

export default function ChatThread({ conversation, store, onBack }) {
  const {
    acceptFollowFromStore,
    acceptFollowRequest,
    currentUser,
    followStates,
    markChatRead,
    rejectFollowRequest,
    sendAudioMessage,
    sendImageMessage,
    sendMessage,
    sendNudge,
    showToast,
  } = useApp()
  const [draft, setDraft] = useState('')
  const [preview, setPreview] = useState(null)
  const [vetoedOpen, setVetoedOpen] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [locating, setLocating] = useState(false)
  const bodyRef = useRef(null)
  const inputRef = useRef(null)
  const imageInputRef = useRef(null)
  const emojiPanelRef = useRef(null)
  const emojiButtonRef = useRef(null)
  const emojiFieldButtonRef = useRef(null)
  const hasDraft = Boolean(draft.trim())

  const connection = store.connection ?? 'accepted'
  const connected = connection === 'accepted'
  const followState = followStates.get(store.id) ?? null
  const requestId = followState?.requestId ?? null
  const canAcceptRelation =
    connection === 'pending_in' ||
    (connection === 'rejected' && followState?.direction !== 'out')

  const peerMessages = conversation.messages.filter(
    (message) => message.senderId !== currentUser.id,
  )
  const vetoed = connected ? [] : peerMessages
  const visibleMessages = connected
    ? conversation.messages
    : conversation.messages.filter(
        (message) => message.senderId === currentUser.id,
      )

  const lockText =
    connection === 'pending_out'
      ? `Esperando que ${store.name} acepte tu solicitud.`
      : connection === 'pending_in'
        ? `${store.name} quiere seguirte.`
        : connection === 'rejected'
          ? followState?.direction === 'in'
            ? `Eliminaste la solicitud de ${store.name}.`
            : `${store.name} no aceptó tu solicitud.`
          : `Aún no sigues a ${store.name}.`

  const voice = useVoiceRecorder({
    onSend: (file, durationMs) =>
      sendAudioMessage(conversation.id, { file, durationMs }),
    onError: showToast,
  })

  const voiceActive = voice.status !== 'idle'

  useEffect(() => {
    if (!emojiOpen) return undefined

    function handlePointerDown(event) {
      if (emojiPanelRef.current?.contains(event.target)) return
      if (emojiButtonRef.current?.contains(event.target)) return
      if (emojiFieldButtonRef.current?.contains(event.target)) return
      setEmojiOpen(false)
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') setEmojiOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [emojiOpen])

  useEffect(() => {
    function markIfVisible() {
      if (!connected) return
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
  }, [
    connected,
    conversation.id,
    conversation.messages,
    currentUser.id,
    markChatRead,
  ])

  useEffect(() => {
    const body = bodyRef.current
    if (!body) return undefined

    const frame = window.requestAnimationFrame(() => {
      body.scrollTop = body.scrollHeight
    })

    return () => window.cancelAnimationFrame(frame)
  }, [conversation.id, visibleMessages.length])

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

  function insertEmoji(emoji) {
    const input = inputRef.current
    const start = input?.selectionStart ?? draft.length
    const end = input?.selectionEnd ?? draft.length
    const nextDraft = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`

    setDraft(nextDraft)
    setEmojiOpen(false)
    window.requestAnimationFrame(() => {
      input?.focus()
      const position = start + emoji.length
      input?.setSelectionRange(position, position)
    })
  }

  function handlePickImage() {
    if (uploadingImage) return
    imageInputRef.current?.click()
  }

  function startVoice() {
    setEmojiOpen(false)
    voice.start()
  }

  async function handleImageChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) return

    setUploadingImage(true)
    try {
      await sendImageMessage(conversation.id, file)
    } finally {
      setUploadingImage(false)
    }
  }

  function handleLocation() {
    if (locating) return

    if (!navigator.geolocation) {
      showToast('Este dispositivo no permite compartir la ubicación.')
      return
    }

    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords
        const lat = latitude.toFixed(5)
        const lng = longitude.toFixed(5)
        const url = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`

        setLocating(false)
        sendMessage(conversation.id, `📍 Ubicación compartida\n${url}`)
      },
      () => {
        setLocating(false)
        showToast(
          'No se pudo obtener tu ubicación. Revisa los permisos del dispositivo.',
        )
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }

  function handleNudge() {
    if (!connected) {
      showToast(
        connection === 'pending_in'
          ? `Acepta la solicitud de ${store.name} para enviarse zumbidos.`
          : `Podrás enviar zumbidos a ${store.name} cuando acepte tu solicitud.`,
      )
      return
    }

    sendNudge(conversation.id)
  }

  async function handleAcceptRequest() {
    if (connection === 'pending_in' && requestId) {
      await acceptFollowRequest(requestId)
      return
    }

    await acceptFollowFromStore(store.id)
  }

  async function handleRejectRequest() {
    if (!requestId) return
    await rejectFollowRequest(requestId)
    setVetoedOpen(false)
  }

  const presence = resolvePresence(store)
  const presenceLabel = PRESENCE_LABELS[presence]
  const personalStatus =
    String(store.phrase ?? store.statusMessage ?? '').trim() || presenceLabel
  const subStatus =
    personalStatus.toLocaleLowerCase('es') === presenceLabel.toLocaleLowerCase('es')
      ? 'Sin frase personal'
      : personalStatus
  const banner = String(store.banner ?? '').trim()

  return (
    <div className="chat-thread">
      <header
        className={`thread-head thread-head--${presence} ${
          banner ? 'has-banner' : ''
        }`.trim()}
        aria-label={`Conversación con ${store.name}, ${presenceLabel}`}
      >
        {banner && (
          <>
            <div
              className="thread-head__banner"
              style={{ backgroundImage: `url("${banner}")` }}
              aria-hidden="true"
            />
            <button
              type="button"
              className="thread-head__banner-open"
              onClick={() =>
                setPreview({
                  src: banner,
                  alt: `Banner de ${store.name}`,
                })
              }
              aria-label={`Ampliar el banner de ${store.name}`}
              title="Ampliar banner"
            />
          </>
        )}
        <span className="thread-head__veil" aria-hidden="true" />

        <div className="thread-head__topbar">
          <button
            type="button"
            className="icon-btn thread-head__back"
            onClick={onBack}
            aria-label="Volver a la lista de chats"
            title="Volver a los chats"
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="thread-head__content">
          <span className="thread-head__avatar-frame">
            {store.photo ? (
              <button
                type="button"
                className="thread-head__avatar-open"
                onClick={() =>
                  setPreview({
                    src: store.photo,
                    alt: `Foto de perfil de ${store.name}`,
                  })
                }
                aria-label={`Ampliar la foto de perfil de ${store.name}`}
                title="Ampliar foto de perfil"
              >
                <ContactAvatar
                  contact={store}
                  size="lg"
                  className="thread-head__avatar"
                />
              </button>
            ) : (
              <ContactAvatar
                contact={store}
                size="lg"
                className="thread-head__avatar"
              />
            )}
            <span className="thread-head__presence" aria-hidden="true" />
          </span>

          <div className="thread-head__identity">
            <div className="thread-head__title-row">
              <h2 className="thread-head__name">{store.name}</h2>
              <span className="thread-head__state">
                <span className="thread-head__state-dot" aria-hidden="true" />
                {presenceLabel}
              </span>
            </div>
            <p className="thread-head__status" title={subStatus}>
              {subStatus}
            </p>
          </div>
        </div>
      </header>

      <div className="thread-body-shell">
        <span className="thread-body__watermark" aria-hidden="true">
          <svg viewBox="0 0 240 240" fill="none">
            <path
              d="M10 176c38 0 50-44 94-44s54 34 100 16 36-26 44-26"
              stroke="currentColor"
              strokeWidth="11"
              strokeLinecap="round"
              opacity="0.55"
            />
            <path
              d="M18 210c40 0 54-38 98-38s56 28 98 12"
              stroke="currentColor"
              strokeWidth="8"
              strokeLinecap="round"
              opacity="0.4"
            />
            <circle
              cx="158"
              cy="62"
              r="21"
              stroke="currentColor"
              strokeWidth="8"
              opacity="0.45"
            />
            <circle
              cx="198"
              cy="96"
              r="10"
              stroke="currentColor"
              strokeWidth="6"
              opacity="0.4"
            />
            <circle
              cx="122"
              cy="40"
              r="8"
              stroke="currentColor"
              strokeWidth="5"
              opacity="0.32"
            />
          </svg>
        </span>

        <div
          ref={bodyRef}
          className="thread-body"
          role="log"
          aria-label={`Conversación con ${store.name}`}
        >
          {visibleMessages.length === 0 && vetoed.length === 0 && (
            <div className="thread-empty">
              <ContactAvatar contact={store} size="lg" />
              <h3>Aún no hay mensajes</h3>
              <p>Envía el primero y empieza a conversar con {store.name}.</p>
            </div>
          )}

          {!connected && vetoed.length > 0 && (
            <div className="thread-vetoed-hint">
              <ShieldAlert size={18} aria-hidden="true" />
              <p>
                {vetoed.length === 1
                  ? `${store.name} te envió 1 mensaje`
                  : `${store.name} te envió ${vetoed.length} mensajes`}
                , pero quedan en <strong>Vetado</strong> hasta que aceptes la
                solicitud.
              </p>
              <button type="button" onClick={() => setVetoedOpen(true)}>
                Ver vetados
              </button>
            </div>
          )}

          {visibleMessages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              isOwn={message.senderId === currentUser.id}
              senderName={store.name}
            />
          ))}
        </div>
      </div>

      {!connected && (
        <div className="thread-lockbar" role="status">
          <ShieldAlert size={15} aria-hidden="true" />
          <span>{lockText}</span>
          {canAcceptRelation && (
            <button type="button" onClick={handleAcceptRequest}>
              {connection === 'rejected' ? 'Aceptar de nuevo' : 'Aceptar'}
            </button>
          )}
        </div>
      )}

      {vetoed.length > 0 && (
        <button
          type="button"
          className="vetoed-chip"
          onClick={() => setVetoedOpen(true)}
          aria-label={`Abrir mensajes vetados de ${store.name}`}
        >
          <ShieldAlert size={14} aria-hidden="true" />
          <span>Vetado</span>
          <span className="vetoed-chip__count">{vetoed.length}</span>
        </button>
      )}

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

        <div
          className="composer-tools"
          role="toolbar"
          aria-label="Acciones del chat"
        >
          <button
            ref={emojiButtonRef}
            type="button"
            className={`composer-tool composer-tool--emoji ${
              emojiOpen ? 'is-active' : ''
            }`.trim()}
            onClick={() => setEmojiOpen((open) => !open)}
            aria-expanded={emojiOpen}
            aria-controls="chat-emojis"
            title="Guiños y emojis"
          >
            <Smile size={15} aria-hidden="true" />
            <span>Guiños</span>
          </button>

          <button
            type="button"
            className={`composer-tool ${uploadingImage ? 'is-busy' : ''}`.trim()}
            onClick={handlePickImage}
            aria-disabled={uploadingImage}
            title="Adjuntar una foto"
          >
            {uploadingImage ? (
              <Loader2
                size={15}
                className="composer__voice-spin"
                aria-hidden="true"
              />
            ) : (
              <Paperclip size={15} aria-hidden="true" />
            )}
            <span>{uploadingImage ? 'Subiendo…' : 'Adjuntar'}</span>
          </button>

          <button
            type="button"
            className={`composer-tool composer-tool--nudge ${
              connected ? '' : 'is-locked'
            }`.trim()}
            onClick={handleNudge}
            aria-label={
              connected
                ? `Enviar un zumbido a ${store.name}`
                : `Zumbidos bloqueados hasta que ${store.name} acepte tu solicitud`
            }
            aria-disabled={!connected}
            title={
              connected
                ? 'Enviar zumbido'
                : 'Los zumbidos se activan cuando acepten tu solicitud'
            }
          >
            <BellRing size={15} aria-hidden="true" />
            <span>Zumbido</span>
          </button>

          <button
            type="button"
            className={`composer-tool ${locating ? 'is-busy' : ''}`.trim()}
            onClick={handleLocation}
            aria-disabled={locating}
            title="Compartir mi ubicación"
          >
            {locating ? (
              <Loader2
                size={15}
                className="composer__voice-spin"
                aria-hidden="true"
              />
            ) : (
              <MapPin size={15} aria-hidden="true" />
            )}
            <span>{locating ? 'Buscando…' : 'Ubicación'}</span>
          </button>
        </div>

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="composer__file-input"
          onChange={handleImageChange}
          aria-hidden="true"
          tabIndex={-1}
        />

        <form
          className={`composer ${voiceActive ? 'composer--voice' : ''}`.trim()}
          onSubmit={handleSubmit}
        >
          {voice.status === 'idle' ? (
            <>
              <label className="sr-only" htmlFor="chat-message">
                Escribe un mensaje a {store.name}
              </label>
              <div className="composer__field">
                <button
                  ref={emojiFieldButtonRef}
                  type="button"
                  className="composer__emoji"
                  onClick={() => setEmojiOpen((open) => !open)}
                  aria-label="Abrir guiños y emojis"
                  aria-expanded={emojiOpen}
                  title="Guiños y emojis"
                >
                  <Smile size={19} aria-hidden="true" />
                </button>
                <input
                  ref={inputRef}
                  id="chat-message"
                  type="text"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={`Escribe a ${store.name}…`}
                  autoComplete="off"
                  enterKeyHint="send"
                />
              </div>
              <button
                type={hasDraft ? 'submit' : 'button'}
                className={hasDraft ? 'composer__send' : 'composer__mic'}
                onClick={hasDraft ? undefined : startVoice}
                aria-label={
                  hasDraft ? 'Enviar mensaje' : 'Grabar una nota de voz'
                }
                title={hasDraft ? 'Enviar mensaje' : 'Grabar nota de voz'}
              >
                {hasDraft ? (
                  <Send size={19} aria-hidden="true" />
                ) : (
                  <Mic size={19} aria-hidden="true" />
                )}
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

        {emojiOpen && (
          <div
            ref={emojiPanelRef}
            id="chat-emojis"
            className="composer__emoji-pop"
            role="dialog"
            aria-label="Guiños y emojis"
          >
            <div className="composer__emoji-head">
              <span>Guiños rápidos</span>
              <button
                type="button"
                onClick={() => setEmojiOpen(false)}
                aria-label="Cerrar guiños y emojis"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="composer__emoji-grid">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => insertEmoji(emoji)}
                  aria-label={`Insertar ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {vetoedOpen && (
        <Sheet
          title="Vetado"
          subtitle={`Mensajes de ${store.name}`}
          onClose={() => setVetoedOpen(false)}
          className="sheet--vetoed"
        >
          <div className="sheet__body vetoed-sheet">
            <div className="vetoed-sheet__person">
              <ContactAvatar contact={store} size="md" />
              <div>
                <strong>{store.name}</strong>
                <span>
                  @{store.username ?? store.name} ·{' '}
                  {vetoed.length === 1
                    ? '1 mensaje vetado'
                    : `${vetoed.length} mensajes vetados`}
                </span>
              </div>
            </div>

            <p className="vetoed-sheet__note">
              {connection === 'pending_in'
                ? `Acepta la solicitud de ${store.name} para que estos mensajes pasen a tu chat normal, con zumbidos y estados.`
                : connection === 'pending_out'
                  ? `Tu solicitud sigue pendiente. Cuando ${store.name} la acepte, estos mensajes se unirán al chat.`
                  : connection === 'rejected'
                    ? followState?.direction === 'in'
                      ? `Eliminaste la solicitud de ${store.name}. Puedes aceptarla de nuevo para recuperar el chat.`
                      : `${store.name} no aceptó tu solicitud. Puedes volver a pedirle seguir desde Contactos.`
                    : `Sigue a ${store.name} para desbloquear el chat completo.`}
            </p>

            <ul className="vetoed-sheet__list">
              {vetoed.map((message) => (
                <li
                  key={message.id}
                  className={`vetoed-item vetoed-item--${message.kind ?? 'text'}`}
                >
                  <ContactAvatar contact={store} size="sm" />
                  <div className="vetoed-item__body">
                    <div className="vetoed-item__head">
                      <strong>{store.name}</strong>
                      <time dateTime={message.sentAt}>
                        {formatTime(message.sentAt)}
                      </time>
                    </div>
                    <p className="vetoed-item__text">
                      {vetoedBody(message)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            {connection === 'pending_in' && requestId && (
              <div className="vetoed-sheet__actions">
                <button
                  type="button"
                  className="vetoed-sheet__accept"
                  onClick={async () => {
                    await handleAcceptRequest()
                    setVetoedOpen(false)
                  }}
                >
                  Aceptar y desbloquear
                </button>
                <button
                  type="button"
                  className="vetoed-sheet__reject"
                  onClick={handleRejectRequest}
                >
                  Rechazar
                </button>
              </div>
            )}

            {vetoedOpen && connection === 'pending_in' && !requestId && (
              <p className="vetoed-sheet__note">
                La solicitud ya no está disponible.
              </p>
            )}
          </div>
        </Sheet>
      )}

      {preview && (
        <ImageLightbox
          image={preview.src}
          alt={preview.alt}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  )
}
