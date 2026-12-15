import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import {
  consumePendingNotification,
  isNativeApp,
  subscribeToNativeNotificationOpens,
} from './nativeAlerts'

/**
 * Destino de las notificaciones de mensajes (chat y remitente).
 *
 * En Android el destino se guarda en el Intent/PendingIntent y en
 * SharedPreferences. `peekBootNotificationTargetSync()` lo lee mediante el
 * puente síncrono antes del primer render para abrir el chat desde la caché;
 * después `consumePendingNotification` lo entrega por el canal normal.
 */

function clean(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function parseRaw(raw) {
  if (!raw) return null

  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text || text === 'null' || text === '{}') return null

    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  }

  return typeof raw === 'object' ? raw : null
}

export function normalizeNotificationTarget(raw) {
  const data = parseRaw(raw)
  if (!data) return null

  const conversationId =
    clean(data.conversationId) ||
    clean(data.chatId) ||
    clean(data.chat_id) ||
    clean(data.conversation_id)

  const senderId =
    clean(data.senderId) ||
    clean(data.sender_id) ||
    clean(data.actorId) ||
    clean(data.actor_id)

  const senderName =
    clean(data.senderName) ||
    clean(data.sender_name) ||
    clean(data.actorName) ||
    clean(data.actor_name) ||
    'Alguien'

  const rawMessageId =
    clean(data.recordId) ||
    clean(data.record_id) ||
    clean(data.messageId) ||
    clean(data.message_id) ||
    clean(data.activityId) ||
    clean(data.activity_id) ||
    clean(data.nudgeId) ||
    clean(data.nudge_id)

  // Las versiones anteriores enviaban en reacciones a estados un id compuesto
  // «uuid:reaccion». El id real del mensaje es la parte anterior a los dos
  // puntos; el compuesto se conserva aparte para deduplicar avisos.
  const compositeReactionId = rawMessageId.includes(':')
  const messageId = compositeReactionId
    ? rawMessageId.split(':')[0]
    : rawMessageId
  const dedupeId =
    clean(data.dedupeId) ||
    clean(data.dedupe_id) ||
    rawMessageId

  const type =
    clean(data.type) ||
    clean(data.notificationType) ||
    clean(data.notification_type) ||
    'message'

  let kind =
    clean(data.kind) ||
    clean(data.messageKind) ||
    clean(data.message_kind) ||
    clean(data.notificationKind) ||
    clean(data.notification_kind) ||
    ''

  if (!kind && type === 'nudge') kind = 'nudge'
  if (!kind && (type === 'status_reaction' || compositeReactionId)) {
    kind = 'status_reaction'
  }

  const rawStatusMeta =
    data.statusMeta ?? data.status_meta ?? data.statusMetaJson ?? null
  let statusMeta = null
  if (rawStatusMeta) {
    const parsed = parseRaw(rawStatusMeta)
    if (parsed && typeof parsed === 'object') statusMeta = parsed
  }

  const attachmentUrl =
    clean(data.attachmentUrl) ||
    clean(data.attachment_url) ||
    clean(data.mediaUrl) ||
    clean(data.media_url) ||
    (statusMeta && typeof statusMeta.statusMediaUrl === 'string'
      ? statusMeta.statusMediaUrl
      : '')

  const audioDurationMs =
    Number(data.audioDurationMs ?? data.attachment_duration_ms) || 0

  const replyToId =
    clean(data.replyToId) || clean(data.reply_to_id) || null

  const body = clean(data.body) || clean(data.preview) || ''
  const sentAt =
    clean(data.sentAt) ||
    clean(data.sent_at) ||
    clean(data.createdAt) ||
    clean(data.created_at) ||
    ''
  const at =
    Number(
      data.at ??
        data.sent_at ??
        data.createdAt ??
        data.created_at ??
        data.sentAt,
    ) || 0

  if (!conversationId && !senderId) return null

  return {
    conversationId,
    senderId,
    senderName,
    messageId,
    dedupeId,
    kind,
    attachmentUrl,
    audioDurationMs,
    replyToId,
    statusMeta,
    sentAt,
    body,
    type,
    at,
  }
}

function parseBridgeTarget(raw) {
  return normalizeNotificationTarget(raw)
}

/** Lee el destino pendiente antes del primer render (solo Android). */
export function peekBootNotificationTargetSync() {
  if (typeof window === 'undefined') return null
  if (!Capacitor.isNativePlatform()) return null

  try {
    const bridge = window.FiunNativeBoot
    if (!bridge || typeof bridge.getPendingNotification !== 'function') {
      return null
    }

    return parseBridgeTarget(bridge.getPendingNotification())
  } catch {
    return null
  }
}

/** Clave única para no abrir dos veces la misma notificación. */
export function notificationTargetKey(target) {
  if (!target) return ''

  return [
    target.conversationId || '',
    target.senderId || '',
    target.messageId || '',
    target.dedupeId || '',
    target.kind || '',
    target.type || '',
    Number(target.at) || 0,
  ].join('|')
}

/**
 * Consume el destino pendiente y escucha nuevos toques de notificación.
 * Llama a `onTarget` una sola vez por notificación (el llamador deduplica).
 */
export function subscribeToNotificationOpenTargets(onTarget) {
  if (typeof onTarget !== 'function') return () => {}

  if (!isNativeApp) return () => {}

  let disposed = false
  let nativeListener = null
  let appListener = null
  let lastCheckAt = 0

  function checkPending() {
    if (disposed) return

    consumePendingNotification()
      .then((raw) => {
        if (disposed) return
        const target = normalizeNotificationTarget(raw)
        if (target) onTarget(target)
      })
      .catch(() => {})
  }

  function checkPendingSoon() {
    const now = Date.now()
    if (now - lastCheckAt < 150) return
    lastCheckAt = now
    checkPending()
  }

  subscribeToNativeNotificationOpens(checkPendingSoon)
    .then((handle) => {
      if (disposed) {
        try {
          handle?.remove?.()
        } catch {
          // El listener ya no estaba activo.
        }
        return
      }
      nativeListener = handle
    })
    .catch(() => {})

  CapacitorApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) checkPendingSoon()
  })
    .then((handle) => {
      if (disposed) {
        try {
          handle?.remove?.()
        } catch {
          // El listener ya no estaba activo.
        }
        return
      }
      appListener = handle
    })
    .catch(() => {})

  function handleVisibility() {
    if (document.visibilityState === 'visible') checkPendingSoon()
  }

  document.addEventListener('visibilitychange', handleVisibility)
  window.addEventListener('focus', checkPendingSoon)

  // La lectura inicial limpia el pendiente que ya abrió el primer render.
  checkPending()

  return () => {
    disposed = true
    try {
      nativeListener?.remove?.()
    } catch {
      // El listener ya no estaba activo.
    }
    try {
      appListener?.remove?.()
    } catch {
      // El listener ya no estaba activo.
    }
    document.removeEventListener('visibilitychange', handleVisibility)
    window.removeEventListener('focus', checkPendingSoon)
  }
}
