import { createClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

/**
 * Cuenta administradora. Se puede cambiar con el secreto FIUN_ADMIN_EMAIL de
 * la Edge Function, pero nunca se acepta un correo enviado desde el cliente.
 */
const ADMIN_EMAIL = (
  Deno.env.get('FIUN_ADMIN_EMAIL') ?? 'frankeliezers@gmail.com'
)
  .trim()
  .toLowerCase()

const USERNAME_PATTERN = /^[a-z0-9._]{3,20}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const STATUS_VALUES = new Set(['online', 'ausente', 'ocupado'])
const BUCKETS = ['avatars', 'statuses', 'stores', 'chat_media']

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type AdminClient = ReturnType<typeof createClient>

type ProfileRow = {
  id: string
  username: string | null
  full_name: string | null
  email: string | null
  avatar_url: string | null
  banner_url: string | null
  status: string | null
  status_message: string | null
  created_at: string | null
  last_seen_at: string | null
}

type AdminUpdateAttributes = {
  email?: string
  email_confirm?: boolean
  password?: string
  ban_duration?: string
  user_metadata?: Record<string, unknown>
}

type AdminUser = {
  id: string
  email: string
  username: string | null
  full_name: string
  avatar_url: string | null
  banner_url: string | null
  status: string
  status_message: string | null
  created_at: string | null
  last_sign_in_at: string | null
  email_confirmed_at: string | null
  banned_until: string | null
  provider: string
  is_admin: boolean
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

function bearerToken(request: Request) {
  const header = request.headers.get('Authorization') ?? ''
  const match = header.match(/^Bearer\s+(.+)$/i)

  return match?.[1]?.trim() || ''
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }

  return fallback
}

function cleanText(value: unknown, maxLength: number) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, maxLength)
}

function cleanOptionalUrl(value: unknown) {
  const text = String(value ?? '').trim()
  return text ? text.slice(0, 2048) : null
}

async function assertAdmin(client: AdminClient, token: string) {
  const { data, error } = await client.auth.getUser(token)

  if (error || !data?.user?.id) {
    return { error: 'Tu sesión caducó. Vuelve a iniciar sesión.', status: 401 }
  }

  const email = String(data.user.email ?? '').trim().toLowerCase()

  if (email !== ADMIN_EMAIL) {
    return {
      error: 'Esta cuenta no tiene permisos de administrador.',
      status: 403,
    }
  }

  return { user: data.user }
}

/** Lista recursivamente los archivos de una carpeta del bucket. */
async function listFiles(
  admin: AdminClient,
  bucket: string,
  prefix: string,
): Promise<string[]> {
  const { data, error } = await admin.storage.from(bucket).list(prefix, {
    limit: 1000,
    sortBy: { column: 'name', order: 'asc' },
  })

  if (error) throw error

  const paths: string[] = []

  for (const item of data ?? []) {
    if (!item?.name) continue

    const path = prefix ? `${prefix}/${item.name}` : item.name

    if (item.id === null || item.id === undefined) {
      paths.push(...(await listFiles(admin, bucket, path)))
    } else {
      paths.push(path)
    }
  }

  return paths
}

async function listUsers(admin: AdminClient): Promise<AdminUser[]> {
  const { data, error } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  })

  if (error) throw error

  const authUsers = data?.users ?? []
  const ids = authUsers.map((user) => user.id)
  const profiles = new Map<string, ProfileRow>()

  if (ids.length > 0) {
    const { data: rows, error: profileError } = await admin
      .from('profiles')
      .select(
        'id, username, full_name, email, avatar_url, banner_url, status, status_message, created_at, last_seen_at',
      )
      .in('id', ids)

    if (profileError) throw profileError

    for (const row of (rows ?? []) as ProfileRow[]) {
      profiles.set(row.id, row)
    }
  }

  return authUsers
    .map((user) => {
      const profile = profiles.get(user.id)
      const metadata = user.user_metadata ?? {}
      const email = String(user.email ?? profile?.email ?? '').toLowerCase()

      return {
        id: user.id,
        email,
        username: profile?.username ?? metadata.username ?? null,
        full_name:
          profile?.full_name ||
          cleanText(metadata.full_name ?? metadata.name, 60),
        avatar_url: profile?.avatar_url ?? metadata.avatar_url ?? null,
        banner_url: profile?.banner_url ?? null,
        status: profile?.status ?? 'online',
        status_message: profile?.status_message ?? null,
        created_at: user.created_at ?? profile?.created_at ?? null,
        last_sign_in_at: user.last_sign_in_at ?? null,
        email_confirmed_at: user.email_confirmed_at ?? null,
        banned_until: user.banned_until ?? null,
        provider: user.app_metadata?.provider ?? 'email',
        is_admin: email === ADMIN_EMAIL,
      } satisfies AdminUser
    })
    .sort((first, second) => {
      if (first.is_admin !== second.is_admin) {
        return first.is_admin ? -1 : 1
      }

      return (
        new Date(second.created_at ?? 0).getTime() -
        new Date(first.created_at ?? 0).getTime()
      )
    })
}

