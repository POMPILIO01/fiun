import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  AtSign,
  Camera,
  Check,
  ChevronRight,
  Fingerprint,
  ImagePlus,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Maximize2,
  RefreshCw,
  Scan,
  ShieldCheck,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import {
  PROFILE_EMAIL_MAX_LENGTH,
  PROFILE_NAME_MAX_LENGTH,
  PROFILE_PHRASE_MAX_LENGTH,
} from '../config/profile'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/auth'
import { useBackOverlay } from '../hooks/useBackOverlay'
import {
  accountEmail,
  accountHasPassword,
  clearLocalAccountData,
  deleteAccount,
  requestAccountDeletionCode,
} from '../services/account'
import {
  APP_LOCK_MAX_PIN,
  APP_LOCK_MIN_PIN,
  appLockLabel,
  checkAppLockBiometry,
  createAppLockPin,
  hasAppLock,
  isAppLockBiometricCancel,
  isValidPin,
  normalizePin,
  readAppLock,
  removeAppLockPin,
  requestAppLockNow,
  setAppLockBiometric,
  verifyAppLockBiometric,
  verifyAppLockPin,
} from '../services/appLock'
import {
  PRESENCE_OPTIONS,
  presenceDotClass as accountStatusDotClass,
  updateOwnProfile,
  uploadProfileFile,
} from '../services/social'
import {
  presenceDotClass,
  presenceStateLabel,
  presenceStateLongLabel,
} from '../utils/presence'
import {
  DEFAULT_FRAMING,
  applyFramingToUrl,
  framingStyle,
  normalizeFraming,
  resolveFraming,
  sameFraming,
  stripFramingFromUrl,
} from '../utils/framing'
import {
  BANNER_IMAGE_HEIGHT,
  BANNER_IMAGE_WIDTH,
  fileToDataUrl,
  readImageDimensions,
  readImageFile,
  releaseImageSource,
} from '../utils/images'
import ProfileCover from './ProfileCover'
import Sheet from './Sheet'

const ImageCropDialog = lazy(() => import('./ImageCropDialog'))
const ImageLightbox = lazy(() => import('./ImageLightbox'))

function profileMediaOriginal(row, target) {
  if (target === 'avatar') {
    return row?.avatar_original_url || row?.avatar_url || ''
  }

  return row?.banner_original_url || row?.banner_url || ''
}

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
    subtitle: 'Perfil real y estado',
  },
  lock: {
    title: 'Crear contraseña',
    subtitle: 'Bloquea tu dispositivo con PIN o huella',
  },
}

