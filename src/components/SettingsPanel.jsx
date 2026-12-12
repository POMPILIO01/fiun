import { useState } from 'react'
import {
  AtSign,
  BatteryCharging,
  BellRing,
  Camera,
  CheckCircle2,
  ChevronRight,
  ImagePlus,
  Layers,
  LoaderCircle,
  ShieldCheck,
  Smartphone,
  UserRound,
} from 'lucide-react'
import {
  PROFILE_EMAIL_MAX_LENGTH,
  PROFILE_NAME_MAX_LENGTH,
  PROFILE_PHRASE_MAX_LENGTH,
} from '../config/profile'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/auth'
import { useSavedContacts } from '../hooks/useSavedContacts'
import {
  getPriorityStatus,
  isNativeApp,
  requestBatteryOptimization,
  requestFullScreenIntent,
  requestNotificationPermission,
  requestOverlayPermission,
  setPriorityService,
} from '../services/nativeAlerts'
import {
  PRESENCE_OPTIONS,
  presenceDotClass,
  presenceLabel,
  updateOwnProfile,
  uploadAvatar,
  uploadProfileImage,
} from '../services/social'
import {
  createBannerImage,
  cropProfilePhoto,
  PROFILE_PHOTO_SIZE,
  readImageFile,
  shouldCropProfilePhoto,
} from '../utils/images'
import ContactAvatar from './ContactAvatar'
import ImageCropDialog from './ImageCropDialog'
import ProfileCover from './ProfileCover'
import Sheet from './Sheet'

const SHEET_COPY = {
  menu: {
    title: 'Configuración',
    subtitle: 'Tu cuenta y preferencias',
  },
  profile: {
    title: 'Perfil',
    subtitle: 'Tus datos personales',
  },
  account: {
    title: 'Tu cuenta',
    subtitle: 'Perfil real, estado y contactos',
  },
  priority: {
    title: 'Prioridad y zumbidos',
    subtitle: 'Notificaciones, batería y permisos de Android',
  },
}

function PriorityRow({
  icon: Icon,
  title,
  description,
  enabled,
  onAction,
  busy,
}) {
  return (
    <li className={`priority-row ${enabled ? 'is-enabled' : ''}`}>
      <span className="priority-row__icon" aria-hidden="true">
        <Icon size={17} />
      </span>

      <span className="priority-row__body">
        <strong>{title}</strong>
        <span>{description}</span>
      </span>

      {enabled ? (
        <span className="priority-row__state">
          <CheckCircle2 size={15} aria-hidden="true" />
          Activo
        </span>
      ) : (
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={onAction}
          disabled={busy}
        >
          Permitir
        </button>
      )}
    </li>
  )
}

