import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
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
import { useBackOverlay } from '../hooks/useBackOverlay'
import { scheduleIdle } from '../utils/scheduling'

const AdminPanel = lazy(() => import('./AdminPanel'))
const ContactActionsSheet = lazy(() => import('./ContactActionsSheet'))
const ContactPickerPanel = lazy(() => import('./ContactPickerPanel'))
const CurrencyConverterPanel = lazy(() => import('./CurrencyConverterPanel'))
const PersonalizationPanel = lazy(() => import('./PersonalizationPanel'))
const SettingsPanel = lazy(() => import('./SettingsPanel'))

function HeaderActions({
  onAdmin,
  onCurrency,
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
  const menuPopoverRef = useRef(null)
  const { openTools } = useApp()

  useBackOverlay(menuOpen, () => setMenuOpen(false), {
    kind: 'popover',
    getElement: () => menuPopoverRef.current,
  })
  const {
    available: updateAvailable,
    postponed: updatePostponed,
    applyUpdate,
  } = useUpdate()
  const updatePending = updateAvailable && updatePostponed

  useEffect(() => {
    if (!menuOpen) return undefined

    // Al abrir el menú adelantamos los paneles en tiempo libre: el toque en
    // Configuración o Personalizar responde sin esperar a descargar el chunk.
    const cancelPreload = scheduleIdle(
      () => {
        import('./PersonalizationPanel').catch(() => {})
        import('./SettingsPanel').catch(() => {})
      },
      { delay: 40, timeout: 600 },
    )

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
      cancelPreload()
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

  function handleCurrency() {
    setMenuOpen(false)
    onCurrency()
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
        onClick={handleCurrency}
        aria-label="Conversor de divisas"
        title="Conversor de divisas"
      >
        <ArrowLeftRight size={19} aria-hidden="true" />
      </button>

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
          <div ref={menuPopoverRef} className="header-menu" role="menu">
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
  const [currencyOpen, setCurrencyOpen] = useState(false)
  const [contactOptions, setContactOptions] = useState(null)

  const isMainChat =
    activeTab === 'chats' && !panel && !searchOpen && !quickStatusId

  function handlePickContact(storeId) {
    openChatForStore(storeId)
  }

  function handleOpenAdmin() {
    setPersonalizationOpen(false)
    setSettingsOpen(false)
    setCurrencyOpen(false)
    setAdminOpen(true)
  }

  function handleOpenPersonalization() {
    setAdminOpen(false)
    setSettingsOpen(false)
    setCurrencyOpen(false)
    setPersonalizationOpen(true)
  }

  function handleOpenSettings() {
    setAdminOpen(false)
    setPersonalizationOpen(false)
    setCurrencyOpen(false)
    setSettingsOpen(true)
  }

  function handleOpenCurrency() {
    setAdminOpen(false)
    setPersonalizationOpen(false)
    setSettingsOpen(false)
    setCurrencyOpen(true)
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
          onCurrency={handleOpenCurrency}
          onSearch={openSearch}
          onPersonalize={handleOpenPersonalization}
          onSettings={handleOpenSettings}
          onSignIn={isDev ? enableRealAuth : null}
          onSignOut={isDev ? null : signOut}
          sessionLabel={isDev ? 'Sesión de prueba' : 'Cuenta conectada'}
          userName={currentUser.nombre}
        />
      )}

      {adminOpen && (
        <Suspense fallback={null}>
          <AdminPanel onClose={() => setAdminOpen(false)} />
        </Suspense>
      )}

      {personalizationOpen && (
        <Suspense fallback={null}>
          <PersonalizationPanel
            onClose={() => setPersonalizationOpen(false)}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsPanel onClose={() => setSettingsOpen(false)} />
        </Suspense>
      )}

      {currencyOpen && (
        <Suspense fallback={null}>
          <CurrencyConverterPanel onClose={() => setCurrencyOpen(false)} />
        </Suspense>
      )}

      {searchOpen && (
        <Suspense fallback={null}>
          <ContactPickerPanel
            title="Buscar"
            subtitle="Encuentra un contacto y abre su chat"
            onClose={closeSearch}
            onPick={handlePickContact}
            onContactLongPress={setContactOptions}
          />
        </Suspense>
      )}

      {contactOptions && (
        <Suspense fallback={null}>
          <ContactActionsSheet
            contact={contactOptions}
            onClose={() => setContactOptions(null)}
          />
        </Suspense>
      )}
    </header>
  )
}