async function updateUser(admin: AdminClient, body: Record<string, unknown>) {
  const userId = String(body.userId ?? '').trim()
  if (!userId) return json({ error: 'Falta el usuario a modificar.' }, 400)

  const { data: target, error: targetError } =
    await admin.auth.admin.getUserById(userId)

  if (targetError || !target?.user?.id) {
    return json({ error: 'No encontramos ese usuario.' }, 404)
  }

  const targetUser = target.user
  const targetEmail = String(targetUser.email ?? '').trim().toLowerCase()
  const targetIsAdmin = targetEmail === ADMIN_EMAIL

  const rawProfile =
    body.profile && typeof body.profile === 'object'
      ? (body.profile as Record<string, unknown>)
      : {}

  const password =
    typeof body.password === 'string' ? body.password : ''
  const banned =
    typeof body.banned === 'boolean' ? body.banned : undefined

  const profilePatch: Record<string, unknown> = {}
  const authPatch: AdminUpdateAttributes = {}
  const authMetadata: Record<string, unknown> = {}

  if (rawProfile.full_name !== undefined) {
    const fullName = cleanText(rawProfile.full_name, 60)
    if (!fullName) {
      return json({ error: 'Escribe el nombre completo del usuario.' }, 400)
    }

    profilePatch.full_name = fullName
    authMetadata.full_name = fullName
  }

  if (rawProfile.username !== undefined) {
    const username = String(rawProfile.username ?? '').trim().toLowerCase()

    if (!USERNAME_PATTERN.test(username)) {
      return json(
        {
          error:
            'El nombre de usuario debe tener entre 3 y 20 caracteres y solo puede usar letras minúsculas, números, puntos o guiones bajos.',
        },
        400,
      )
    }

    const { data: existing } = await admin
      .from('profiles')
      .select('id')
      .eq('username', username)
      .neq('id', userId)
      .maybeSingle()

    if (existing) {
      return json({ error: 'Ese nombre de usuario ya está en uso.' }, 409)
    }

    profilePatch.username = username
    authMetadata.username = username
  }

  if (rawProfile.email !== undefined) {
    const email = String(rawProfile.email ?? '').trim().toLowerCase()

    if (!EMAIL_PATTERN.test(email)) {
      return json({ error: 'Escribe un correo electrónico válido.' }, 400)
    }

    if (targetIsAdmin && email !== ADMIN_EMAIL) {
      return json(
        {
          error:
            'No puedes cambiar el correo de la cuenta administradora: perderías el acceso al panel.',
        },
        400,
      )
    }

    const { data: existing } = await admin
      .from('profiles')
      .select('id')
      .eq('email', email)
      .neq('id', userId)
      .maybeSingle()

    if (existing) {
      return json({ error: 'Ese correo ya pertenece a otra cuenta.' }, 409)
    }

    profilePatch.email = email
    authPatch.email = email
    authPatch.email_confirm = true
  }

  if (rawProfile.status !== undefined) {
    const status = String(rawProfile.status ?? '').trim()
    if (!STATUS_VALUES.has(status)) {
      return json({ error: 'El estado seleccionado no es válido.' }, 400)
    }
    profilePatch.status = status
  }

  if (rawProfile.status_message !== undefined) {
    profilePatch.status_message =
      cleanText(rawProfile.status_message, 140) || null
  }

  if (rawProfile.avatar_url !== undefined) {
    profilePatch.avatar_url = cleanOptionalUrl(rawProfile.avatar_url)
  }

  if (rawProfile.banner_url !== undefined) {
    profilePatch.banner_url = cleanOptionalUrl(rawProfile.banner_url)
  }

  if (password) {
    if (password.length < 8) {
      return json(
        { error: 'La contraseña nueva debe tener al menos 8 caracteres.' },
        400,
      )
    }

    if (password.length > 72) {
      return json(
        { error: 'La contraseña no puede superar los 72 caracteres.' },
        400,
      )
    }

    authPatch.password = password
  }

  if (banned !== undefined) {
    if (targetIsAdmin && banned) {
      return json(
        { error: 'La cuenta administradora no se puede suspender.' },
        400,
      )
    }

    if (!targetIsAdmin) {
      authPatch.ban_duration = banned ? '876000h' : 'none'
    }
  }

  if (Object.keys(authMetadata).length > 0) {
    authPatch.user_metadata = {
      ...(targetUser.user_metadata ?? {}),
      ...authMetadata,
    }
  }

  if (Object.keys(authPatch).length > 0) {
    const { error } = await admin.auth.admin.updateUserById(
      userId,
      authPatch,
    )

    if (error) {
      return json(
        {
          error: errorMessage(
            error,
            'No se pudo actualizar la cuenta en el servidor.',
          ),
        },
        400,
      )
    }
  }

  if (Object.keys(profilePatch).length > 0) {
    profilePatch.updated_at = new Date().toISOString()

    const { data: updated, error } = await admin
      .from('profiles')
      .update(profilePatch)
      .eq('id', userId)
      .select('id')
      .maybeSingle()

    if (error) {
      return json(
        {
          error: errorMessage(
            error,
            'La cuenta se actualizó, pero el perfil no se pudo guardar.',
          ),
        },
        500,
      )
    }

    if (!updated) {
      const { error: insertError } = await admin.from('profiles').insert({
        id: userId,
        ...profilePatch,
      })

      if (insertError) {
        return json(
          {
            error: errorMessage(
              insertError,
              'No se pudo crear el perfil del usuario.',
            ),
          },
          500,
        )
      }
    }
  }

  const users = await listUsers(admin)
  const updatedUser = users.find((user) => user.id === userId) ?? null

  return json({ saved: true, user: updatedUser })
}

