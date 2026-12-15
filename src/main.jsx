import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import './index.css'
import './styles/auth.css'
import './styles/app-lock.css'
import './styles/dark.css'
import Root from './Root'
import { AuthProvider } from './context/AuthContext'
import { applyColorMode, getStoredDarkMode } from './config/themes'
import { DEV_MODE } from './config/devAuth'
import { hasStoredLocalSession } from './config/supabase'
import { preloadAppEntry } from './utils/appEntryLoader'

// El modo se aplica antes del primer render para que el login y las pantallas
// de carga también respeten la preferencia guardada.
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

const immediateSession = hasImmediateSession()

// Con una sesión local ya guardada adelantamos el chunk de la app y el de la
// vista de chats antes del primer render. Además esperamos al chunk local
// (ya empaquetado en el WebView) antes de montar React: el primer frame de la
// app ya incluye la cabecera, el carrusel y los chats con la caché, sin splash
// intermedia ni contenedores que cambien de tamaño después.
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
  <StrictMode>
    <AuthProvider>
      <Root />
    </AuthProvider>
  </StrictMode>
)

if (appEntryReady) {
  appEntryReady.finally(() => root.render(appTree))
} else {
  root.render(appTree)
}

// El fondo estático de arranque se retira desde la primera pantalla útil
// (AuthScreen, AppLockGate, UsernameScreen o App) mediante notifyAppReady().
