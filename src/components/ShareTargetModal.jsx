import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Image as ImageIcon,
  Link2,
  Loader2,
  Play,
  Search,
  Send,
  Type,
  Video,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useVideoMedia } from '../hooks/useVideoPoster'
import {
  connectionForStore,
  isVetoedConnection,
  messagePreview,
} from '../utils/chat'
import { normalizeText } from '../utils/format'
import ContactAvatar from './ContactAvatar'
import Sheet from './Sheet'
import '../styles/share-target.css'

function shareKindLabel(share) {
  const files = Array.isArray(share?.files) ? share.files : []
  const hasImage = files.some((file) =>
    String(file.type ?? '').toLowerCase().startsWith('image/'),
  )
  const hasVideo = files.some((file) =>
    String(file.type ?? '').toLowerCase().startsWith('video/'),
  )

  if (hasImage && hasVideo) return 'Archivos'
  if (hasVideo) return files.length > 1 ? 'Vídeos' : 'Vídeo'
  if (hasImage) return files.length > 1 ? 'Fotos' : 'Foto'
  if (/https?:\/\//i.test(String(share?.body ?? ''))) return 'Enlace'

  return 'Texto'
}

function ShareKindIcon({ share }) {
  const label = shareKindLabel(share)

  if (label === 'Enlace') return <Link2 size={14} aria-hidden="true" />
  if (label === 'Vídeo' || label === 'Vídeos') {
    return <Video size={14} aria-hidden="true" />
  }
  if (label === 'Foto' || label === 'Fotos' || label === 'Archivos') {
    return <ImageIcon size={14} aria-hidden="true" />
  }

  return <Type size={14} aria-hidden="true" />
}

/** Miniatura de vídeo adjunto con fotograma real (nunca el póster gris nativo). */
function ShareVideoThumb({ item }) {
  const media = useVideoMedia(`local:share:${item.key}`, item.url)

  return (
    <>
      {media.poster ? (
        <img
          className="share-target__media-poster"
          src={media.poster}
          alt=""
          aria-hidden="true"
          draggable={false}
          decoding="async"
        />
      ) : (
        <span className="share-target__media-skeleton" aria-hidden="true" />
      )}
      <span className="share-target__media-play" aria-hidden="true">
        <Play size={11} fill="currentColor" />
      </span>
    </>
  )
}

function ShareContactRow({
  store,
  meta,
  selected,
  busy,
  disabled,
  onToggle,
  onQuickSend,
}) {
  return (
    <li>
      <div
        className={`share-contact ${selected ? 'is-selected' : ''} ${
          busy ? 'is-busy' : ''
        }`.trim()}
      >
        <button
          type="button"
          className="share-contact__main"
          onClick={() => onToggle(store.id)}
          disabled={disabled}
          aria-pressed={selected}
          aria-label={
            selected
              ? `Quitar a ${store.name} de la selección`
              : `Seleccionar a ${store.name}`
          }
          title={selected ? 'Quitar de la selección' : 'Seleccionar'}
        >
          <span
            className={`share-contact__check ${
              selected ? 'is-checked' : ''
            }`.trim()}
            aria-hidden="true"
          >
            {selected && <Check size={14} strokeWidth={3.2} />}
          </span>
          <ContactAvatar contact={store} size="md" />
          <span className="share-contact__body">
            <span className="share-contact__name">{store.name}</span>
            <span className="share-contact__meta">{meta}</span>
          </span>
        </button>
        <button
          type="button"
          className="share-contact__quick"
          onClick={() => onQuickSend(store.id)}
          disabled={disabled}
          aria-label={`Enviar ahora a ${store.name}`}
          title={`Enviar ahora a ${store.name}`}
        >
          {busy ? (
            <Loader2
              size={17}
              className="share-target__spin"
              aria-hidden="true"
            />
          ) : (
            <Send size={16} aria-hidden="true" />
          )}
        </button>
      </div>
    </li>
  )
}

export default function ShareTargetModal({ share, onClose, onSent }) {
  const {
    blockedUserIds,
    conversations,
    currentUser,
    followStates,
    shareWithContacts,
    stores,
  } = useApp()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [busyId, setBusyId] = useState(null)
  const sendingRef = useRef(false)
  const body = String(share?.body ?? '').trim()
  const kindLabel = shareKindLabel(share)
  const busy = Boolean(busyId)
  const previews = useMemo(
    () =>
      (Array.isArray(share?.files) ? share.files : []).map((file, index) => ({
        key: `${share?.id ?? 'share'}-${index}`,
        url: URL.createObjectURL(file),
        name: file.name || `archivo-${index + 1}`,
        video: String(file.type ?? '').toLowerCase().startsWith('video/'),
      })),
    [share],
  )

  useEffect(
    () => () => {
      previews.forEach((item) => URL.revokeObjectURL(item.url))
    },
    [previews],
  )

  const recentByStore = useMemo(() => {
    const map = new Map()

    for (const conversation of conversations ?? []) {
      const messages = Array.isArray(conversation.messages)
        ? conversation.messages
        : []
      const lastMessage = messages[messages.length - 1] ?? null
      const timestamp =
        (lastMessage?.sentAt && new Date(lastMessage.sentAt).getTime()) || 0
      const existing = map.get(conversation.storeId)

      if (!existing || timestamp > existing.timestamp) {
        map.set(conversation.storeId, {
          conversation,
          lastMessage,
          timestamp,
        })
      }
    }

    return map
  }, [conversations])

  const contacts = useMemo(
    () =>
      [...stores]
        .filter(
          (store) =>
            !blockedUserIds.has(store.id) &&
            !isVetoedConnection(connectionForStore(store, followStates)),
        )
        .sort((first, second) => {
          const firstRecent = recentByStore.get(first.id)
          const secondRecent = recentByStore.get(second.id)
          const firstHas = Boolean(firstRecent)
          const secondHas = Boolean(secondRecent)

          if (firstHas !== secondHas) return secondHas ? 1 : -1

          if (firstHas && secondHas) {
            const diff =
              (secondRecent?.timestamp ?? 0) - (firstRecent?.timestamp ?? 0)
            if (diff !== 0) return diff
          } else {
            const diff = Number(second.online) - Number(first.online)
            if (diff !== 0) return diff
          }

          return first.name.localeCompare(second.name, 'es')
        }),
    [blockedUserIds, recentByStore, followStates, stores],
  )

  const normalizedQuery = normalizeText(query)
  const filteredContacts = useMemo(
    () =>
      contacts.filter((store) =>
        normalizeText(
          `${store.name ?? ''} ${store.username ?? ''} ${store.city ?? ''}`,
        ).includes(normalizedQuery),
      ),
    [contacts, normalizedQuery],
  )
  const recentContacts = filteredContacts.filter((store) =>
    recentByStore.has(store.id),
  )
  const otherContacts = filteredContacts.filter(
    (store) => !recentByStore.has(store.id),
  )
  const selectedContacts = useMemo(
    () => contacts.filter((store) => selected.has(store.id)),
    [contacts, selected],
  )

  function toggleContact(storeId) {
    if (busy) return

    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(storeId)) next.delete(storeId)
      else next.add(storeId)
      return next
    })
  }

  async function sendTo(storeIds, busyKey) {
    if (
      busy ||
      sendingRef.current ||
      !Array.isArray(storeIds) ||
      storeIds.length === 0
    ) {
      return
    }

    sendingRef.current = true
    setBusyId(busyKey)
    try {
      const result = await shareWithContacts(storeIds, share)
      if (result?.ok) {
        setSelected(new Set())
        if (typeof onSent === 'function') onSent(result)
        else onClose()
      }
    } finally {
      sendingRef.current = false
      setBusyId(null)
    }
  }

  function contactMeta(store) {
    const recent = recentByStore.get(store.id)

    if (recent?.lastMessage) {
      return `${recent.lastMessage.senderId === currentUser.id ? 'Tú: ' : ''}${messagePreview(recent.lastMessage)}`
    }

    const parts = []
    if (store.online) parts.push('En línea')
    if (store.username) parts.push(`@${store.username}`)
    else if (store.city) parts.push(store.city)

    return parts.join(' · ') || store.presenceNote || 'Contacto de Fiun'
  }

  const singleMedia = previews.length === 1

  return (
    <Sheet
      title="Compartir en Fiun"
      subtitle="Elige uno o varios contactos y envíalo al instante"
      onClose={onClose}
      className="sheet--share-target"
    >
      <div className="share-target">
        <section
          className="share-target__preview"
          aria-label="Contenido a compartir"
        >
          <div className="share-target__preview-head">
            <span className="share-target__badge">
              <ShareKindIcon share={share} />
              {kindLabel}
            </span>
            <span className="share-target__origin">
              {share?.source === 'android' ? 'Desde Android' : 'Desde el sistema'}
            </span>
          </div>

          {previews.length > 0 && (
            <div
              className={`share-target__media ${
                singleMedia ? 'is-single' : ''
              }`.trim()}
            >
              {previews.map((item) => (
                <div className="share-target__media-item" key={item.key}>
                  {item.video ? (
                    <ShareVideoThumb item={item} />
                  ) : (
                    <img
                      src={item.url}
                      alt={item.name}
                      draggable={false}
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {body && <p className="share-target__text">{body}</p>}
        </section>

        <div className="share-target__search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar contacto o chat reciente…"
            aria-label="Buscar contacto para compartir"
            autoComplete="off"
            enterKeyHint="search"
          />
          {query && (
            <button
              type="button"
              className="share-target__search-clear"
              onClick={() => setQuery('')}
              aria-label="Limpiar búsqueda"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        {selectedContacts.length > 0 && (
          <div
            className="share-target__selected"
            aria-label="Contactos seleccionados"
          >
            {selectedContacts.map((store) => (
              <button
                key={store.id}
                type="button"
                className="share-target__chip"
                onClick={() => toggleContact(store.id)}
                disabled={busy}
                aria-label={`Quitar a ${store.name} de la selección`}
              >
                <span>{store.name}</span>
                <X size={12} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}

        <div className="share-target__list-wrap">
          {filteredContacts.length === 0 ? (
            <div className="share-target__empty">
              <Search size={26} aria-hidden="true" />
              <h3>Sin contactos disponibles</h3>
              <p>
                {query
                  ? 'Prueba con otro nombre o @usuario.'
                  : 'Solo puedes compartir con contactos con los que ya tienes un chat aceptado.'}
              </p>
            </div>
          ) : normalizedQuery ? (
            <ul
              className="share-target__list"
              aria-label="Resultados de búsqueda"
            >
              {filteredContacts.map((store) => (
                <ShareContactRow
                  key={store.id}
                  store={store}
                  meta={contactMeta(store)}
                  selected={selected.has(store.id)}
                  busy={busyId === store.id || busyId === 'bulk'}
                  disabled={busy}
                  onToggle={toggleContact}
                  onQuickSend={(storeId) => sendTo([storeId], storeId)}
                />
              ))}
            </ul>
          ) : (
            <>
              {recentContacts.length > 0 && (
                <section className="share-target__group">
                  <p className="share-target__label">Chats recientes</p>
                  <ul className="share-target__list" aria-label="Chats recientes">
                    {recentContacts.map((store) => (
                      <ShareContactRow
                        key={store.id}
                        store={store}
                        meta={contactMeta(store)}
                        selected={selected.has(store.id)}
                        busy={busyId === store.id || busyId === 'bulk'}
                        disabled={busy}
                        onToggle={toggleContact}
                        onQuickSend={(storeId) => sendTo([storeId], storeId)}
                      />
                    ))}
                  </ul>
                </section>
              )}

              {otherContacts.length > 0 && (
                <section className="share-target__group">
                  <p className="share-target__label">
                    {recentContacts.length > 0 ? 'Más contactos' : 'Contactos'}
                  </p>
                  <ul className="share-target__list" aria-label="Contactos">
                    {otherContacts.map((store) => (
                      <ShareContactRow
                        key={store.id}
                        store={store}
                        meta={contactMeta(store)}
                        selected={selected.has(store.id)}
                        busy={busyId === store.id || busyId === 'bulk'}
                        disabled={busy}
                        onToggle={toggleContact}
                        onQuickSend={(storeId) => sendTo([storeId], storeId)}
                      />
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>

        <footer className="share-target__footer">
          <span className="share-target__count" aria-live="polite">
            {selectedContacts.length > 0
              ? `${selectedContacts.length} ${
                  selectedContacts.length === 1
                    ? 'contacto seleccionado'
                    : 'contactos seleccionados'
                }`
              : 'Toca uno o varios contactos'}
          </span>
          <button
            type="button"
            className="share-target__send"
            onClick={() => sendTo([...selected], 'bulk')}
            disabled={selected.size === 0 || busy}
          >
            {busyId === 'bulk' ? (
              <Loader2
                size={17}
                className="share-target__spin"
                aria-hidden="true"
              />
            ) : (
              <Send size={16} aria-hidden="true" />
            )}
            <span>
              {busyId === 'bulk'
                ? 'Enviando…'
                : selected.size > 1
                  ? `Enviar a ${selected.size}`
                  : 'Enviar'}
            </span>
          </button>
        </footer>
      </div>
    </Sheet>
  )
}