export default function SettingsPanel({ onClose }) {
  const { currentUser, showToast, updateProfile } = useApp()
  const { isDev, profile, refreshProfile, user } = useAuth()
  const savedContacts = useSavedContacts(!isDev)
  const [view, setView] = useState('menu')
  const [busyField, setBusyField] = useState(null)
  const [draft, setDraft] = useState({
    nombre: currentUser.nombre,
    email: currentUser.email,
    phrase: currentUser.phrase ?? '',
    photo: currentUser.photo ?? '',
    banner: currentUser.banner ?? '',
  })
  const [accountDraft, setAccountDraft] = useState({
    full_name: profile?.full_name ?? '',
    status: profile?.status ?? 'online',
    status_message: profile?.status_message ?? '',
    avatar_url: profile?.avatar_url ?? '',
    banner_url: profile?.banner_url ?? '',
  })
  const [accountSaving, setAccountSaving] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [bannerBusy, setBannerBusy] = useState(false)
  const [cropSource, setCropSource] = useState(null)
  const [cropBusy, setCropBusy] = useState(false)
  const [priorityStatus, setPriorityStatus] = useState(null)
  const [priorityBusy, setPriorityBusy] = useState(false)
  const isBusy = Boolean(busyField)

  async function refreshPriorityStatus() {
    if (!isNativeApp) return

    const status = await getPriorityStatus()
    setPriorityStatus(status)
  }

  async function handlePriorityPermission(action) {
    if (!isNativeApp || priorityBusy) return

    setPriorityBusy(true)

    try {
      await action()
      await refreshPriorityStatus()
    } finally {
      setPriorityBusy(false)
    }
  }

  async function handlePriorityServiceToggle() {
    if (!isNativeApp || priorityBusy) return

    setPriorityBusy(true)

    try {
      await setPriorityService(!priorityStatus?.service)
      await refreshPriorityStatus()
    } finally {
      setPriorityBusy(false)
    }
  }

  const accountDirty =
    accountDraft.full_name.trim() !== (profile?.full_name ?? '') ||
    accountDraft.status !== (profile?.status ?? 'online') ||
    (accountDraft.status_message ?? '') !== (profile?.status_message ?? '') ||
    (accountDraft.avatar_url ?? '') !== (profile?.avatar_url ?? '') ||
    (accountDraft.banner_url ?? '') !== (profile?.banner_url ?? '')

  function updateAccountDraft(patch) {
    setAccountDraft((previous) => ({ ...previous, ...patch }))
  }

  async function handleAccountSubmit(event) {
    event.preventDefault()

    if (!user?.id || accountSaving || !accountDirty) return

    setAccountSaving(true)

    try {
      const row = await updateOwnProfile(user.id, {
        avatar_url: accountDraft.avatar_url,
        banner_url: accountDraft.banner_url,
        full_name: accountDraft.full_name,
        status: accountDraft.status,
        status_message: accountDraft.status_message,
      })

      if (row) {
        setAccountDraft({
          avatar_url: row.avatar_url ?? '',
          banner_url: row.banner_url ?? '',
          full_name: row.full_name ?? '',
          status: row.status ?? 'online',
          status_message: row.status_message ?? '',
        })
      }

      await refreshProfile()
      showToast('Tu perfil se actualizó correctamente.')
    } catch (error) {
      showToast(error?.message || 'No se pudo guardar tu perfil.')
    } finally {
      setAccountSaving(false)
    }
  }

  async function handleAccountAvatar(event) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file || !user?.id || avatarBusy) return

    setAvatarBusy(true)

    try {
      const source = await readImageFile(file)
      const side = Math.min(source.width, source.height)
      const dataUrl = cropProfilePhoto(
        source.image,
        {
          x: (source.width - side) / 2,
          y: (source.height - side) / 2,
          width: side,
          height: side,
        },
        { size: PROFILE_PHOTO_SIZE },
      )

      const url = await uploadAvatar(user.id, dataUrl)

      setAccountDraft((previous) => ({ ...previous, avatar_url: url }))
      showToast('Foto lista. Pulsa Guardar cambios para aplicarla.')
    } catch (error) {
      showToast(error?.message || 'No se pudo subir la foto de perfil.')
    } finally {
      setAvatarBusy(false)
    }
  }

  async function handleAccountBanner(event) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file || !user?.id || bannerBusy) return

    setBannerBusy(true)

    try {
      const source = await readImageFile(file)
      const dataUrl = createBannerImage(source.image)
      const url = await uploadProfileImage(user.id, dataUrl, 'banner')

      setAccountDraft((previous) => ({ ...previous, banner_url: url }))
      showToast('Banner listo. Pulsa Guardar cambios para aplicarlo.')
    } catch (error) {
      showToast(error?.message || 'No se pudo subir el banner.')
    } finally {
      setBannerBusy(false)
    }
  }

  function updateDraft(patch) {
    setDraft((previous) => ({ ...previous, ...patch }))
  }

  function resetDraft() {
    setDraft({
      nombre: currentUser.nombre,
      email: currentUser.email,
      phrase: currentUser.phrase ?? '',
      photo: currentUser.photo ?? '',
      banner: currentUser.banner ?? '',
    })
  }

  async function processBanner(file) {
    setBusyField('banner')

    try {
      const source = await readImageFile(file)

      updateDraft({ banner: createBannerImage(source.image) })
      showToast('Banner actualizado y adaptado a tu perfil.')
    } catch (error) {
      showToast(error?.message || 'No se pudo cargar la imagen.')
    } finally {
      setBusyField(null)
    }
  }

  async function processPhoto(file) {
    setBusyField('photo')

    try {
      const source = await readImageFile(file)

      if (shouldCropProfilePhoto(source.width, source.height)) {
        setCropSource(source)
        return
      }

      const side = Math.min(source.width, source.height)

      updateDraft({
        photo: cropProfilePhoto(source.image, {
          x: (source.width - side) / 2,
          y: (source.height - side) / 2,
          width: side,
          height: side,
        }),
      })
      showToast('Foto de perfil actualizada.')
    } catch (error) {
      showToast(error?.message || 'No se pudo cargar la imagen.')
    } finally {
      setBusyField(null)
    }
  }

  function handleFileInput(event, field) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) return

    if (field === 'banner') processBanner(file)
    else processPhoto(file)
  }

  function handleCropCancel() {
    if (cropBusy) return

    setCropSource(null)
  }

  function handleCropApply(crop) {
    if (!cropSource || cropBusy) return

    setCropBusy(true)

    try {
      updateDraft({
        photo: cropProfilePhoto(cropSource.image, crop, {
          size: PROFILE_PHOTO_SIZE,
        }),
      })
      setCropSource(null)
      showToast('Foto de perfil actualizada.')
    } catch (error) {
      showToast(error?.message || 'No se pudo recortar la imagen.')
    } finally {
      setCropBusy(false)
    }
  }

  const isDirty = ['nombre', 'email', 'phrase', 'photo', 'banner'].some(
    (field) => (draft[field] ?? '') !== (currentUser[field] ?? ''),
  )

  function handleSubmit(event) {
    event.preventDefault()

    if (!draft.nombre.trim()) return
    if (updateProfile(draft)) setView('menu')
  }

  function handleClose() {
    if (isDev && isDirty && draft.nombre.trim()) updateProfile(draft)

    onClose()
  }

  function handleBack() {
    setView('menu')
  }

  function handleCancel() {
    resetDraft()
    setView('menu')
  }

  return (
    <Sheet
      title={SHEET_COPY[view].title}
      subtitle={SHEET_COPY[view].subtitle}
      onClose={handleClose}
      onBack={view === 'menu' ? undefined : handleBack}
      className="sheet--settings"
      escapeDisabled={Boolean(cropSource)}
    >
      <div className="sheet__body customize">
        {view === 'menu' && (
          <div className="customize-menu">
            {!isDev && (
              <button
                type="button"
                className="customize-option"
                onClick={() => setView('account')}
              >
                <span className="customize-option__icon">
                  <AtSign size={19} aria-hidden="true" />
                </span>
                <span className="customize-option__body">
                  <span className="customize-option__title">Cuenta</span>
                  <span className="customize-option__meta">
                    @{profile?.username ?? 'sin usuario'} ·{' '}
                    {presenceLabel(profile?.status)}
                  </span>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}

            {isDev && (
              <button
                type="button"
                className="customize-option"
                onClick={() => setView('profile')}
              >
                <span className="customize-option__icon">
                  <UserRound size={19} aria-hidden="true" />
                </span>
                <span className="customize-option__body">
                  <span className="customize-option__title">Perfil</span>
                  <span className="customize-option__meta">
                    {currentUser.nombre}
                    {currentUser.email ? ` · ${currentUser.email}` : ''}
                  </span>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}

            {isNativeApp && (
              <button
                type="button"
                className="customize-option"
                onClick={() => {
                  setView('priority')
                  refreshPriorityStatus()
                }}
              >
                <span className="customize-option__icon">
                  <ShieldCheck size={19} aria-hidden="true" />
                </span>
                <span className="customize-option__body">
                  <span className="customize-option__title">
                    Prioridad y zumbidos
                  </span>
                  <span className="customize-option__meta">
                    Notificaciones, batería y permisos de Android
                  </span>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {view === 'account' && !isDev && (
          <section
            className="customize-section account-panel"
            aria-label="Tu cuenta de Fiun"
          >
            <div className="account-banner">
              {accountDraft.banner_url ? (
                <img src={accountDraft.banner_url} alt="Tu banner de perfil" />
              ) : (
                <span className="account-banner__empty">
                  Tu banner aparecerá aquí
                </span>
              )}

              <label className="account-banner__upload">
                {bannerBusy ? (
                  <LoaderCircle
                    size={14}
                    className="auth-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <ImagePlus size={14} aria-hidden="true" />
                )}
                <span>
                  {bannerBusy
                    ? 'Subiendo…'
                    : accountDraft.banner_url
                      ? 'Cambiar banner'
                      : 'Agregar banner'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleAccountBanner}
                  disabled={bannerBusy}
                  aria-label="Subir banner de perfil"
                />
              </label>
            </div>

            <div className="account-hero">
              <span className="account-avatar">
                {accountDraft.avatar_url ? (
                  <img src={accountDraft.avatar_url} alt="Tu foto de perfil" />
                ) : (
                  <UserRound size={34} aria-hidden="true" />
                )}

                <label className="account-avatar__upload">
                  <Camera size={13} aria-hidden="true" />
                  <span>{avatarBusy ? 'Subiendo…' : 'Cambiar foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={handleAccountAvatar}
                    disabled={avatarBusy}
                    aria-label="Subir foto de perfil"
                  />
                </label>
              </span>

              <div className="account-identity">
                <strong>
                  {profile?.full_name || accountDraft.full_name || 'Tu perfil'}
                </strong>
                <span>@{profile?.username ?? 'sin.usuario'}</span>
                <span>{user?.email}</span>
                <span
                  className={`account-identity__presence contact-presence contact-presence--${profile?.status ?? 'online'}`}
                >
                  <span
                    className={`presence-dot ${presenceDotClass(
                      profile?.status,
                    )}`}
                    aria-hidden="true"
                  />
                  {presenceLabel(profile?.status)}
                </span>
                {profile?.status_message && (
                  <span className="account-identity__message">
                    “{profile.status_message}”
                  </span>
                )}
              </div>
            </div>

            <form className="profile-form" onSubmit={handleAccountSubmit}>
              <label className="customize-field">
                <span className="customize-field__label">Nombre visible</span>
                <input
                  type="text"
                  value={accountDraft.full_name}
                  maxLength={60}
                  placeholder="Escribe tu nombre"
                  autoComplete="name"
                  onChange={(event) =>
                    updateAccountDraft({ full_name: event.target.value })
                  }
                />
              </label>

              <div className="customize-field">
                <span className="customize-field__label">Estado</span>
                <div
                  className="presence-picker"
                  role="group"
                  aria-label="Elige tu estado"
                >
                  {PRESENCE_OPTIONS.map((option) => {
                    const selected = accountDraft.status === option.value

                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={`presence-option ${
                          selected ? 'is-selected' : ''
                        }`}
                        aria-pressed={selected}
                        onClick={() =>
                          updateAccountDraft({ status: option.value })
                        }
                      >
                        <span
                          className={`presence-dot ${presenceDotClass(
                            option.value,
                          )}`}
                          aria-hidden="true"
                        />
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className="customize-field">
                <span className="customize-field__label">
                  Mensaje personal
                </span>
                <textarea
                  rows={2}
                  value={accountDraft.status_message}
                  maxLength={140}
                  placeholder="¿Qué estás haciendo?"
                  onChange={(event) =>
                    updateAccountDraft({ status_message: event.target.value })
                  }
                />
                <span className="account-counter">
                  {accountDraft.status_message.length}/140
                </span>
              </label>

              <div className="signature-actions">
                <button
                  type="submit"
                  className="btn btn--primary btn--sm"
                  disabled={accountSaving || !accountDirty}
                >
                  {accountSaving ? (
                    <LoaderCircle
                      size={15}
                      className="auth-spin"
                      aria-hidden="true"
                    />
                  ) : null}
                  Guardar cambios
                </button>
              </div>
            </form>

            <section className="account-contacts" aria-label="Tus contactos">
              <div className="account-contacts__head">
                <h3>
                  Tus contactos <span>{savedContacts.contacts.length}</span>
                </h3>
                {savedContacts.loading && (
                  <LoaderCircle
                    size={14}
                    className="auth-spin"
                    aria-hidden="true"
                  />
                )}
              </div>

              {savedContacts.error && (
                <p className="account-contacts__hint">
                  {savedContacts.error}
                </p>
              )}

              {!savedContacts.loading &&
              !savedContacts.error &&
              savedContacts.contacts.length === 0 ? (
                <p className="account-contacts__hint">
                  Todavía no tienes contactos guardados. Usa el buscador por
                  @usuario.
                </p>
              ) : (
                <ul className="account-contacts__list">
                  {savedContacts.contacts.map((item) => {
                    const contact = item.profile
                    const name =
                      contact.full_name ||
                      `@${contact.username}`

                    return (
                      <li key={item.id}>
                        <ContactAvatar
                          contact={{
                            name,
                            photo: contact.avatar_url ?? '',
                            emoji: name.charAt(0).toUpperCase(),
                            accent: '#0b6fd1',
                          }}
                          size="sm"
                        />
                        <span className="account-contacts__body">
                          <strong>{name}</strong>
                          <small>@{contact.username}</small>
                        </span>
                        <span
                          className={`account-contacts__presence presence-dot ${presenceDotClass(
                            contact.status,
                          )}`}
                          aria-label={presenceLabel(contact.status)}
                        />
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </section>
        )}

        {view === 'profile' && (
          <section
            className="customize-section profile-editor"
            aria-label="Editor de perfil"
          >
            <ProfileCover
              profile={draft}
              placeholder
              bannerInputId="profile-banner-input"
              photoInputId="profile-photo-input"
            />

            <div className="profile-editor__body">
              <div className="profile-cover__actions">
                <label className="profile-upload-control">
                  <span
                    className={`btn btn--ghost btn--sm profile-upload ${
                      isBusy ? 'is-disabled' : ''
                    }`}
                    aria-hidden="true"
                  >
                    <ImagePlus size={15} aria-hidden="true" />
                    <span>
                      {busyField === 'banner'
                        ? 'Procesando…'
                        : draft.banner
                          ? 'Cambiar banner'
                          : 'Agregar banner'}
                    </span>
                  </span>
                  <input
                    id="profile-banner-input"
                    type="file"
                    accept="image/*"
                    className="profile-upload-input"
                    onChange={(event) => handleFileInput(event, 'banner')}
                    disabled={isBusy}
                    aria-label={
                      draft.banner ? 'Cambiar banner' : 'Agregar banner'
                    }
                  />
                </label>

                <label className="profile-upload-control">
                  <span
                    className={`btn btn--ghost btn--sm profile-upload ${
                      isBusy ? 'is-disabled' : ''
                    }`}
                    aria-hidden="true"
                  >
                    <ImagePlus size={15} aria-hidden="true" />
                    <span>
                      {busyField === 'photo'
                        ? 'Procesando…'
                        : draft.photo
                          ? 'Cambiar foto'
                          : 'Agregar foto'}
                    </span>
                  </span>
                  <input
                    id="profile-photo-input"
                    type="file"
                    accept="image/*"
                    className="profile-upload-input"
                    onChange={(event) => handleFileInput(event, 'photo')}
                    disabled={isBusy}
                    aria-label={
                      draft.photo ? 'Cambiar foto' : 'Agregar foto'
                    }
                  />
                </label>
              </div>

              <p className="profile-editor__hint">
                Tu banner, foto y frase son tu perfil público. En cada chat
                verás el perfil de la otra persona.
              </p>

              <form className="profile-form" onSubmit={handleSubmit}>
                <label className="customize-field">
                  <span className="customize-field__label">Tu nombre</span>
                  <input
                    type="text"
                    value={draft.nombre}
                    maxLength={PROFILE_NAME_MAX_LENGTH}
                    placeholder="Escribe tu nombre"
                    autoComplete="name"
                    onChange={(event) =>
                      updateDraft({ nombre: event.target.value })
                    }
                  />
                </label>

                <label className="customize-field">
                  <span className="customize-field__label">
                    Correo electrónico
                  </span>
                  <input
                    type="email"
                    value={draft.email}
                    maxLength={PROFILE_EMAIL_MAX_LENGTH}
                    placeholder="tu@correo.com"
                    autoComplete="email"
                    inputMode="email"
                    onChange={(event) =>
                      updateDraft({ email: event.target.value })
                    }
                  />
                </label>

                <label className="customize-field">
                  <span className="customize-field__label">Tu frase</span>
                  <textarea
                    value={draft.phrase}
                    maxLength={PROFILE_PHRASE_MAX_LENGTH}
                    rows={2}
                    placeholder="Escribe una frase para tu perfil"
                    onChange={(event) =>
                      updateDraft({ phrase: event.target.value })
                    }
                  />
                </label>

                <div className="signature-actions">
                  <button
                    type="submit"
                    className="btn btn--primary btn--sm"
                    disabled={!draft.nombre.trim() || isBusy}
                  >
                    Guardar cambios
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={handleCancel}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            </div>
          </section>
        )}

        {view === 'priority' && isNativeApp && (
          <section
            className="customize-section priority-panel"
            aria-label="Prioridad de Fiun en Android"
          >
            <div className="priority-hero">
              <span className="priority-hero__icon" aria-hidden="true">
                <Smartphone size={24} />
              </span>
              <div>
                <h3>Que el zumbido no se escape</h3>
                <p>
                  Con estos permisos Fiun muestra el aviso encima de otras
                  apps, suena fuerte y puede abrirse para temblar aunque estés
                  usando otra aplicación.
                </p>
              </div>
            </div>

            <ul className="priority-list">
              <PriorityRow
                icon={BellRing}
                title="Notificaciones"
                description="Muestra el aviso «Te han enviado un zumbido» arriba."
                enabled={Boolean(priorityStatus?.notifications)}
                onAction={() =>
                  handlePriorityPermission(requestNotificationPermission)
                }
                busy={priorityBusy}
              />

              <PriorityRow
                icon={BatteryCharging}
                title="Batería sin restricciones"
                description="Android no suspende Fiun cuando está en segundo plano."
                enabled={Boolean(priorityStatus?.battery)}
                onAction={() =>
                  handlePriorityPermission(requestBatteryOptimization)
                }
                busy={priorityBusy}
              />

              <PriorityRow
                icon={Layers}
                title="Aparecer sobre otras apps"
                description="Permite abrir Fiun por encima de lo que estés usando."
                enabled={Boolean(priorityStatus?.overlay)}
                onAction={() =>
                  handlePriorityPermission(requestOverlayPermission)
                }
                busy={priorityBusy}
              />

              <PriorityRow
                icon={ShieldCheck}
                title="Pantalla completa del zumbido"
                description="En Android 14+ autoriza el aviso de pantalla completa."
                enabled={Boolean(priorityStatus?.fullScreen)}
                onAction={() =>
                  handlePriorityPermission(requestFullScreenIntent)
                }
                busy={priorityBusy}
              />
            </ul>

            <button
              type="button"
              className="btn btn--primary btn--wide"
              onClick={handlePriorityServiceToggle}
              disabled={priorityBusy}
            >
              {priorityStatus?.service
                ? 'Desactivar servicio en segundo plano'
                : 'Activar servicio en segundo plano'}
            </button>

            <button
              type="button"
              className="btn btn--ghost btn--wide"
              onClick={refreshPriorityStatus}
              disabled={priorityBusy}
            >
              Volver a comprobar permisos
            </button>

            <p className="priority-note">
              Android puede pedir confirmación en cada permiso. Vuelve a esta
              pantalla después de concederlos para comprobar su estado.
            </p>
          </section>
        )}
      </div>

      {cropSource && (
        <ImageCropDialog
          source={cropSource}
          busy={cropBusy}
          onCancel={handleCropCancel}
          onApply={handleCropApply}
        />
      )}
    </Sheet>
  )
}
