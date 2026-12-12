import { MessageCircle, Radio, Store, Wrench } from 'lucide-react'
import { useApp } from '../context/AppContext'

const TABS = [
  { id: 'chats', label: 'CHAT', icon: MessageCircle },
  { id: 'status', label: 'ESTADO', icon: Radio },
  { id: 'stores', label: 'TIENDAS', icon: Store },
  { id: 'tools', label: 'HERRAMIENTAS', icon: Wrench },
]

export default function MainDock() {
  const { activeTab, selectTab } = useApp()

  return (
    <footer className="main-dock chat-actions" aria-label="Acciones principales">
      {TABS.map((tab) => {
        const Icon = tab.icon
        const isActive = activeTab === tab.id

        return (
          <button
            key={tab.id}
            type="button"
            className={`chat-action ${
              isActive ? 'chat-action--primary is-active' : 'chat-action--secondary'
            }`}
            onClick={() => selectTab(tab.id)}
            aria-current={isActive ? 'page' : undefined}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{tab.label}</span>
          </button>
        )
      })}
    </footer>
  )
}
