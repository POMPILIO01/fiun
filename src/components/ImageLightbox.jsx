import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Maximize2, X } from 'lucide-react'

/**
 * Visor a pantalla completa para ampliar una foto del banner o del perfil.
 * Se monta directamente en <body> para que ningún contenedor con overflow o
 * transform del chat pueda recortarlo. Se cierra con Escape, con la X o
 * tocando el fondo.
 */
export default function ImageLightbox({ image, alt = '', onClose }) {
  const closeRef = useRef(null)

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleKeyDown)

    // En Android el botón atrás navega por el historial del WebView. Apilamos
    // una entrada para que ese atrás cierre solo el visor y no el chat.
    const canStackHistory = Boolean(window.history.state?.fiun)
    if (canStackHistory) {
      window.history.pushState(
        { ...window.history.state, fiunLightbox: true },
        '',
      )
    }

    function handlePopState() {
      onClose()
    }

    if (canStackHistory) {
      window.addEventListener('popstate', handlePopState)
    }

    // Respaldo por si el botón atrás llega desde el plugin nativo.
    let backHandle = null
    let active = true

    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('backButton', () => onClose())
        .then((handle) => {
          if (active) backHandle = handle
          else handle.remove()
        })
        .catch(() => {})
    }

    return () => {
      active = false
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('popstate', handlePopState)
      backHandle?.remove()

      // Al cerrar con la X o tocando fuera, quitamos la entrada apilada.
      if (canStackHistory && window.history.state?.fiunLightbox) {
        window.history.back()
      }
    }
  }, [onClose])

  if (!image || typeof document === 'undefined') return null

  const lightbox = (
    <div
      className="image-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'Foto ampliada'}
      onClick={(event) => {
        if (event.target.closest?.('img, button')) return
        onClose()
      }}
    >
      <button
        ref={closeRef}
        type="button"
        className="image-lightbox__close"
        onClick={onClose}
        aria-label="Cerrar la foto ampliada"
      >
        <X size={22} aria-hidden="true" />
      </button>

      <figure className="image-lightbox__frame">
        <div className="image-lightbox__stage">
          <img
            className="image-lightbox__image"
            src={image}
            alt={alt}
            draggable="false"
          />
        </div>

        <figcaption className="image-lightbox__meta">
          {alt && (
            <span className="image-lightbox__caption">{alt}</span>
          )}
          <span className="image-lightbox__hint" aria-hidden="true">
            <Maximize2 size={14} />
            Imagen completa · Toca fuera para cerrar
          </span>
        </figcaption>
      </figure>
    </div>
  )

  return createPortal(lightbox, document.body)
}
