import { useMemo } from 'react'
import { MessageCircle, Store, Wrench } from 'lucide-react'
import { useApp } from '../context/AppContext'
import {
  connectionForStore,
  isVetoedConnection,
} from '../utils/chat'
import { preloadTabPage } from '../utils/tabPreload'

const TABS = [
  { id: 'chats', label: 'Chats', icon: MessageCircle },
  { id: 'stores', label: 'Tiendas', icon: Store },
  { id: 'tools', label: 'Herramientas', icon: Wrench },
]

export default function BottomNav() {
  const {
    activeTab,
    blockedUserIds,
    conversations,
    followStates,
    selectTab,
    stores,
  } = useApp()

  const chatCount = useMemo(
    () =>
      conversations.filter((conversation) => {
        if (blockedUserIds.has(conversation.storeId)) return false

        const store = stores.find((item) => item.id === conversation.storeId)
        if (!store) return false

        return !isVetoedConnection(connectionForStore(store, followStates))
      }).length,
    [blockedUserIds, conversations, followStates, stores],
  )

  return (
    <nav className="bottom-nav" aria-label="Navegación principal">
      <div className="bottom-nav__inner">
        {TABS.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id

          return (
            <button
              key={tab.id}
              type="button"
              className={`bottom-nav__btn ${isActive ? 'is-active' : ''}`}
              onPointerDown={() => preloadTabPage(tab.id)}
              onClick={() => selectTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="bottom-nav__icon">
                <Icon size={22} strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                {tab.id === 'chats' && chatCount > 0 && (
                  <span
                    className="bottom-nav__badge"
                    aria-label={`${chatCount} conversaciones`}
                  >
                    {chatCount}
                  </span>
                )}
              </span>
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
