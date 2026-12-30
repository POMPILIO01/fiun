// Edge Function de Supabase: entrega inmediata con FCM HTTP v1.
//
// La disparan los triggers de `public.messages`, `public.nudges` y
// `public.activity_notifications` (incluidas las solicitudes de seguimiento)
// mediante pg_net. No se expone al cliente:
// exige el secreto compartido guardado en Supabase Vault
// (`x-fiun-webhook-secret`).
//
// Variables de entorno necesarias (Supabase → Edge Functions → Secrets):
//   FIREBASE_PROJECT_ID
//   FIREBASE_CLIENT_EMAIL
//   FIREBASE_PRIVATE_KEY
// Opcional:
//   FIUN_PUBLIC_APP_URL  (enlace al tocar la notificación en navegador)

type PushPlatform = 'android' | 'ios' | 'web'

type WebhookPayload = {
  type?: string
  table?: string
  schema?: string
  record?: Record<string, unknown>
}

type TokenRow = {
  token: string
  user_id: string
  platform: PushPlatform
}

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '')
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const FIREBASE_PROJECT_ID = (Deno.env.get('FIREBASE_PROJECT_ID') ?? '').trim()
const ADMIN_EMAIL = (
  Deno.env.get('FIUN_ADMIN_EMAIL') ?? 'frankeliezers@gmail.com'
)
  .trim()
  .toLowerCase()

function normalizePem(value: string) {
  let key = (value ?? '').trim()

  // Permite pegar la clave con \n escapados, entre comillas o en base64.
  key = key.replace(/^["']|["']$/g, '').replace(/\\n/g, '\n')

  if (!key.includes('BEGIN PRIVATE KEY')) {
    try {
      const decoded = atob(key.replace(/\s+/g, ''))
      if (decoded.includes('BEGIN PRIVATE KEY')) key = decoded
    } catch {
      // No era base64; se intenta usar tal cual.
    }
  }

  return key
}

const FIREBASE_CLIENT_EMAIL = (Deno.env.get('FIREBASE_CLIENT_EMAIL') ?? '').trim()
const FIREBASE_PRIVATE_KEY = normalizePem(
  Deno.env.get('FIREBASE_PRIVATE_KEY') ?? '',
)
const PUBLIC_APP_URL = (Deno.env.get('FIUN_PUBLIC_APP_URL') ?? '').trim()

const FIREBASE_MISSING = [
  !FIREBASE_PROJECT_ID ? 'FIREBASE_PROJECT_ID' : null,
  !FIREBASE_CLIENT_EMAIL ? 'FIREBASE_CLIENT_EMAIL' : null,
  !FIREBASE_PRIVATE_KEY ? 'FIREBASE_PRIVATE_KEY' : null,
].filter(Boolean) as string[]

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'

let cachedAccessToken: { value: string; expiresAt: number } | null = null

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

function base64url(input: Uint8Array | string) {
  const bytes =
    typeof input === 'string' ? new TextEncoder().encode(input) : input

  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function pemToDer(pem: string) {
  const base64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')

  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes.buffer
}

async function serviceRequest(path: string, init: RequestInit = {}) {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.')
  }

  const response = await fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })

  return response
}

async function serviceJson<T>(path: string): Promise<T> {
  const response = await serviceRequest(path, {
    headers: { Accept: 'application/json' },
  })

  if (!response.ok) {
    throw new Error(
      `PostgREST ${response.status}: ${(await response.text()).slice(0, 300)}`,
    )
  }

  return (await response.json()) as T
}

async function validateWebhookSecret(candidate: string) {
  if (!candidate) return false

  const response = await serviceRequest(
    '/rest/v1/rpc/fiun_push_webhook_valid',
    {
      method: 'POST',
      body: JSON.stringify({ candidate }),
    },
  )

  if (!response.ok) return false
  return (await response.json()) === true
}

async function getFirebaseAccessToken() {
  const now = Math.floor(Date.now() / 1000)

  if (cachedAccessToken && cachedAccessToken.expiresAt - 60 > now) {
    return cachedAccessToken.value
  }

  const header = base64url(
    JSON.stringify({ alg: 'RS256', typ: 'JWT' }),
  )
  const claims = base64url(
    JSON.stringify({
      iss: FIREBASE_CLIENT_EMAIL,
      scope: FCM_SCOPE,
      aud: TOKEN_ENDPOINT,
      iat: now,
      exp: now + 3600,
    }),
  )

  const unsigned = `${header}.${claims}`
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(FIREBASE_PRIVATE_KEY),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned),
  )

  const assertion = `${unsigned}.${base64url(new Uint8Array(signature))}`

  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })

  if (!response.ok) {
    throw new Error(
      `No se pudo autenticar con Firebase (${response.status}): ${(
        await response.text()
      ).slice(0, 300)}`,
    )
  }

  const data = await response.json()
  const value = String(data?.access_token ?? '')

  if (!value) throw new Error('Firebase no devolvió un access_token.')

  cachedAccessToken = {
    value,
    expiresAt: now + Math.max(60, Number(data?.expires_in) || 3600),
  }

  return value
}

