import { useState } from 'react'
import { Link2, Loader2, Share2, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import {
  copyStatusShareLink,
  shareStatusToFacebook,
  shareStatusToSocial,
} from '../utils/share'

function FacebookIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M13.5 22v-8h2.7l.4-3.1h-3.1V8.9c0-.9.3-1.5 1.6-1.5h1.7V4.6c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.2v2.2H7.3V14h2.8v8h3.4Z"
      />
    </svg>
  )
}

function TikTokIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M16.7 3c.4 2 1.6 3.4 3.6 3.7v2.8c-1.3.1-2.6-.3-3.8-1.1v5.9c0 3.3-2.1 5.7-5.4 5.7A5.5 5.5 0 0 1 5.6 14c0-3.1 2.3-5.5 5.6-5.5.3 0 .7 0 1 .1v2.9a2.6 2.6 0 1 0 1.7 2.4V3h2.8Z"
      />
    </svg>
  )
}

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect
        x="3.3"
        y="3.3"
        width="17.4"
        height="17.4"
        rx="5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <circle
        cx="12"
        cy="12"
        r="4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" />
    </svg>
  )
}

function ShareOption({ brand, icon, title, description, busy, onClick }) {
  return (
    <button
      type="button"
      className="status-share__option"
      onClick={onClick}
      disabled={Boolean(busy)}
    >
      <span className={`status-share__brand ${brand}`} aria-hidden="true">
        {busy ? <Loader2 size={20} className="status-viewer__spin" /> : icon}
      </span>
      <span className="status-share__copy">
        <strong>{title}</strong>
        <span>{description}</span>
      </span>
    </button>
  )
}

export default function StatusShareSheet({ status, onClose }) {
  const { showToast } = useApp()
  const [busy, setBusy] = useState('')
  const preview = String(status?.text ?? '').trim()

  async function handleFacebook() {
    if (busy) return
    setBusy('facebook')

    try {
      const opened = await shareStatusToFacebook(status)
      if (!opened) {
        showToast('No se pudo abrir Facebook. Inténtalo de nuevo.')
      } else {
        onClose()
      }
    } finally {
      setBusy('')
    }
  }

  async function handleSocial(channel) {
    if (busy) return
    setBusy(channel)

    try {
      const result = await shareStatusToSocial(status)

      if (result === 'copied') {
        showToast(
          'Enlace copiado. Pégalo en TikTok, Instagram o la app que prefieras.',
        )
      } else if (result === 'failed') {
        showToast('No se pudo compartir el estado. Inténtalo de nuevo.')
      } else if (result === 'shared') {
        onClose()
      }
    } finally {
      setBusy('')
    }
  }

  async function handleCopy() {
    if (busy) return
    setBusy('copy')

    try {
      const copied = await copyStatusShareLink(status)
      showToast(
        copied
          ? 'Enlace del estado copiado.'
          : 'No se pudo copiar el enlace en este dispositivo.',
      )
    } finally {
      setBusy('')
    }
  }

  return (
    <div
      className="status-viewer__sheet-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="status-viewer__sheet status-share"
        role="dialog"
        aria-modal="true"
        aria-label="Compartir este estado"
      >
        <header className="status-viewer__sheet-head">
          <div>
            <h3>Compartir estado</h3>
            <p>Comparte Fiun y lo que estás viendo con tus contactos.</p>
          </div>
          <button
            type="button"
            className="status-viewer__sheet-close"
            onClick={onClose}
            aria-label="Cerrar el panel de compartir"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="status-viewer__sheet-body status-share__body">
          {preview && (
            <p className="status-share__preview">“{preview}”</p>
          )}

          <div className="status-share__list">
            <ShareOption
              brand="is-facebook"
              icon={<FacebookIcon />}
              title="Facebook"
              description="Abre Facebook con el enlace y la vista previa de Fiun."
              busy={busy === 'facebook'}
              onClick={handleFacebook}
            />

            <ShareOption
              brand="is-tiktok"
              icon={<TikTokIcon />}
              title="TikTok"
              description="Abre la hoja de tu teléfono para elegir TikTok."
              busy={busy === 'tiktok'}
              onClick={() => handleSocial('tiktok')}
            />

            <ShareOption
              brand="is-instagram"
              icon={<InstagramIcon />}
              title="Instagram"
              description="Comparte el enlace o la foto desde la hoja del sistema."
              busy={busy === 'instagram'}
              onClick={() => handleSocial('instagram')}
            />

            <ShareOption
              brand="is-generic"
              icon={<Share2 size={19} />}
              title="Otras apps"
              description="WhatsApp, Telegram, correo y cualquier app instalada."
              busy={busy === 'other'}
              onClick={() => handleSocial('other')}
            />

            <ShareOption
              brand="is-copy"
              icon={<Link2 size={19} />}
              title="Copiar enlace"
              description="Copia el enlace del estado para pegarlo donde quieras."
              busy={busy === 'copy'}
              onClick={handleCopy}
            />
          </div>

          <p className="status-share__note">
            El enlace lleva el nombre de Fiun para que la app aparezca en la
            vista previa de Facebook y en las demás redes.
          </p>
        </div>
      </section>
    </div>
  )
}
