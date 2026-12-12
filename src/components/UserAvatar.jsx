import { getInitials } from '../utils/format'

export default function UserAvatar({ name, size = 'md', className = '' }) {
  return (
    <span
      className={`user-avatar user-avatar--${size} ${className}`.trim()}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  )
}
