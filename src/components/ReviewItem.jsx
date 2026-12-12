import StarRating from './StarRating'
import UserAvatar from './UserAvatar'
import { formatReviewDate } from '../utils/format'

export default function ReviewItem({ review, isOwn = false }) {
  return (
    <article className="review-item">
      <div className="review-item__head">
        <UserAvatar name={review.author} size="sm" />
        <div className="review-item__author">
          <div className="review-item__name-row">
            <strong>{review.author}</strong>
            {isOwn && <span className="own-badge">Tú</span>}
          </div>
          <time dateTime={review.createdAt}>
            {formatReviewDate(review.createdAt)}
          </time>
        </div>
        <StarRating
          value={review.rating}
          size={13}
          label={`${review.rating} de 5 estrellas`}
        />
      </div>
      <p className="review-item__comment">{review.comment}</p>
    </article>
  )
}