async function recipientsFor(
  table: string,
  record: Record<string, unknown>,
) {
  if (table === 'app_error_reports') {
    const admins = await serviceJson<Array<{ id: string }>>(
      `/rest/v1/profiles?select=id&email=eq.${encodeURIComponent(
        ADMIN_EMAIL,
      )}&limit=1`,
    )

    return admins.map((row) => row.id).filter(Boolean)
  }

  if (table === 'activity_notifications') {
    const recipientId = String(record.recipient_id ?? '')
    const actorId = String(record.actor_id ?? '')

    return recipientId && recipientId !== actorId ? [recipientId] : []
  }

  const senderId = String(record.sender_id ?? '')

  if (table === 'nudges') {
    const recipientId = String(record.recipient_id ?? '')
    return recipientId ? [recipientId] : []
  }

  const conversationId = String(record.conversation_id ?? '')
  if (!conversationId) return []

  const conversations = await serviceJson<
    Array<{
      kind: string | null
      direct_low: string | null
      direct_high: string | null
    }>
  >(
    `/rest/v1/conversations?select=kind,direct_low,direct_high&id=eq.${encodeURIComponent(
      conversationId,
    )}&limit=1`,
  )

  const conversation = conversations[0]

  if (!conversation) return []

  if (
    conversation.kind === 'direct' &&
    conversation.direct_low &&
    conversation.direct_high
  ) {
    const recipient =
      conversation.direct_low === senderId
        ? conversation.direct_high
        : conversation.direct_low

    return recipient && recipient !== senderId ? [recipient] : []
  }

  const participants = await serviceJson<Array<{ profile_id: string }>>(
    `/rest/v1/conversation_participants?select=profile_id&conversation_id=eq.${encodeURIComponent(
      conversationId,
    )}&profile_id=neq.${encodeURIComponent(senderId)}`,
  )

  return [...new Set(participants.map((row) => row.profile_id).filter(Boolean))]
}

async function senderNameFor(senderId: string) {
  if (!senderId) return 'Alguien'

  const profiles = await serviceJson<
    Array<{ full_name: string | null; username: string | null }>
  >(
    `/rest/v1/profiles?select=full_name,username&id=eq.${encodeURIComponent(
      senderId,
    )}&limit=1`,
  )

  const profile = profiles[0]
  return (
    profile?.full_name?.trim() || profile?.username?.trim() || 'Alguien'
  )
}

function messagePreview(
  kind: unknown,
  body: unknown,
  statusMeta?: Record<string, unknown> | null,
) {
  if (kind === 'audio') return '🎤 Nota de voz'
  if (kind === 'nudge') return 'Te ha enviado un zumbido'

  const text = String(body ?? '')
    .replace(/\s+/g, ' ')
    .trim()

  if (kind === 'image') {
    if (!text || text === 'Foto') return '📷 Foto'
    return text.length > 160 ? `${text.slice(0, 157)}…` : text
  }

  if (kind === 'file') {
    const mime = String(statusMeta?.mimeType ?? '').toLowerCase()
    const video =
      statusMeta?.mediaType === 'video' || mime.startsWith('video/')
    if (video) {
      if (!text || text === 'Vídeo' || text === 'Video') return '🎥 Vídeo'
      return text.length > 160 ? `${text.slice(0, 157)}…` : text
    }
    if (!text || text === 'Archivo') return '📎 Archivo'
    return text.length > 160 ? `${text.slice(0, 157)}…` : text
  }

  if (kind === 'status_reaction') {
    if (text) return text.length > 160 ? `${text.slice(0, 157)}…` : text

    const emoji = String(statusMeta?.emoji ?? '').trim()
    const label = String(statusMeta?.label ?? '').trim()
    return `Reaccionó a tu publicación${
      emoji ? ` con ${emoji}${label ? ` ${label}` : ''}` : ''
    }`
  }

  if (kind === 'status_reply') {
    if (!text) return '💬 Respondió a tu estado'
    const trimmed = text.length > 140 ? `${text.slice(0, 137)}…` : text
    return `💬 Respondió a tu estado: ${trimmed}`
  }

  if (!text) return 'Nuevo mensaje'
  return text.length > 160 ? `${text.slice(0, 157)}…` : text
}

