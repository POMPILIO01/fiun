import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import './index.css'
import './styles/auth.css'
import './styles/splash.css'
import './styles/app-lock.css'
import './styles/dark.css'
import Root from './Root'
import BootSplash from './components/BootSplash'
import { AuthProvider } from './context/AuthContext'
import { applyColorMode, getStoredDarkMode } from './config/themes'

// El modo se aplica antes del primer render para que el login y las pantallas
// de carga también respeten la preferencia guardada.
applyColorMode(getStoredDarkMode())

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

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProvider>
      <Root />
    </AuthProvider>
    <BootSplash />
  </StrictMode>,
)

// Avisa a la splash estática de index.html en cuanto React pinta su primer
// frame: el fundido hacia la interfaz (o hacia la splash de React) arranca al
// instante, sin esperas artificiales ni parpadeos.
window.requestAnimationFrame(() => {
  window.requestAnimationFrame(() => {
    window.dispatchEvent(new Event('fiun:app-ready'))
  })
})
