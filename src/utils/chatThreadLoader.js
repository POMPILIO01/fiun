let loadedModule = null
let loadingPromise = null

/**
 * Precarga diferida del hilo de chat. En un arranque normal el chunk se pide
 * en tiempo libre; si la app se abre desde una notificación se precarga antes
 * del primer render para pintar el chat desde la caché sin esperas.
 */
export function preloadChatThread() {
  if (loadedModule) return Promise.resolve(loadedModule)

  if (!loadingPromise) {
    loadingPromise = import('../components/ChatThread')
      .then((module) => {
        loadedModule = module
        return module
      })
      .catch((error) => {
        loadingPromise = null
        throw error
      })
  }

  return loadingPromise
}

export function loadChatThread() {
  return preloadChatThread()
}

export function getLoadedChatThread() {
  return loadedModule?.default ?? null
}
