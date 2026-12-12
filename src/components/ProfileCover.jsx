import { getInitials } from '../utils/format'

export default function ProfileCover({
  profile,
  placeholder = false,
  bannerInputId,
  photoInputId,
}) {
  const name = profile?.nombre?.trim() || 'Tu perfil'
  const phrase = profile?.phrase?.trim()
  const hasBanner = Boolean(profile?.banner)
  const hasPhoto = Boolean(profile?.photo)
  const accent = profile?.accent
  const fallbackFace = profile?.avatarEmoji || getInitials(name)

  if (!placeholder && !hasBanner && !hasPhoto && !phrase) return null

  return (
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
          hasBanner ? { backgroundImage: `url("${profile.banner}")` } : undefined
        }
      >
        <span className="profile-cover__scrim" aria-hidden="true" />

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
            <img
              className="profile-cover__avatar"
              src={profile.photo}
              alt=""
              draggable="false"
            />
          ) : (
            <span className="profile-cover__avatar-fallback" aria-hidden="true">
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
  )
}
