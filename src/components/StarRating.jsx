import { useState } from 'react'
import { Star } from 'lucide-react'

export default function StarRating({
  value = 0,
  onChange,
  size = 16,
  label,
}) {
  const [hoverValue, setHoverValue] = useState(0)
  const isInteractive = typeof onChange === 'function'
  const activeValue = isInteractive && hoverValue > 0 ? hoverValue : value

  if (!isInteractive) {
    return (
      <span
        className="star-rating"
        role="img"
        aria-label={label ?? `${value.toFixed(1)} de 5 estrellas`}
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = star <= Math.round(value)

          return (
            <Star
              key={star}
              size={size}
              className={filled ? 'star-icon is-filled' : 'star-icon'}
              fill={filled ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          )
        })}
      </span>
    )
  }

  return (
    <span className="star-rating star-rating--interactive" role="group" aria-label={label ?? 'Calificación'}>
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= activeValue

        return (
          <button
            key={star}
            type="button"
            className="star-button"
            aria-label={`Calificar con ${star} ${star === 1 ? 'estrella' : 'estrellas'}`}
            aria-pressed={value === star}
            onClick={() => onChange(star)}
            onMouseEnter={() => setHoverValue(star)}
            onMouseLeave={() => setHoverValue(0)}
            onFocus={() => setHoverValue(star)}
            onBlur={() => setHoverValue(0)}
          >
            <Star
              size={size}
              className={filled ? 'star-icon is-filled' : 'star-icon'}
              fill={filled ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>
        )
      })}
    </span>
  )
}
