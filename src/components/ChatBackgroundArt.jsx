import fiunLogo from '../assets/fiun-logo.png'
import { getChatBackgroundStyle } from '../config/chatBackgrounds'

/**
 * Arte del fondo personalizado del chat: ondas, paleta elegida y la marca
 * Fiun (logo + nombre) con acabado acuático. La capa de fusión usa `--ui-h`
 * para mezclarse con el color actual de la aplicación.
 */
export default function ChatBackgroundArt({
  background,
  variant = 'chat',
  className = '',
}) {
  if (!background) return null

  return (
    <div
      className={`chat-bg-art chat-bg-art--${variant} ${className}`.trim()}
      style={getChatBackgroundStyle(background)}
      aria-hidden="true"
    >
      <span className="chat-bg-art__waves">
        <svg viewBox="0 0 640 360" preserveAspectRatio="none">
          <path
            d="M-20 268 C 78 200 156 326 270 252 S 448 184 660 264 L660 380 L-20 380 Z"
            fill="rgba(255, 255, 255, 0.12)"
          />
          <path
            d="M-20 292 C 90 235 180 336 300 272 S 480 232 660 290"
            fill="none"
            stroke="rgba(255, 255, 255, 0.4)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M-20 318 C 104 262 194 352 322 296 S 504 260 660 316"
            fill="none"
            stroke="rgba(255, 255, 255, 0.22)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M28 86 C 112 42 198 112 292 74 S 456 36 590 88"
            fill="none"
            stroke="rgba(255, 255, 255, 0.2)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle
            cx="92"
            cy="58"
            r="5"
            fill="none"
            stroke="rgba(255, 255, 255, 0.28)"
            strokeWidth="2"
          />
          <circle
            cx="122"
            cy="82"
            r="2.6"
            fill="rgba(255, 255, 255, 0.3)"
          />
          <circle
            cx="536"
            cy="142"
            r="6"
            fill="none"
            stroke="rgba(255, 255, 255, 0.24)"
            strokeWidth="2"
          />
          <circle
            cx="566"
            cy="170"
            r="3"
            fill="rgba(255, 255, 255, 0.26)"
          />
        </svg>
      </span>

      <span className="chat-bg-art__bubbles" />

      <span className="chat-bg-art__brand">
        <img
          className="chat-bg-art__logo"
          src={fiunLogo}
          alt=""
          draggable="false"
          decoding="async"
        />
        <span className="chat-bg-art__wordmark">
          <span className="chat-bg-art__name" data-text="Fiun">
            Fiun
          </span>
          <svg
            className="chat-bg-art__ripple"
            viewBox="0 0 260 30"
            preserveAspectRatio="none"
          >
            <path
              d="M4 13 C 42 2 78 25 118 14 S 192 4 256 16"
              fill="none"
              stroke="rgba(255, 255, 255, 0.62)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path
              d="M26 23 C 62 15 96 29 136 21 S 198 13 240 23"
              fill="none"
              stroke="rgba(255, 255, 255, 0.32)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </span>
      </span>
    </div>
  )
}
