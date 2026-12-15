import { lazy, Suspense, useState } from 'react'
import { Maximize2 } from 'lucide-react'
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
  const accent = profile?.accent
  const fallbackFace = profile?.avatarEmoji || getInitials(name)
  const canPreview = !placeholder && !bannerInputId && !photoInputId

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
          style={
            hasBanner
              ? { backgroundImage: `url("${profile.banner}")` }
              : undefined
          }
        >
          <span className="profile-cover__scrim" aria-hidden="true" />

          {hasBanner && canPreview && (
            <button
              type="button"
              className="profile-cover__zoom profile-cover__zoom--banner"
              onClick={() =>
                setPreview({
                  src: profile.bannerOriginal || profile.banner,
                  alt: `Banner de ${name}`,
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
                    })
                  }
                  aria-label={`Ampliar la foto de perfil de ${name}`}
                  title="Ampliar foto de perfil"
                >
                  <img
                    className="profile-cover__avatar"
                    src={profile.photo}
                    alt=""
                    draggable="false"
                  />
                </button>
              ) : (
                <img
                  className="profile-cover__avatar"
                  src={profile.photo}
                  alt=""
                  draggable="false"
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

            {photoInputId && (
              <label
                className="profile-cover__pick profile-cover__pick--photo"
                htmlFor={photoInputId}
              >
                <span className="sr-only">Elegir foto de perfil</span>
              </label>
            )}
          </span>

          {bannerInputId && (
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
            onClose={() => setPreview(null)}
          />
        </Suspense>
      )}
    </>
  )
}
