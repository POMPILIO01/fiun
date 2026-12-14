import { useEffect, useRef, useState } from 'react'
import {
  LogIn,
  LogOut,
  MoreVertical,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react'
import fiunLogo from '../assets/fiun-logo.png'
import { APP_CONFIG } from '../config/appConfig'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/auth'
import { useUpdate } from '../context/update'
import AdminPanel from './AdminPanel'
import ContactActionsSheet from './ContactActionsSheet'
import ContactPickerPanel from './ContactPickerPanel'
import PersonalizationPanel from './PersonalizationPanel'
import SettingsPanel from './SettingsPanel'

function HeaderActions({
  onAdmin,
  onSearch,
  onPersonalize,
  onSettings,
  onSignIn,
  onSignOut,
  sessionLabel,
  userName,
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef(null)
  const { openTools } = useApp()
  const {
    available: updateAvailable,
    postponed: updatePostponed,
    applyUpdate,
  } = useUpdate()
  const updatePending = updateAvailable && updatePostponed

  useEffect(() => {
    if (!menuOpen) return undefined

    function handlePointerDown(event) {
      if (!menuRef.current?.contains(event.target)) {
        setMenuOpen(false)
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setMenuOpen(false)
      }
    }

    function handlePopState() {
      setMenuOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('popstate', handlePopState)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('popstate', handlePopState)
    }
  }, [menuOpen])

  function handleAdmin() {
    setMenuOpen(false)
    onAdmin?.()
  }

  function handleSearch() {
    setMenuOpen(false)
    onSearch()
  }

  function handlePersonalize() {
    setMenuOpen(false)
    onPersonalize()
  }

  function handleSettings() {
    setMenuOpen(false)
    onSettings()
  }

  function handleTools() {
    setMenuOpen(false)
    openTools()
  }

  function handleSignIn() {
    setMenuOpen(false)
    onSignIn?.()
  }

  function handleSignOut() {
    setMenuOpen(false)
    onSignOut?.()
  }

  function handleUpdate() {
    setMenuOpen(false)
    applyUpdate()
  }

  return (
    <div className="header-actions">
      {onAdmin && (
        <button
          type="button"
          className="header-icon-btn header-icon-btn--admin"
          onClick={handleAdmin}
          aria-label="Abrir panel de administrador"
          title="Administración"
        >
          <span className="header-admin-mark" aria-hidden="true">
            <img src={fiunLogo} alt="" draggable="false" />
            <ShieldCheck size={10} />
          </span>
        </button>
      )}

      <button
        type="button"
        className="header-icon-btn"
        onClick={handleSearch}
        aria-label="Buscar contactos"
        title="Buscar"
      >
        <Search size={19} aria-hidden="true" />
      </button>

      <div className="header-menu-wrap" ref={menuRef}>
        <button
          type="button"
          className={`header-icon-btn ${
            updatePending ? 'header-icon-btn--update' : ''
          }`.trim()}
          onClick={() => setMenuOpen((previous) => !previous)}
          aria-label={
            updateAvailable
              ? 'Abrir menú (actualización disponible)'
              : 'Abrir menú'
          }
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Más opciones"
        >
          <MoreVertical size={20} aria-hidden="true" />
          {updatePending && (
            <span className="header-update-dot" aria-hidden="true" />
          )}
        </button>

        {menuOpen && (
          <div className="header-menu" role="menu">
            <button
              type="button"
              className="header-menu__item header-menu__item--personalize"
              role="menuitem"
              onClick={handlePersonalize}
            >
              <SlidersHorizontal size={17} aria-hidden="true" />
              <span className="header-menu__toggle-label">Personalizar</span>
            </button>

            <button
              type="button"
              className="header-menu__item header-menu__item--settings"
              role="menuitem"
              onClick={handleSettings}
            >
              <Settings size={17} aria-hidden="true" />
              <span className="header-menu__toggle-label">Configuración</span>
            </button>

            <button
              type="button"
              className="header-menu__item header-menu__item--tools"
              role="menuitem"
              onClick={handleTools}
            >
              <Wrench size={17} aria-hidden="true" />
              <span className="header-menu__toggle-label">Herramientas</span>
            </button>

            <div className="header-menu__meta">
              <span className="header-menu__meta-dot" aria-hidden="true" />
              {userName} · {sessionLabel}
            </div>

            {onSignIn && (
              <button
                type="button"
                className="header-menu__item header-menu__item--login"
                role="menuitem"
                onClick={handleSignIn}
              >
                <LogIn size={17} aria-hidden="true" />
                <span className="header-menu__toggle-label">Iniciar sesión</span>
              </button>
            )}

            {onSignOut && (
              <button
                type="button"
                className="header-menu__item header-menu__item--logout"
                role="menuitem"
                onClick={handleSignOut}
              >
                <LogOut size={17} aria-hidden="true" />
                <span className="header-menu__toggle-label">Cerrar sesión</span>
              </button>
            )}

            {updateAvailable && (
              <button
                type="button"
                className="header-menu__item header-menu__item--update"
                role="menuitem"
                onClick={handleUpdate}
              >
                <RefreshCw size={17} aria-hidden="true" />
                <span className="header-menu__toggle-label">Actualizar</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default function AppHeader() {
  const {
    activeConversationId,
    activeTab,
    closeSearch,
    currentUser,
    openChatForStore,
    openSearch,
    panel,
    quickStatusId,
    searchOpen,
  } = useApp()
  const { enableRealAuth, isAdmin, isDev, signOut } = useAuth()

  const [personalizationOpen, setPersonalizationOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const [contactOptions, setContactOptions] = useState(null)

  const isMainChat =
    activeTab === 'chats' &&
    !activeConversationId &&
    !panel &&
    !searchOpen &&
    !quickStatusId

  function handlePickContact(storeId) {
    openChatForStore(storeId)
  }

  function handleOpenAdmin() {
    setPersonalizationOpen(false)
    setSettingsOpen(false)
    setAdminOpen(true)
  }

  function handleOpenPersonalization() {
    setAdminOpen(false)
    setSettingsOpen(false)
    setPersonalizationOpen(true)
  }

  function handleOpenSettings() {
    setAdminOpen(false)
    setPersonalizationOpen(false)
    setSettingsOpen(true)
  }

  return (
    <header className="app-header">
      <div className="app-brand">
        <span className="app-brand__mark" aria-hidden="true">
          <img
            className="app-brand__logo"
            src={fiunLogo}
            alt=""
            draggable="false"
          />
        </span>
        <div className="app-brand__text">
          <h1>{APP_CONFIG.name}</h1>
          <p>{APP_CONFIG.tagline}</p>
        </div>
      </div>

      {isMainChat && (
        <HeaderActions
          onAdmin={isAdmin ? handleOpenAdmin : null}
          onSearch={openSearch}
          onPersonalize={handleOpenPersonalization}
          onSettings={handleOpenSettings}
          onSignIn={isDev ? enableRealAuth : null}
          onSignOut={isDev ? null : signOut}
          sessionLabel={isDev ? 'Sesión de prueba' : 'Cuenta conectada'}
          userName={currentUser.nombre}
        />
      )}

      {adminOpen && <AdminPanel onClose={() => setAdminOpen(false)} />}

      {personalizationOpen && (
        <PersonalizationPanel
          onClose={() => setPersonalizationOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsPanel onClose={() => setSettingsOpen(false)} />
      )}

      {searchOpen && (
        <ContactPickerPanel
          title="Buscar"
          subtitle="Encuentra un contacto y abre su chat"
          onClose={closeSearch}
          onPick={handlePickContact}
          onContactLongPress={setContactOptions}
        />
      )}

      {contactOptions && (
        <ContactActionsSheet
          contact={contactOptions}
          onClose={() => setContactOptions(null)}
        />
      )}
    </header>
  )
}
