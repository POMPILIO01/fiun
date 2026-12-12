import { useState } from 'react'
import StarRating from './StarRating'

const RATING_LABELS = {
  1: 'Muy mala',
  2: 'Mala',
  3: 'Regular',
  4: 'Buena',
  5: 'Excelente',
}

export default function ReviewForm({ storeName, onSubmit }) {
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [error, setError] = useState('')

  function handleSubmit(event) {
    event.preventDefault()

    if (!comment.trim()) {
      setError('Escribe un comentario antes de publicar.')
      return
    }

    const published = onSubmit(rating, comment)

    if (published) {
      setRating(5)
      setComment('')
      setError('')
    }
  }

  return (
    <form className="review-form" onSubmit={handleSubmit}>
      <div className="review-form__head">
        <div>
          <h4>Deja tu reseña</h4>
          <p>Solo clientes que ya escribieron en el chat.</p>
        </div>
        <span className="verified-pill">Verificado</span>
      </div>

      <div className="review-form__rating">
        <StarRating
          value={rating}
          onChange={setRating}
          size={26}
          label="Elige una calificación"
        />
        <span>{RATING_LABELS[rating]}</span>
      </div>

      <label className="sr-only" htmlFor="review-comment">
        Comentario
      </label>
      <textarea
        id="review-comment"
        value={comment}
        onChange={(event) => {
          setComment(event.target.value)
          if (error) setError('')
        }}
        placeholder={`Cuéntanos tu experiencia con ${storeName}…`}
        maxLength={400}
        rows={3}
      />

      <div className="review-form__foot">
        <span className="review-form__count">{comment.length}/400</span>
        <button type="submit" className="btn btn--primary btn--sm">
          Publicar reseña
        </button>
      </div>

      {error && <p className="form-error">{error}</p>}
    </form>
  )
}
