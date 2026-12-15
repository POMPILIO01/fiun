import App from './App'
import { AppProvider } from './context/AppProvider'

/**
 * Entrada diferida de la aplicación autenticada. Se carga en un chunk aparte
 * para que el login y la pantalla de desbloqueo no tengan que descargar ni
 * evaluar el proveedor de datos, los chats y todos los modales al arrancar.
 */
export default function AppEntry({ authUser }) {
  return (
    <AppProvider authUser={authUser}>
      <App />
    </AppProvider>
  )
}
