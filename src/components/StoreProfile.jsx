import {
  BadgeCheck,
  Clock,
  LockKeyhole,
  MapPin,
  MessageCircle,
  Star,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { formatAverage, getRatingSummary } from '../utils/rating'
import FollowButton from './FollowButton'
import ReviewForm from './ReviewForm'
import ReviewItem from './ReviewItem'
import StarRating from './StarRating'
import StoreAvatar from './StoreAvatar'

export default function StoreProfile({ store }) {
  const {
    addReview,
    currentUser,
    hasChattedWithStore,
    hasReviewedStore,
    openChatForStore,
    reviewsByStore,
  } = useApp()

  const reviews = reviewsByStore[store.id] ?? []
  const { average, count } = getRatingSummary(reviews)
  const canReview = hasChattedWithStore(store.id)
  const alreadyReviewed = hasReviewedStore(store.id)
  const reviewTitleId = `reviews-${store.id}`

  return (
    <article className="store-profile" style={{ '--store-accent': store.accent }}>
      <header className="store-cover">
        <div className="store-cover__bar">
          <FollowButton storeId={store.id} />
        </div>

        <div className="store-cover__identity">
          <StoreAvatar store={store} size="xl" />
          <div className="store-cover__text">
            <span className="chip">{store.category}</span>
            <h2>{store.name}</h2>
            <p className="store-cover__city">
              <MapPin size={14} aria-hidden="true" />
              {store.city}
            </p>
          </div>
        </div>
      </header>

      <div className="store-profile__body">
        <div className="store-stats">
          <div className="store-stat">
            <span className="store-stat__label">
              <Star size={14} aria-hidden="true" />
              Calificación
            </span>
            <span className="store-stat__value">
              <strong>{formatAverage(average)}</strong>
              {count > 0 && <StarRating value={average} size={13} />}
            </span>
            <span className="store-stat__hint">
              {count > 0
                ? `${count} ${count === 1 ? 'reseña' : 'reseñas'}`
                : 'Sin reseñas aún'}
            </span>
          </div>

          <div className="store-stat">
            <span className="store-stat__label">
              <Clock size={14} aria-hidden="true" />
              Horario
            </span>
            <strong className="store-stat__text">{store.hours}</strong>
          </div>

          <div className="store-stat">
            <span className="store-stat__label">
              <MapPin size={14} aria-hidden="true" />
              Dirección
            </span>
            <strong className="store-stat__text">{store.address}</strong>
          </div>
        </div>

        <p className="store-profile__desc">{store.description}</p>

        <div className="tag-row">
          {store.tags.map((tag) => (
            <span className="tag" key={tag}>
              {tag}
            </span>
          ))}
        </div>

        <button
          type="button"
          className="btn btn--primary btn--wide store-profile__chat"
          onClick={() => openChatForStore(store.id)}
        >
          <MessageCircle size={18} aria-hidden="true" />
          Escribir a la tienda
        </button>

        <section className="reviews" aria-labelledby={reviewTitleId}>
          <div className="reviews__head">
            <div>
              <h3 id={reviewTitleId}>Reseñas</h3>
              <p>Opiniones de la comunidad</p>
            </div>
            <span className="count-badge">{count}</span>
          </div>

          {!canReview && (
            <div className="review-gate">
              <span className="review-gate__icon" aria-hidden="true">
                <LockKeyhole size={18} />
              </span>
              <div className="review-gate__text">
                <strong>Reseñas con conversación</strong>
                <p>
                  Envía al menos un mensaje a {store.name} para poder dejar tu
                  opinión.
                </p>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => openChatForStore(store.id)}
              >
                Enviar mensaje
              </button>
            </div>
          )}

          {canReview && !alreadyReviewed && (
            <ReviewForm
              storeName={store.name}
              onSubmit={(rating, comment) =>
                addReview(store.id, rating, comment)
              }
            />
          )}

          {canReview && alreadyReviewed && (
            <div className="review-note">
              <BadgeCheck size={18} aria-hidden="true" />
              <span>Ya publicaste una reseña para esta tienda. ¡Gracias!</span>
            </div>
          )}

          <div className="review-list">
            {reviews.length > 0 ? (
              reviews.map((review) => (
                <ReviewItem
                  key={review.id}
                  review={review}
                  isOwn={review.userId === currentUser.id}
                />
              ))
            ) : (
              <p className="reviews__empty">
                Esta tienda todavía no tiene reseñas.
              </p>
            )}
          </div>
        </section>
      </div>
    </article>
  )
}
