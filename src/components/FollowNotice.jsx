import { useState } from 'react'
import { Check, UserPlus, X } from 'lucide-react'
import { mapProfileToContact } from '../services/messaging'
import { useApp } from '../context/AppContext'
import ContactAvatar from './ContactAvatar'

/**
 * Aviso emergente al estilo de los viejos Messenger: alguien quiere seguirte
 * y necesita tu permiso para ver tus estados y enviarte zumbidos.
 */
export default function FollowNotice() {
  const {
    acceptFollowRequest,
    dismissFollowNotice,
    followNotice,
    rejectFollowRequest,
  } = useApp()
  const [busy, setBusy] = useState(false)

  if (!followNotice?.profile) return null

  const profile = followNotice.profile
  const name =
    profile.full_name?.trim() ||
    (profile.username ? `@${profile.username}` : 'Alguien')
  const contact = mapProfileToContact(profile) ?? {
    name,
    photo: '',
    emoji: '?',
    accent: '#0b6fd1',
  }

  async function handle(accept) {
    if (busy) return
    setBusy(true)

    try {
      if (accept) await acceptFollowRequest(followNotice.id)
      else await rejectFollowRequest(followNotice.id)
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside
      className="follow-notice"
      role="alertdialog"
      aria-labelledby="follow-notice-title"
      aria-describedby="follow-notice-text"
    >
      <header className="follow-notice__bar">
        <span className="follow-notice__dot" aria-hidden="true" />
        <span id="follow-notice-title">Fiun · Solicitud de contacto</span>
        <button
          type="button"
          className="follow-notice__close"
          onClick={dismissFollowNotice}
          aria-label="Posponer la solicitud"
          disabled={busy}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </header>

      <div className="follow-notice__body">
        <ContactAvatar contact={contact} size="lg" />

        <div className="follow-notice__text">
          <p id="follow-notice-text">
            <strong>{name}</strong> te envió una solicitud de seguimiento.
          </p>
          <p className="follow-notice__hint">
            Si aceptas podrán chatear, enviarse zumbidos y ver sus estados.
          </p>
        </div>
      </div>

      <div className="follow-notice__actions">
        <button
          type="button"
          className="follow-notice__accept"
          onClick={() => handle(true)}
          disabled={busy}
        >
          <Check size={15} aria-hidden="true" />
          Aceptar
        </button>
        <button
          type="button"
          className="follow-notice__reject"
          onClick={() => handle(false)}
          disabled={busy}
        >
          <UserPlus size={15} aria-hidden="true" />
          Ahora no
        </button>
      </div>
    </aside>
  )
}
