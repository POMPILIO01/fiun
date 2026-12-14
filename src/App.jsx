import { useEffect } from 'react'
import AppHeader from './components/AppHeader'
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
import ChatsPage from './pages/ChatsPage'
import StatusPage from './pages/StatusPage'
import StoresPage from './pages/StoresPage'
import ToolsPage from './pages/ToolsPage'
import './App.css'
import './styles/chats.css'
import './styles/status-slider.css'
import './styles/stores.css'
import './styles/personalization.css'
import './styles/contacts.css'
import './styles/tools.css'
import './styles/admin.css'
import './styles/media-viewer.css'
import './styles/dark.css'

function App() {
  const {
    activeConversationId,
    activeTab,
    dismissNudgeNotice,
    dismissToast,
    nudgeNotice,
    panel,
    quickStatusId,
    searchOpen,
    selectedStoreId,
    signature,
    toast,
  } = useApp()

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

  useEffect(() => {
    document.title = APP_CONFIG.name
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
            {activeTab === 'chats' ? (
              <ChatsPage />
            ) : activeTab === 'stores' ? (
              <StoresPage />
            ) : activeTab === 'tools' ? (
              <ToolsPage />
            ) : (
              <StatusPage />
            )}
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

          <UpdateNotice />
        </div>
      </div>
    </UpdateProvider>
  )
}

export default App
