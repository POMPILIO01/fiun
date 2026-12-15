import { MessageCircle, Radio, Store } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { preloadTabPage } from '../utils/tabPreload'

const TABS = [
  { id: 'chats', label: 'Chat', icon: MessageCircle },
  { id: 'status', label: 'Estado', icon: Radio },
  { id: 'stores', label: 'Tiendas', icon: Store },
]

export default function MainDock() {
  const { activeTab, selectTab } = useApp()

  return (
    <footer className="main-dock" aria-label="Acciones principales">
      <div className="main-dock__bar">
        {TABS.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id

          return (
            <button
              key={tab.id}
              type="button"
              className={`main-dock__tab ${isActive ? 'is-active' : ''}`.trim()}
              onPointerDown={() => preloadTabPage(tab.id)}
              onClick={() => selectTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={22} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>
    </footer>
  )
}
