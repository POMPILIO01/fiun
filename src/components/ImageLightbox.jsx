import { useEffect, useRef } from 'react'
import { X, ZoomIn } from 'lucide-react'

/**
 * Visor a pantalla completa para ampliar una foto del banner o del perfil.
 * Se cierra con Escape, con la X o tocando el fondo.
 */
export default function ImageLightbox({ image, alt = '', onClose }) {
  const closeRef = useRef(null)

  useEffect(() => {
    closeRef.current?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  if (!image) return null

  return (
    <div
      className="image-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'Foto ampliada'}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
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
        <img
          className="image-lightbox__image"
          src={image}
          alt={alt}
          draggable="false"
        />
        {alt && <figcaption className="image-lightbox__caption">{alt}</figcaption>}
      </figure>

      <span className="image-lightbox__hint" aria-hidden="true">
        <ZoomIn size={14} />
        Toca fuera de la foto para cerrar
      </span>
    </div>
  )
}
