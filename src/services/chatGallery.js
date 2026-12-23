import { Capacitor, registerPlugin } from '@capacitor/core'

const NativeFiunGallery = registerPlugin('FiunGallery')

/** El chat usa el selector nativo ligero cuando está disponible. */
export function canPickChatGalleryNatively() {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable('FiunGallery')
  )
}

/**
 * Abre la galería nativa y devuelve los medios con una miniatura acotada.
 * El archivo original se copia sin recomprimir ni decodificar a resolución
 * completa.
 */
export function pickChatGalleryMedia({
  limit = 10,
  allowedMultiple = true,
} = {}) {
  return NativeFiunGallery.pickMedia({
    mediaType: 'all',
    allowMultipleSelection: allowedMultiple,
    limit,
  })
}
