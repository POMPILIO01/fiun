export default function StoreAvatar({ store, size = 'md' }) {
  return (
    <span
      className={`store-avatar store-avatar--${size}`}
      style={{ '--store-accent': store.accent }}
      aria-hidden="true"
    >
      {store.emoji}
    </span>
  )
}
