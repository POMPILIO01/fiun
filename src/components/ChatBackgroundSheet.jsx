import { Check, Palette, RotateCcw } from 'lucide-react'
import {
  CHAT_BACKGROUNDS,
  getChatBackground,
} from '../config/chatBackgrounds'
import { useApp } from '../context/AppContext'
import ChatBackgroundArt from './ChatBackgroundArt'
import Sheet from './Sheet'

/**
 * Selector de fondo para la conversación. Los 10 colores se aplican al
 * instante y se guardan por chat en este dispositivo.
 */
export default function ChatBackgroundSheet({ store, onClose }) {
  const { chatDecorations, decorateChat } = useApp()

  if (!store?.id) return null

  const decoration = chatDecorations[store.id] ?? null
  const selectedId = getChatBackground(decoration?.backgroundId)?.id ?? null

  return (
    <Sheet
      title="Personalizar"
      subtitle={`Fondo del chat con ${store.name}`}
      onClose={onClose}
      className="sheet--chat-bg"
    >
      <div className="sheet__body chat-bg-sheet">
        <header className="chat-bg-sheet__head">
          <span className="chat-bg-sheet__icon" aria-hidden="true">
            <Palette size={18} />
          </span>
          <div>
            <h3>Elige el color de tu fondo</h3>
            <p>
              Diez fondos con la marca Fiun en estilo acuático, fusionados con
              el color actual de la app.
            </p>
          </div>
        </header>

        <div
          className="chat-bg-grid"
          role="group"
          aria-label="Fondos del chat"
        >
          {CHAT_BACKGROUNDS.map((option) => {
            const selected = selectedId === option.id

            return (
              <button
                key={option.id}
                type="button"
                className={`chat-bg-option ${
                  selected ? 'is-selected' : ''
                }`.trim()}
                onClick={() =>
                  decorateChat(store.id, { backgroundId: option.id })
                }
                aria-pressed={selected}
                aria-label={`Fondo ${option.label}`}
                title={option.label}
              >
                <ChatBackgroundArt background={option} variant="tile" />
                <span className="chat-bg-option__label">{option.label}</span>
                {selected && (
                  <span className="chat-bg-option__check" aria-hidden="true">
                    <Check size={13} strokeWidth={3} />
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="chat-bg-sheet__actions">
          <button
            type="button"
            className="chat-bg-sheet__reset"
            onClick={() => decorateChat(store.id, { backgroundId: null })}
            disabled={!selectedId}
          >
            <RotateCcw size={16} aria-hidden="true" />
            Quitar fondo
          </button>
          <button
            type="button"
            className="chat-bg-sheet__done"
            onClick={onClose}
          >
            <Check size={16} aria-hidden="true" />
            Listo
          </button>
        </div>
      </div>
    </Sheet>
  )
}
