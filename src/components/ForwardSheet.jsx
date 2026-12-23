import { useMemo, useState } from 'react'
import { Loader2, Search, Send, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { connectionForStore, isVetoedConnection } from '../utils/chat'
import { formatLastSeen, normalizeText } from '../utils/format'
import {
  PRESENCE_ACTIVE,
  presenceStateLabel,
  resolveContactPresence,
  sortByPresence,
} from '../utils/presence'
import ContactAvatar from './ContactAvatar'
import MessagePreview from './MessagePreview'
import Sheet from './Sheet'

function forwardContactMeta(store, presence) {
  const label = presenceStateLabel(presence)
  if (presence === PRESENCE_ACTIVE) return label
  return `${label} · ${formatLastSeen(store.lastSeen)}`
}

function ForwardContact({ store, busy, disabled, onPick }) {
  const presence = resolveContactPresence(store)
  return (
    <li>
      <button
        type="button"
        className="sheet-contact"
        onClick={() => onPick(store.id)}
        disabled={disabled}
        title={`Reenviar a ${store.name}`}
      >
        <ContactAvatar contact={store} size="md" />

        <span className="sheet-contact__body">
          <span className="sheet-contact__name">{store.name}</span>
          <span className="sheet-contact__meta">
            {forwardContactMeta(store, presence)}
          </span>
        </span>

        {busy ? (
          <Loader2
            size={18}
            className="composer__voice-spin"
            aria-label="Reenviando"
          />
        ) : (
          <Send size={16} aria-hidden="true" />
        )}
      </button>
    </li>
  )
}

export default function ForwardSheet({
  message,
  excludeStoreId,
  onClose,
  onForward,
}) {
  const { blockedUserIds, followStates, stores } = useApp()
  const [query, setQuery] = useState('')
  const [sendingTo, setSendingTo] = useState(null)

  const contacts = useMemo(
    () =>
      [...stores]
        .filter(
          (store) =>
            store.id !== excludeStoreId &&
            !blockedUserIds.has(store.id) &&
            !isVetoedConnection(connectionForStore(store, followStates)),
        )
        .sort(sortByPresence),
    [blockedUserIds, excludeStoreId, followStates, stores],
  )

  const normalizedQuery = normalizeText(query)

  const filteredContacts = useMemo(
    () =>
      contacts.filter((store) =>
        normalizeText(
          `${store.name} ${store.username ?? ''} ${store.city ?? ''}`,
        ).includes(normalizedQuery),
      ),
    [contacts, normalizedQuery],
  )

  async function handlePick(storeId) {
    if (sendingTo) return
    if (!storeId) return

    setSendingTo(storeId)

    try {
      const sent = await onForward(storeId, message)

      if (sent) {
        onClose()
        return
      }
    } finally {
      setSendingTo(null)
    }
  }

  return (
    <Sheet
      title="Reenviar mensaje"
      subtitle="Elige a qué persona de Fiun quieres enviarlo"
      onClose={onClose}
      className="sheet--forward"
    >
      <div className="message-actions__preview message-actions__preview--forward">
        <strong>Mensaje a reenviar</strong>
        <MessagePreview message={message} variant="forward" />
      </div>

      <div className="sheet-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar por nombre o @usuario…"
          aria-label="Buscar persona para reenviar"
          autoComplete="off"
          autoFocus
        />
        {query && (
          <button
            type="button"
            className="sheet-search__clear"
            onClick={() => setQuery('')}
            aria-label="Limpiar búsqueda"
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="sheet__body">
        {filteredContacts.length === 0 ? (
          <div className="sheet-empty">
            <Search size={26} aria-hidden="true" />
            <h3>Sin contactos disponibles</h3>
            <p>
              Solo puedes reenviar a personas con las que ya tienes un chat
              aceptado.
            </p>
          </div>
        ) : (
          <ul className="sheet-list" aria-label="Personas para reenviar">
            {filteredContacts.map((store) => (
              <ForwardContact
                key={store.id}
                store={store}
                busy={sendingTo === store.id}
                disabled={Boolean(sendingTo)}
                onPick={handlePick}
              />
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  )
}