async function deleteUser(admin: AdminClient, body: Record<string, unknown>) {
  const userId = String(body.userId ?? '').trim()
  if (!userId) return json({ error: 'Falta el usuario a eliminar.' }, 400)

  const { data: target, error: targetError } =
    await admin.auth.admin.getUserById(userId)

  if (targetError || !target?.user?.id) {
    return json({ error: 'No encontramos ese usuario.' }, 404)
  }

  const email = String(target.user.email ?? '').trim().toLowerCase()

  if (email === ADMIN_EMAIL) {
    return json(
      { error: 'La cuenta administradora no se puede eliminar.' },
      400,
    )
  }

  const warnings: string[] = []
  let filesDeleted = 0

  for (const bucket of BUCKETS) {
    try {
      const paths = await listFiles(admin, bucket, userId)

      for (let index = 0; index < paths.length; index += 100) {
        const chunk = paths.slice(index, index + 100)
        const { error } = await admin.storage.from(bucket).remove(chunk)

        if (error) warnings.push(`${bucket}: ${error.message}`)
        else filesDeleted += chunk.length
      }
    } catch (error) {
      warnings.push(`${bucket}: ${errorMessage(error, 'no se pudo limpiar')}`)
    }
  }

  const { error: conversationsError } = await admin
    .from('conversations')
    .delete()
    .eq('created_by', userId)

  if (conversationsError) {
    warnings.push(`conversaciones: ${conversationsError.message}`)
  }

  const { error } = await admin.auth.admin.deleteUser(userId)

  if (error) {
    return json(
      {
        error: errorMessage(
          error,
          'No se pudo eliminar la cuenta en el servidor.',
        ),
      },
      500,
    )
  }

  return json({
    deleted: true,
    userId,
    filesDeleted,
    warnings: warnings.length > 0 ? warnings : undefined,
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  if (request.method !== 'POST') {
    return json({ error: 'Método no permitido.' }, 405)
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return json(
      { error: 'La administración no está configurada en el servidor.' },
      500,
    )
  }

  const token = bearerToken(request)
  if (!token) {
    return json({ error: 'Necesitas iniciar sesión como administrador.' }, 401)
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const access = await assertAdmin(admin, token)
  if ('error' in access) {
    return json({ error: access.error }, access.status)
  }

  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >
  const action = typeof body.action === 'string' ? body.action : ''

  try {
    if (action === 'list') {
      return json({ users: await listUsers(admin) })
    }

    if (action === 'update') {
      return await updateUser(admin, body)
    }

    if (action === 'delete') {
      return await deleteUser(admin, body)
    }

    return json({ error: 'Acción de administración no reconocida.' }, 400)
  } catch (error) {
    return json(
      {
        error: errorMessage(
          error,
          'La operación de administración falló.',
        ),
      },
      500,
    )
  }
})
