import {
  AndroidBiometryStrength,
  BiometricAuth,
  BiometryError,
  BiometryErrorType,
} from '@aparajita/capacitor-biometric-auth'
import { Capacitor } from '@capacitor/core'

const STORAGE_PREFIX = 'fiun-app-lock'
const CHANGE_EVENT = 'fiun-app-lock-changed'
const LOCK_NOW_EVENT = 'fiun-lock-now'

const CANCEL_CODES = new Set([
  BiometryErrorType.appCancel,
  BiometryErrorType.systemCancel,
  BiometryErrorType.userCancel,
  BiometryErrorType.userFallback,
])

export const APP_LOCK_MIN_PIN = 4
export const APP_LOCK_MAX_PIN = 6

const EMPTY_LOCK = Object.freeze({
  biometric: false,
  pinHash: null,
  pinLength: 0,
  pinSalt: null,
})

function storageKey(userId) {
  return `${STORAGE_PREFIX}-${userId}`
}

/** Deja solo dígitos y limita el PIN a 6 cifras. */
export function normalizePin(value) {
  return String(value ?? '')
    .replace(/\D/g, '')
    .slice(0, APP_LOCK_MAX_PIN)
}

export function isValidPin(value) {
  return (
    typeof value === 'string' &&
    value.length >= APP_LOCK_MIN_PIN &&
    value.length <= APP_LOCK_MAX_PIN &&
    /^\d+$/.test(value)
  )
}

export function hasAppLock(config) {
  return Boolean(config?.pinHash || config?.biometric)
}

/** Indica si el bloqueo usa PIN, huella o ambos. */
export function appLockLabel(config) {
  if (config?.pinHash && config?.biometric) {
    return 'Protegido con PIN y huella'
  }

  if (config?.pinHash) return 'Protegido con PIN'
  if (config?.biometric) return 'Protegido con huella'
  return 'Bloqueo desactivado'
}

export function readAppLock(userId) {
  if (!userId || typeof window === 'undefined') return { ...EMPTY_LOCK }

  try {
    const raw = window.localStorage.getItem(storageKey(userId))
    if (!raw) return { ...EMPTY_LOCK }

    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { ...EMPTY_LOCK }

    const pinHash =
      typeof parsed.pinHash === 'string' && parsed.pinHash
        ? parsed.pinHash
        : null
    const pinSalt =
      typeof parsed.pinSalt === 'string' && parsed.pinSalt
        ? parsed.pinSalt
        : null

    return {
      biometric: Boolean(parsed.biometric),
      pinHash: pinHash && pinSalt ? pinHash : null,
      pinLength:
        pinHash && pinSalt
          ? Math.min(
              Math.max(Number(parsed.pinLength) || APP_LOCK_MIN_PIN, APP_LOCK_MIN_PIN),
              APP_LOCK_MAX_PIN,
            )
          : 0,
      pinSalt: pinHash && pinSalt ? pinSalt : null,
    }
  } catch {
    return { ...EMPTY_LOCK }
  }
}

function notifyChange(userId) {
  if (typeof window === 'undefined') return

  try {
    window.dispatchEvent(
      new CustomEvent(CHANGE_EVENT, { detail: { userId } }),
    )
  } catch {
    // El evento es solo una ayuda para la interfaz.
  }
}

function saveAppLock(userId, config) {
  if (!userId || typeof window === 'undefined') return { ...config }

  const next = {
    biometric: Boolean(config.biometric),
    pinHash: config.pinHash ?? null,
    pinLength: config.pinHash ? config.pinLength : 0,
    pinSalt: config.pinHash ? config.pinSalt : null,
  }

  try {
    if (!hasAppLock(next)) {
      window.localStorage.removeItem(storageKey(userId))
    } else {
      window.localStorage.setItem(storageKey(userId), JSON.stringify(next))
    }
  } catch {
    // Sin almacenamiento local no se puede recordar el bloqueo.
  }

  notifyChange(userId)
  return next
}

function randomSalt() {
  try {
    const values = new Uint32Array(4)
    window.crypto.getRandomValues(values)
    return Array.from(values, (value) => value.toString(36)).join('')
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
  }
}

