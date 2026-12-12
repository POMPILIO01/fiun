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

/** Cada cuánto se consulta version.json mientras la app está abierta. */
export const UPDATE_CHECK_INTERVAL_MS = 60_000