function statusActivityPreview(kind: unknown, body: unknown) {
  const text = String(body ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  const preview = text.length > 160 ? `${text.slice(0, 157)}…` : text

  if (kind === 'status_like') {
    return 'Reaccionó a tu publicación con 👍 Me gusta'
  }
  if (kind === 'status_love') {
    return 'Reaccionó a tu publicación con ❤️ Me encanta'
  }
  if (kind === 'status_funny') {
    return 'Reaccionó a tu publicación con 😂 Me divierte'
  }
  if (kind === 'status_wow') {
    return 'Reaccionó a tu publicación con 😮 Me sorprende'
  }

  if (kind === 'status_comment') {
    return preview
      ? `💬 Comentó tu publicación: “${preview}”`
      : '💬 Comentó tu publicación'
  }

  return '💬 Interactuó con tu publicación'
}

function buildFcmMessage(
  tokenRow: TokenRow,
  title: string,
  body: string,
  data: Record<string, string>,
) {
  const platform = tokenRow.platform

  if (platform === 'android') {
    // Mensaje solo de datos: lo dibuja FiunFirebaseMessagingService con el
    // sonido y el estilo propios de Fiun. La prioridad HIGH despierta el
    // dispositivo incluso en Doze con la pantalla apagada.
    return {
      token: tokenRow.token,
      data,
      android: {
        priority: 'HIGH',
        ttl: '600s',
        collapse_key:
          data.type === 'message'
            ? `fiun_conversation_${data.chat_id || data.conversation_id}`
            : undefined,
      },
    }
  }

  const link = PUBLIC_APP_URL || undefined

  return {
    token: tokenRow.token,
    data,
    notification: { title, body },
    webpush: {
      headers: { Urgency: 'high', TTL: '600' },
      ...(link ? { fcmOptions: { link } } : {}),
    },
    apns: {
      headers: { 'apns-priority': '10' },
      payload: {
        aps: {
          alert: { title, body },
          sound: 'default',
          'content-available': 1,
        },
      },
    },
  }
}

async function sendToFcm(payload: unknown) {
  const accessToken = await getFirebaseAccessToken()

  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID,
    )}/messages:send`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: payload }),
    },
  )

  const text = await response.text()
  let parsed: Record<string, unknown> | null = null

  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }

  const error = parsed?.error as
    | { status?: string; details?: Array<Record<string, unknown>> }
    | undefined

  const errorCode = error?.details
    ?.map((detail) => String(detail.errorCode ?? ''))
    .find(Boolean)

  const invalid =
    response.status === 404 ||
    errorCode === 'UNREGISTERED' ||
    errorCode === 'INVALID_ARGUMENT' ||
    error?.status === 'NOT_FOUND'

  return {
    ok: response.ok,
    status: response.status,
    invalid,
    error: response.ok ? null : errorCode || error?.status || text.slice(0, 200),
  }
}

async function deleteToken(token: string) {
  try {
    await serviceRequest(
      `/rest/v1/user_push_tokens?token=eq.${encodeURIComponent(token)}`,
      { method: 'DELETE' },
    )
  } catch {
    // Se volverá a intentar en el siguiente envío.
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok')
  if (request.method !== 'POST') {
    return json({ ok: false, error: 'method_not_allowed' }, 405)
  }

  const secret = request.headers.get('x-fiun-webhook-secret') ?? ''

  if (!(await validateWebhookSecret(secret).catch(() => false))) {
    return json({ ok: false, error: 'unauthorized' }, 401)
  }

  let payload: WebhookPayload

  try {
    payload = (await request.json()) as WebhookPayload
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400)
  }

  const table = String(payload.table ?? '')
  const record = payload.record ?? {}

  if (
    table !== 'messages' &&
    table !== 'nudges' &&
    table !== 'activity_notifications' &&
    table !== 'app_error_reports'
  ) {
    return json({ ok: true, skipped: 'unsupported_table' })
  }

  if (FIREBASE_MISSING.length > 0) {
    console.warn(
      `[send-push-notification] FCM sin configurar: falta ${FIREBASE_MISSING.join(', ')}`,
    )
    return json({
      ok: false,
      skipped: 'firebase_not_configured',
      missing: FIREBASE_MISSING,
    })
  }

  try {
    const isActivity = table === 'activity_notifications'
    const isErrorReport = table === 'app_error_reports'
    const isFollowRequest =
      isActivity && String(record.kind ?? '') === 'follow_request'
    const senderId = String(
      (isActivity ? record.actor_id : record.sender_id) ?? '',
    )
    const conversationId = String(record.conversation_id ?? '')
    const recipients = await recipientsFor(table, record)

    if (recipients.length === 0) {
      return json({ ok: true, sent: 0, reason: 'no_recipients' })
    }

    const senderName = await senderNameFor(senderId)

    const tokens = await serviceJson<TokenRow[]>(
      `/rest/v1/user_push_tokens?select=token,user_id,platform&user_id=in.(${recipients
        .map((id) => encodeURIComponent(id))
        .join(',')})`,
    )

    if (tokens.length === 0) {
      return json({ ok: true, sent: 0, reason: 'no_tokens' })
    }

    const isNudge = table === 'nudges'
    const statusMeta =
      !isActivity &&
      record.status_meta &&
      typeof record.status_meta === 'object'
        ? (record.status_meta as Record<string, unknown>)
        : null
    const notificationType = isErrorReport
      ? 'app_error'
      : isNudge
        ? 'nudge'
        : isActivity
          ? isFollowRequest
            ? 'follow_request'
            : 'status_activity'
          : 'message'
    const title = isErrorReport ? 'Error en Fiun' : senderName
    const errorMessage = String(record.message ?? '')
      .replace(/\s+/g, ' ')
      .trim()
    const errorPlatform = String(record.platform ?? 'app').trim() || 'app'
    const errorSource = String(record.source ?? '').trim()
    const errorVersion = String(record.app_version ?? '').trim()
    const errorPreview = `${errorPlatform}${errorSource ? `/${errorSource}` : ''}${
      errorVersion ? ` v${errorVersion}` : ''
    }: ${errorMessage}`
    const body = isErrorReport
      ? errorPreview.length > 170
        ? `${errorPreview.slice(0, 167)}…`
        : errorPreview
      : isNudge
        ? 'Te ha enviado un zumbido'
        : isActivity
          ? isFollowRequest
            ? 'Te envió una solicitud de seguimiento'
            : statusActivityPreview(record.kind, record.body)
          : messagePreview(record.kind, record.body, statusMeta)

    const reactionKey =
      !isActivity && record.kind === 'status_reaction'
        ? String(statusMeta?.reaction ?? '')
        : ''
    const recordId = String(record.id ?? '')
    const messageKind = isNudge
      ? 'nudge'
      : isActivity
        ? ''
        : String(record.kind ?? 'text')
    const attachmentDuration = Number(record.attachment_duration_ms)
    const data: Record<string, string> = {
      type: notificationType,
      sender_id: senderId,
      senderId,
      sender_name: senderName,
      conversation_id: conversationId,
      chat_id: conversationId,
      chatId: conversationId,
      // El id real permite pintar/actualizar el mensaje al instante en el
      // chat (también en reacciones a estados). dedupe_id conserva el emoji
      // para que un cambio de reacción genere un aviso nuevo.
      message_id: recordId,
      dedupe_id: reactionKey ? `${recordId}:${reactionKey}` : recordId,
      record_id: recordId,
      message_kind: messageKind,
      kind: messageKind,
      attachment_url: String(record.attachment_url ?? ''),
      audio_duration_ms: Number.isFinite(attachmentDuration)
        ? String(Math.max(0, Math.round(attachmentDuration)))
        : '',
      reply_to_id: String(record.reply_to_id ?? ''),
      status_meta: statusMeta ? JSON.stringify(statusMeta) : '',
      nudge_id: isNudge || messageKind === 'nudge' ? recordId : '',
      status_id: isActivity
        ? String(record.status_id ?? '')
        : String(statusMeta?.statusId ?? ''),
      activity_id: isActivity ? recordId : '',
      activity_kind: isActivity ? String(record.kind ?? '') : '',
      follow_request_id: isFollowRequest ? recordId : '',
      error_id: isErrorReport ? recordId : '',
      error_message: isErrorReport ? errorMessage.slice(0, 300) : '',
      error_source: isErrorReport ? errorSource : '',
      error_platform: isErrorReport ? errorPlatform : '',
      error_app_version: isErrorReport ? errorVersion : '',
      body,
      sent_at: String(record.created_at ?? new Date().toISOString()),
    }

    let sent = 0
    let failed = 0
    const invalidTokens: string[] = []

    // Envíos en paralelo moderado para responder rápido sin saturar FCM.
    for (let index = 0; index < tokens.length; index += 8) {
      const batch = tokens.slice(index, index + 8)
      const results = await Promise.all(
        batch.map((tokenRow) =>
          sendToFcm(
            buildFcmMessage(tokenRow, title, body, data),
          ).catch((error) => ({
            ok: false,
            status: 0,
            invalid: false,
            error: error instanceof Error ? error.message : String(error),
          })),
        ),
      )

      results.forEach((result, offset) => {
        if (result.ok) {
          sent += 1
          return
        }

        failed += 1

        if (result.invalid) {
          invalidTokens.push(batch[offset].token)
        }
      })
    }

    await Promise.all(invalidTokens.map((token) => deleteToken(token)))

    return json({
      ok: true,
      type: notificationType,
      recipients: recipients.length,
      tokens: tokens.length,
      sent,
      failed,
      removedInvalidTokens: invalidTokens.length,
    })
  } catch (error) {
    console.error('[send-push-notification]', error)

    return json(
      {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      },
      500,
    )
  }
})
