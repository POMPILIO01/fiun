/**
 * Lápiz clásico amarillo con borrador rosado, guiño al botón de estado de
 * Windows Live Messenger. Se dibuja a mano para conservar los colores retro.
 */
export default function StatusPencilIcon({ className = '', size = 30 }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="presentation"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="status-pencil-body" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffd94f" />
          <stop offset="0.52" stopColor="#f7c526" />
          <stop offset="1" stopColor="#e0a10b" />
        </linearGradient>
        <linearGradient id="status-pencil-eraser" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffb3c8" />
          <stop offset="0.55" stopColor="#ff8fb2" />
          <stop offset="1" stopColor="#e96d98" />
        </linearGradient>
        <linearGradient id="status-pencil-wood" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f9e2b4" />
          <stop offset="1" stopColor="#d9ad72" />
        </linearGradient>
      </defs>

      <g transform="rotate(42 32 32)">
        <rect
          x="23"
          y="9"
          width="18"
          height="40"
          rx="2.5"
          fill="url(#status-pencil-body)"
        />
        <rect x="23" y="9" width="5" height="40" fill="#ffe885" opacity="0.8" />
        <rect x="36.5" y="9" width="4.5" height="40" fill="#c98f06" opacity="0.7" />
        <rect x="22" y="5.5" width="20" height="7" rx="2.2" fill="#c7d0db" />
        <path
          d="M22 5.5h20v2.4H22z"
          fill="#f1f5f9"
          opacity="0.85"
        />
        <rect
          x="21.5"
          y="0.6"
          width="21"
          height="7.4"
          rx="3.4"
          fill="url(#status-pencil-eraser)"
        />
        <path d="M23 49 32 61.5 41 49Z" fill="url(#status-pencil-wood)" />
        <path d="M28.2 55.6 32 61.5l3.8-5.9Z" fill="#3a332c" />
        <path
          d="M23 49h18l-1.2 2.1H24.2Z"
          fill="#b9874f"
          opacity="0.55"
        />
      </g>
    </svg>
  )
}
