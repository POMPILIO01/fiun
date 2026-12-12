/**
 * Información de la build que está ejecutándose.
 *
 * __FIUN_VERSION__ y __FIUN_BUILD_ID__ los inyecta vite.config.js en tiempo de
 * compilación (y también en el servidor de desarrollo).
 */
export const APP_VERSION =
  typeof __FIUN_VERSION__ === 'string' ? __FIUN_VERSION__ : 'dev'

export const APP_BUILD_ID =
  typeof __FIUN_BUILD_ID__ === 'string' ? __FIUN_BUILD_ID__ : 'dev'

/** Cada cuánto se consulta version.json mientras la app web está abierta. */
export const UPDATE_CHECK_INTERVAL_MS = 60_000

/**
 * En Android consultamos la API de GitHub. Bajamos el ritmo para no agotar el
 * límite de peticiones sin autenticar (60 por hora).
 */
export const NATIVE_UPDATE_CHECK_INTERVAL_MS = 10 * 60_000
