import { useEffect, useMemo, useState } from 'react'
import {
  Ban,
  Check,
  Clock,
  LoaderCircle,
  MessageCircle,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/auth'
import { useLongPress } from '../hooks/useLongPress'
import { mapProfileToContact } from '../services/messaging'
import {
  normalizeTerm,
  searchProfilesByUsername,
} from '../services/social'
import {
  effectivePresenceState,
  presenceDotClass,
  presencePriority,
  presenceStateLabel,
  presenceStateLongLabel,
} from '../utils/presence'
import ContactAvatar from './ContactAvatar'
import Sheet from './Sheet'

const SEARCH_STORAGE_KEY = 'fiun-contacts-search'

function readStoredQuery() {
  try {
    return window.sessionStorage.getItem(SEARCH_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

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

function profilePresence(profile) {
  return effectivePresenceState(
    profile?.presence_state,
    profile?.last_seen_at,
  )
}

function Presence({ profile }) {
  const presence = profilePresence(profile)
  return (
    <span
      className={`contact-presence contact-presence--${presence}`}
      title={presenceStateLongLabel(presence)}
    >
      <span
        className={`presence-dot ${presenceDotClass(presence)}`}
        aria-hidden="true"
      />
      {presenceStateLabel(presence)}
    </span>
  )
}

function SearchResult({
  profile,
  state,
  requestId,
  pending,
  pendingRequest,
  blocked,
  onFollow,
  onAccept,
  onChat,
  onLongPress,
}) {
  const { isPressing, handlers } = useLongPress(() =>
    onLongPress?.(profileToContact(profile)),
  )
  const name = profile.full_name || `@${profile.username}`

  return (
    <li
      className={`contact-result ${isPressing ? 'is-pressing' : ''}`.trim()}
    >
      <div className="contact-result__person" {...handlers}>
        <ContactAvatar contact={profileToContact(profile)} size="md" />

        <span className="contact-result__body">
          <span className="contact-result__name">{name}</span>
          <span className="contact-result__meta">
            @{profile.username} · <Presence profile={profile} />
          </span>
          {profile.status_message && (
            <span className="contact-result__note">
              {profile.status_message}
            </span>
          )}
        </span>
      </div>

      <span className="contact-result__actions">
        {blocked ? (
          <span className="contact-result__blocked">
            <Ban size={14} aria-hidden="true" />
            Bloqueado
          </span>
        ) : state === 'accepted' ? (
          <span className="contact-result__saved">
            <Check size={14} aria-hidden="true" />
            Siguiendo
          </span>
        ) : state === 'pending_out' ? (
          <span className="contact-result__pending">
            <Clock size={14} aria-hidden="true" />
            Solicitado
          </span>
        ) : state === 'pending_in' ? (
          <button
            type="button"
            className="contact-result__accept"
            onClick={() => onAccept(requestId)}
            disabled={pendingRequest}
          >
            {pendingRequest ? (
              <LoaderCircle
                size={15}
                className="auth-spin"
                aria-hidden="true"
              />
            ) : (
              <UserCheck size={15} aria-hidden="true" />
            )}
            {pendingRequest ? 'Aceptando' : 'Aceptar'}
          </button>
        ) : (
          <button
            type="button"
            className="contact-result__add"
            onClick={() => onFollow(profile)}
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
            {pending ? 'Enviando' : 'Seguir'}
          </button>
        )}

        {!blocked && (
          <button
            type="button"
            className="contact-result__chat"
            onClick={() => onChat(profile)}
            aria-label={`Abrir chat con ${name}`}
            title={`Abrir chat con ${name}`}
          >
            <MessageCircle size={16} aria-hidden="true" />
          </button>
        )}
      </span>
    </li>
  )
}

function SavedContact({ profile, onChat, onLongPress }) {
  const { isPressing, handlers } = useLongPress(() =>
    onLongPress?.(profileToContact(profile)),
  )
  const name = profile.full_name || `@${profile.username}`

  return (
    <li
      className={`contact-result contact-result--saved ${
        isPressing ? 'is-pressing' : ''
      }`.trim()}
    >
      <div className="contact-result__person" {...handlers}>
        <ContactAvatar contact={profileToContact(profile)} size="md" />

        <span className="contact-result__body">
          <span className="contact-result__name">{name}</span>
          <span className="contact-result__meta">
            @{profile.username} · <Presence profile={profile} />
          </span>
          {profile.status_message && (
            <span className="contact-result__note">
              {profile.status_message}
            </span>
          )}
        </span>
      </div>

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

function FollowRequestRow({
  request,
  pending,
  onAccept,
  onReject,
}) {
  const profile = request.profile
  const name =
    profile?.full_name?.trim() ||
    (profile?.username ? `@${profile.username}` : 'Alguien')

  return (
    <li className="follow-request">
      <ContactAvatar contact={profileToContact(profile)} size="md" />

      <span className="follow-request__body">
        <span className="follow-request__name">{name}</span>
        <span className="follow-request__note">
          quiere seguirte y ver tus estados
        </span>
      </span>

      <span className="follow-request__actions">
        <button
          type="button"
          className="follow-request__accept"
          onClick={() => onAccept(request.id)}
          disabled={pending}
        >
          {pending ? (
            <LoaderCircle
              size={14}
              className="auth-spin"
              aria-hidden="true"
            />
          ) : (
            <Check size={14} aria-hidden="true" />
          )}
          Aceptar
        </button>
        <button
          type="button"
          className="follow-request__reject"
          onClick={() => onReject(request.id)}
          disabled={pending}
          aria-label={`Rechazar la solicitud de ${name}`}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </span>
    </li>
  )
}

export default function SupabaseContactPicker({
  onClose,
  onPick,
  onContactLongPress,
}) {
  const {
    acceptFollowRequest,
    followContacts,
    followRequests,
    followStates,
    followUser,
    isBlocked,
    refreshFollows,
    rejectFollowRequest,
    showToast,
  } = useApp()
  const { user } = useAuth()

  const [query, setQuery] = useState(readStoredQuery)
  const [search, setSearch] = useState({
    error: '',
    loading: false,
    rows: [],
    term: '',
  })
  const [pendingFollowId, setPendingFollowId] = useState(null)
  const [pendingRequestId, setPendingRequestId] = useState(null)
  const [refreshing, setRefreshing] = useState(true)

  useEffect(() => {
    try {
      if (query) window.sessionStorage.setItem(SEARCH_STORAGE_KEY, query)
      else window.sessionStorage.removeItem(SEARCH_STORAGE_KEY)
    } catch {
      // El almacenamiento puede no estar disponible.
    }
  }, [query])

  useEffect(() => {
    let cancelled = false

    refreshFollows().finally(() => {
      if (!cancelled) setRefreshing(false)
    })

    return () => {
      cancelled = true
    }
  }, [refreshFollows])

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

  const savedContacts = useMemo(
    () =>
      [...followContacts].sort(
        (first, second) =>
          presencePriority(profilePresence(second)) -
            presencePriority(profilePresence(first)) ||
          (first.full_name || first.username || '').localeCompare(
            second.full_name || second.username || '',
            'es',
          ),
      ),
    [followContacts],
  )

  function openChat(profile) {
    onPick?.(profileToContact(profile))
  }

  function stateOf(profileId) {
    return followStates.get(profileId)?.state ?? 'none'
  }

  function requestIdOf(profileId) {
    return followStates.get(profileId)?.requestId ?? null
  }

  async function handleFollow(profile) {
    setPendingFollowId(profile.id)

    try {
      await followUser(profile.id)
    } catch (followError) {
      showToast(
        followError?.message ||
          'No se pudo enviar la solicitud. Inténtalo de nuevo.',
      )
    } finally {
      setPendingFollowId(null)
    }
  }

  async function handleAccept(requestId) {
    setPendingRequestId(requestId)

    try {
      await acceptFollowRequest(requestId)
    } finally {
      setPendingRequestId(null)
    }
  }

  async function handleReject(requestId) {
    setPendingRequestId(requestId)

    try {
      await rejectFollowRequest(requestId)
    } finally {
      setPendingRequestId(null)
    }
  }

  return (
    <Sheet
      title="Contactos"
      subtitle="Busca por @usuario y pide seguir para chatear"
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
                    state={stateOf(profile.id)}
                    requestId={requestIdOf(profile.id)}
                    pending={pendingFollowId === profile.id}
                    pendingRequest={
                      pendingRequestId === requestIdOf(profile.id) &&
                      Boolean(requestIdOf(profile.id))
                    }
                    blocked={isBlocked(profile.id)}
                    onFollow={handleFollow}
                    onAccept={handleAccept}
                    onChat={openChat}
                    onLongPress={onContactLongPress}
                  />
                ))}
              </ul>
            )}
          </section>
        ) : (
          <section className="sheet-groups" aria-label="Tus contactos">
            {followRequests.length > 0 && (
              <div className="follow-requests">
                <p className="sheet-list-label">
                  <UserPlus size={13} aria-hidden="true" />
                  Solicitudes · {followRequests.length}
                </p>

                <ul className="sheet-list">
                  {followRequests.map((request) => (
                    <FollowRequestRow
                      key={request.id}
                      request={request}
                      pending={pendingRequestId === request.id}
                      onAccept={handleAccept}
                      onReject={handleReject}
                    />
                  ))}
                </ul>
              </div>
            )}

            <div className="contacts-head">
              <p className="sheet-list-label">
                <Users size={13} aria-hidden="true" />
                Siguiendo · {savedContacts.length}
              </p>
              <button
                type="button"
                className="contacts-refresh"
                onClick={() => {
                  setRefreshing(true)
                  refreshFollows().finally(() => setRefreshing(false))
                }}
                disabled={refreshing}
                aria-label="Actualizar contactos"
              >
                <RefreshCw
                  size={14}
                  className={refreshing ? 'auth-spin' : undefined}
                  aria-hidden="true"
                />
              </button>
            </div>

            {savedContacts.length === 0 ? (
              <div className="sheet-empty">
                <UserPlus size={26} aria-hidden="true" />
                <h3>Todavía no sigues a nadie</h3>
                <p>
                  Escribe un @usuario arriba para enviarle una solicitud. Cuando
                  la acepte, podrán chatear, enviarse zumbidos y ver sus
                  estados.
                </p>
              </div>
            ) : (
              <ul className="sheet-list">
                {savedContacts.map((profile) => (
                  <SavedContact
                    key={profile.id}
                    profile={profile}
                    onChat={openChat}
                    onLongPress={onContactLongPress}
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
