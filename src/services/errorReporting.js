import { Capacitor } from '@capacitor/core'
import { APP_VERSION } from '../config/update'
import {
  AUTH_STORAGE_KEY,
  SUPABASE_ANON_KEY,
  SUPABASE_CONFIGURED,
  SUPABASE_URL,
  readPersistedSession,
} from '../config/supabase'
import {
  configureNativeErrorReporting,
  getNativeDeviceInfo,
} from './nativeAlerts'

/**
 * Reporte automático de errores de la app a Supabase.
 *
 * - WebView/web: captura errores no controlados y promesas rechazadas, los
 *   guarda en localStorage si falla la red y los envía a la RPC
 *   fiun_report_app_error.
 * - Android nativo: además configura el capturador de crashes nativos
 *   (FiunErrorReporter), que guarda el crash y lo envía al siguiente arranque.
 *
 * La inserción dispara el aviso push al administrador.
 */

const PENDING_KEY = 'fiun-pending-errors:v1'
const MAX_PENDING = 8
const MAX_ATTEMPTS = 5
const DEDUPE_WINDOW_MS = 30_000
const MAX_PER_SESSION = 12

let installed = false
let flushing = false
let deviceLabel = ''
let lastSignature = ''
let lastSignatureAt = 0
let reportedCount = 0

function clean(value) {
  return String(value ?? '').trim()
}

function truncate(value, max) {
  const text = String(value ?? '')
  return text.length > max ? text.slice(0, max) : text
}

function platform() {
  try {
    const value = Capacitor.getPlatform()
    if (value === 'ios') return 'ios'
    if (value === 'android') return 'android'
  } catch {
    // Plataforma desconocida.
  }
  return 'web'
}

function currentUserId() {
  try {
    const session = readPersistedSession?.()
    const id = session?.user?.id
    if (id) return String(id)
  } catch {
    // Sin sesión legible.
  }

  try {
    if (typeof window !== 'undefined' && AUTH_STORAGE_KEY) {
      const raw = window.localStorage.getItem(AUTH_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        const id = parsed?.user?.id || parsed?.user_id || parsed?.sub
        if (id) return String(id)
      }
    }
  } catch {
    // Sin almacenamiento disponible.
  }

  return ''
}

function fallbackDeviceLabel() {
  try {
    const ua = navigator.userAgent || ''
    const short = ua.replace(/^Mozilla\/5\.0\s*/i, '').slice(0, 150)
    return short || 'Web'
  } catch {
    return 'Web'
  }
}

function contextLabel() {
  try {
    const path =
      typeof location !== 'undefined'
        ? `${location.pathname}${location.search ? '' : ''}`
        : ''
    const visibility =
      typeof document !== 'undefined' ? document.visibilityState : 'unknown'
    return truncate(`${path} · ${visibility}`, 240)
  } catch {
    return ''
  }
}

function createId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID()
    }
  } catch {
    // Se usa el respaldo de abajo.
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function readPending() {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(PENDING_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(Boolean) : []
  } catch {
    return []
  }
}

function writePending(items) {
  if (typeof window === 'undefined') return
  try {
    if (!Array.isArray(items) || items.length === 0) {
      window.localStorage.removeItem(PENDING_KEY)
    } else {
      window.localStorage.setItem(PENDING_KEY, JSON.stringify(items))
    }
  } catch {
    // Sin almacenamiento: se pierde el pendiente local.
  }
}

function enqueue(record) {
  if (!record) return
  const current = readPending()
  const key = `${record.source}|${record.message}`
  const next = current.filter(
    (item) => `${item.source}|${item.message}` !== key,
  )
  next.push(record)
  writePending(next.slice(-MAX_PENDING))
}

function buildPayload(record) {
  return {
    p_platform: record.platform || platform(),
    p_source: record.source || 'javascript',
    p_message: record.message || 'Error desconocido',
    p_stack: record.stack || '',
    p_app_version: record.app_version || APP_VERSION,
    p_device: record.device || deviceLabel || fallbackDeviceLabel(),
    p_context: record.context || '',
    p_user_id: record.user_id || null,
  }
}

async function sendRecord(record) {
  if (!SUPABASE_CONFIGURED || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return { status: 0, retryable: true }
  }

  try {
    const response = await fetch(
      `${SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/fiun_report_app_error`,
      {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json',
        },
        body: JSON.stringify(buildPayload(record)),
        keepalive: true,
        cache: 'no-store',
      },
    )

    const status = response.status
    const success = status >= 200 && status < 300
    const retryable =
      !success &&
      (status === 408 ||
        status === 425 ||
        status === 429 ||
        status >= 500)

    return { status, retryable }
  } catch {
    return { status: 0, retryable: true }
  }
}

