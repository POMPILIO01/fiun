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
import { setNudgeVisualTargets } from './utils/nudge'
import { notifyAppReady } from './utils/appReady'
import { scheduleIdle } from './utils/scheduling'
import { preloadTabPage } from './utils/tabPreload'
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

// Pestañas principales que se mantienen montadas en caché para que el cambio
// entre ellas sea instantáneo y nunca pase por un contenedor vacío.
const MAIN_TABS = ['chats', 'status', 'stores', 'tools']
const WARM_TABS = MAIN_TABS.filter((tab) => tab !== 'chats')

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

  const shellRef = useRef(null)
  const nudgeOverlayRef = useRef(null)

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

  // El zumbido anima directamente estos dos nodos por ref, sin setState.
  useEffect(() => {
    setNudgeVisualTargets(shellRef.current, nudgeOverlayRef.current)

    return () => setNudgeVisualTargets(null, null)
  }, [])

  // Caché de vistas por área: cada pestaña se monta una sola vez y se queda
  // en memoria (oculta con `hidden`) para conservar su estado, su scroll y su
  // pintado. La pestaña activa entra siempre en el mismo render (sin huecos);
  // las demás se descargan y pre-montan en tiempo libre tras el primer frame,
  // una por turno, para no bloquear el hilo principal en gama baja.
  const [mountedTabs, setMountedTabs] = useState(() => new Set(['chats']))

  useEffect(() => {
    if (mountedTabs.has(activeTab)) return undefined

    const timer = window.setTimeout(() => {
      setMountedTabs((previous) => {
        if (previous.has(activeTab)) return previous

        const next = new Set(previous)
        next.add(activeTab)
        return next
      })
    }, 0)

    return () => window.clearTimeout(timer)
  }, [activeTab, mountedTabs])

  useEffect(() => {
    let cancelled = false
    const cancels = []

    // Los chunks de las pestañas se piden en paralelo tras el primer pintado;
    // el montaje de cada vista oculta se reparte en turnos de tiempo libre.
    WARM_TABS.forEach((tab) => {
      preloadTabPage(tab)
    })

    let index = 0

    function warmNextTab() {
      if (cancelled || index >= WARM_TABS.length) return

      const tab = WARM_TABS[index]
      index += 1
      setMountedTabs((previous) => {
        if (previous.has(tab)) return previous

        const next = new Set(previous)
        next.add(tab)
        return next
      })
      cancels.push(scheduleIdle(warmNextTab, { delay: 160, timeout: 800 }))
    }

    cancels.push(scheduleIdle(warmNextTab, { delay: 140, timeout: 900 }))

    return () => {
      cancelled = true
      cancels.forEach((cancel) => cancel())
    }
  }, [])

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
          ref={shellRef}
          className={`app-shell ${showSignature ? 'has-signature' : ''} ${
            showDock ? 'has-dock' : ''
          }`.trim()}
        >
          {!activeConversationId && <AppHeader />}

          <OfflineNotice />

          {showSignature && <SignatureBanner />}

          <main className="app-main">
            {MAIN_TABS.map((tab) => {
              const isActive = activeTab === tab

              if (!isActive && !mountedTabs.has(tab)) return null

              return (
                <div
                  key={tab}
                  className="app-page"
                  data-page={tab}
                  hidden={!isActive}
                >
                  <Suspense
                    fallback={
                      <div
                        className="page-loading"
                        role="status"
                        aria-label="Cargando vista"
                      />
                    }
                  >
                    {tab === 'chats' ? (
                      <ChatsPage active={isActive} />
                    ) : tab === 'status' ? (
                      <StatusPage active={isActive} />
                    ) : tab === 'stores' ? (
                      <StoresPage />
                    ) : (
                      <ToolsPage />
                    )}
                  </Suspense>
                </div>
              )
            })}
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

        <div
          ref={nudgeOverlayRef}
          className="nudge-flash"
          hidden
          aria-hidden="true"
        />
      </div>
    </UpdateProvider>
  )
}

export default App
