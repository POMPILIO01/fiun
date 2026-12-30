import { ADMIN_EMAIL, ADMIN_PREVIEW, isAdminEmail } from '../config/admin'
import { getSupabase } from '../config/supabase'

function functionErrorMessage(error, fallback) {
  const context = error?.context

  if (context && typeof context.json === 'function') {
    return context
      .clone()
      .json()
      .then((body) => body?.error || body?.message || fallback)
      .catch(() => fallback)
  }

  return Promise.resolve(error?.message || fallback)
}

async function invokeAdmin(body, fallback) {
  const client = await getSupabase()
  if (!client) {
    throw new Error('Supabase no está configurado.')
  }

  const { data: sessionData, error: sessionError } =
    await client.auth.getSession()

  if (sessionError) throw sessionError

  const accessToken = sessionData?.session?.access_token
  if (!accessToken) {
    throw new Error('Tu sesión caducó. Vuelve a iniciar sesión.')
  }

  const { data, error } = await client.functions.invoke('fiun-admin', {
    headers: { Authorization: `Bearer ${accessToken}` },
    body,
  })

  if (error) {
    const message = await functionErrorMessage(error, fallback)

    if (/invalid jwt|missing authorization|unauthorized|jwt expired/i.test(message)) {
      throw new Error('Tu sesión caducó. Vuelve a iniciar sesión.')
    }

    throw new Error(message)
  }

  if (data?.error) throw new Error(data.error)

  return data ?? {}
}

/* -------------------------------------------------------------------------- */
/* Vista previa de desarrollo                                                  */
/* -------------------------------------------------------------------------- */

const PREVIEW_NOW = new Date().toISOString()

let previewUsers = [
  {
    id: 'preview-admin',
    email: ADMIN_EMAIL,
    username: 'frankeliezers',
    full_name: 'Frank Sira Vivas',
    avatar_url: '',
    banner_url: '',
    status: 'online',
    status_message: 'Administrador de Fiun',
    created_at: '2026-12-12T16:44:48.000Z',
    last_sign_in_at: PREVIEW_NOW,
    email_confirmed_at: '2026-12-12T16:56:50.000Z',
    banned_until: null,
    provider: 'google',
    is_admin: true,
  },
  {
    id: 'preview-user-1',
    email: 'maria@example.com',
    username: 'maria',
    full_name: 'María Rodríguez',
    avatar_url: '',
    banner_url: '',
    status: 'online',
    status_message: 'Disponible',
    created_at: '2026-12-13T10:12:00.000Z',
    last_sign_in_at: '2026-12-14T08:21:00.000Z',
    email_confirmed_at: '2026-12-13T10:12:00.000Z',
    banned_until: null,
    provider: 'email',
    is_admin: false,
  },
  {
    id: 'preview-user-2',
    email: 'carlos@example.com',
    username: 'carlos.dev',
    full_name: 'Carlos Méndez',
    avatar_url: '',
    banner_url: '',
    status: 'ausente',
    status_message: 'Volveré en un rato',
    created_at: '2026-12-13T14:35:00.000Z',
    last_sign_in_at: '2026-12-13T20:10:00.000Z',
    email_confirmed_at: '2026-12-13T14:35:00.000Z',
    banned_until: null,
    provider: 'email',
    is_admin: false,
  },
  {
    id: 'preview-user-3',
    email: 'lucia@example.com',
    username: 'lucia_23',
    full_name: 'Lucía Fernández',
    avatar_url: '',
    banner_url: '',
    status: 'ocupado',
    status_message: '',
    created_at: '2026-12-14T06:05:00.000Z',
    last_sign_in_at: '2026-12-14T09:42:00.000Z',
    email_confirmed_at: '2026-12-14T06:05:00.000Z',
    banned_until: null,
    provider: 'google',
    is_admin: false,
  },
]

function previewList() {
  return previewUsers.map((user) => ({ ...user }))
}

function previewUpdate(userId, { profile, password, banned } = {}) {
  const index = previewUsers.findIndex((user) => user.id === userId)

  if (index < 0) throw new Error('No encontramos ese usuario.')

  const current = previewUsers[index]
  const next = { ...current }

  if (profile) {
    for (const key of [
      'username',
      'full_name',
      'email',
      'status',
      'status_message',
      'avatar_url',
      'banner_url',
    ]) {
      if (profile[key] !== undefined) next[key] = profile[key]
    }
  }

  if (banned !== undefined) {
    next.banned_until = banned
      ? new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000).toISOString()
      : null
  }

  if (password) {
    next.password_updated_at = new Date().toISOString()
  }

  next.is_admin = isAdminEmail(next.email)
  previewUsers = previewUsers.map((user, position) =>
    position === index ? next : user,
  )

  return { ...next }
}

