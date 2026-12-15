import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import './index.css'
import './styles/auth.css'
import './styles/app-lock.css'
import './styles/dark.css'
import Root from './Root'
import { AuthProvider } from './context/AuthContext'
import { applyColorMode, getStoredDarkMode } from './config/themes'
import { DEV_MODE, DEV_USER } from './config/devAuth'
import {
  hasStoredLocalSession,
  readPersistedSession,
} from './config/supabase'
import { hasAppLock, readAppLock } from './services/appLock'
import { preloadAppEntry } from './utils/appEntryLoader'

// El modo se aplica antes del primer render para que el login, el bloqueo y
// la app respeten la preferencia guardada desde el primer frame.
applyColorMode(getStoredDarkMode())

function hasImmediateSession() {
  if (hasStoredLocalSession()) return true

  if (!DEV_MODE) return false

  try {
    return window.sessionStorage.getItem('fiun-force-auth') !== '1'
  } catch {
    return true
  }
}

function hasImmediateLock() {
  const session = readPersistedSession()
  let userId = session?.user?.id

  if (!userId && DEV_MODE) {
    try {
      if (window.sessionStorage.getItem('fiun-force-auth') !== '1') {
        userId = DEV_USER.id
      }
    } catch {
      userId = DEV_USER.id
    }
  }

  if (!userId) return false

  try {
    return hasAppLock(readAppLock(userId))
  } catch {
    return false
  }
}

const immediateSession = hasImmediateSession()
const immediateLock = immediateSession && hasImmediateLock()

// Con sesión local adelantamos el chunk de la app en paralelo. Si la app está
// bloqueada montamos React de inmediato para pintar el bloqueo en el primer
// frame y cargar la app por detrás; si no, esperamos el chunk local (ya
// empaquetado en el WebView) para que el primer frame incluya cabecera,
// carrusel y chats con la caché, sin splash ni saltos de layout.
const appEntryReady = immediateSession
  ? preloadAppEntry().catch(() => null)
  : null

if (immediateSession) {
  import('./pages/ChatsPage').catch(() => {})
}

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

const root = createRoot(document.getElementById('root'))
const appTree = (
  <AuthProvider>
    <Root />
  </AuthProvider>
)

if (appEntryReady && !immediateLock) {
  appEntryReady.finally(() => root.render(appTree))
} else {
  root.render(appTree)
}
