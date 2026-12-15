import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import AppHeader from './components/AppHeader'
import ChatsPage from './pages/ChatsPage'
import FollowNotice from './components/FollowNotice'
import MainDock from './components/MainDock'
import NudgeBanner from './components/NudgeBanner'
import OfflineNotice from './components/OfflineNotice'
import SignatureBanner from './components/SignatureBanner'
import Toast from './components/Toast'
import UpdateNotice from './components/UpdateNotice'
import { APP_CONFIG } from './config/appConfig'
import { useApp } from './context/AppContext'
import { UpdateProvider } from './context/UpdateContext'
import { subscribeToIncomingShares } from './services/shareTarget'
import { notifyAppReady } from './utils/appReady'
import { scheduleIdle } from './utils/scheduling'
import { preloadMainTabs } from './utils/tabPreload'
import './App.css'
import './styles/chats.css'
import './styles/chat-media.css'
import './styles/status-slider.css'
import './styles/personalization.css'
import './styles/contacts.css'

const StatusPage = lazy(() => import('./pages/StatusPage'))
const StoresPage = lazy(() => import('./pages/StoresPage'))
const ToolsPage = lazy(() => import('./pages/ToolsPage'))
const ShareTargetModal = lazy(() => import('./components/ShareTargetModal'))

function App() {
  const {
    activeConversationId,
    activeTab,
    dismissNudgeNotice,
    dismissToast,
    nudgeNotice,
    openSharedConversation,
    panel,
    quickStatusId,
    searchOpen,
    selectedStoreId,
    signature,
    toast,
  } = useApp()

  const isMainChatsScreen =
    activeTab === 'chats' &&
    !activeConversationId &&
    !selectedStoreId &&
    !panel &&
    !searchOpen &&
    !quickStatusId
  const isMainChatsRef = useRef(isMainChatsScreen)

  const showSignature =
    Boolean(signature?.text) &&
    activeTab === 'chats' &&
    !activeConversationId &&
    !selectedStoreId &&
    !panel &&
    !searchOpen &&
    !quickStatusId

  const showDock =
    !activeConversationId && !panel && !searchOpen && !quickStatusId

  const [incomingShare, setIncomingShare] = useState(null)
  const [exitHintVisible, setExitHintVisible] = useState(false)
  const exitArmedRef = useRef(false)
  const exitHintTimerRef = useRef(null)
  const exitGuardRef = useRef(false)
  const lastBackEventRef = useRef({ source: '', time: 0 })

  useEffect(() => {
    document.title = APP_CONFIG.name
    notifyAppReady()
  }, [])

  // Tras el primer pintado se adelantan en tiempo libre las vistas que aún no
  // están en memoria. El cambio de pestaña deja de esperar a la red.
  useEffect(
    () =>
      scheduleIdle(
        () => {
          preloadMainTabs()
        },
        { delay: 400, timeout: 2000 },
      ),
    [],
  )

  useEffect(
    () => subscribeToIncomingShares((share) => setIncomingShare(share)),
    [],
  )

  function closeIncomingShare() {
    setIncomingShare(null)
  }

  function handleShareSent(result) {
    // El contenido ya se envió: se descarta el intent para que no se repita
    // al cambiar de vista, volver atrás o reanudar la actividad.
    setIncomingShare(null)

    if (result?.conversationId || result?.storeId) {
      openSharedConversation(result.storeId, result.conversationId)
    }
  }

  // En web, una entrada extra en el historial permite interceptar el primer
  // "Atrás" en la pantalla principal sin salir de la aplicación.
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return

    if (!isMainChatsScreen) {
      exitGuardRef.current = Boolean(window.history.state?.fiunExitGuard)
      return
    }

    const currentState =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {}

    if (!currentState.fiunExitGuard) {
      window.history.pushState({ ...currentState, fiunExitGuard: true }, '')
    }

    exitGuardRef.current = true
  }, [isMainChatsScreen])

  useEffect(() => {
    isMainChatsRef.current = isMainChatsScreen
  }, [isMainChatsScreen])

  useEffect(() => {
    if (isMainChatsScreen) return undefined

    exitArmedRef.current = false
    window.clearTimeout(exitHintTimerRef.current)
    const hideTimer = window.setTimeout(() => setExitHintVisible(false), 0)
    return () => window.clearTimeout(hideTimer)
  }, [isMainChatsScreen])

  // Doble toque en Atrás desde la pantalla principal de chats: el primero
  // muestra un aviso durante 2 s; el segundo minimiza/cierra la app.
  useEffect(() => {
    const EXIT_WINDOW_MS = 2000
    const isNative = Capacitor.isNativePlatform()
    let disposed = false
    let nativeBackHandle = null

    function hasBlockingOverlay() {
      return Boolean(
        document.querySelector(
          '[aria-modal="true"], [role="dialog"], [role="menu"], .sheet-overlay, .media-viewer',
        ),
      )
    }

    function canHandleExitBack() {
      return isMainChatsRef.current && !hasBlockingOverlay()
    }

    function clearExitHint() {
      window.clearTimeout(exitHintTimerRef.current)
      exitArmedRef.current = false
      setExitHintVisible(false)
    }

    function leaveApp() {
      clearExitHint()

      if (isNative) {
        try {
          if (typeof CapacitorApp.minimizeApp === 'function') {
            Promise.resolve(CapacitorApp.minimizeApp()).catch(() =>
              Promise.resolve(CapacitorApp.exitApp?.()).catch(() => {}),
            )
          } else {
            Promise.resolve(CapacitorApp.exitApp?.()).catch(() => {})
          }
        } catch {
          // Si el plugin no responde, la actividad sigue abierta.
        }
        return
      }

      try {
        window.close()
      } catch {
        // Algunos navegadores bloquean window.close().
      }

      window.setTimeout(() => {
        try {
          window.history.back()
        } catch {
          // Sin historial previo no hay a dónde volver.
        }
      }, 60)
    }

    function attemptExitBack(source) {
      const now = performance.now()
      const last = lastBackEventRef.current

      if (
        last.source &&
        (last.source === source ? now - last.time < 60 : now - last.time < 300)
      ) {
        return false
      }

      lastBackEventRef.current = { source, time: now }

      if (!canHandleExitBack()) return false

      if (exitArmedRef.current) {
        leaveApp()
        return 'exited'
      }

      exitArmedRef.current = true
      setExitHintVisible(true)
      window.clearTimeout(exitHintTimerRef.current)
      exitHintTimerRef.current = window.setTimeout(() => {
        exitArmedRef.current = false
        setExitHintVisible(false)
      }, EXIT_WINDOW_MS)

      return 'armed'
    }

    function pushExitGuard() {
      const currentState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {}

      if (!currentState.fiunExitGuard) {
        window.history.pushState({ ...currentState, fiunExitGuard: true }, '')
      }

      exitGuardRef.current = true
    }

    function handleNativeBackEvent(event) {
      if (event.defaultPrevented) return

      const result = attemptExitBack('fiun:back')
      if (result) event.preventDefault()
    }

    function handleCapacitorBack() {
      attemptExitBack('capacitor-backButton')
    }

    function handlePopState() {
      if (isNative) return

      if (window.history.state?.fiunExitGuard) {
        exitGuardRef.current = true
        return
      }

      if (!exitGuardRef.current) return
      exitGuardRef.current = false

      if (!canHandleExitBack()) {
        pushExitGuard()
        return
      }

      const result = attemptExitBack('popstate')

      if (result === 'armed') {
        pushExitGuard()
      }
    }

    window.addEventListener('fiun:back', handleNativeBackEvent)
    window.addEventListener('popstate', handlePopState)

    if (isNative) {
      CapacitorApp.addListener('backButton', handleCapacitorBack)
        .then((handle) => {
          if (disposed) handle.remove()
          else nativeBackHandle = handle
        })
        .catch(() => {})
    }

    return () => {
      disposed = true
      nativeBackHandle?.remove()
      window.clearTimeout(exitHintTimerRef.current)
      window.removeEventListener('fiun:back', handleNativeBackEvent)
      window.removeEventListener('popstate', handlePopState)
    }
  }, [])

  return (
    <UpdateProvider>
      <div className="app-backdrop">
        <div
          className={`app-shell ${showSignature ? 'has-signature' : ''} ${
            showDock ? 'has-dock' : ''
          }`.trim()}
        >
          {!activeConversationId && <AppHeader />}

          <OfflineNotice />

          {showSignature && <SignatureBanner />}

          <main className="app-main">
            <Suspense
              fallback={
                <div
                  className="page-loading"
                  role="status"
                  aria-label="Cargando vista"
                />
              }
            >
              {activeTab === 'chats' ? (
                <ChatsPage />
              ) : activeTab === 'stores' ? (
                <StoresPage />
              ) : activeTab === 'tools' ? (
                <ToolsPage />
              ) : (
                <StatusPage />
              )}
            </Suspense>
          </main>

          {showDock && <MainDock />}

          <NudgeBanner
            notice={nudgeNotice}
            onDismiss={dismissNudgeNotice}
          />

          <FollowNotice />

          <Toast
            key={toast?.id ?? 'toast-empty'}
            toast={toast}
            onDismiss={dismissToast}
          />

          {exitHintVisible && isMainChatsScreen && (
            <div className="exit-back-hint" role="status" aria-live="polite">
              Presiona atrás de nuevo para salir de Fiun
            </div>
          )}

          <UpdateNotice />

          {incomingShare && (
            <Suspense fallback={null}>
              <ShareTargetModal
                key={incomingShare.id}
                share={incomingShare}
                onClose={closeIncomingShare}
                onSent={handleShareSent}
              />
            </Suspense>
          )}
        </div>
      </div>
    </UpdateProvider>
  )
}

export default App