function previewDelete(userId) {
  const target = previewUsers.find((user) => user.id === userId)

  if (!target) throw new Error('No encontramos ese usuario.')
  if (target.is_admin) throw new Error('La cuenta administradora no se puede eliminar.')

  previewUsers = previewUsers.filter((user) => user.id !== userId)

  return { deleted: true }
}

/* -------------------------------------------------------------------------- */
/* Errores de la app                                                           */
/* -------------------------------------------------------------------------- */

let previewErrorReports = [
  {
    id: 'preview-error-1',
    created_at: '2026-12-30T06:29:55.000Z',
    platform: 'android',
    source: 'native_crash',
    app_version: '1.14.152',
    device: 'Infinix X6525B · Android 13 (API 33)',
    user_id: 'preview-user-1',
    username: 'maria',
    message: 'java.lang.NullPointerException: Attempt to invoke virtual method on a null object reference',
    stack:
      'java.lang.NullPointerException: Attempt to invoke virtual method on a null object reference\n\tat com.fiun.app.FiunMessageNotifier.show(FiunMessageNotifier.java:140)\n\tat com.fiun.app.FiunFirebaseMessagingService.onMessageReceived(FiunFirebaseMessagingService.java:120)',
    context: 'Crash en hilo main',
    resolved: false,
  },
  {
    id: 'preview-error-2',
    created_at: '2026-12-30T05:42:10.000Z',
    platform: 'web',
    source: 'javascript',
    app_version: '1.14.152',
    device: 'SM-G998B · Android 15 (API 35)',
    user_id: null,
    username: null,
    message: 'TypeError: Cannot read properties of undefined (reading "id")',
    stack:
      'TypeError: Cannot read properties of undefined (reading "id")\n\tat ConversationListItem (ConversationListItem.jsx:42:18)',
    context: '/ · visible',
    resolved: false,
  },
]

function previewErrorList() {
  return previewErrorReports.map((report) => ({ ...report }))
}

function previewDeleteError(errorId) {
  const exists = previewErrorReports.some((report) => report.id === errorId)
  previewErrorReports = previewErrorReports.filter(
    (report) => report.id !== errorId,
  )
  return { deleted: exists }
}

/* -------------------------------------------------------------------------- */
/* API pública                                                                 */
/* -------------------------------------------------------------------------- */

export async function fetchAdminUsers() {
  if (ADMIN_PREVIEW) return previewList()

  const data = await invokeAdmin(
    { action: 'list' },
    'No se pudo cargar la lista de usuarios.',
  )

  return Array.isArray(data.users) ? data.users : []
}

export async function updateAdminUser(userId, changes) {
  if (!userId) throw new Error('Falta el usuario que quieres modificar.')
  if (ADMIN_PREVIEW) return previewUpdate(userId, changes)

  return invokeAdmin(
    {
      action: 'update',
      userId,
      profile: changes?.profile ?? {},
      password: changes?.password || undefined,
      banned:
        typeof changes?.banned === 'boolean' ? changes.banned : undefined,
    },
    'No se pudo actualizar el usuario.',
  )
}

export async function deleteAdminUser(userId) {
  if (!userId) throw new Error('Falta el usuario que quieres eliminar.')
  if (ADMIN_PREVIEW) return previewDelete(userId)

  return invokeAdmin(
    { action: 'delete', userId },
    'No se pudo eliminar el usuario.',
  )
}

export async function fetchAdminErrorReports(limit = 80) {
  if (ADMIN_PREVIEW) return previewErrorList()

  const client = await getSupabase()
  if (!client) throw new Error('Supabase no está configurado.')

  const { data, error } = await client.rpc('fiun_admin_error_reports', {
    p_limit: limit,
  })

  if (error) {
    const detail = String(error.message || '').trim()
    if (/no autorizado|permission|42501/i.test(detail)) {
      throw new Error('Esta cuenta no tiene permisos de administrador.')
    }
    throw new Error(detail || 'No se pudieron cargar los errores.')
  }

  return Array.isArray(data) ? data : []
}

export async function deleteAdminErrorReport(errorId) {
  if (!errorId) throw new Error('Falta el error que quieres eliminar.')
  if (ADMIN_PREVIEW) return previewDeleteError(errorId)

  const client = await getSupabase()
  if (!client) throw new Error('Supabase no está configurado.')

  const { data, error } = await client.rpc(
    'fiun_admin_delete_error_report',
    { p_id: errorId },
  )

  if (error) {
    const detail = String(error.message || '').trim()
    if (/no autorizado|permission|42501/i.test(detail)) {
      throw new Error('Esta cuenta no tiene permisos de administrador.')
    }
    throw new Error(detail || 'No se pudo eliminar el error.')
  }

  return Boolean(data)
}
