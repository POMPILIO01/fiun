import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react'
import { PASSWORD_MASK } from '../config/admin'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/auth'
import {
  deleteAdminErrorReport,
  deleteAdminUser,
  fetchAdminErrorReports,
  fetchAdminUsers,
  updateAdminUser,
} from '../services/admin'
import Sheet from './Sheet'
import UserAvatar from './UserAvatar'
import '../styles/admin.css'

const STATUS_OPTIONS = [
  { value: 'online', label: 'En línea' },
  { value: 'ausente', label: 'Ausente' },
  { value: 'ocupado', label: 'Ocupado' },
]

const USERNAME_PATTERN = /^[a-z0-9._]{3,20}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isBannedNow(user) {
  const until = user?.banned_until ? new Date(user.banned_until).getTime() : 0
  return Number.isFinite(until) && until > Date.now()
}

function formatDate(value) {
  if (!value) return 'Sin registro'

  try {
    return new Intl.DateTimeFormat('es', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(value))
  } catch {
    return 'Sin registro'
  }
}

function formatDateTime(value) {
  if (!value) return 'Sin fecha'

  try {
    return new Intl.DateTimeFormat('es', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return 'Sin fecha'
  }
}

const ERROR_SOURCE_LABELS = {
  native_crash: 'Crash nativo',
  native_background: 'Fondo nativo',
  native: 'Nativo',
  javascript: 'JavaScript',
  promise: 'Promesa',
  react: 'React',
}

function errorSourceLabel(source) {
  const key = String(source || '').trim().toLowerCase()
  return ERROR_SOURCE_LABELS[key] || String(source || 'Error')
}

function displayName(user) {
  return user?.full_name?.trim() || user?.username || user?.email || 'Usuario'
}

export default function AdminPanel({ onClose }) {
  const { showToast } = useApp()
  const { refreshProfile, user: authUser } = useAuth()
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [view, setView] = useState('list')
  const [selectedId, setSelectedId] = useState(null)
  const [draft, setDraft] = useState(null)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [errorReports, setErrorReports] = useState([])
  const [errorsLoading, setErrorsLoading] = useState(true)
  const [errorsError, setErrorsError] = useState('')
  const [expandedErrorId, setExpandedErrorId] = useState(null)
  const [confirmErrorId, setConfirmErrorId] = useState(null)
  const [deletingErrorId, setDeletingErrorId] = useState(null)

  const loadUsers = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true)
    setError('')

    try {
      const rows = await fetchAdminUsers()
      setUsers(rows)
    } catch (loadError) {
      setError(loadError?.message || 'No se pudo cargar la lista de usuarios.')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  const loadErrors = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setErrorsLoading(true)
    setErrorsError('')

    try {
      const rows = await fetchAdminErrorReports()
      setErrorReports(rows)
    } catch (loadError) {
      setErrorsError(
        loadError?.message || 'No se pudieron cargar los errores de la app.',
      )
    } finally {
      if (!silent) setErrorsLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true

    fetchAdminUsers()
      .then((rows) => {
        if (active) setUsers(rows)
      })
      .catch((loadError) => {
        if (active) {
          setError(loadError?.message || 'No se pudo cargar la lista de usuarios.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true

    fetchAdminErrorReports()
      .then((rows) => {
        if (active) setErrorReports(rows)
      })
      .catch((loadError) => {
        if (active) {
          setErrorsError(
            loadError?.message || 'No se pudieron cargar los errores de la app.',
          )
        }
      })
      .finally(() => {
        if (active) setErrorsLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  const selectedUser = useMemo(
    () => users.find((user) => user.id === selectedId) ?? null,
    [selectedId, users],
  )

  const orderedUsers = useMemo(() => {
    return [...users].sort((first, second) => {
      if (Boolean(first.is_admin) !== Boolean(second.is_admin)) {
        return first.is_admin ? -1 : 1
      }

      return (
        new Date(second.created_at ?? 0).getTime() -
        new Date(first.created_at ?? 0).getTime()
      )
    })
  }, [users])

  const filteredUsers = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return orderedUsers

    return orderedUsers.filter((user) =>
      `${user.username ?? ''} ${user.full_name ?? ''} ${user.email ?? ''}`
        .toLowerCase()
        .includes(term),
    )
  }, [orderedUsers, query])

  function openErrors() {
    setView('errors')
    setExpandedErrorId(null)
    setConfirmErrorId(null)
    loadErrors({ silent: errorReports.length > 0 })
  }

  function closeErrors() {
    if (deletingErrorId) return
    setView('list')
    setExpandedErrorId(null)
    setConfirmErrorId(null)
  }

  async function handleDeleteError(errorId) {
    if (!errorId || deletingErrorId) return

    setDeletingErrorId(errorId)

    try {
      await deleteAdminErrorReport(errorId)
      setErrorReports((current) =>
        current.filter((report) => report.id !== errorId),
      )
      setConfirmErrorId(null)
      setExpandedErrorId((current) => (current === errorId ? null : current))
      showToast('Error eliminado.')
    } catch (deleteError) {
      showToast(
        deleteError?.message || 'No se pudo eliminar el error.',
      )
    } finally {
      setDeletingErrorId(null)
    }
  }

  function openUser(user) {
    setSelectedId(user.id)
    setDraft({
      full_name: user.full_name ?? '',
      username: user.username ?? '',
      email: user.email ?? '',
      status: user.status ?? 'online',
      status_message: user.status_message ?? '',
      avatar_url: user.avatar_url ?? '',
      banner_url: user.banner_url ?? '',
      password: '',
      banned: isBannedNow(user),
    })
    setFormError('')
    setConfirmDelete(false)
    setShowPassword(false)
    setView('edit')
  }

  function closeEditor() {
    if (saving || deleting) return
    setView('list')
    setFormError('')
    setConfirmDelete(false)
    setShowPassword(false)
  }

  function updateDraft(field, value) {
    setDraft((current) => (current ? { ...current, [field]: value } : current))
  }

  async function handleSave(event) {
    event.preventDefault()

    if (!draft || !selectedUser) return

    const username = draft.username.trim().toLowerCase()
    const email = draft.email.trim().toLowerCase()
    const fullName = draft.full_name.trim()

    if (!fullName) {
      setFormError('Escribe el nombre completo del usuario.')
      return
    }

    if (!USERNAME_PATTERN.test(username)) {
      setFormError(
        'El nombre de usuario debe tener entre 3 y 20 caracteres y solo puede usar letras minúsculas, números, puntos o guiones bajos.',
      )
      return
    }

    if (!EMAIL_PATTERN.test(email)) {
      setFormError('Escribe un correo electrónico válido.')
      return
    }

    if (
      selectedUser.is_admin &&
      email !== String(selectedUser.email ?? '').toLowerCase()
    ) {
      setFormError(
        'No puedes cambiar el correo de la cuenta administradora: perderías el acceso al panel.',
      )
      return
    }

    if (draft.password && draft.password.length < 8) {
      setFormError('La contraseña nueva debe tener al menos 8 caracteres.')
      return
    }

    setSaving(true)
    setFormError('')

    try {
      await updateAdminUser(selectedUser.id, {
        profile: {
          username,
          full_name: fullName,
          email,
          status: draft.status,
          status_message: draft.status_message.trim() || null,
          avatar_url: draft.avatar_url.trim() || null,
          banner_url: draft.banner_url.trim() || null,
        },
        password: draft.password || undefined,
        banned: selectedUser.is_admin ? undefined : draft.banned,
      })

      await loadUsers({ silent: true })

      if (selectedUser.id === authUser?.id) {
        await refreshProfile()
      }

      showToast('Usuario actualizado correctamente.')
      setView('list')
      setDraft(null)
      setSelectedId(null)
    } catch (saveError) {
      setFormError(
        saveError?.message || 'No se pudo actualizar el usuario.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!selectedUser || selectedUser.is_admin) return

    setDeleting(true)
    setFormError('')

    try {
      await deleteAdminUser(selectedUser.id)
      await loadUsers({ silent: true })
      showToast('Usuario eliminado de Fiun.')
      setView('list')
      setDraft(null)
      setSelectedId(null)
      setConfirmDelete(false)
    } catch (deleteError) {
      setFormError(
        deleteError?.message || 'No se pudo eliminar el usuario.',
      )
    } finally {
      setDeleting(false)
    }
  }

  const title =
    view === 'edit'
      ? 'Editar usuario'
      : view === 'errors'
        ? 'Errores de la app'
        : 'Administración'
  const subtitle =
    view === 'edit'
      ? 'Modifica los datos de esta cuenta'
      : view === 'errors'
        ? 'Reportes automáticos de los dispositivos'
        : 'Usuarios registrados en Fiun'

  function handleSheetBack() {
    if (saving || deleting || deletingErrorId) return
    if (confirmDelete) {
      setConfirmDelete(false)
      return
    }
    if (confirmErrorId) {
      setConfirmErrorId(null)
      return
    }
    if (view === 'edit') {
      closeEditor()
      return
    }
    if (view === 'errors') {
      closeErrors()
      return
    }
    onClose()
  }

  return (
    <Sheet
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      onBack={
        view === 'edit'
          ? closeEditor
          : view === 'errors'
            ? closeErrors
            : undefined
      }
      backHandler={handleSheetBack}
      canBack={() => !saving && !deleting && !deletingErrorId}
      className="sheet--admin"
    >
      <div className="sheet__body admin-panel">
        {view === 'list' ? (
          <>
            <div className="admin-summary">
              <span className="admin-summary__icon" aria-hidden="true">
                <ShieldCheck size={19} />
              </span>
              <div className="admin-summary__copy">
                <strong>{users.length} usuarios registrados</strong>
                <span>Acceso exclusivo de la cuenta administradora.</span>
              </div>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => loadUsers()}
                disabled={loading}
                aria-label="Actualizar lista de usuarios"
                title="Actualizar"
              >
                <RefreshCw
                  size={17}
                  aria-hidden="true"
                  className={loading ? 'is-spinning' : undefined}
                />
              </button>
            </div>

            <button
              type="button"
              className="admin-errors-entry"
              onClick={openErrors}
            >
              <span className="admin-errors-entry__icon" aria-hidden="true">
                <AlertTriangle size={18} />
              </span>
              <span className="admin-errors-entry__copy">
                <strong>Errores de la app</strong>
                <span>
                  {errorsLoading
                    ? 'Cargando reportes…'
                    : errorsError
                      ? 'No se pudieron cargar los reportes.'
                      : errorReports.length === 0
                        ? 'Sin errores registrados.'
                        : `${errorReports.length} ${
                            errorReports.length === 1
                              ? 'error registrado'
                              : 'errores registrados'
                          } · revisa y elimina los ya solucionados.`}
                </span>
              </span>
              {!errorsLoading && !errorsError && errorReports.length > 0 && (
                <span className="admin-errors-entry__count">
                  {errorReports.length}
                </span>
              )}
              <ChevronRight size={17} aria-hidden="true" />
            </button>

            <label className="admin-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar por usuario, nombre o correo"
                aria-label="Buscar usuarios"
              />
            </label>

            {loading ? (
              <div className="admin-state" role="status">
                <LoaderCircle size={22} className="is-spinning" aria-hidden="true" />
                <span>Cargando usuarios…</span>
              </div>
            ) : error ? (
              <div className="admin-state admin-state--error" role="alert">
                <AlertTriangle size={22} aria-hidden="true" />
                <p>{error}</p>
                <button type="button" className="admin-link" onClick={() => loadUsers()}>
                  Reintentar
                </button>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="admin-state">
                <UserRound size={22} aria-hidden="true" />
                <p>
                  {query
                    ? 'No hay usuarios que coincidan con la búsqueda.'
                    : 'Todavía no hay usuarios registrados.'}
                </p>
              </div>
            ) : (
              <ul className="admin-user-list">
                {filteredUsers.map((user) => {
                  const suspended = isBannedNow(user)

                  return (
                    <li key={user.id}>
                      <button
                        type="button"
                        className="admin-user"
                        onClick={() => openUser(user)}
                      >
                        <UserAvatar
                          name={displayName(user)}
                          size="md"
                          className="admin-user__avatar"
                        />

                        <span className="admin-user__body">
                          <span className="admin-user__top">
                            <span className="admin-user__username">
                              @{user.username || 'sin_usuario'}
                            </span>
                            {user.is_admin && (
                              <span className="admin-chip admin-chip--admin">
                                <Crown size={11} aria-hidden="true" />
                                Admin
                              </span>
                            )}
                            {suspended && (
                              <span className="admin-chip admin-chip--danger">
                                <Ban size={11} aria-hidden="true" />
                                Suspendido
                              </span>
                            )}
                          </span>

                          <span className="admin-user__name">
                            {user.full_name || 'Sin nombre'}
                          </span>
                          <span className="admin-user__email">
                            {user.email || 'Sin correo'}
                          </span>
                          <span className="admin-user__password">
                            <KeyRound size={12} aria-hidden="true" />
                            <span>{PASSWORD_MASK}</span>
                            <em>protegida</em>
                          </span>
                        </span>

                        <span className="admin-user__meta">
                          <span
                            className={`admin-presence admin-presence--${
                              user.status || 'online'
                            }`}
                          >
                            {STATUS_OPTIONS.find(
                              (option) => option.value === user.status,
                            )?.label ?? 'En línea'}
                          </span>
                          <span>Desde {formatDate(user.created_at)}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}

            <p className="admin-note">
              Supabase cifra las contraseñas y no permite leerlas. Desde la ficha
              de cada usuario puedes asignar una nueva.
            </p>
          </>
        ) : view === 'errors' ? (
          <>
            <div className="admin-summary admin-summary--errors">
              <span className="admin-summary__icon admin-summary__icon--danger" aria-hidden="true">
                <AlertTriangle size={19} />
              </span>
              <div className="admin-summary__copy">
                <strong>
                  {errorReports.length}{' '}
                  {errorReports.length === 1
                    ? 'error registrado'
                    : 'errores registrados'}
                </strong>
                <span>
                  Toca un error para ver el detalle completo y eliminarlo cuando
                  ya esté solucionado.
                </span>
              </div>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => loadErrors()}
                disabled={errorsLoading}
                aria-label="Actualizar errores"
                title="Actualizar"
              >
                <RefreshCw
                  size={17}
                  aria-hidden="true"
                  className={errorsLoading ? 'is-spinning' : undefined}
                />
              </button>
            </div>

            {errorsLoading ? (
              <div className="admin-state" role="status">
                <LoaderCircle
                  size={22}
                  className="is-spinning"
                  aria-hidden="true"
                />
                <span>Cargando errores…</span>
              </div>
            ) : errorsError ? (
              <div className="admin-state admin-state--error" role="alert">
                <AlertTriangle size={22} aria-hidden="true" />
                <p>{errorsError}</p>
                <button
                  type="button"
                  className="admin-link"
                  onClick={() => loadErrors()}
                >
                  Reintentar
                </button>
              </div>
            ) : errorReports.length === 0 ? (
              <div className="admin-state">
                <ShieldCheck size={22} aria-hidden="true" />
                <p>No hay errores registrados en este momento.</p>
              </div>
            ) : (
              <ul className="admin-error-list">
                {errorReports.map((report) => {
                  const expanded = expandedErrorId === report.id
                  const confirming = confirmErrorId === report.id
                  const removing = deletingErrorId === report.id
                  const platformLabel =
                    report.platform === 'android'
                      ? 'Android'
                      : report.platform === 'web'
                        ? 'Web'
                        : report.platform || 'App'

                  return (
                    <li
                      key={report.id}
                      className={`admin-error-card ${
                        expanded ? 'is-open' : ''
                      }`.trim()}
                    >
                      <button
                        type="button"
                        className="admin-error-card__toggle"
                        onClick={() => {
                          setExpandedErrorId(expanded ? null : report.id)
                          setConfirmErrorId(null)
                        }}
                        aria-expanded={expanded}
                      >
                        <span
                          className="admin-error-card__icon"
                          aria-hidden="true"
                        >
                          <AlertTriangle size={16} />
                        </span>
                        <span className="admin-error-card__body">
                          <strong className="admin-error-card__message">
                            {report.message || 'Error desconocido'}
                          </strong>
                          <span className="admin-error-card__meta">
                            <span className="admin-error-card__badge">
                              {errorSourceLabel(report.source)}
                            </span>
                            <span>{platformLabel}</span>
                            <span>v{report.app_version || '—'}</span>
                            <span>{formatDateTime(report.created_at)}</span>
                          </span>
                          <span className="admin-error-card__device">
                            {report.device || 'Dispositivo desconocido'}
                          </span>
                        </span>
                        <ChevronDown
                          size={18}
                          aria-hidden="true"
                          className="admin-error-card__chevron"
                        />
                      </button>

                      {expanded && (
                        <div className="admin-error-card__details">
                          <dl className="admin-error-details">
                            <div>
                              <dt>Usuario</dt>
                              <dd>
                                {report.username
                                  ? `@${report.username}`
                                  : report.user_id || 'Sin sesión'}
                              </dd>
                            </div>
                            <div>
                              <dt>Contexto</dt>
                              <dd>{report.context || '—'}</dd>
                            </div>
                            <div>
                              <dt>Dispositivo</dt>
                              <dd>{report.device || '—'}</dd>
                            </div>
                            <div>
                              <dt>Versión</dt>
                              <dd>{report.app_version || '—'}</dd>
                            </div>
                          </dl>

                          {report.stack ? (
                            <pre className="admin-error-stack">
                              {report.stack}
                            </pre>
                          ) : (
                            <p className="admin-error-empty-stack">
                              Sin stack trace registrado.
                            </p>
                          )}

                          {confirming ? (
                            <div className="admin-error-confirm">
                              <p>
                                ¿Eliminar este error? Esta acción no se puede
                                deshacer.
                              </p>
                              <div>
                                <button
                                  type="button"
                                  className="admin-danger__delete"
                                  onClick={() => handleDeleteError(report.id)}
                                  disabled={removing}
                                >
                                  {removing && (
                                    <LoaderCircle
                                      size={15}
                                      className="is-spinning"
                                      aria-hidden="true"
                                    />
                                  )}
                                  {removing ? 'Eliminando…' : 'Sí, eliminar'}
                                </button>
                                <button
                                  type="button"
                                  className="admin-secondary"
                                  onClick={() => setConfirmErrorId(null)}
                                  disabled={removing}
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="admin-error-delete"
                              onClick={() => setConfirmErrorId(report.id)}
                              disabled={removing}
                            >
                              <Trash2 size={15} aria-hidden="true" />
                              Eliminar error
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}

            <p className="admin-note">
              Los errores llegan automáticamente desde los dispositivos y se
              guardan en Supabase. Elimínalos cuando ya estén corregidos.
            </p>
          </>
        ) : selectedUser && draft ? (
          <form className="admin-editor" onSubmit={handleSave}>
            <div className="admin-editor__hero">
              <UserAvatar
                name={draft.full_name.trim() || displayName(selectedUser)}
                size="md"
              />
              <div>
                <strong>
                  {draft.full_name.trim() || displayName(selectedUser)}
                </strong>
                <span>@{draft.username || 'sin_usuario'}</span>
                {selectedUser.is_admin && (
                  <span className="admin-chip admin-chip--admin">
                    <Crown size={11} aria-hidden="true" />
                    Administrador
                  </span>
                )}
              </div>
            </div>

            {formError && (
              <div className="admin-alert" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <div className="admin-fields">
              <label className="admin-field">
                <span className="admin-field__label">Nombre completo</span>
                <input
                  type="text"
                  value={draft.full_name}
                  onChange={(event) => updateDraft('full_name', event.target.value)}
                  maxLength={60}
                  autoComplete="off"
                />
              </label>

              <label className="admin-field">
                <span className="admin-field__label">Nombre de usuario</span>
                <span className="admin-field__prefix">
                  <span aria-hidden="true">@</span>
                  <input
                    type="text"
                    value={draft.username}
                    onChange={(event) =>
                      updateDraft('username', event.target.value.toLowerCase())
                    }
                    maxLength={20}
                    autoCapitalize="none"
                    autoComplete="off"
                    spellCheck="false"
                  />
                </span>
              </label>

              <label className="admin-field">
                <span className="admin-field__label">Correo electrónico</span>
                <input
                  type="email"
                  value={draft.email}
                  onChange={(event) => updateDraft('email', event.target.value)}
                  disabled={selectedUser.is_admin}
                  autoComplete="off"
                  spellCheck="false"
                />
                {selectedUser.is_admin && (
                  <small className="admin-field__hint">
                    El correo de la administradora no se puede cambiar desde aquí.
                  </small>
                )}
              </label>

              <label className="admin-field">
                <span className="admin-field__label">Estado</span>
                <select
                  value={draft.status}
                  onChange={(event) => updateDraft('status', event.target.value)}
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="admin-field">
                <span className="admin-field__label">Mensaje de estado</span>
                <input
                  type="text"
                  value={draft.status_message}
                  onChange={(event) =>
                    updateDraft('status_message', event.target.value)
                  }
                  maxLength={140}
                  autoComplete="off"
                />
              </label>

              <label className="admin-field">
                <span className="admin-field__label">Foto de perfil (URL)</span>
                <input
                  type="url"
                  value={draft.avatar_url}
                  onChange={(event) => updateDraft('avatar_url', event.target.value)}
                  placeholder="https://…"
                  autoComplete="off"
                  spellCheck="false"
                />
              </label>

              <label className="admin-field">
                <span className="admin-field__label">Portada (URL)</span>
                <input
                  type="url"
                  value={draft.banner_url}
                  onChange={(event) => updateDraft('banner_url', event.target.value)}
                  placeholder="https://…"
                  autoComplete="off"
                  spellCheck="false"
                />
              </label>

              <label className="admin-field">
                <span className="admin-field__label">
                  Contraseña actual: <strong>{PASSWORD_MASK}</strong>
                </span>
                <span className="admin-field__password">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={draft.password}
                    onChange={(event) => updateDraft('password', event.target.value)}
                    placeholder="Escribe una contraseña nueva"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    aria-label={
                      showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                    }
                  >
                    {showPassword ? (
                      <EyeOff size={17} aria-hidden="true" />
                    ) : (
                      <Eye size={17} aria-hidden="true" />
                    )}
                  </button>
                </span>
                <small className="admin-field__hint">
                  Déjala vacía para conservar la contraseña actual. Mínimo 8
                  caracteres.
                </small>
              </label>

              <label
                className={`admin-toggle ${
                  selectedUser.is_admin ? 'admin-toggle--disabled' : ''
                }`.trim()}
              >
                <input
                  type="checkbox"
                  checked={draft.banned}
                  onChange={(event) => updateDraft('banned', event.target.checked)}
                  disabled={selectedUser.is_admin}
                />
                <span className="admin-toggle__copy">
                  <strong>Suspender cuenta</strong>
                  <small>
                    {selectedUser.is_admin
                      ? 'La cuenta administradora no se puede suspender.'
                      : 'No podrá iniciar sesión hasta que la reactives.'}
                  </small>
                </span>
              </label>
            </div>

            <div className="admin-editor__actions">
              <button
                type="submit"
                className="admin-primary"
                disabled={saving || deleting}
              >
                {saving ? (
                  <LoaderCircle size={17} className="is-spinning" aria-hidden="true" />
                ) : (
                  <Check size={17} aria-hidden="true" />
                )}
                {saving ? 'Guardando…' : 'Guardar cambios'}
              </button>
              <button
                type="button"
                className="admin-secondary"
                onClick={closeEditor}
                disabled={saving || deleting}
              >
                Cancelar
              </button>
            </div>

            {!selectedUser.is_admin && (
              <div className="admin-danger">
                <div className="admin-danger__head">
                  <span className="admin-danger__icon" aria-hidden="true">
                    <Trash2 size={17} />
                  </span>
                  <div>
                    <strong>Eliminar usuario</strong>
                    <span>Borra la cuenta y todos sus datos de Fiun.</span>
                  </div>
                </div>

                {confirmDelete ? (
                  <div className="admin-danger__confirm">
                    <p>¿Seguro que quieres eliminar esta cuenta? No se puede deshacer.</p>
                    <div>
                      <button
                        type="button"
                        className="admin-danger__delete"
                        onClick={handleDelete}
                        disabled={deleting}
                      >
                        {deleting && (
                          <LoaderCircle
                            size={15}
                            className="is-spinning"
                            aria-hidden="true"
                          />
                        )}
                        {deleting ? 'Eliminando…' : 'Sí, eliminar'}
                      </button>
                      <button
                        type="button"
                        className="admin-secondary"
                        onClick={() => setConfirmDelete(false)}
                        disabled={deleting}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="admin-danger__trigger"
                    onClick={() => setConfirmDelete(true)}
                    disabled={saving || deleting}
                  >
                    Eliminar cuenta
                  </button>
                )}
              </div>
            )}
          </form>
        ) : (
          <div className="admin-state" role="status">
            <LoaderCircle size={22} className="is-spinning" aria-hidden="true" />
            <span>Cargando usuario…</span>
          </div>
        )}
      </div>
    </Sheet>
  )
}
