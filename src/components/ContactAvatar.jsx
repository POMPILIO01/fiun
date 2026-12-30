import useCachedImageSrc from '../hooks/useCachedImageSrc'
import { framingStyle, resolveFraming } from '../utils/framing'

export default function ContactAvatar({
  contact,
  size = 'md',
  className = '',
}) {
  const face =
    contact?.emoji ?? contact?.name?.charAt(0)?.toUpperCase() ?? '💬'
  const photo = contact?.photo
  const photoSrc = useCachedImageSrc(photo)
  const framing = resolveFraming(contact?.photoFraming, photo)

  return (
    <span
      className={`contact-avatar contact-avatar--${size} ${
        photo ? 'has-photo' : ''
      } ${className}`.trim()}
      style={{ '--avatar-accent': contact?.accent ?? '#0b6fd1' }}
      aria-hidden="true"
    >
      <span className="contact-avatar__glow" />
      {photo ? (
        <img
          className="contact-avatar__photo"
          src={photoSrc || photo}
          alt=""
          draggable="false"
          loading="lazy"
          decoding="async"
          style={framingStyle(framing)}
        />
      ) : (
        <span className="contact-avatar__face">{face}</span>
      )}
    </span>
  )
}
