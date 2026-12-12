/**
 * Autenticación temporal de desarrollo.
 *
 * Mientras DEV_MODE sea true la app usa siempre este usuario de prueba y no
 * muestra pantalla de login. Cuando exista autenticación real, basta con
 * reemplazar getCurrentUser() por la sesión del backend.
 */
export const DEV_MODE = import.meta.env.DEV

export const DEV_USER = Object.freeze({
  id: 'user_test_1',
  nombre: 'Usuario Prueba',
  email: 'prueba@local.dev',
})

export function getCurrentUser() {
  return DEV_MODE ? DEV_USER : null
}

export const CURRENT_USER = getCurrentUser()
