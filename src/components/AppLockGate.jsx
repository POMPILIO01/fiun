import { useCallback, useEffect, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Fingerprint, KeyRound, LoaderCircle, LockKeyhole } from 'lucide-react'
import fiunLogo from '../assets/fiun-logo.png'
import { useBackOverlay } from '../hooks/useBackOverlay'
import { notifyAppReady } from '../utils/appReady'
import {
  APP_LOCK_MAX_PIN,
  APP_LOCK_MIN_PIN,
  checkAppLockBiometry,
  hasAppLock,
  isAppLockBiometricCancel,
  normalizePin,
  readAppLock,
  subscribeAppLockChanges,
  subscribeAppLockNow,
  verifyAppLockBiometric,
  verifyAppLockPin,
} from '../services/appLock'

/** Vuelve a bloquear la app si estuvo en segundo plano al menos este tiempo. */
const RESUME_LOCK_DELAY_MS = 30_000

export default function AppLockGate({ userId, children, deferChildren = false }) {
  const [config, setConfig] = useState(() => readAppLock(userId))
  const [locked, setLocked] = useState(() =>
    Boolean(userId && hasAppLock(readAppLock(userId))),
  )
  // En el arranque bloqueado no montamos la app pesada detrás del candado.
  // Si ya se desbloqueó una vez, al volver a bloquearse conservamos su estado
  // montado (igual que antes) para no perder navegación ni borradores.
  const [hasMountedChildren, setHasMountedChildren] = useState(() => !locked)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [biometry, setBiometry] = useState({
    available: false,
    checked: false,
  })
  const autoPrompted = useRef(false)
  const pinInput = useRef(null)

  // El candado es una pantalla útil: retira la splash estática sin esperar a
  // que termine la comprobación de biometría.
  useEffect(() => {
    if (locked) notifyAppReady()
  }, [locked])

  // Mantiene la configuración al día cuando se crea o elimina el bloqueo.
  useEffect(() => {
    return subscribeAppLockChanges(userId, () => {
      setConfig(readAppLock(userId))
    })
  }, [userId])

  useEffect(() => {
    return subscribeAppLockNow(() => {
      const next = readAppLock(userId)

      setConfig(next)

      if (hasAppLock(next)) {
        setPin('')
        setError('')
        setLocked(true)
      }
    })
  }, [userId])

  useEffect(() => {
    let active = true

    checkAppLockBiometry().then((info) => {
      if (active) setBiometry({ ...info, checked: true })
    })

    return () => {
      active = false
    }
  }, [])

  const unlockWithBiometric = useCallback(async () => {
    if (busy) return

    setBusy(true)
    setError('')

    try {
      await verifyAppLockBiometric('Usa tu huella para entrar en Fiun.')
      setPin('')
      setHasMountedChildren(true)
      setLocked(false)
    } catch (unlockError) {
      if (isAppLockBiometricCancel(unlockError)) {
        // Al cancelar, deja el PIN listo si también está configurado.
        if (config.pinHash) {
          window.setTimeout(() => pinInput.current?.focus(), 120)
        }
      } else {
        setError(
          unlockError?.message ||
            'No se pudo verificar tu huella. Usa tu PIN o inténtalo de nuevo.',
        )
      }
    } finally {
      setBusy(false)
    }
  }, [busy, config.pinHash])

  // Pide la huella automáticamente al mostrar la pantalla de bloqueo, sin
  // obligar a pulsar ningún botón de confirmación.
  useEffect(() => {
    if (!locked) {
      autoPrompted.current = false
      return undefined
    }

    if (!config.biometric || !biometry.available || autoPrompted.current) {
      return undefined
    }

    autoPrompted.current = true
    unlockWithBiometric()

    return undefined
  }, [biometry.available, config.biometric, locked, unlockWithBiometric])

  // Refuerza el bloqueo al volver de segundo plano tras un rato.
  useEffect(() => {
    if (!hasAppLock(config)) return undefined

    let hiddenAt = 0
    let listenerHandle = null
    let disposed = false

    function applyResumeLock() {
      if (!hiddenAt) return

      const elapsed = Date.now() - hiddenAt
      hiddenAt = 0

      if (elapsed < RESUME_LOCK_DELAY_MS) return

      const next = readAppLock(userId)
      setConfig(next)

      if (!hasAppLock(next)) return

      setPin('')
      setError('')
      setLocked(true)
    }

    function handleAppState({ isActive }) {
      if (!isActive) hiddenAt = Date.now()
      else applyResumeLock()
    }

    function handleVisibility() {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now()
      else applyResumeLock()
    }

    CapacitorApp.addListener('appStateChange', handleAppState)
      .then((handle) => {
        if (disposed) handle.remove()
        else listenerHandle = handle
      })
      .catch(() => {})

    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      disposed = true
      listenerHandle?.remove()
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [config, userId])

  // Mientras está bloqueado, el botón atrás de Android no cierra la app ni
  // navega por debajo; el gesto de borde tampoco debe mover la tarjeta.
  useBackOverlay(locked, () => {}, {
    animate: false,
    swipe: false,
  })

  useEffect(() => {
    if (!locked) return undefined

    let handle = null
    let active = true

    CapacitorApp.addListener('backButton', () => {})
      .then((listener) => {
        if (active) handle = listener
        else listener.remove()
      })
      .catch(() => {})

    return () => {
      active = false
      handle?.remove()
    }
  }, [locked])

  // Enfoca el PIN en cuanto se muestra el bloqueo, salvo que la huella se vaya
  // a pedir automáticamente (así no aparece el teclado detrás del diálogo).
  useEffect(() => {
    if (!locked || !config.pinHash) return undefined
    if (config.biometric && (!biometry.checked || biometry.available)) {
      return undefined
    }

    const timer = window.setTimeout(() => pinInput.current?.focus(), 120)
    return () => window.clearTimeout(timer)
  }, [
    biometry.available,
    biometry.checked,
    config.biometric,
    config.pinHash,
    locked,
  ])

  async function submitPin(value) {
    if (busy) return

    if (value.length < APP_LOCK_MIN_PIN) {
      setError(`El PIN debe tener entre ${APP_LOCK_MIN_PIN} y ${APP_LOCK_MAX_PIN} dígitos.`)
      return
    }

    setBusy(true)
    setError('')

    try {
      const valid = await verifyAppLockPin(userId, value)

      if (valid) {
        setPin('')
        setHasMountedChildren(true)
        setLocked(false)
      } else {
        setPin('')
        setError('PIN incorrecto. Inténtalo de nuevo.')
      }
    } catch {
      setError('No se pudo comprobar el PIN. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    await submitPin(pin)
  }

  function handlePinChange(event) {
    const next = normalizePin(event.target.value)

    if (busy) return

    setPin(next)
    setError('')

    // Con el PIN completo no hace falta pulsar "Desbloquear".
    if (
      config.pinLength >= APP_LOCK_MIN_PIN &&
      next.length === config.pinLength
    ) {
      submitPin(next)
    }
  }

  if (!locked) {
    return <div className="app-lock-gate">{children}</div>
  }

  const showPin = Boolean(config.pinHash)
  const showBiometric = config.biometric && biometry.available
  const biometryChecking = config.biometric && !biometry.checked
  const biometricUnavailable =
    config.biometric && biometry.checked && !biometry.available

  const showChildrenBehindLock = !deferChildren || hasMountedChildren

  return (
    <>
      {showChildrenBehindLock && (
        <div className="app-lock-gate" inert>
          {children}
        </div>
      )}

      <div
        className="app-lock"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-lock-title"
      >
        <div className="app-lock__card">
          <span className="app-lock__mark" aria-hidden="true">
            <img src={fiunLogo} alt="" draggable="false" />
          </span>

          <span className="app-lock__badge">
            <LockKeyhole size={13} aria-hidden="true" />
            Bloqueo de Fiun
          </span>

          <h1 id="app-lock-title">Fiun está bloqueado</h1>
          <p className="app-lock__copy">
            {showPin && showBiometric
              ? 'Escribe tu PIN o usa tu huella para entrar.'
              : showPin
                ? 'Escribe tu PIN de la app para entrar.'
                : biometryChecking
                  ? 'Preparando tu huella digital…'
                  : biometricUnavailable
                    ? 'La huella no está disponible ahora mismo.'
                    : 'Usa tu huella para entrar en Fiun.'}
          </p>

          {showPin && (
            <form className="app-lock__form" onSubmit={handleSubmit}>
              <label className="app-lock__label" htmlFor="app-lock-pin">
                PIN de {APP_LOCK_MIN_PIN} a {APP_LOCK_MAX_PIN} dígitos
              </label>
              <input
                ref={pinInput}
                id="app-lock-pin"
                className={`app-lock__pin ${error ? 'has-error' : ''}`}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                pattern="[0-9]*"
                maxLength={APP_LOCK_MAX_PIN}
                value={pin}
                placeholder="PIN"
                disabled={busy}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'app-lock-error' : undefined}
                onChange={handlePinChange}
              />

              <button
                type="submit"
                className="btn btn--primary app-lock__submit"
                disabled={busy || pin.length < APP_LOCK_MIN_PIN}
              >
                {busy ? (
                  <LoaderCircle
                    size={18}
                    className="auth-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <KeyRound size={18} aria-hidden="true" />
                )}
                {busy ? 'Comprobando…' : 'Desbloquear'}
              </button>
            </form>
          )}

          {showBiometric && (
            <button
              type="button"
              className="app-lock__biometric"
              onClick={unlockWithBiometric}
              disabled={busy}
            >
              {busy ? (
                <LoaderCircle
                  size={20}
                  className="auth-spin"
                  aria-hidden="true"
                />
              ) : (
                <Fingerprint size={20} aria-hidden="true" />
              )}
              Usar huella digital
            </button>
          )}

          {biometricUnavailable && !showPin && (
            <p className="app-lock__error" role="alert">
              La huella no está disponible en este dispositivo. Actívala de
              nuevo desde Configuración.
            </p>
          )}

          {error && (
            <p className="app-lock__error" id="app-lock-error" role="alert">
              {error}
            </p>
          )}

          <small className="app-lock__hint">
            Solo tú puedes desbloquear esta cuenta.
          </small>
        </div>
      </div>
    </>
  )
}
