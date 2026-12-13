/* Service worker de Firebase Cloud Messaging para la versión web de Fiun.
 *
 * La configuración se pasa como query string al registrar el service worker
 * desde src/services/pushNotifications.js, así el archivo puede seguir siendo
 * estático y no se guardan claves en el repositorio.
 *
 * En Android la notificación la dibuja FiunFirebaseMessagingService; aquí solo
 * se atienden los navegadores de escritorio/móvil.
 */

/* global firebase, clients */

const FIREBASE_VERSION = '13.5.0'

importScripts(
  `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-app-compat.js`,
)
importScripts(
  `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-messaging-compat.js`,
)

const params = new URL(self.location.href).searchParams

const firebaseConfig = {
  apiKey: params.get('apiKey') || '',
  authDomain: params.get('authDomain') || '',
  projectId: params.get('projectId') || '',
  storageBucket: params.get('storageBucket') || '',
  messagingSenderId: params.get('messagingSenderId') || '',
  appId: params.get('appId') || '',
}

const configured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.messagingSenderId &&
    firebaseConfig.appId,
)

if (configured) {
  firebase.initializeApp(firebaseConfig)

  const messaging = firebase.messaging()

  messaging.onBackgroundMessage((payload) => {
    // Si FCM ya trae `notification`, el SDK la muestra automáticamente.
    if (payload && payload.notification) return

    const data = (payload && payload.data) || {}
    const title = data.sender_name || 'Fiun'
    const body =
      data.body ||
      (data.type === 'nudge' ? 'Te ha enviado un zumbido' : 'Nuevo mensaje')

    self.registration.showNotification(title, {
      body,
      icon: `${self.registration.scope}fiun-icon-192.png`,
      badge: `${self.registration.scope}fiun-icon-192.png`,
      tag: data.conversation_id || data.message_id || 'fiun',
      renotify: true,
      data: {
        ...data,
        link: self.registration.scope,
      },
    })
  })
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const data = event.notification.data || {}
  const target = data.link || self.registration.scope

  event.waitUntil(
    (async () => {
      const openClients = await clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })

      for (const client of openClients) {
        if ('focus' in client) {
          client.postMessage({ type: 'fiun:push-open', data })
          return client.focus()
        }
      }

      return clients.openWindow(target)
    })(),
  )
})
