import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/auth.css'
import './styles/splash.css'
import Root from './Root'
import BootSplash from './components/BootSplash'
import { AuthProvider } from './context/AuthContext'
import { applyColorMode, getStoredDarkMode } from './config/themes'

// El modo se aplica antes del primer render para que el login y las pantallas
// de carga también respeten la preferencia guardada.
applyColorMode(getStoredDarkMode())

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProvider>
      <Root />
    </AuthProvider>
    <BootSplash />
  </StrictMode>,
)
