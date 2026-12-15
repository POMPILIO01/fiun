import {
  createElement,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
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
import {
  getTopBackOverlay,
  handleOverlayPopState,
  markProgrammaticHistoryBack,
  runTopOverlayBack,
} from './utils/backNavigation'
import { installEdgeBackGesture } from './utils/edgeSwipeBack'
import {
  getLoadedChatThread,
  loadChatThread,
} from './utils/chatThreadLoader'
import { setNudgeVisualTargets } from './utils/nudge'
import { notifyAppReady } from './utils/appReady'
import { preloadTabPage } from './utils/tabPreload'
import './App.css'
import './styles/chats.css'
import './styles/stickers.css'
import './styles/chat-media.css'
import './styles/status-slider.css'
import './styles/personalization.css'
import './styles/contacts.css'

const StatusPage = lazy(() => import('./pages/StatusPage'))
const StoresPage = lazy(() => import('./pages/StoresPage'))
const ToolsPage = lazy(() => import('./pages/ToolsPage'))
const ShareTargetModal = lazy(() => import('./components/ShareTargetModal'))
const LazyChatThread = lazy(loadChatThread)

// Vistas secundarias cuyos chunks se piden en tiempo libre; solo se monta la
// vista activa junto a la base de Chats para no acumular pantallas en memoria.
const WARM_TABS = ['status', 'stores', 'tools']

function App() {
  const {
    activeConversationId,
    activeTab,
    conversations,
    dismissNudgeNotice,
    dismissToast,
    goBack,
    nudgeNotice,
    openSharedConversation,
    panel,
    quickStatusId,
    searchOpen,
    selectConversation,
    selectedStoreId,
    signature,
    stores,
    toast,
  } = useApp()

  const activeConversation = activeConversationId
    ? conversations.find(
        (conversation) => conversation.id === activeConversationId,
      ) ?? null
    : null
  const activeStore = activeConversation
    ? stores.find((store) => store.id === activeConversation.storeId) ?? null
    : null
  const hasActiveChat = Boolean(activeConversation && activeStore)
  const activePage =
    !hasActiveChat && activeTab !== 'chats' ? activeTab : null
  const hasActiveLayer = hasActiveChat || Boolean(activePage)
  const baseChatsActive = !hasActiveChat && activeTab === 'chats'

  const isMainChatsScreen =
    activeTab === 'chats' &&
    !activeConversationId &&
    !selectedStoreId &&
    !panel &&
    !searchOpen &&
    !quickStatusId
  const isMainChatsRef = useRef(isMainChatsScreen)
  useLayoutEffect(() => {
    isMainChatsRef.current = isMainChatsScreen
  }, [isMainChatsScreen])

  const showBaseSignature =
    Boolean(signature?.text) &&
    !panel &&
    !searchOpen &&
    !quickStatusId

  const showDock = !panel && !searchOpen && !quickStatusId
  const loadedChatThread = getLoadedChatThread()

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

  // Los chunks de las vistas secundarias se descargan en tiempo libre para que
  // el primer toque sea inmediato, pero solo se monta la vista activa sobre la
  // base de Chats: así no se acumulan pantallas en memoria en gama baja.
  useEffect(() => {
    WARM_TABS.forEach((tab) => {
      preloadTabPage(tab)
    })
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
  // "Atrás" en la pantalla principal sin salir de la aplicación. Si el estado
  // aún apunta a una entrada interna (retroceso síncrono en curso), esperamos
  // a que el popstate deje el historial en la raíz antes de insertar el aviso.
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return undefined

    function ensureExitGuard() {
      if (!isMainChatsRef.current) {
        exitGuardRef.current = Boolean(window.history.state?.fiunExitGuard)
        return
      }

      const currentState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {}
      const depth = Number(currentState.fiun?.depth ?? 0)
      if (depth > 0) return

      if (!currentState.fiunExitGuard) {
        window.history.pushState({ ...currentState, fiunExitGuard: true }, '')
      }

      exitGuardRef.current = true
    }

    ensureExitGuard()
    const settleTimer = window.setTimeout(ensureExitGuard, 0)
    const handlePopState = () => {
      window.setTimeout(ensureExitGuard, 0)
    }
    window.addEventListener('popstate', handlePopState)

    return () => {
      window.clearTimeout(settleTimer)
      window.removeEventListener('popstate', handlePopState)
    }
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
  //
  // Además, este efecto centraliza el retroceso de toda la app:
  // 1) cierra la capa/subpanel superior (hoja, visor, menú, stickers, galería…),
  // 2) si no hay capas, navega a la vista padre (historial de la app),
  // 3) solo en la pantalla principal de chats arma la salida con doble Atrás.
  useEffect(() => {
    const EXIT_WINDOW_MS = 2000
    const isNative = Capacitor.isNativePlatform()
    let disposed = false
    let nativeBackHandle = null
    let appBackBusy = false
    let appBackTimer = 0
    let appBackLockTimer = 0

    function getActiveBackLayer() {
      const layers = document.querySelectorAll('[data-app-back-layer="true"]')
      return layers.length ? layers[layers.length - 1] : null
    }

    function captureLayerStyles(element) {
      if (!element) return null
      return {
        transition: element.style.transition,
        transform: element.style.transform,
        opacity: element.style.opacity,
        willChange: element.style.willChange,
      }
    }

    function restoreLayerStyles(element, previous) {
      if (!element || !previous) return
      element.style.transition = previous.transition
      element.style.transform = previous.transform
      element.style.opacity = previous.opacity
      element.style.willChange = previous.willChange
    }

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

    function prefersReducedMotion() {
      return Boolean(
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
      )
    }

    function lockAppBackForEnter() {
      window.clearTimeout(appBackLockTimer)
      appBackLockTimer = window.setTimeout(() => {
        appBackBusy = false
      }, 220)
    }

    function finishAppBack() {
      goBack()
      lockAppBackForEnter()
    }

    function performAppBack({ animated = true } = {}) {
      if (appBackBusy) return

      const layer = getActiveBackLayer()
      if (!animated || prefersReducedMotion() || !layer) {
        goBack()
        return
      }

      appBackBusy = true
      const previous = captureLayerStyles(layer)
      const distance = Math.max(
        layer.getBoundingClientRect().width || 0,
        window.innerWidth || 0,
        1,
      )

      layer.style.transition = 'none'
      layer.style.willChange = 'transform, opacity'
      layer.style.transform = 'translate3d(0, 0, 0)'
      layer.style.opacity = '1'

      window.requestAnimationFrame(() => {
        if (!layer.isConnected) return
        layer.style.transition =
          'transform 170ms cubic-bezier(0.22, 0.85, 0.25, 1), opacity 170ms ease'
        layer.style.transform = `translate3d(${distance}px, 0, 0)`
        layer.style.opacity = '0.82'
      })

      window.clearTimeout(appBackTimer)
      appBackTimer = window.setTimeout(() => {
        goBack()
        lockAppBackForEnter()
        window.requestAnimationFrame(() => {
          if (layer.isConnected) restoreLayerStyles(layer, previous)
        })
      }, 178)
    }

    function requestBack(source, { animated = true } = {}) {
      if (appBackBusy) return true

      const topOverlay = getTopBackOverlay()
      if (topOverlay) {
        runTopOverlayBack({ animated })
        return true
      }

      if (canHandleExitBack()) {
        attemptExitBack(source)
        return true
      }

      performAppBack({ animated })
      return true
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
          markProgrammaticHistoryBack()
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

      // Fiun gestiona todo el retroceso en JavaScript: primero capas y luego
      // historial interno, para que el WebView nunca se salte un subpanel.
      event.preventDefault()
      requestBack('fiun:back')
    }

    function handleCapacitorBack() {
      requestBack('capacitor-backButton')
    }

    function handlePopState(event) {
      // En web, Atrás con un subpanel abierto restaura la entrada actual y
      // cierra solo la capa superior.
      if (handleOverlayPopState(event)) {
        event.stopImmediatePropagation?.()
        return
      }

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

    const uninstallEdgeGesture = installEdgeBackGesture({
      canAppBack: () => !isMainChatsRef.current && !appBackBusy,
      getAppBackElement: getActiveBackLayer,
      onAppBack: () => {
        if (appBackBusy) return
        appBackBusy = true
        finishAppBack()
      },
    })

    return () => {
      disposed = true
      nativeBackHandle?.remove()
      uninstallEdgeGesture()
      window.clearTimeout(exitHintTimerRef.current)
      window.clearTimeout(appBackTimer)
      window.clearTimeout(appBackLockTimer)
      window.removeEventListener('fiun:back', handleNativeBackEvent)
      window.removeEventListener('popstate', handlePopState)
    }
  }, [goBack])

  return (
    <UpdateProvider>
      <div className="app-backdrop">
        <div
          ref={shellRef}
          className={`app-shell ${
            showBaseSignature ? 'has-signature' : ''
          } ${showDock ? 'has-dock' : ''}`.trim()}
        >
          <AppHeader />

          <OfflineNotice />

          <main className="app-main">
            <div className="app-stage">
              <div
                className={`app-view-layer app-view-layer--base ${
                  baseChatsActive ? '' : 'is-backgrounded'
                }`.trim()}
                data-app-view="chats-base"
                aria-hidden={hasActiveLayer ? 'true' : undefined}
              >
                {showBaseSignature && <SignatureBanner />}
                <ChatsPage active={baseChatsActive} />
              </div>

              {activePage && (
                <div
                  key={activePage}
                  className="app-view-layer app-view-layer--active"
                  data-app-view={activePage}
                  data-app-back-layer={
                    activePage === 'stores' && selectedStoreId
                      ? undefined
                      : 'true'
                  }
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
                    {activePage === 'status' ? (
                      <StatusPage active />
                    ) : activePage === 'stores' ? (
                      <StoresPage />
                    ) : (
                      <ToolsPage />
                    )}
                  </Suspense>
                </div>
              )}
            </div>
          </main>

          {showDock && <MainDock />}

          {hasActiveChat && (
            <div
              className="app-chat-layer"
              data-app-view="chat"
              data-app-back-layer="true"
            >
              <Suspense
                fallback={
                  <div
                    className="chat-thread-loading"
                    role="status"
                    aria-label="Abriendo chat"
                  />
                }
              >
                {loadedChatThread ? (
                  createElement(loadedChatThread, {
                    key: activeConversation.id,
                    conversation: activeConversation,
                    store: activeStore,
                    onBack: () => selectConversation(null),
                  })
                ) : (
                  <LazyChatThread
                    key={activeConversation.id}
                    conversation={activeConversation}
                    store={activeStore}
                    onBack={() => selectConversation(null)}
                  />
                )}
              </Suspense>
            </div>
          )}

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
