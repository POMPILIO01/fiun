import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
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

    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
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