function fallbackHash(text) {
  let first = 0x811c9dc5
  let second = 0x1000193

  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    first = Math.imul(first ^ code, 0x01000193) >>> 0
    second = Math.imul(second + code, 0x85ebca6b) >>> 0
  }

  return `${first.toString(16).padStart(8, '0')}${second
    .toString(16)
    .padStart(8, '0')}`
}

async function hashPin(pin, salt) {
  const text = `${salt}:${pin}`

  try {
    if (window.crypto?.subtle) {
      const data = new TextEncoder().encode(text)
      const digest = await window.crypto.subtle.digest('SHA-256', data)

      return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('')
    }
  } catch {
    // Web Crypto no está disponible en algunos contextos.
  }

  return fallbackHash(text)
}

/** Guarda un PIN nuevo (4 a 6 dígitos) para el bloqueo de la app. */
export async function createAppLockPin(userId, pin) {
  if (!userId) throw new Error('Necesitas iniciar sesión para crear un PIN.')
  if (!isValidPin(pin)) {
    throw new Error('El PIN debe tener entre 4 y 6 dígitos.')
  }

  const salt = randomSalt()
  const pinHash = await hashPin(pin, salt)
  const current = readAppLock(userId)

  return saveAppLock(userId, {
    ...current,
    pinHash,
    pinLength: pin.length,
    pinSalt: salt,
  })
}

export async function verifyAppLockPin(userId, pin) {
  const config = readAppLock(userId)

  if (!config.pinHash || !config.pinSalt || !isValidPin(pin)) return false

  const candidate = await hashPin(pin, config.pinSalt)
  return candidate === config.pinHash
}

export function removeAppLockPin(userId) {
  const current = readAppLock(userId)

  return saveAppLock(userId, {
    ...current,
    pinHash: null,
    pinLength: 0,
    pinSalt: null,
  })
}

export function setAppLockBiometric(userId, enabled) {
  const current = readAppLock(userId)

  return saveAppLock(userId, { ...current, biometric: Boolean(enabled) })
}

export function clearAppLock(userId) {
  if (!userId || typeof window === 'undefined') return

  try {
    window.localStorage.removeItem(storageKey(userId))
  } catch {
    // Sin almacenamiento disponible.
  }

  notifyChange(userId)
}

export function subscribeAppLockChanges(userId, handler) {
  if (typeof window === 'undefined') return () => {}

  function handleChange(event) {
    if (!userId || event?.detail?.userId === userId) handler()
  }

  window.addEventListener(CHANGE_EVENT, handleChange)
  return () => window.removeEventListener(CHANGE_EVENT, handleChange)
}

/** Pide a la pantalla de bloqueo que se muestre ahora mismo. */
export function requestAppLockNow() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(LOCK_NOW_EVENT))
}

export function subscribeAppLockNow(handler) {
  if (typeof window === 'undefined') return () => {}

  window.addEventListener(LOCK_NOW_EVENT, handler)
  return () => window.removeEventListener(LOCK_NOW_EVENT, handler)
}

/** Huella/rostro disponible y registrado en el teléfono. */
export async function checkAppLockBiometry() {
  if (!Capacitor.isNativePlatform()) {
    return { available: false, native: false, label: 'huella digital' }
  }

  try {
    const result = await BiometricAuth.checkBiometry()

    return {
      available: Boolean(result.isAvailable),
      native: true,
      label: 'huella digital',
    }
  } catch {
    return { available: false, native: true, label: 'huella digital' }
  }
}

/** Verifica con la huella (sin aceptar el PIN del sistema). */
export async function verifyAppLockBiometric(reason) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Este dispositivo no admite huella digital.')
  }

  await BiometricAuth.authenticate({
    reason,
    cancelTitle: 'Cancelar',
    allowDeviceCredential: false,
    androidTitle: 'Fiun',
    androidSubtitle: reason,
    androidConfirmationRequired: false,
    androidBiometryStrength: AndroidBiometryStrength.weak,
  })
}

export function isAppLockBiometricCancel(error) {
  return error instanceof BiometryError && CANCEL_CODES.has(error.code)
}
