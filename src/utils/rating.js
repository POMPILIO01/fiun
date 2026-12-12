export function getRatingSummary(reviews = []) {
  const validReviews = reviews.filter((review) => Number.isFinite(review.rating))
  const count = validReviews.length

  if (count === 0) return { average: 0, count: 0 }

  const total = validReviews.reduce((sum, review) => sum + review.rating, 0)

  return { average: total / count, count }
}

export function formatAverage(value) {
  return value > 0 ? value.toFixed(1) : '—'
}
