import {
  AndroidBiometryStrength,
  BiometricAuth,
  BiometryError,
  BiometryErrorType,
} from '@aparajita/capacitor-biometric-auth'
import { Capacitor } from '@capacitor/core'

const CANCEL_CODES = new Set([
  BiometryErrorType.appCancel,
  BiometryErrorType.systemCancel,
  BiometryErrorType.userCancel,
  BiometryErrorType.userFallback,
])

/** Indica si el teléfono puede verificar con huella/rostro o con su PIN. */
export async function checkDeviceSecurity() {
  if (!Capacitor.isNativePlatform()) {
    return {
      available: false,
      biometryAvailable: false,
      deviceIsSecure: false,
      label: 'código de verificación',
    }
  }

  try {
    const result = await BiometricAuth.checkBiometry()

    return {
      available: Boolean(result.isAvailable || result.deviceIsSecure),
      biometryAvailable: Boolean(result.isAvailable),
      deviceIsSecure: Boolean(result.deviceIsSecure),
      label: result.isAvailable
        ? 'huella, rostro o PIN del dispositivo'
        : 'PIN, patrón o contraseña del dispositivo',
    }
  } catch {
    return {
      available: false,
      biometryAvailable: false,
      deviceIsSecure: false,
      label: 'código de verificación',
    }
  }
}

/** Abre el diálogo nativo de huella/rostro o del código de desbloqueo. */
export async function verifyWithDevice(reason) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Este dispositivo no admite verificación biométrica.')
  }

  await BiometricAuth.authenticate({
    reason,
    cancelTitle: 'Cancelar',
    allowDeviceCredential: true,
    iosFallbackTitle: 'Usar código',
    androidTitle: 'Eliminar cuenta de Fiun',
    androidSubtitle: reason,
    androidConfirmationRequired: false,
    androidBiometryStrength: AndroidBiometryStrength.weak,
  })
}

/** Un cancelación del usuario no debe mostrarse como error. */
export function isDeviceAuthCancel(error) {
  return error instanceof BiometryError && CANCEL_CODES.has(error.code)
}
