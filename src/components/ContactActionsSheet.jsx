import { useState } from 'react'
import { Ban, Loader2, ShieldCheck, UserRoundX, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import ContactAvatar from './ContactAvatar'
import Sheet from './Sheet'

/**
 * Opciones al mantener presionado un contacto. El bloqueo se confirma en dos
 * pasos para que no ocurra por accidente.
 */
export default function ContactActionsSheet({ contact, onClose }) {
  const { blockContact, isBlocked, unblockContact } = useApp()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  if (!contact?.id) return null

  const blocked = isBlocked(contact.id)
  const name = contact.name || 'este contacto'

  async function handleBlock() {
    if (busy) return

    setBusy(true)
    try {
      const done = await blockContact(contact)
      if (done) onClose()
    } finally {
      setBusy(false)
    }
  }

  function handleBack() {
    if (busy) return
    if (confirming) {
      setConfirming(false)
      return
    }
    onClose()
  }

  async function handleUnblock() {
    if (busy) return

    setBusy(true)
    try {
      const done = await unblockContact(contact)
      if (done) onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title="Opciones del contacto"
      subtitle={name}
      onClose={onClose}
      backHandler={handleBack}
      canBack={() => !busy}
      className="sheet--contact-actions"
    >
      <div className="sheet__body contact-actions-sheet">
        <div className="contact-actions-sheet__person">
          <ContactAvatar contact={contact} size="md" />
          <div>
            <strong>{name}</strong>
            <span>
              {blocked
                ? 'Bloqueado: no puede enviarte solicitudes'
                : 'Contacto de Fiun'}
            </span>
          </div>
        </div>

        {blocked ? (
          <>
            <p className="contact-actions-sheet__note">
              <ShieldCheck size={16} aria-hidden="true" />
              <span>
                Mientras esté bloqueado no podrá enviarte una solicitud de
                seguimiento. Puedes desbloquearlo cuando quieras.
              </span>
            </p>

            <button
              type="button"
              className="contact-actions-sheet__item contact-actions-sheet__item--success"
              onClick={handleUnblock}
              disabled={busy}
            >
              {busy ? (
                <Loader2 size={18} className="auth-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck size={18} aria-hidden="true" />
              )}
              <span>{busy ? 'Desbloqueando…' : 'Desbloquear contacto'}</span>
            </button>
          </>
        ) : confirming ? (
          <div className="contact-actions-sheet__confirm">
            <p>
              ¿Bloquear a <strong>{name}</strong>? No podrá volver a enviarte
              una solicitud de seguimiento.
            </p>
            <div className="contact-actions-sheet__confirm-actions">
              <button
                type="button"
                className="contact-actions-sheet__item contact-actions-sheet__item--danger"
                onClick={handleBlock}
                disabled={busy}
              >
                {busy ? (
                  <Loader2
                    size={18}
                    className="auth-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <UserRoundX size={18} aria-hidden="true" />
                )}
                <span>{busy ? 'Bloqueando…' : 'Sí, bloquear'}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="contact-actions-sheet__note">
              <Ban size={16} aria-hidden="true" />
              <span>
                Al bloquearlo se corta la conexión y no podrá volver a enviarte
                solicitudes de seguimiento.
              </span>
            </p>

            <button
              type="button"
              className="contact-actions-sheet__item contact-actions-sheet__item--danger"
              onClick={() => setConfirming(true)}
            >
              <Ban size={18} aria-hidden="true" />
              <span>Bloquear contacto</span>
            </button>
          </>
        )}

        <button
          type="button"
          className="contact-actions-sheet__item contact-actions-sheet__item--ghost"
          onClick={() => {
            if (confirming) setConfirming(false)
            else onClose()
          }}
          disabled={busy}
        >
          <X size={18} aria-hidden="true" />
          <span>Cancelar</span>
        </button>
      </div>
    </Sheet>
  )
}