export default function SettingsPanel({ onClose }) {
  const { currentUser, ownPresenceState, showToast, updateProfile } = useApp()
  const { isDev, profile, refreshProfile, signOut, user } = useAuth()
  const [view, setView] = useState('menu')
  const [busyField, setBusyField] = useState(null)
  const [draft, setDraft] = useState({
    nombre: currentUser.nombre,
    email: currentUser.email,
    phrase: currentUser.phrase ?? '',
    photo: currentUser.photo ?? '',
    photoOriginal: currentUser.photoOriginal ?? currentUser.photo ?? '',
    photoFraming: resolveFraming(
      currentUser.photoFraming,
      currentUser.photo ?? '',
      DEFAULT_FRAMING,
    ),
    banner: currentUser.banner ?? '',
    bannerOriginal: currentUser.bannerOriginal ?? currentUser.banner ?? '',
    bannerFraming: resolveFraming(
      currentUser.bannerFraming,
      currentUser.banner ?? '',
      DEFAULT_FRAMING,
    ),
  })
  const [accountDraft, setAccountDraft] = useState({
    full_name: profile?.full_name ?? '',
    status: profile?.status ?? 'online',
    status_message: profile?.status_message ?? '',
    avatar_url: profile?.avatar_url ?? '',
    avatar_original_url: profileMediaOriginal(profile, 'avatar'),
    avatarFraming: resolveFraming(null, profile?.avatar_url ?? '', DEFAULT_FRAMING),
    banner_url: profile?.banner_url ?? '',
    banner_original_url: profileMediaOriginal(profile, 'banner'),
    bannerFraming: resolveFraming(null, profile?.banner_url ?? '', DEFAULT_FRAMING),
  })
  const [accountSaving, setAccountSaving] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [bannerBusy, setBannerBusy] = useState(false)
  const [cropSource, setCropSource] = useState(null)
  const [accountCrop, setAccountCrop] = useState(null)
  const [accountPreview, setAccountPreview] = useState(null)
  const [cropBusy, setCropBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteStep, setDeleteStep] = useState('confirm')
  const [deleteInput, setDeleteInput] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [deletePassword, setDeletePassword] = useState('')
  const [deleteAppLock, setDeleteAppLock] = useState(null)
  const [deletePin, setDeletePin] = useState('')
  const [deleteBiometryAvailable, setDeleteBiometryAvailable] =
    useState(false)
  const [deleteHasPassword, setDeleteHasPassword] = useState(false)
  const [deleteEmail, setDeleteEmail] = useState('')
  const [deleteCodeBusy, setDeleteCodeBusy] = useState(false)
  const [deleteCodeSent, setDeleteCodeSent] = useState(false)
  const [deleteResendIn, setDeleteResendIn] = useState(0)
  const [appLock, setAppLock] = useState(() => readAppLock(user?.id))
  const [lockBiometry, setLockBiometry] = useState({
    available: false,
    native: false,
  })
  const [pinFormOpen, setPinFormOpen] = useState(false)
  const [pinDraft, setPinDraft] = useState('')
  const [pinConfirm, setPinConfirm] = useState('')
  const [removePinOpen, setRemovePinOpen] = useState(false)
  const [removePinDraft, setRemovePinDraft] = useState('')
  const [lockError, setLockError] = useState('')
  const [lockBusy, setLockBusy] = useState(false)
  const deleteRef = useRef(null)

  useBackOverlay(Boolean(deleteOpen), closeDeleteAccount, {
    kind: 'sheet',
    getElement: () => deleteRef.current,
    canBack: () => !deleteBusy && !deleteCodeBusy,
  })
  const isBusy = Boolean(busyField)

  const deleteFingerprintAvailable = Boolean(
    deleteAppLock?.biometric && deleteBiometryAvailable,
  )
  const deletePinAvailable = Boolean(deleteAppLock?.pinHash)
  const deleteOnlyEmail = !deleteHasPassword && !deleteFingerprintAvailable && !deletePinAvailable

  useEffect(() => {
    if (deleteResendIn <= 0) return undefined

    const timer = window.setTimeout(() => {
      setDeleteResendIn((seconds) => Math.max(0, seconds - 1))
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [deleteResendIn])

  const accountDirty =
    accountDraft.full_name.trim() !== (profile?.full_name ?? '') ||
    accountDraft.status !== (profile?.status ?? 'online') ||
    (accountDraft.status_message ?? '') !== (profile?.status_message ?? '') ||
    (accountDraft.avatar_url ?? '') !== (profile?.avatar_url ?? '') ||
    (accountDraft.avatar_original_url ?? '') !==
      profileMediaOriginal(profile, 'avatar') ||
    !sameFraming(
      accountDraft.avatarFraming,
      resolveFraming(null, profile?.avatar_url ?? '', DEFAULT_FRAMING),
    ) ||
    (accountDraft.banner_url ?? '') !== (profile?.banner_url ?? '') ||
    (accountDraft.banner_original_url ?? '') !==
      profileMediaOriginal(profile, 'banner') ||
    !sameFraming(
      accountDraft.bannerFraming,
      resolveFraming(null, profile?.banner_url ?? '', DEFAULT_FRAMING),
    )

  function updateAccountDraft(patch) {
    setAccountDraft((previous) => ({ ...previous, ...patch }))
  }

  async function handleAccountSubmit(event) {
    event.preventDefault()

    if (!user?.id || accountSaving || !accountDirty) return

    setAccountSaving(true)

    try {
      const avatarUrl = applyFramingToUrl(
        accountDraft.avatar_url,
        accountDraft.avatarFraming,
      )
      const avatarOriginalUrl = applyFramingToUrl(
        accountDraft.avatar_original_url || accountDraft.avatar_url,
        accountDraft.avatarFraming,
      )
      const bannerUrl = applyFramingToUrl(
        accountDraft.banner_url,
        accountDraft.bannerFraming,
      )
      const bannerOriginalUrl = applyFramingToUrl(
        accountDraft.banner_original_url || accountDraft.banner_url,
        accountDraft.bannerFraming,
      )
      const row = await updateOwnProfile(user.id, {
        avatar_url: avatarUrl,
        avatar_original_url: avatarOriginalUrl,
        banner_url: bannerUrl,
        banner_original_url: bannerOriginalUrl,
        full_name: accountDraft.full_name,
        status: accountDraft.status,
        status_message: accountDraft.status_message,
      })

      if (row) {
        setAccountDraft({
          avatar_url: row.avatar_url ?? '',
          avatar_original_url: profileMediaOriginal(row, 'avatar'),
          avatarFraming: resolveFraming(
            null,
            row.avatar_url ?? '',
            DEFAULT_FRAMING,
          ),
          banner_url: row.banner_url ?? '',
          banner_original_url: profileMediaOriginal(row, 'banner'),
          bannerFraming: resolveFraming(
            null,
            row.banner_url ?? '',
            DEFAULT_FRAMING,
          ),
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

    try {
      const source = await readImageFile(file)

      setAccountCrop({ target: 'avatar', source })
    } catch (error) {
      showToast(error?.message || 'No se pudo cargar la imagen.')
    }
  }

  async function handleAccountBanner(event) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file || !user?.id || bannerBusy) return

    try {
      const source = await readImageFile(file)

      setAccountCrop({ target: 'banner', source })
    } catch (error) {
      showToast(error?.message || 'No se pudo cargar la imagen.')
    }
  }

  async function openAccountAdjust(target) {
    if (cropBusy) return

    const rawUrl =
      target === 'avatar'
        ? accountDraft.avatar_original_url || accountDraft.avatar_url
        : accountDraft.banner_original_url || accountDraft.banner_url

    if (!rawUrl) return

    try {
      const size = await readImageDimensions(rawUrl)
      const initialFraming =
        target === 'avatar'
          ? accountDraft.avatarFraming
          : accountDraft.bannerFraming

      setAccountCrop({
        target,
        existing: true,
        initialFraming,
        source: { dataUrl: rawUrl, ...size },
      })
    } catch (error) {
      showToast(error?.message || 'No se pudo abrir el encuadre.')
    }
  }

  function handleAccountCropCancel() {
    if (cropBusy) return

    if (accountCrop?.source?.objectUrl) {
      releaseImageSource(accountCrop.source)
    }
    setAccountCrop(null)
  }

  async function handleAccountCropApply(framing) {
    if (!accountCrop || !user?.id || cropBusy) return

    const { target, source, existing } = accountCrop
    const nextFraming = normalizeFraming(framing, DEFAULT_FRAMING)

    setCropBusy(true)

    if (target === 'avatar') setAvatarBusy(true)
    else setBannerBusy(true)

    try {
      if (existing) {
        const currentUrl =
          target === 'avatar'
            ? accountDraft.avatar_original_url || accountDraft.avatar_url
            : accountDraft.banner_original_url || accountDraft.banner_url
        const framed = applyFramingToUrl(
          stripFramingFromUrl(currentUrl),
          nextFraming,
        )

        if (target === 'avatar') {
          updateAccountDraft({
            avatar_url: framed,
            avatar_original_url: framed,
            avatarFraming: nextFraming,
          })
          showToast('Encuadre de la foto actualizado.')
        } else {
          updateAccountDraft({
            banner_url: framed,
            banner_original_url: framed,
            bannerFraming: nextFraming,
          })
          showToast('Encuadre del banner actualizado.')
        }

        setAccountCrop(null)
        return
      }

      // El archivo original se sube intacto: el encuadre solo viaja como
      // metadato en la URL y se pinta con CSS.
      const publicUrl = await uploadProfileFile(
        user.id,
        source.file,
        target === 'avatar' ? 'avatar' : 'banner',
      )
      const framed = applyFramingToUrl(publicUrl, nextFraming)

      if (target === 'avatar') {
        updateAccountDraft({
          avatar_url: framed,
          avatar_original_url: framed,
          avatarFraming: nextFraming,
        })
        showToast('Foto lista. Pulsa Guardar cambios para aplicarla.')
      } else {
        updateAccountDraft({
          banner_url: framed,
          banner_original_url: framed,
          bannerFraming: nextFraming,
        })
        showToast('Banner listo. Pulsa Guardar cambios para aplicarlo.')
      }

      releaseImageSource(source)
      setAccountCrop(null)
    } catch (error) {
      showToast(
        error?.message ||
          (target === 'avatar'
            ? 'No se pudo subir la foto de perfil.'
            : 'No se pudo subir el banner.'),
      )
    } finally {
      setCropBusy(false)
      setAvatarBusy(false)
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
      photoOriginal: currentUser.photoOriginal ?? currentUser.photo ?? '',
      photoFraming: resolveFraming(
        currentUser.photoFraming,
        currentUser.photo ?? '',
        DEFAULT_FRAMING,
      ),
      banner: currentUser.banner ?? '',
      bannerOriginal: currentUser.bannerOriginal ?? currentUser.banner ?? '',
      bannerFraming: resolveFraming(
        currentUser.bannerFraming,
        currentUser.banner ?? '',
        DEFAULT_FRAMING,
      ),
    })
  }

  async function processMedia(file, target) {
    setBusyField(target)

    try {
      const source = await readImageFile(file)

      setCropSource({ target, source })
    } catch (error) {
      showToast(error?.message || 'No se pudo cargar la imagen.')
    } finally {
      setBusyField(null)
    }
  }

  function processBanner(file) {
    return processMedia(file, 'banner')
  }

  function processPhoto(file) {
    return processMedia(file, 'photo')
  }

  function handleFileInput(event, field) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) return

    if (field === 'banner') processBanner(file)
    else processPhoto(file)
  }

  async function openAdjustCrop(target) {
    if (cropBusy) return

    const rawUrl =
      target === 'banner'
        ? draft.bannerOriginal || draft.banner
        : draft.photoOriginal || draft.photo

    if (!rawUrl) return

    try {
      const size = await readImageDimensions(rawUrl)
      const initialFraming =
        target === 'banner' ? draft.bannerFraming : draft.photoFraming

      setCropSource({
        target,
        existing: true,
        initialFraming,
        source: { dataUrl: rawUrl, ...size },
      })
    } catch (error) {
      showToast(error?.message || 'No se pudo abrir el encuadre.')
    }
  }

  function handleCropCancel() {
    if (cropBusy) return

    if (cropSource?.source?.objectUrl) {
      releaseImageSource(cropSource.source)
    }
    setCropSource(null)
  }

  async function handleCropApply(framing) {
    if (!cropSource || cropBusy) return

    const { target, source, existing } = cropSource
    const nextFraming = normalizeFraming(framing, DEFAULT_FRAMING)

    setCropBusy(true)

    try {
      if (existing) {
        if (target === 'banner') {
          updateDraft({ bannerFraming: nextFraming })
          showToast('Encuadre del banner actualizado.')
        } else {
          updateDraft({ photoFraming: nextFraming })
          showToast('Encuadre de la foto actualizado.')
        }
        setCropSource(null)
        return
      }

      // En modo local se guarda el archivo original como data URL (sin canvas
      // ni recompresión) junto al encuadre elegido.
      const original = await fileToDataUrl(source.file)

      if (target === 'banner') {
        updateDraft({
          banner: original,
          bannerOriginal: original,
          bannerFraming: nextFraming,
        })
        showToast('Banner actualizado. El encuadre se verá en tu perfil.')
      } else {
        updateDraft({
          photo: original,
          photoOriginal: original,
          photoFraming: nextFraming,
        })
        showToast('Foto de perfil actualizada.')
      }

      releaseImageSource(source)
      setCropSource(null)
    } catch (error) {
      showToast(error?.message || 'No se pudo cargar la imagen.')
    } finally {
      setCropBusy(false)
    }
  }

  const isDirty =
    [
      'nombre',
      'email',
      'phrase',
      'photo',
      'photoOriginal',
      'banner',
      'bannerOriginal',
    ].some((field) => (draft[field] ?? '') !== (currentUser[field] ?? '')) ||
    !sameFraming(
      draft.photoFraming,
      resolveFraming(
        currentUser.photoFraming,
        currentUser.photo ?? '',
        DEFAULT_FRAMING,
      ),
    ) ||
    !sameFraming(
      draft.bannerFraming,
      resolveFraming(
        currentUser.bannerFraming,
        currentUser.banner ?? '',
        DEFAULT_FRAMING,
      ),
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

  function handleSheetBack() {
    if (deleteOpen) {
      closeDeleteAccount()
      return
    }
    if (pinFormOpen) {
      cancelPinForm()
      return
    }
    if (removePinOpen) {
      cancelRemovePin()
      return
    }
    if (view !== 'menu') {
      handleBack()
      return
    }
    handleClose()
  }

  function handleCancel() {
    resetDraft()
    setView('menu')
  }

  function openAppLockSettings() {
    if (!user?.id) return

    const current = readAppLock(user.id)

    setAppLock(current)
    setPinFormOpen(false)
    setPinDraft('')
    setPinConfirm('')
    setRemovePinOpen(false)
    setRemovePinDraft('')
    setLockError('')
    setView('lock')

    checkAppLockBiometry().then((info) => {
      setLockBiometry({
        available: Boolean(info.available),
        native: Boolean(info.native),
      })
    })
  }

  function startPinForm() {
    setPinDraft('')
    setPinConfirm('')
    setRemovePinOpen(false)
    setRemovePinDraft('')
    setLockError('')
    setPinFormOpen(true)
  }

  function cancelPinForm() {
    if (lockBusy) return

    setPinDraft('')
    setPinConfirm('')
    setLockError('')
    setPinFormOpen(false)
  }

  async function handleSavePin(event) {
    event.preventDefault()

    if (!user?.id || lockBusy) return

    if (!isValidPin(pinDraft)) {
      setLockError(
        `El PIN debe tener entre ${APP_LOCK_MIN_PIN} y ${APP_LOCK_MAX_PIN} dígitos.`,
      )
      return
    }

    if (pinDraft !== pinConfirm) {
      setLockError('Los dos PIN no coinciden. Escríbelos otra vez.')
      return
    }

    setLockBusy(true)
    setLockError('')

    try {
      const next = await createAppLockPin(user.id, pinDraft)

      setAppLock(next)
      setPinDraft('')
      setPinConfirm('')
      setPinFormOpen(false)
      showToast('PIN creado. Fiun se bloqueará con tu contraseña.')
    } catch (error) {
      setLockError(error?.message || 'No se pudo guardar el PIN.')
    } finally {
      setLockBusy(false)
    }
  }

  function startRemovePin() {
    setPinDraft('')
    setPinConfirm('')
    setPinFormOpen(false)
    setRemovePinDraft('')
    setLockError('')
    setRemovePinOpen(true)
  }

  function cancelRemovePin() {
    if (lockBusy) return

    setRemovePinDraft('')
    setLockError('')
    setRemovePinOpen(false)
  }

  async function handleRemovePin(event) {
    event.preventDefault()

    if (!user?.id || lockBusy) return

    if (removePinDraft.length < APP_LOCK_MIN_PIN) {
      setLockError(
        `El PIN debe tener entre ${APP_LOCK_MIN_PIN} y ${APP_LOCK_MAX_PIN} dígitos.`,
      )
      return
    }

    setLockBusy(true)
    setLockError('')

    try {
      const valid = await verifyAppLockPin(user.id, removePinDraft)

      if (!valid) {
        setRemovePinDraft('')
        setLockError('PIN incorrecto. No se ha quitado la contraseña.')
        return
      }

      const next = removeAppLockPin(user.id)

      setAppLock(next)
      setPinFormOpen(false)
      setRemovePinOpen(false)
      setRemovePinDraft('')
      showToast(
        hasAppLock(next)
          ? 'PIN eliminado. Seguirás protegido con tu huella.'
          : 'Bloqueo desactivado. Fiun ya no pedirá contraseña.',
      )
    } catch (error) {
      setRemovePinDraft('')
      setLockError(error?.message || 'No se pudo comprobar el PIN.')
    } finally {
      setLockBusy(false)
    }
  }

  async function handleToggleBiometric() {
    if (!user?.id || lockBusy) return

    if (appLock.biometric) {
      setLockBusy(true)
      setLockError('')

      try {
        await verifyAppLockBiometric(
          'Confirma tu huella para desactivar el bloqueo con huella.',
        )

        const next = setAppLockBiometric(user.id, false)

        setAppLock(next)
        showToast(
          hasAppLock(next)
            ? 'Huella desactivada.'
            : 'Bloqueo desactivado. Fiun ya no pedirá contraseña.',
        )
      } catch (error) {
        if (!isAppLockBiometricCancel(error)) {
          setLockError(
            error?.message || 'No se pudo verificar tu huella. No se desactivó.',
          )
        }
      } finally {
        setLockBusy(false)
      }
      return
    }

    if (!lockBiometry.available) {
      showToast(
        lockBiometry.native
          ? 'Este teléfono no tiene una huella registrada.'
          : 'La huella solo está disponible en la app de Android.',
      )
      return
    }

    setLockBusy(true)
    setLockError('')

    try {
      await verifyAppLockBiometric('Activa tu huella para bloquear Fiun.')
      setAppLock(setAppLockBiometric(user.id, true))
      showToast('Huella activada. Fiun se bloqueará con tu huella.')
    } catch (error) {
      if (!isAppLockBiometricCancel(error)) {
        setLockError(error?.message || 'No se pudo verificar tu huella.')
      }
    } finally {
      setLockBusy(false)
    }
  }

  function handleLockNow() {
    if (!hasAppLock(appLock)) return

    requestAppLockNow()
    onClose()
  }

  async function sendDeleteCode() {
    if (deleteCodeBusy) return false

    const email = deleteEmail || accountEmail(user)

    if (!email) {
      setDeleteError(
        'Tu cuenta no tiene un correo disponible para enviar el código.',
      )
      return false
    }

    setDeleteCodeBusy(true)
    setDeleteCodeSent(false)
    setDeleteError('')

    try {
      await requestAccountDeletionCode()
      setDeleteCodeSent(true)
      setDeleteResendIn(60)
      return true
    } catch (error) {
      setDeleteCodeSent(false)
      setDeleteError(
        error?.message || 'No se pudo enviar el código a tu correo.',
      )
      return false
    } finally {
      setDeleteCodeBusy(false)
    }
  }

  async function openDeleteAccount() {
    if (deleteBusy) return

    setDeleteOpen(true)
    setDeleteStep('confirm')
    setDeleteInput('')
    setDeletePin('')
    setDeletePassword('')
    setDeleteError('')
    setDeleteCodeSent(false)
    setDeleteResendIn(0)

    const hasPassword = accountHasPassword(user)
    const email = accountEmail(user)
    setDeleteHasPassword(hasPassword)
    setDeleteEmail(email)

    const lock = readAppLock(user?.id)
    setDeleteAppLock(lock)

    let biometryAvailable = false

    if (lock.biometric) {
      try {
        const info = await checkAppLockBiometry()
        biometryAvailable = Boolean(info.available)
      } catch {
        biometryAvailable = false
      }
    }

    setDeleteBiometryAvailable(biometryAvailable)

    // Sin contraseña, huella ni PIN de la app solo queda el código por correo.
    if (!hasPassword && !lock.pinHash && !(lock.biometric && biometryAvailable)) {
      setDeleteStep('code')

      if (email) {
        await sendDeleteCode()
      } else {
        setDeleteError(
          'Tu cuenta no tiene un correo disponible para enviar el código.',
        )
      }
    }
  }

  function closeDeleteAccount() {
    if (deleteBusy) return

    setDeleteOpen(false)
    setDeleteInput('')
    setDeletePin('')
    setDeletePassword('')
    setDeleteError('')
    setDeleteCodeSent(false)
    setDeleteResendIn(0)
  }

  async function performAccountDeletion(verification = {}) {
    setDeleteBusy(true)
    setDeleteError('')

    try {
      await deleteAccount(verification)
      clearLocalAccountData(user?.id)
      setDeleteOpen(false)
      await signOut()
      return true
    } catch (error) {
      setDeleteError(
        error?.message || 'No se pudo eliminar la cuenta. Inténtalo de nuevo.',
      )
      setDeleteBusy(false)
      return false
    }
  }

  async function handleAppLockBiometricDelete() {
    if (deleteBusy || !user?.id) return

    setDeleteBusy(true)
    setDeleteError('')

    try {
      await verifyAppLockBiometric(
        'Confirma tu huella para eliminar tu cuenta de Fiun y todos sus datos.',
      )
      await performAccountDeletion({ method: 'device' })
    } catch (error) {
      if (isAppLockBiometricCancel(error)) {
        setDeleteBusy(false)
        return
      }

      setDeleteError(
        error?.message || 'No se pudo verificar tu huella en el dispositivo.',
      )
      setDeleteBusy(false)
    }
  }

  async function handlePasswordDelete(event) {
    event.preventDefault()

    if (deleteBusy || !deletePassword) return

    const deleted = await performAccountDeletion({
      method: 'password',
      password: deletePassword,
    })

    if (!deleted) setDeletePassword('')
  }

  function handleFingerprintDelete() {
    if (deleteBusy) return

    return handleAppLockBiometricDelete()
  }

  async function handleAppLockPinDelete(event) {
    event.preventDefault()

    if (deleteBusy || !user?.id) return

    if (deletePin.length < APP_LOCK_MIN_PIN) {
      setDeleteError(
        `El PIN debe tener entre ${APP_LOCK_MIN_PIN} y ${APP_LOCK_MAX_PIN} dígitos.`,
      )
      return
    }

    setDeleteBusy(true)
    setDeleteError('')

    try {
      const valid = await verifyAppLockPin(user.id, deletePin)

      if (!valid) {
        setDeletePin('')
        setDeleteError('PIN incorrecto. No se eliminó la cuenta.')
        setDeleteBusy(false)
        return
      }

      await performAccountDeletion({ method: 'device' })
    } catch (error) {
      setDeletePin('')
      setDeleteError(error?.message || 'No se pudo comprobar el PIN.')
      setDeleteBusy(false)
    }
  }

  async function handleCodeFallback() {
    if (deleteBusy || deleteCodeBusy) return

    setDeleteStep('code')
    setDeleteInput('')
    setDeleteError('')
    setDeleteResendIn(0)
    await sendDeleteCode()
  }

  async function handleCodeResend() {
    if (deleteBusy || deleteCodeBusy || deleteResendIn > 0) return

    setDeleteInput('')
    await sendDeleteCode()
  }

  async function handleCodeDelete() {
    if (deleteBusy || deleteCodeBusy) return

    const code = deleteInput.trim()

    if (!/^\d{6,10}$/.test(code)) {
      setDeleteError('Escribe el código que enviamos a tu correo.')
      return
    }

    const deleted = await performAccountDeletion({ method: 'email', code })

    if (!deleted) setDeleteInput('')
  }

  return (
    <Sheet
      title={SHEET_COPY[view].title}
      subtitle={SHEET_COPY[view].subtitle}
      onClose={handleClose}
      onBack={view === 'menu' ? undefined : handleBack}
      backHandler={handleSheetBack}
      canBack={() => !lockBusy}
      className="sheet--settings"
      escapeDisabled={Boolean(cropSource || accountCrop || accountPreview)}
    >
      <div className="sheet__body customize">
        {view === 'menu' && (
          <div className="customize-menu">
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
                  {presenceStateLabel(ownPresenceState)}
                </span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="customize-option"
              onClick={openAppLockSettings}
            >
              <span
                className={`customize-option__icon ${
                  hasAppLock(appLock) ? 'is-locked' : ''
                }`}
              >
                <LockKeyhole size={19} aria-hidden="true" />
              </span>
              <span className="customize-option__body">
                <span className="customize-option__title">
                  {hasAppLock(appLock) ? 'Contraseña' : 'Crear contraseña'}
                </span>
                <span className="customize-option__meta">
                  {hasAppLock(appLock)
                    ? appLockLabel(appLock)
                    : `PIN de ${APP_LOCK_MIN_PIN} a ${APP_LOCK_MAX_PIN} dígitos o huella`}
                </span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>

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
          </div>
        )}

        {view === 'account' && (
          <section
            className="customize-section account-panel"
            aria-label="Tu cuenta de Fiun"
          >
            <div className="account-banner">
              {accountDraft.banner_url ? (
                <button
                  type="button"
                  className="account-banner__open"
                  onClick={() =>
                    setAccountPreview({
                      src:
                        accountDraft.banner_original_url ||
                        accountDraft.banner_url,
                      alt: 'Tu banner de perfil',
                      title: 'Tu banner',
                    })
                  }
                  aria-label="Ver banner de perfil ampliado"
                  title="Toca para ampliar el banner"
                >
                  <img
                    src={accountDraft.banner_url}
                    alt="Tu banner de perfil"
                    draggable="false"
                    decoding="async"
                    style={framingStyle(
                      resolveFraming(
                        accountDraft.bannerFraming,
                        accountDraft.banner_url,
                        DEFAULT_FRAMING,
                      ),
                    )}
                  />
                  <span className="account-media-hint" aria-hidden="true">
                    <Maximize2 size={12} />
                    Ver
                  </span>
                </button>
              ) : (
                <span className="account-banner__empty">
                  Tu banner aparecerá aquí
                </span>
              )}

              {accountDraft.banner_url && (
                <button
                  type="button"
                  className="account-banner__adjust"
                  onClick={() => openAccountAdjust('banner')}
                  disabled={bannerBusy || cropBusy}
                  aria-label="Ajustar el encuadre del banner"
                  title="Ajustar encuadre"
                >
                  <Scan size={13} aria-hidden="true" />
                  <span>Encuadre</span>
                </button>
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
                  <button
                    type="button"
                    className="account-avatar__open"
                    onClick={() =>
                      setAccountPreview({
                        src:
                          accountDraft.avatar_original_url ||
                          accountDraft.avatar_url,
                        alt: 'Tu foto de perfil',
                        title: 'Tu foto de perfil',
                      })
                    }
                    aria-label="Ver foto de perfil ampliada"
                    title="Toca para ampliar la foto"
                  >
                    <img
                      src={accountDraft.avatar_url}
                      alt="Tu foto de perfil"
                      draggable="false"
                      decoding="async"
                      style={framingStyle(
                        resolveFraming(
                          accountDraft.avatarFraming,
                          accountDraft.avatar_url,
                          DEFAULT_FRAMING,
                        ),
                      )}
                    />
                    <span className="account-avatar__hint" aria-hidden="true">
                      <Maximize2 size={11} />
                    </span>
                  </button>
                ) : (
                  <UserRound size={34} aria-hidden="true" />
                )}

                {accountDraft.avatar_url && (
                  <button
                    type="button"
                    className="account-avatar__adjust"
                    onClick={() => openAccountAdjust('avatar')}
                    disabled={avatarBusy || cropBusy}
                    aria-label="Ajustar el encuadre de la foto de perfil"
                    title="Ajustar encuadre"
                  >
                    <Scan size={12} aria-hidden="true" />
                  </button>
                )}

                <label className="account-avatar__upload">
                  <Camera size={13} aria-hidden="true" />
                  <span>
                    {avatarBusy
                      ? 'Subiendo…'
                      : accountDraft.avatar_url
                        ? 'Cambiar'
                        : 'Agregar'}
                  </span>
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
                  className={`account-identity__presence contact-presence contact-presence--${ownPresenceState}`}
                  title={presenceStateLongLabel(ownPresenceState)}
                >
                  <span
                    className={`presence-dot ${presenceDotClass(
                      ownPresenceState,
                    )}`}
                    aria-hidden="true"
                  />
                  {presenceStateLabel(ownPresenceState)}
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
                <span className="customize-field__label">
                  Disponibilidad manual
                </span>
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
                          className={`presence-dot ${accountStatusDotClass(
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

            <section
              className="account-danger account-danger--embedded"
              aria-labelledby="account-panel-delete-title"
            >
              <div className="account-danger__hero">
                <span className="account-danger__icon" aria-hidden="true">
                  <Trash2 size={24} />
                </span>
                <div>
                  <h3 id="account-panel-delete-title">Eliminar mi cuenta</h3>
                  <p>
                    Esta acción es permanente. Se borrará tu cuenta de Fiun
                    y todo lo que hayas creado, tanto en este teléfono como
                    en el servidor.
                  </p>
                </div>
              </div>

              <ul className="account-danger__list">
                <li>
                  <Check size={14} aria-hidden="true" />
                  Tu perfil, foto, banner, @usuario y estado
                </li>
                <li>
                  <Check size={14} aria-hidden="true" />
                  Mensajes, notas de voz, zumbidos y conversaciones
                </li>
                <li>
                  <Check size={14} aria-hidden="true" />
                  Estados, reacciones, comentarios y vistas
                </li>
                <li>
                  <Check size={14} aria-hidden="true" />
                  Contactos, solicitudes, bloqueos y notificaciones
                </li>
                <li>
                  <Check size={14} aria-hidden="true" />
                  Fotos y archivos guardados en la nube
                </li>
              </ul>

              <div className="account-danger__notice">
                <AlertTriangle size={16} aria-hidden="true" />
                <p>
                  No podrás recuperar tu cuenta ni tus mensajes. Te pediremos
                  tu contraseña, tu huella o un código enviado a tu correo
                  antes de eliminarla.
                </p>
              </div>

              <div className="account-danger__actions">
                <button
                  type="button"
                  className="btn btn--danger btn--sm"
                  onClick={openDeleteAccount}
                  disabled={deleteBusy}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Eliminar mi cuenta
                </button>
              </div>
            </section>
          </section>
        )}

        {view === 'lock' && (
          <section
            className="customize-section account-lock"
            aria-label="Contraseña y bloqueo de Fiun"
          >
            <div className="account-lock__hero">
              <span
                className={`account-lock__icon ${
                  hasAppLock(appLock) ? 'is-armed' : ''
                }`}
                aria-hidden="true"
              >
                <LockKeyhole size={24} />
              </span>
              <div>
                <h3>
                  {hasAppLock(appLock)
                    ? 'Tu dispositivo está protegido'
                    : 'Protege tu dispositivo'}
                </h3>
                <p>
                  Bloquea Fiun con un PIN de {APP_LOCK_MIN_PIN} a{' '}
                  {APP_LOCK_MAX_PIN} dígitos o con tu huella. Te lo pediremos al
                  abrir la app y antes de eliminar tu cuenta.
                </p>
              </div>
            </div>

            <div
              className={`account-lock__status ${
                hasAppLock(appLock) ? 'is-armed' : ''
              }`}
            >
              <ShieldCheck size={17} aria-hidden="true" />
              <div>
                <strong>{appLockLabel(appLock)}</strong>
                <span>
                  {hasAppLock(appLock)
                    ? 'Puedes desbloquear con cualquiera de los métodos activos.'
                    : 'Activa al menos un método para empezar a proteger la app.'}
                </span>
              </div>
            </div>

            <div className="account-lock__method">
              <div className="account-lock__method-head">
                <span className="account-lock__method-icon">
                  <KeyRound size={18} aria-hidden="true" />
                </span>
                <div className="account-lock__method-body">
                  <strong>
                    PIN de {APP_LOCK_MIN_PIN} a {APP_LOCK_MAX_PIN} dígitos
                  </strong>
                  <span>
                    {appLock.pinHash
                      ? `PIN de ${appLock.pinLength} dígitos configurado`
                      : 'Crea una contraseña numérica para la app'}
                  </span>
                </div>
              </div>

              <div className="account-lock__method-actions">
                {appLock.pinHash ? (
                  <>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={startPinForm}
                      disabled={lockBusy}
                    >
                      Cambiar PIN
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm account-lock__remove"
                      onClick={startRemovePin}
                      disabled={lockBusy || removePinOpen}
                    >
                      Quitar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={startPinForm}
                    disabled={lockBusy}
                  >
                    Crear PIN
                  </button>
                )}
              </div>
            </div>

            {removePinOpen && (
              <form className="account-lock__form" onSubmit={handleRemovePin}>
                <label className="customize-field">
                  <span className="customize-field__label">
                    Escribe tu PIN actual
                  </span>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="current-password"
                    pattern="[0-9]*"
                    maxLength={APP_LOCK_MAX_PIN}
                    value={removePinDraft}
                    placeholder="PIN actual"
                    autoFocus
                    onChange={(event) => {
                      setRemovePinDraft(normalizePin(event.target.value))
                      setLockError('')
                    }}
                  />
                </label>

                {lockError && (
                  <p className="account-lock__error" role="alert">
                    {lockError}
                  </p>
                )}

                <div className="account-lock__form-actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={cancelRemovePin}
                    disabled={lockBusy}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="btn btn--danger btn--sm"
                    disabled={
                      lockBusy || removePinDraft.length < APP_LOCK_MIN_PIN
                    }
                  >
                    {lockBusy ? (
                      <LoaderCircle
                        size={15}
                        className="auth-spin"
                        aria-hidden="true"
                      />
                    ) : null}
                    Quitar PIN
                  </button>
                </div>
              </form>
            )}

            {pinFormOpen && (
              <form className="account-lock__form" onSubmit={handleSavePin}>
                <div className="account-lock__pin-fields">
                  <label className="customize-field">
                    <span className="customize-field__label">Nuevo PIN</span>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      pattern="[0-9]*"
                      maxLength={APP_LOCK_MAX_PIN}
                      value={pinDraft}
                      placeholder={`${APP_LOCK_MIN_PIN} a ${APP_LOCK_MAX_PIN} dígitos`}
                      autoFocus
                      onChange={(event) => {
                        setPinDraft(normalizePin(event.target.value))
                        setLockError('')
                      }}
                    />
                  </label>
                  <label className="customize-field">
                    <span className="customize-field__label">
                      Repite el PIN
                    </span>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      pattern="[0-9]*"
                      maxLength={APP_LOCK_MAX_PIN}
                      value={pinConfirm}
                      placeholder="Repite el PIN"
                      onChange={(event) => {
                        setPinConfirm(normalizePin(event.target.value))
                        setLockError('')
                      }}
                    />
                  </label>
                </div>

                {lockError && (
                  <p className="account-lock__error" role="alert">
                    {lockError}
                  </p>
                )}

                <div className="account-lock__form-actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={cancelPinForm}
                    disabled={lockBusy}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="btn btn--primary btn--sm"
                    disabled={lockBusy}
                  >
                    {lockBusy ? (
                      <LoaderCircle
                        size={15}
                        className="auth-spin"
                        aria-hidden="true"
                      />
                    ) : null}
                    Guardar PIN
                  </button>
                </div>
              </form>
            )}

            <div className="account-lock__method account-lock__method--biometric">
              <div className="account-lock__method-head">
                <div className="account-lock__method-body">
                  <strong className="account-lock__biometric-line">
                    Activa tu huella para bloquear Fiun
                  </strong>
                </div>
                <button
                  type="button"
                  className={`account-lock__switch ${
                    appLock.biometric ? 'is-on' : ''
                  }`}
                  role="switch"
                  aria-checked={appLock.biometric}
                  aria-label="Activa tu huella para bloquear Fiun"
                  onClick={handleToggleBiometric}
                  disabled={
                    lockBusy || (!appLock.biometric && !lockBiometry.available)
                  }
                >
                  <span className="toggle-switch" aria-hidden="true" />
                </button>
              </div>
            </div>

            {!pinFormOpen && !removePinOpen && lockError && (
              <p className="account-lock__error" role="alert">
                {lockError}
              </p>
            )}

            {hasAppLock(appLock) && (
              <button
                type="button"
                className="btn btn--ghost account-lock__now"
                onClick={handleLockNow}
              >
                <LockKeyhole size={15} aria-hidden="true" />
                Bloquear ahora
              </button>
            )}

            <p className="account-lock__note">
              <ShieldCheck size={14} aria-hidden="true" />
              Tu PIN se guarda protegido en este dispositivo y nunca se envía
              al servidor.
            </p>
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

                {draft.banner && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm profile-adjust-btn"
                    onClick={() => openAdjustCrop('banner')}
                    disabled={isBusy || cropBusy}
                  >
                    <Scan size={14} aria-hidden="true" />
                    Ajustar banner
                  </button>
                )}

                {draft.photo && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm profile-adjust-btn"
                    onClick={() => openAdjustCrop('photo')}
                    disabled={isBusy || cropBusy}
                  >
                    <Scan size={14} aria-hidden="true" />
                    Ajustar foto
                  </button>
                )}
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

      </div>

      {deleteOpen && (
        <div
          ref={deleteRef}
          className="veto-confirm-backdrop msn-confirm-backdrop account-delete-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDeleteAccount()
          }}
        >
          <section
            className="veto-confirm account-delete"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="account-delete-title"
            aria-describedby="account-delete-text"
          >
            <button
              type="button"
              className="account-delete__close"
              onClick={closeDeleteAccount}
              disabled={deleteBusy}
              aria-label="Cerrar"
            >
              <X size={17} aria-hidden="true" />
            </button>

            <span
              className="veto-confirm__icon veto-confirm__icon--danger"
              aria-hidden="true"
            >
              <Trash2 size={22} />
            </span>

            <h3 id="account-delete-title">¿Eliminar tu cuenta?</h3>
            <p id="account-delete-text">
              Se borrarán tu perfil y todos tus datos de Fiun. Esta acción no se
              puede deshacer.
            </p>

            {deleteStep === 'confirm' && (
              <form
                className="account-delete__password"
                onSubmit={handlePasswordDelete}
              >
                <div className="account-delete__security">
                  <span>
                    <ShieldCheck size={16} aria-hidden="true" />
                    {deleteHasPassword && deleteFingerprintAvailable
                      ? 'Confirma con tu contraseña o con tu huella.'
                      : deleteHasPassword
                        ? 'Confirma con la contraseña de tu cuenta.'
                        : deleteFingerprintAvailable
                          ? 'Confirma con tu huella para continuar.'
                          : 'Confirma con el PIN de tu app para continuar.'}
                  </span>
                </div>

                {deleteHasPassword && (
                  <label className="customize-field account-delete__field account-delete__field--password">
                    <span className="customize-field__label">
                      Contraseña de tu cuenta
                    </span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={deletePassword}
                      onChange={(event) => {
                        setDeletePassword(event.target.value)
                        setDeleteError('')
                      }}
                      placeholder="Escribe tu contraseña"
                      aria-label="Contraseña de la cuenta"
                      autoFocus
                    />
                  </label>
                )}

                {deleteError && (
                  <p className="account-delete__error" role="alert">
                    {deleteError}
                  </p>
                )}

                {deleteFingerprintAvailable && (
                  <>
                    <div className="account-delete__divider">
                      <span>o confirma con</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn--ghost btn--wide account-delete__fingerprint"
                      onClick={handleFingerprintDelete}
                      disabled={deleteBusy}
                    >
                      {deleteBusy ? (
                        <LoaderCircle
                          size={16}
                          className="veto-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Fingerprint size={16} aria-hidden="true" />
                      )}
                      {deleteBusy ? 'Verificando…' : 'Usar huella y eliminar'}
                    </button>
                  </>
                )}

                {deletePinAvailable && (
                  <button
                    type="button"
                    className="account-delete__link"
                    onClick={() => {
                      setDeleteStep('pin')
                      setDeletePin('')
                      setDeleteError('')
                    }}
                    disabled={deleteBusy}
                  >
                    <KeyRound size={14} aria-hidden="true" />
                    Usar el PIN de la app
                  </button>
                )}

                <button
                  type="button"
                  className="account-delete__link"
                  onClick={handleCodeFallback}
                  disabled={deleteBusy || deleteCodeBusy}
                >
                  <Mail size={14} aria-hidden="true" />
                  {deleteCodeBusy
                    ? 'Enviando código…'
                    : 'Usar un código enviado a mi correo'}
                </button>

                <div className="veto-confirm__actions">
                  <button
                    type="button"
                    className="veto-confirm__cancel"
                    onClick={closeDeleteAccount}
                    disabled={deleteBusy}
                  >
                    Cancelar
                  </button>
                  {deleteHasPassword && (
                    <button
                      type="submit"
                      className="veto-confirm__accept veto-confirm__accept--danger"
                      disabled={deleteBusy || !deletePassword}
                    >
                      {deleteBusy ? (
                        <LoaderCircle
                          size={16}
                          className="veto-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Trash2 size={16} aria-hidden="true" />
                      )}
                      {deleteBusy ? 'Verificando…' : 'Verificar y eliminar'}
                    </button>
                  )}
                </div>
              </form>
            )}

            {deleteStep === 'pin' && (
              <form
                className="account-delete__pin"
                onSubmit={handleAppLockPinDelete}
              >
                <div className="account-delete__security">
                  <span>
                    <KeyRound size={16} aria-hidden="true" />
                    Escribe el PIN de tu app para confirmar.
                  </span>
                </div>

                <label className="customize-field account-delete__field">
                  <span className="customize-field__label">
                    PIN de {APP_LOCK_MIN_PIN} a {APP_LOCK_MAX_PIN} dígitos
                  </span>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="[0-9]*"
                    maxLength={APP_LOCK_MAX_PIN}
                    value={deletePin}
                    onChange={(event) => {
                      setDeletePin(normalizePin(event.target.value))
                      setDeleteError('')
                    }}
                    placeholder="••••"
                    aria-label="PIN de la app"
                    autoFocus
                  />
                </label>

                {deleteError && (
                  <p className="account-delete__error" role="alert">
                    {deleteError}
                  </p>
                )}

                <div className="veto-confirm__actions">
                  <button
                    type="button"
                    className="veto-confirm__cancel"
                    onClick={() => {
                      setDeleteStep('confirm')
                      setDeletePin('')
                      setDeleteError('')
                    }}
                    disabled={deleteBusy}
                  >
                    Volver
                  </button>
                  <button
                    type="submit"
                    className="veto-confirm__accept veto-confirm__accept--danger"
                    disabled={
                      deleteBusy || deletePin.length < APP_LOCK_MIN_PIN
                    }
                  >
                    {deleteBusy ? (
                      <LoaderCircle
                        size={16}
                        className="veto-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Trash2 size={16} aria-hidden="true" />
                    )}
                    {deleteBusy ? 'Eliminando…' : 'Verificar y eliminar'}
                  </button>
                </div>
              </form>
            )}

            {deleteStep === 'code' && (
              <>
                <div className="account-delete__code account-delete__code--email">
                  <Mail size={22} aria-hidden="true" />
                  <span>
                    {deleteCodeBusy
                      ? 'Enviando código'
                      : deleteCodeSent
                        ? 'Código enviado'
                        : 'No se pudo enviar'}
                  </span>
                  <strong>{deleteEmail || 'tu correo'}</strong>
                  <small>
                    {deleteCodeBusy
                      ? 'Estamos enviando el código de verificación a tu correo.'
                      : deleteCodeSent
                        ? 'Revisa tu bandeja de entrada y la carpeta de spam. Escribe abajo el código que aparece en el correo.'
                        : 'Comprueba tu conexión y pulsa «Reenviar código» para intentarlo otra vez.'}
                  </small>
                </div>

                <label className="customize-field account-delete__field">
                  <span className="customize-field__label">
                    Código de verificación
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    maxLength={10}
                    value={deleteInput}
                    onChange={(event) => {
                      setDeleteInput(
                        event.target.value.replace(/\D/g, '').slice(0, 10),
                      )
                      setDeleteError('')
                    }}
                    placeholder="000000"
                    aria-label="Código de verificación"
                    autoFocus
                  />
                </label>

                {deleteError && (
                  <p className="account-delete__error" role="alert">
                    {deleteError}
                  </p>
                )}

                <div className="veto-confirm__actions">
                  <button
                    type="button"
                    className="veto-confirm__cancel"
                    onClick={() => {
                      if (deleteOnlyEmail) {
                        closeDeleteAccount()
                        return
                      }

                      setDeleteStep('confirm')
                      setDeleteInput('')
                      setDeleteError('')
                    }}
                    disabled={deleteBusy || deleteCodeBusy}
                  >
                    {deleteOnlyEmail ? 'Cancelar' : 'Volver'}
                  </button>
                  <button
                    type="button"
                    className="veto-confirm__accept veto-confirm__accept--danger"
                    onClick={handleCodeDelete}
                    disabled={
                      deleteBusy || deleteCodeBusy || deleteInput.length < 6
                    }
                  >
                    {deleteBusy ? (
                      <LoaderCircle
                        size={16}
                        className="veto-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Trash2 size={16} aria-hidden="true" />
                    )}
                    {deleteBusy ? 'Eliminando…' : 'Eliminar definitivamente'}
                  </button>
                </div>

                <button
                  type="button"
                  className="account-delete__link"
                  onClick={handleCodeResend}
                  disabled={deleteBusy || deleteCodeBusy || deleteResendIn > 0}
                >
                  <RefreshCw
                    size={14}
                    className={deleteCodeBusy ? 'veto-spin' : undefined}
                    aria-hidden="true"
                  />
                  {deleteCodeBusy
                    ? 'Enviando…'
                    : deleteResendIn > 0
                      ? `Reenviar en ${deleteResendIn} s`
                      : 'Reenviar código'}
                </button>
              </>
            )}
          </section>
        </div>
      )}

      {cropSource && (
        <Suspense fallback={null}>
          <ImageCropDialog
          source={cropSource.source}
          aspect={
            cropSource.target === 'banner'
              ? BANNER_IMAGE_WIDTH / BANNER_IMAGE_HEIGHT
              : 1
          }
          title={
            cropSource.target === 'banner'
              ? 'Ajusta tu banner'
              : 'Ajusta tu foto'
          }
          initialFraming={cropSource.initialFraming ?? DEFAULT_FRAMING}
          description="Arrastra y acerca para elegir el área visible"
          hint={
            cropSource.target === 'banner'
              ? 'El recuadro marca el área visible del banner. La imagen completa se conserva en la mejor calidad permitida.'
              : 'El recuadro marca el área visible de tu foto. La imagen completa se conserva en la mejor calidad permitida.'
          }
          applyLabel={
            cropSource.existing
              ? 'Guardar encuadre'
              : cropSource.target === 'banner'
                ? 'Usar este banner'
                : 'Usar esta foto'
          }
            busy={cropBusy}
            onCancel={handleCropCancel}
            onApply={handleCropApply}
          />
        </Suspense>
      )}

      {accountCrop && (
        <Suspense fallback={null}>
          <ImageCropDialog
          source={accountCrop.source}
          aspect={
            accountCrop.target === 'banner'
              ? BANNER_IMAGE_WIDTH / BANNER_IMAGE_HEIGHT
              : 1
          }
          title={
            accountCrop.target === 'banner'
              ? 'Ajusta tu banner'
              : 'Ajusta tu foto'
          }
          initialFraming={accountCrop.initialFraming ?? DEFAULT_FRAMING}
          description="Arrastra y acerca para elegir el área visible"
          hint={
            accountCrop.target === 'banner'
              ? 'El recuadro marca el área visible del banner. La imagen completa se sube y se adapta automáticamente al tamaño permitido.'
              : 'El recuadro marca el área visible de tu foto. La imagen completa se sube y se adapta automáticamente al tamaño permitido.'
          }
          applyLabel={
            accountCrop.existing
              ? 'Guardar encuadre'
              : accountCrop.target === 'banner'
                ? 'Usar este banner'
                : 'Usar esta foto'
          }
            busy={cropBusy}
            onCancel={handleAccountCropCancel}
            onApply={handleAccountCropApply}
          />
        </Suspense>
      )}

      {accountPreview && (
        <Suspense fallback={null}>
          <ImageLightbox
            image={accountPreview.src}
            alt={accountPreview.alt}
            title={accountPreview.title}
            subtitle="Configuración · Cuenta"
            onClose={() => setAccountPreview(null)}
          />
        </Suspense>
      )}
    </Sheet>
  )
}
