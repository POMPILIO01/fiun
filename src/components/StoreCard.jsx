import { ChevronRight, MapPin } from 'lucide-react'
import FollowButton from './FollowButton'
import StarRating from './StarRating'
import StoreAvatar from './StoreAvatar'
import { useApp } from '../context/AppContext'
import { getRatingSummary } from '../utils/rating'

export default function StoreCard({ store, onOpen }) {
  const { reviewsByStore } = useApp()
  const reviews = reviewsByStore[store.id] ?? []
  const { average, count } = getRatingSummary(reviews)

  return (
    <article className="store-card">
      <button
        type="button"
        className="store-card__main"
        onClick={onOpen}
        aria-label={`Ver perfil de ${store.name}`}
      >
        <span className="store-card__top">
          <StoreAvatar store={store} size="md" />
          <span className="store-card__identity">
            <span className="store-card__name">{store.name}</span>
            <span className="store-card__meta">
              <MapPin size={13} aria-hidden="true" />
              <span className="store-card__meta-text">
                {store.city} · {store.category}
              </span>
            </span>
          </span>
        </span>

        <span className="store-card__desc">{store.description}</span>

        <span className="store-card__footer">
          <span className="store-card__rating">
            {count > 0 ? (
              <>
                <StarRating
                  value={average}
                  size={13}
                  label={`${average.toFixed(1)} de 5 estrellas`}
                />
                <strong>{average.toFixed(1)}</strong>
                <span>({count})</span>
              </>
            ) : (
              <span className="store-card__no-rating">Sin reseñas todavía</span>
            )}
          </span>
          <span className="store-card__open-label">
            Ver tienda
            <ChevronRight size={15} aria-hidden="true" />
          </span>
        </span>
      </button>

      <FollowButton
        storeId={store.id}
        compact
        className="store-card__follow"
      />
    </article>
  )
}
