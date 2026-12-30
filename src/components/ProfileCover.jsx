import { lazy, Suspense, useState } from 'react'
import { Maximize2 } from 'lucide-react'
import useCachedImageSrc from '../hooks/useCachedImageSrc'
import { framingStyle, resolveFraming } from '../utils/framing'
import { getInitials } from '../utils/format'

const ImageLightbox = lazy(() => import('./ImageLightbox'))

export default function ProfileCover({
  profile,
  placeholder = false,
  bannerInputId,
  photoInputId,
}) {
  const [preview, setPreview] = useState(null)
  const name = profile?.nombre?.trim() || 'Tu perfil'
  const phrase = profile?.phrase?.trim()
  const hasBanner = Boolean(profile?.banner)
  const hasPhoto = Boolean(profile?.photo)
  const bannerSrc = useCachedImageSrc(profile?.banner)
  const photoSrc = useCachedImageSrc(profile?.photo)
  const accent = profile?.accent
  const fallbackFace = profile?.avatarEmoji || getInitials(name)
  // La imagen original se muestra con su encuadre guardado y, al tocarla, se
  // abre a pantalla completa sin recortes (object-contain en el visor).
  const canPreview = hasBanner || hasPhoto
  const bannerFraming = resolveFraming(profile?.bannerFraming, profile?.banner)
  const photoFraming = resolveFraming(profile?.photoFraming, profile?.photo)

  if (!placeholder && !hasBanner && !hasPhoto && !phrase) return null

  return (
    <>
      <section
        className={`profile-cover ${
          placeholder ? 'profile-cover--preview' : ''
        }`}
        aria-label={`Perfil de ${name}`}
        style={accent ? { '--profile-accent': accent } : undefined}
      >
        <div
          className={`profile-cover__banner ${hasBanner ? 'has-image' : ''}`}
        >
          {hasBanner && (
            <img
              className="profile-cover__banner-img"
              src={bannerSrc || profile.banner}
              alt=""
              aria-hidden="true"
              draggable="false"
              decoding="async"
              style={framingStyle(bannerFraming)}
            />
          )}
          <span className="profile-cover__scrim" aria-hidden="true" />

          {hasBanner && canPreview && (
            <button
              type="button"
              className="profile-cover__zoom profile-cover__zoom--banner"
              onClick={() =>
                setPreview({
                  src: profile.bannerOriginal || profile.banner,
                  alt: `Banner de ${name}`,
                  title: `Banner de ${name}`,
                })
              }
              aria-label={`Ampliar el banner de ${name}`}
              title="Ampliar banner"
            >
              <span className="profile-cover__zoom-hint">
                <Maximize2 size={14} aria-hidden="true" />
                Ampliar
              </span>
            </button>
          )}

          {!hasBanner && (
            <span className="profile-cover__banner-tag">
              {placeholder ? 'Tu banner' : 'Perfil'}
            </span>
          )}

          <div className="profile-cover__copy">
            <strong className="profile-cover__name">{name}</strong>
            {(phrase || placeholder) && (
              <p
                className={`profile-cover__phrase ${
                  phrase ? '' : 'is-placeholder'
                }`}
              >
                {phrase || 'Tu frase aparecerá aquí'}
              </p>
            )}
          </div>

          <span className="profile-cover__avatar-frame">
            {hasPhoto ? (
              canPreview ? (
                <button
                  type="button"
                  className="profile-cover__avatar-open"
                  onClick={() =>
                    setPreview({
                      src: profile.photoOriginal || profile.photo,
                      alt: `Foto de perfil de ${name}`,
                      title: `Foto de perfil de ${name}`,
                    })
                  }
                  aria-label={`Ampliar la foto de perfil de ${name}`}
                  title="Ampliar foto de perfil"
                >
                  <img
                    className="profile-cover__avatar"
                    src={photoSrc || profile.photo}
                    alt=""
                    draggable="false"
                    loading="lazy"
                    decoding="async"
                    style={framingStyle(photoFraming)}
                  />
                </button>
              ) : (
                <img
                  className="profile-cover__avatar"
                  src={photoSrc || profile.photo}
                  alt=""
                  draggable="false"
                  loading="lazy"
                  decoding="async"
                  style={framingStyle(photoFraming)}
                />
              )
            ) : (
              <span
                className="profile-cover__avatar-fallback"
                aria-hidden="true"
              >
                {fallbackFace}
              </span>
            )}
            <span className="profile-cover__presence" aria-hidden="true" />

            {photoInputId && !hasPhoto && (
              <label
                className="profile-cover__pick profile-cover__pick--photo"
                htmlFor={photoInputId}
              >
                <span className="sr-only">Elegir foto de perfil</span>
              </label>
            )}
          </span>

          {bannerInputId && !hasBanner && (
            <label
              className="profile-cover__pick profile-cover__pick--banner"
              htmlFor={bannerInputId}
            >
              <span className="sr-only">Elegir imagen para el banner</span>
            </label>
          )}
        </div>
      </section>

      {preview && (
        <Suspense fallback={null}>
          <ImageLightbox
            image={preview.src}
            alt={preview.alt}
            title={preview.title}
            onClose={() => setPreview(null)}
          />
        </Suspense>
      )}
    </>
  )
}
