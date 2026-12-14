/**
 * Administración de Fiun.
 *
 * Solo esta cuenta puede abrir el panel y ejecutar acciones de administrador.
 * La comprobación importante vive en la Edge Function `fiun-admin`; aquí solo
 * se usa para mostrar u ocultar el acceso en la interfaz.
 */
export const ADMIN_EMAIL = 'frankeliezers@gmail.com'

export const PASSWORD_MASK = '••••••••'

export function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase()
}

export function isAdminEmail(email) {
  return normalizeEmail(email) === ADMIN_EMAIL
}

/**
 * Vista previa local del panel durante `npm run dev`.
 *
 * No otorga permisos reales: el panel muestra datos de ejemplo y la Edge
 * Function sigue rechazando cualquier llamada que no venga de ADMIN_EMAIL.
 * En una build de producción `import.meta.env.DEV` es false.
 */
export const ADMIN_PREVIEW =
  import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('adminPreview') === '1'
