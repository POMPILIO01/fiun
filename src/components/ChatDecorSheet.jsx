import { Brush, Check, RotateCcw, X } from 'lucide-react'
import {
  CHAT_COLORS,
  CHAT_STICKERS,
  getChatColor,
  getChatSticker,
} from '../config/chatDecorations'
import { useApp } from '../context/AppContext'
import ContactAvatar from './ContactAvatar'
import Sheet from './Sheet'

/**
 * Elegir color y cinta para la tarjeta de un chat concreto. Los cambios se
 * aplican al instante y solo afectan a esta vista de la pantalla principal.
 */
export default function ChatDecorSheet({ store, onClose }) {
  const { chatDecorations, clearChatDecoration, decorateChat } = useApp()

  if (!store?.id) return null

  const decoration = chatDecorations[store.id] ?? null
  const color = getChatColor(decoration?.colorId)
  const sticker = getChatSticker(decoration?.stickerId)
  const hasColor = Boolean(
    decoration?.colorId && decoration.colorId !== 'original',
  )

  const previewStyle = hasColor
    ? {
        '--chat-deco-top': color.top,
        '--chat-deco-bottom': color.bottom,
        '--chat-deco-border': color.border,
        '--chat-deco-accent': color.accent,
      }
    : undefined

  return (
    <Sheet
      title="Decorar chat"
      subtitle={store.name}
      onClose={onClose}
      className="sheet--decor"
    >
      <div className="sheet__body decor-sheet">
        <div
          className={`decor-preview ${hasColor ? 'has-color' : ''} ${
            sticker ? 'has-sticker' : ''
          }`.trim()}
          style={previewStyle}
        >
          {sticker && (
            <span className="decor-preview__sticker" aria-hidden="true">
              {sticker.value}
            </span>
          )}
          <div className="decor-preview__info">
            <strong>{store.name}</strong>
            <span>Así se verá en tu pantalla principal</span>
          </div>
          <ContactAvatar contact={store} size="md" />
        </div>

        <section className="decor-section">
          <div className="decor-section__head">
            <h3>
              <Brush size={15} aria-hidden="true" />
              Color del chat
            </h3>
            <p>Tinta la tarjeta de esta conversación.</p>
          </div>

          <div className="decor-colors" role="group" aria-label="Color del chat">
            {CHAT_COLORS.map((option) => {
              const selected = (decoration?.colorId ?? 'original') === option.id

              return (
                <button
                  key={option.id}
                  type="button"
                  className={`decor-swatch ${
                    selected ? 'is-selected' : ''
                  } ${option.id === 'original' ? 'is-original' : ''}`.trim()}
                  style={{ '--swatch': option.swatch }}
                  onClick={() =>
                    decorateChat(store.id, { colorId: option.id })
                  }
                  aria-pressed={selected}
                  aria-label={option.label}
                  title={option.label}
                >
                  {selected && <Check size={14} aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        </section>

        <section className="decor-section">
          <div className="decor-section__head">
            <h3>
              <span className="decor-section__emoji" aria-hidden="true">
                🎀
              </span>
              Cinta o pegatina
            </h3>
            <p>Se verá pequeña en la esquina superior izquierda.</p>
          </div>

          <div
            className="decor-stickers"
            role="group"
            aria-label="Cinta o pegatina"
          >
            <button
              type="button"
              className={`decor-sticker is-none ${
                !decoration?.stickerId ? 'is-selected' : ''
              }`.trim()}
              onClick={() => decorateChat(store.id, { stickerId: null })}
              aria-pressed={!decoration?.stickerId}
              aria-label="Sin cinta"
              title="Sin cinta"
            >
              <X size={16} aria-hidden="true" />
            </button>

            {CHAT_STICKERS.map((option) => {
              const selected = decoration?.stickerId === option.id

              return (
                <button
                  key={option.id}
                  type="button"
                  className={`decor-sticker ${
                    selected ? 'is-selected' : ''
                  }`.trim()}
                  onClick={() =>
                    decorateChat(store.id, {
                      stickerId: selected ? null : option.id,
                    })
                  }
                  aria-pressed={selected}
                  aria-label={option.label}
                  title={option.label}
                >
                  {option.value}
                </button>
              )
            })}
          </div>
        </section>

        <div className="decor-actions">
          <button
            type="button"
            className="decor-actions__clear"
            onClick={() => clearChatDecoration(store.id)}
            disabled={!decoration}
          >
            <RotateCcw size={16} aria-hidden="true" />
            Quitar decoración
          </button>

          <button
            type="button"
            className="decor-actions__done"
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
