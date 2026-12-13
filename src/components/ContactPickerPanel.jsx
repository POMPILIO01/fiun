import { useMemo, useState } from 'react'
import { Plus, Search, UserPlus, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/auth'
import { useLongPress } from '../hooks/useLongPress'
import {
  connectionForStore,
  isVetoedConnection,
} from '../utils/chat'
import { formatLastSeen, normalizeText } from '../utils/format'
import ContactAvatar from './ContactAvatar'
import Sheet from './Sheet'
import SupabaseContactPicker from './SupabaseContactPicker'

function ContactRow({ store, onPick, onLongPress }) {
  const { isPressing, shouldSuppressClick, handlers } = useLongPress(() =>
    onLongPress?.(store),
  )

  return (
    <li>
      <button
        type="button"
        className={`sheet-contact ${isPressing ? 'is-pressing' : ''}`.trim()}
        onClick={() => {
          if (shouldSuppressClick()) return
          onPick(store.id)
        }}
        {...handlers}
        title="Mantén presionado para bloquear"
      >
        <ContactAvatar contact={store} size="md" />

        <span className="sheet-contact__body">
          <span className="sheet-contact__name">{store.name}</span>
          <span className="sheet-contact__meta">
            {store.online
              ? 'En línea'
              : `${store.presenceNote ?? 'Desconectado'} · ${formatLastSeen(
                  store.lastSeen,
                )}`}
          </span>
        </span>

        <span
          className={`presence-dot ${
            store.online ? 'is-online' : 'is-offline'
          }`}
          aria-label={
            store.online ? 'En línea' : formatLastSeen(store.lastSeen)
          }
        />
      </button>
    </li>
  )
}

function MockContactPicker({
  title = 'Nuevo chat',
  subtitle = 'Elige un contacto o inicia un chat nuevo',
  onClose,
  onPick,
  onContactLongPress,
}) {
  const { blockedUserIds, createContactChat, followStates, stores } = useApp()
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')

  const sortedStores = useMemo(
    () =>
      stores
        .filter(
          (store) =>
            !blockedUserIds.has(store.id) &&
            !isVetoedConnection(connectionForStore(store, followStates)),
        )
        .sort(
          (first, second) =>
            Number(second.online) - Number(first.online) ||
            first.name.localeCompare(second.name, 'es'),
        ),
    [blockedUserIds, followStates, stores],
  )

  const normalizedQuery = normalizeText(query)
  const filteredStores = useMemo(
    () =>
      sortedStores.filter((store) =>
        normalizeText(`${store.name} ${store.city} ${store.category}`).includes(
          normalizedQuery,
        ),
      ),
    [normalizedQuery, sortedStores],
  )

  const onlineStores = filteredStores.filter((store) => store.online)
  const offlineStores = filteredStores.filter((store) => !store.online)

  function handleCreateContact(event) {
    event.preventDefault()

    const contactId = createContactChat(newName)
    if (!contactId) return

    setNewName('')
    setCreating(false)
    onPick(contactId)
  }

  function cancelCreate() {
    setCreating(false)
    setNewName('')
  }

  return (
    <Sheet title={title} subtitle={subtitle} onClose={onClose}>
      <div className="sheet-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar por nombre o ciudad…"
          aria-label="Buscar contactos"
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

      <div className="sheet-new-chat">
        {creating ? (
          <form className="new-chat-form" onSubmit={handleCreateContact}>
            <div className="new-chat-form__head">
              <span className="new-chat-form__icon" aria-hidden="true">
                <UserPlus size={17} />
              </span>
              <div>
                <strong>Nuevo chat</strong>
                <p>Escribe el nombre de alguien a quien no sigas.</p>
              </div>
              <button
                type="button"
                className="new-chat-form__close"
                onClick={cancelCreate}
                aria-label="Cancelar nuevo chat"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="new-chat-form__row">
              <label className="sr-only" htmlFor="new-contact-name">
                Nombre del contacto
              </label>
              <input
                id="new-contact-name"
                type="text"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="Nombre o usuario"
                maxLength={40}
                autoComplete="off"
                autoFocus
              />
              <button
                type="submit"
                className="btn btn--primary btn--sm"
                disabled={!newName.trim()}
              >
                <Plus size={15} aria-hidden="true" />
                Crear
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="new-chat-trigger"
            onClick={() => setCreating(true)}
          >
            <span className="new-chat-trigger__icon" aria-hidden="true">
              <UserPlus size={18} />
            </span>
            <span className="new-chat-trigger__body">
              <strong>Nuevo chat</strong>
              <span>Chatea con alguien nuevo</span>
            </span>
            <Plus size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="sheet__body">
        {filteredStores.length === 0 ? (
          <div className="sheet-empty">
            <Search size={26} aria-hidden="true" />
            <h3>Sin contactos</h3>
            <p>Prueba con otro nombre o ciudad.</p>
          </div>
        ) : normalizedQuery ? (
          <ul className="sheet-list" aria-label="Resultados de búsqueda">
            {filteredStores.map((store) => (
              <ContactRow
                key={store.id}
                store={store}
                onPick={onPick}
                onLongPress={onContactLongPress}
              />
            ))}
          </ul>
        ) : (
          <div className="sheet-groups">
            {onlineStores.length > 0 && (
              <section>
                <p className="sheet-list-label">
                  En línea · {onlineStores.length}
                </p>
                <ul className="sheet-list">
                  {onlineStores.map((store) => (
                    <ContactRow
                      key={store.id}
                      store={store}
                      onPick={onPick}
                      onLongPress={onContactLongPress}
                    />
                  ))}
                </ul>
              </section>
            )}

            {offlineStores.length > 0 && (
              <section>
                <p className="sheet-list-label">Desconectados</p>
                <ul className="sheet-list">
                  {offlineStores.map((store) => (
                    <ContactRow
                      key={store.id}
                      store={store}
                      onPick={onPick}
                      onLongPress={onContactLongPress}
                    />
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </Sheet>
  )
}

export default function ContactPickerPanel(props) {
  const { isDev } = useAuth()

  if (!isDev) {
    return (
      <SupabaseContactPicker
        onClose={props.onClose}
        onPick={props.onPick}
        onContactLongPress={props.onContactLongPress}
      />
    )
  }

  return <MockContactPicker {...props} />
}
