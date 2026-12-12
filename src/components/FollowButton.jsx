import { Heart } from 'lucide-react'
import { useApp } from '../context/AppContext'

export default function FollowButton({ storeId, compact = false, className = '' }) {
  const { followedStoreIds, toggleFollow } = useApp()
  const isFollowing = followedStoreIds.has(storeId)

  return (
    <button
      type="button"
      className={`follow-btn ${isFollowing ? 'is-following' : ''} ${
        compact ? 'follow-btn--compact' : ''
      } ${className}`.trim()}
      aria-pressed={isFollowing}
      aria-label={isFollowing ? 'Dejar de seguir esta tienda' : 'Seguir esta tienda'}
      onClick={() => toggleFollow(storeId)}
    >
      <Heart
        size={compact ? 15 : 17}
        fill={isFollowing ? 'currentColor' : 'none'}
        aria-hidden="true"
      />
      <span>{isFollowing ? 'Siguiendo' : 'Seguir'}</span>
    </button>
  )
}
