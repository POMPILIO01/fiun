import { useEffect, useState } from 'react'
import {
  Check,
  LoaderCircle,
  MessageCircle,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/auth'
import { useSavedContacts } from '../hooks/useSavedContacts'
import { mapProfileToContact } from '../services/messaging'
import {
  normalizeTerm,
  presenceDotClass,
  presenceLabel,
  searchProfilesByUsername,
} from '../services/social'
import ContactAvatar from './ContactAvatar'
import Sheet from './Sheet'

function profileToContact(profile) {
  return (
    mapProfileToContact(profile) ?? {
      name: 'Usuario',
      photo: '',
      emoji: '?',
      accent: '#0b6fd1',
    }
  )
}

function Presence({ status }) {
  return (
    <span className={`contact-presence contact-presence--${status}`}>
      <span
        className={`presence-dot ${presenceDotClass(status)}`}
        aria-hidden="true"
      />
      {presenceLabel(status)}
    </span>
  )
}

function SearchResult({ profile, isContact, pending, onAdd, onChat }) {
  const name = profile.full_name || `@${profile.username}`

  return (
    <li className="contact-result">
      <ContactAvatar contact={profileToContact(profile)} size="md" />

      <span className="contact-result__body">
        <span className="contact-result__name">{name}</span>
        <span className="contact-result__meta">
          @{profile.username} · <Presence status={profile.status} />
        </span>
        {profile.status_message && (
          <span className="contact-result__note">
            {profile.status_message}
          </span>
        )}
      </span>

      <span className="contact-result__actions">
        {isContact ? (
          <span className="contact-result__saved">
            <Check size={14} aria-hidden="true" />
            Agregado
          </span>
        ) : (
          <button
            type="button"
            className="contact-result__add"
            onClick={() => onAdd(profile)}
            disabled={pending}
          >
            {pending ? (
              <LoaderCircle
                size={15}
                className="auth-spin"
                aria-hidden="true"
              />
            ) : (
              <UserPlus size={15} aria-hidden="true" />
            )}
            {pending ? 'Agregando' : 'Agregar'}
          </button>
        )}

        <button
          type="button"
          className="contact-result__chat"
          onClick={() => onChat(profile)}
          aria-label={`Abrir chat con ${name}`}
          title={`Abrir chat con ${name}`}
        >
          <MessageCircle size={16} aria-hidden="true" />
        </button>
      </span>
    </li>
  )
}

function SavedContact({ item, onChat }) {
  const { profile } = item
  const name = profile.full_name || `@${profile.username}`

  return (
    <li className="contact-result contact-result--saved">
      <ContactAvatar contact={profileToContact(profile)} size="md" />

      <span className="contact-result__body">
        <span className="contact-result__name">{name}</span>
        <span className="contact-result__meta">
          @{profile.username} · <Presence status={profile.status} />
        </span>
        {profile.status_message && (
          <span className="contact-result__note">
            {profile.status_message}
          </span>
        )}
      </span>

      <button
        type="button"
        className="contact-result__chat"
        onClick={() => onChat(profile)}
        aria-label={`Abrir chat con ${name}`}
        title={`Abrir chat con ${name}`}
      >
        <MessageCircle size={16} aria-hidden="true" />
      </button>
    </li>
  )
}

export default function SupabaseContactPicker({ onClose, onPick }) {
  const { showToast } = useApp()
  const { user } = useAuth()
  const {
    add,
    contacts,
    error: contactsError,
    isContact,
    loading: contactsLoading,
    reload,
  } = useSavedContacts(true)

  const [query, setQuery] = useState('')
  const [search, setSearch] = useState({
    error: '',
    loading: false,
    rows: [],
    term: '',
  })
  const [pendingId, setPendingId] = useState(null)

  const term = normalizeTerm(query)
  const activeSearch = search.term === term ? search : null
  const searching = Boolean(term) && (!activeSearch || activeSearch.loading)
  const results = activeSearch?.rows ?? []
  const searchError = activeSearch?.error ?? ''

  useEffect(() => {
    if (!term) return undefined

    let cancelled = false

    const timer = window.setTimeout(async () => {
      setSearch({ error: '', loading: true, rows: [], term })

      try {
        const rows = await searchProfilesByUsername(term, {
          excludeId: user?.id,
          limit: 15,
        })

        if (!cancelled) {
          setSearch({ error: '', loading: false, rows, term })
        }
      } catch (searchFailure) {
        if (!cancelled) {
          setSearch({
            error:
              searchFailure?.message ||
              'No pudimos buscar usuarios. Inténtalo de nuevo.',
            loading: false,
            rows: [],
            term,
          })
        }
      }
    }, 350)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [term, user?.id])

  function openChat(profile) {
    onPick?.(profileToContact(profile))
  }

  async function handleAdd(profile) {
    setPendingId(profile.id)

    try {
      const result = await add(profile.id)

      showToast(
        result.duplicate
          ? `@${profile.username} ya está en tus contactos.`
          : `Agregaste a @${profile.username} a tus contactos.`,
      )
    } catch (addError) {
      showToast(
        addError?.message || 'No se pudo agregar el contacto. Inténtalo de nuevo.',
      )
    } finally {
      setPendingId(null)
    }
  }

  return (
    <Sheet
      title="Contactos"
      subtitle="Busca por @usuario y agrégalo a tu lista"
      onClose={onClose}
    >
      <div className="sheet-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar por @usuario o nombre…"
          aria-label="Buscar usuarios por @usuario"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck="false"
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
        {term ? (
          <section className="sheet-groups" aria-label="Resultados de búsqueda">
            <p className="sheet-list-label">
              Resultados para @{term}
              {searching ? ' · buscando…' : ''}
            </p>

            {searchError ? (
              <div className="sheet-empty">
                <Search size={26} aria-hidden="true" />
                <h3>No se pudo buscar</h3>
                <p>{searchError}</p>
              </div>
            ) : searching && results.length === 0 ? (
              <div className="contacts-loading">
                <LoaderCircle
                  size={18}
                  className="auth-spin"
                  aria-hidden="true"
                />
                Buscando usuarios…
              </div>
            ) : results.length === 0 ? (
              <div className="sheet-empty">
                <Search size={26} aria-hidden="true" />
                <h3>Sin resultados</h3>
                <p>
                  No encontramos a nadie con @{term}. Revisa el nombre de
                  usuario e inténtalo otra vez.
                </p>
              </div>
            ) : (
              <ul className="sheet-list">
                {results.map((profile) => (
                  <SearchResult
                    key={profile.id}
                    profile={profile}
                    isContact={isContact(profile.id)}
                    pending={pendingId === profile.id}
                    onAdd={handleAdd}
                    onChat={openChat}
                  />
                ))}
              </ul>
            )}
          </section>
        ) : (
          <section className="sheet-groups" aria-label="Tus contactos">
            <div className="contacts-head">
              <p className="sheet-list-label">
                <Users size={13} aria-hidden="true" />
                Tus contactos · {contacts.length}
              </p>
              <button
                type="button"
                className="contacts-refresh"
                onClick={reload}
                disabled={contactsLoading}
                aria-label="Actualizar contactos"
              >
                <RefreshCw
                  size={14}
                  className={contactsLoading ? 'auth-spin' : undefined}
                  aria-hidden="true"
                />
              </button>
            </div>

            {contactsError ? (
              <div className="sheet-empty">
                <Users size={26} aria-hidden="true" />
                <h3>No se pudo cargar la lista</h3>
                <p>{contactsError}</p>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={reload}
                >
                  Reintentar
                </button>
              </div>
            ) : contactsLoading && contacts.length === 0 ? (
              <div className="contacts-loading">
                <LoaderCircle
                  size={18}
                  className="auth-spin"
                  aria-hidden="true"
                />
                Cargando contactos…
              </div>
            ) : contacts.length === 0 ? (
              <div className="sheet-empty">
                <UserPlus size={26} aria-hidden="true" />
                <h3>Todavía no tienes contactos</h3>
                <p>
                  Escribe un @usuario arriba para encontrarlo y agregarlo a tu
                  lista.
                </p>
              </div>
            ) : (
              <ul className="sheet-list">
                {contacts.map((item) => (
                  <SavedContact
                    key={item.id}
                    item={item}
                    onChat={openChat}
                  />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </Sheet>
  )
}
