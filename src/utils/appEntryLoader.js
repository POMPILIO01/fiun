/**
 * Carga diferida pero cacheada de la app autenticada. Al esperar este módulo
 * antes de montar React (cuando ya hay sesión local) el primer render ya
 * incluye chats, cabecera y datos de la caché: sin pantallas intermedias ni
 * saltos de layout.
 */
let loadedAppEntry = null
let appEntryPromise = null

export function preloadAppEntry() {
  if (loadedAppEntry) return Promise.resolve(loadedAppEntry)

  if (!appEntryPromise) {
    appEntryPromise = import('../AppEntry')
      .then((module) => {
        loadedAppEntry = module.default
        return loadedAppEntry
      })
      .catch((error) => {
        appEntryPromise = null
        throw error
      })
  }

  return appEntryPromise
}

export function getLoadedAppEntry() {
  return loadedAppEntry
}