async function removeHandled(ids) {
  if (!ids.length) return
  const remove = new Set(ids)
  const current = readPending()
  writePending(current.filter((item) => !remove.has(item.id)))
}

async function persistAttempts(snapshot, retryableIds) {
  if (!retryableIds.length) return
  const attemptsById = new Map(
    snapshot.map((item) => [item.id, Number(item.attempts) || 0]),
  )
  const retryable = new Set(retryableIds)
  const current = readPending()
  let changed = false

  for (const item of current) {
    if (!retryable.has(item.id)) continue
    const nextAttempts = Math.min(
      MAX_ATTEMPTS,
      (attemptsById.get(item.id) || 0) + 1,
    )
    if (nextAttempts !== item.attempts) {
      item.attempts = nextAttempts
      changed = true
    }
  }

  if (changed) writePending(current)
}

export async function flushPendingErrors() {
  if (flushing || !SUPABASE_CONFIGURED) return
  const snapshot = readPending()
  if (snapshot.length === 0) return

  flushing = true
  const handledIds = []
  const retryableIds = []
  const now = Date.now()

  try {
    for (const record of snapshot) {
      if (!record?.id) continue
      if (Number(record.attempts) >= MAX_ATTEMPTS) {
        handledIds.push(record.id)
        continue
      }
      if (record.created_at && now - Date.parse(record.created_at) > 7 * 864e5) {
        handledIds.push(record.id)
        continue
      }

      const result = await sendRecord(record)
      if (result.status >= 200 && result.status < 300) {
        handledIds.push(record.id)
        continue
      }
      if (!result.retryable) {
        handledIds.push(record.id)
        continue
      }
      retryableIds.push(record.id)
    }

    await persistAttempts(snapshot, retryableIds)
    await removeHandled(handledIds)
  } finally {
    flushing = false
  }
}

function registerGlobalHandlers() {
  if (typeof window === 'undefined') return

  window.addEventListener('error', (event) => {
    try {
      const error = event?.error
      const message =
        error?.message ||
        event?.message ||
        (typeof error === 'string' ? error : '')
      if (!message) return
      const stack =
        error?.stack ||
        (event?.filename
          ? `${event.filename}:${event.lineno || 0}:${event.colno || 0}`
          : '')
      reportAppError({
        source: 'javascript',
        message,
        stack,
        context: contextLabel(),
      })
    } catch {
      // El reporte nunca debe romper la app.
    }
  })

  window.addEventListener('unhandledrejection', (event) => {
    try {
      const reason = event?.reason
      const message =
        reason?.message ||
        (typeof reason === 'string' ? reason : String(reason || ''))
      if (!message) return
      reportAppError({
        source: 'promise',
        message,
        stack: reason?.stack || '',
        context: contextLabel(),
      })
    } catch {
      // El reporte nunca debe romper la app.
    }
  })

  window.addEventListener('online', () => {
    flushPendingErrors().catch(() => {})
  })
}

async function configureNative() {
  try {
    await configureNativeErrorReporting({
      supabaseUrl: SUPABASE_URL,
      anonKey: SUPABASE_ANON_KEY,
      appVersion: APP_VERSION,
      userId: currentUserId(),
    })
  } catch {
    // Plugin no disponible (web o build antigua).
  }

  try {
    const info = await getNativeDeviceInfo()
    const label = clean(info?.label)
    if (label) deviceLabel = label
  } catch {
    // Sin datos nativos: se usa el user agent.
  }
}

export function reportAppError({ source, message, stack, context } = {}) {
  try {
    const cleanMessage = truncate(clean(message) || 'Error desconocido', 1000)
    const cleanSource = truncate(clean(source) || 'javascript', 48)

    const signature = `${cleanSource}|${cleanMessage}`
    const now = Date.now()
    if (
      signature === lastSignature &&
      now - lastSignatureAt < DEDUPE_WINDOW_MS
    ) {
      return
    }
    if (reportedCount >= MAX_PER_SESSION) return
    lastSignature = signature
    lastSignatureAt = now
    reportedCount += 1

    const record = {
      id: createId(),
      platform: platform(),
      source: cleanSource,
      app_version: APP_VERSION,
      device: deviceLabel || fallbackDeviceLabel(),
      user_id: currentUserId(),
      message: cleanMessage,
      stack: truncate(stack, 6000),
      context: truncate(clean(context) || contextLabel(), 240),
      created_at: new Date(now).toISOString(),
      attempts: 0,
    }

    enqueue(record)
    flushPendingErrors().catch(() => {})
  } catch {
    // Nunca debe lanzar desde el propio reporte.
  }
}

export function installErrorReporting() {
  if (typeof window === 'undefined' || installed) return
  installed = true

  registerGlobalHandlers()
  configureNative().finally(() => {
    flushPendingErrors().catch(() => {})
  })
}
