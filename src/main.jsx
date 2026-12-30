import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import './index.css'
import './styles/auth.css'
import './styles/app-lock.css'
import './styles/dark.css'
import Root from './Root'
import AppErrorBoundary from './components/AppErrorBoundary'
import { AuthProvider } from './context/AuthContext'
import { applyColorMode, getStoredDarkMode } from './config/themes'
import { installErrorReporting } from './services/errorReporting'
import { peekBootNotificationTargetSync } from './services/notificationRouting'
import { preloadChatThread } from './utils/chatThreadLoader'

// El modo se aplica antes del primer render para que el login, el bloqueo y
// la app respeten la preferencia guardada desde el primer frame.
applyColorMode(getStoredDarkMode())
installErrorReporting()

// En la web de producción el service worker guarda la cáscara de la app para
// que una recarga sin conexión siga abriendo Fiun. En Android los archivos ya
// vienen empaquetados en el WebView, así que no hace falta registrarlo.
if (
  import.meta.env.PROD &&
  !Capacitor.isNativePlatform() &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch(() => {})
  })
}

// La entrada de la app va incluida en el bundle principal: el primer render
// ya dispone de la interfaz, los estilos y la caché local sin esperar a otro
// chunk dinámico ni mostrar un contenedor vacío.
const root = createRoot(document.getElementById('root'))
const bootNotification = peekBootNotificationTargetSync()

function renderApp() {
  root.render(
    <AppErrorBoundary>
      <AuthProvider>
        <Root />
      </AuthProvider>
    </AppErrorBoundary>,
  )
}

// Si la app se abrió desde una notificación, el chunk del hilo de chat se
// carga ya (es local) para que el primer frame pinte directamente el chat.
if (bootNotification) {
  preloadChatThread()
    .catch(() => {})
    .then(renderApp)
} else {
  renderApp()
}
