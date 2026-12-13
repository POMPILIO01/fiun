import { createClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const ANON_KEY =
  Deno.env.get('SUPABASE_ANON_KEY') ??
  Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ??
  ''

const BUCKETS = ['avatars', 'statuses', 'stores', 'chat_media']

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

/** Lista recursivamente los archivos de una carpeta del bucket. */
async function listFiles(
  admin: ReturnType<typeof createClient>,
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

/**
 * Elimina la cuenta de la persona autenticada y todos sus datos.
 *
 * El cliente nunca recibe la clave de servicio: llama a esta función con su
 * sesión, aquí se verifica el token y se borra el usuario de Auth. Las tablas
 * públicas se limpian en cascada al borrar `auth.users`; los archivos de
 * Storage se eliminan antes porque no dependen de una clave foránea.
 */
Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  if (request.method !== 'POST') {
    return json({ error: 'Método no permitido.' }, 405)
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return json(
      { error: 'La función de eliminación no está configurada en el servidor.' },
      500,
    )
  }

  const token = bearerToken(request)
  if (!token) {
    return json({ error: 'Necesitas iniciar sesión para eliminar tu cuenta.' }, 401)
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: authData, error: authError } = await admin.auth.getUser(token)
  const userId = authData?.user?.id
  const userEmail = authData?.user?.email ?? ''

  if (authError || !userId) {
    return json(
      { error: 'Tu sesión caducó. Vuelve a iniciar sesión e inténtalo de nuevo.' },
      401,
    )
  }

  const body = (await request.json().catch(() => ({}))) as {
    method?: unknown
    code?: unknown
    password?: unknown
  }
  const method = typeof body?.method === 'string' ? body.method : ''

  // La verificación por correo se valida aquí, no en el teléfono: el OTP vive
  // en auth.users y el cliente nunca puede consultarlo.
  if (method === 'email') {
    const code = String(body?.code ?? '').trim()

    if (!/^\d{6,10}$/.test(code)) {
      return json({ error: 'Escribe el código que enviamos a tu correo.' }, 400)
    }

    const { data: valid, error: verifyError } = await admin.rpc(
      'fiun_verify_delete_code',
      { p_user_id: userId, p_code: code },
    )

    if (verifyError) {
      return json(
        {
          error:
            'No se pudo comprobar el código en el servidor. Inténtalo de nuevo.',
        },
        500,
      )
    }

    if (valid !== true) {
      return json(
        {
          error:
            'El código no es válido o caducó. Pide uno nuevo y revisa tu correo.',
        },
        400,
      )
    }
  }

  // Los usuarios con contraseña la confirman de nuevo en el servidor. Los que
  // usan huella o PIN de la app ya la verificaron en el dispositivo.
  if (method === 'password') {
    const password = String(body?.password ?? '')

    if (!password) {
      return json({ error: 'Escribe la contraseña de tu cuenta.' }, 400)
    }

    if (!ANON_KEY) {
      return json(
        { error: 'La verificación por contraseña no está configurada en el servidor.' },
        500,
      )
    }

    if (!userEmail) {
      return json(
        { error: 'Tu cuenta no tiene un correo para verificar la contraseña.' },
        400,
      )
    }

    const authClient = createClient(SUPABASE_URL, ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { error: passwordError } = await authClient.auth.signInWithPassword({
      email: userEmail,
      password,
    })

    if (passwordError) {
      return json(
        { error: 'La contraseña no es correcta. No se eliminó la cuenta.' },
        400,
      )
    }
  }

  const warnings: string[] = []
  let filesDeleted = 0

  for (const bucket of BUCKETS) {
    try {
      const paths = await listFiles(admin, bucket, userId)

      for (let index = 0; index < paths.length; index += 100) {
        const chunk = paths.slice(index, index + 100)
        const { error } = await admin.storage.from(bucket).remove(chunk)

        if (error) {
          warnings.push(`${bucket}: ${error.message}`)
        } else {
          filesDeleted += chunk.length
        }
      }
    } catch (error) {
      warnings.push(`${bucket}: ${errorMessage(error, 'no se pudo limpiar')}`)
    }
  }

  // Las conversaciones creadas por esta cuenta no siempre se eliminan por la
  // cascada de perfiles; se borran explícitamente si sigue existiendo alguna.
  const { error: createdConversationsError } = await admin
    .from('conversations')
    .delete()
    .eq('created_by', userId)

  if (createdConversationsError) {
    warnings.push(`conversaciones: ${createdConversationsError.message}`)
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId)

  if (deleteError) {
    return json(
      {
        error: errorMessage(
          deleteError,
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
})
