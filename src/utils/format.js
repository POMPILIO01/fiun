const timeFormatter = new Intl.DateTimeFormat('es', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})

const weekdayFormatter = new Intl.DateTimeFormat('es', { weekday: 'short' })

const shortDateFormatter = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'short',
})

const fullDateFormatter = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const chatDayFormatter = new Intl.DateTimeFormat('es', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

const chatDayYearFormatter = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function daysBetween(isoDate) {
  const date = new Date(isoDate)
  const now = new Date()
  return Math.max(
    0,
    Math.floor((startOfDay(now) - startOfDay(date)) / (24 * 60 * 60 * 1000)),
  )
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function formatTime(isoDate) {
  if (!isoDate) return ''

  // Formato de 12 horas compacto: «8:57 p.m.» en lugar de «20:57».
  return timeFormatter
    .format(new Date(isoDate))
    .replace(/\s*p\.\s*m\./i, ' p.m.')
    .replace(/\s*a\.\s*m\./i, ' a.m.')
}

export function formatChatListTime(isoDate) {
  if (!isoDate) return ''
  const days = daysBetween(isoDate)

  if (days === 0) return formatTime(isoDate)
  if (days === 1) return 'Ayer'
  if (days < 7) return capitalize(weekdayFormatter.format(new Date(isoDate)))

  return shortDateFormatter.format(new Date(isoDate))
}

/** Clave por día local para separar los mensajes en la conversación. */
export function dateKey(isoDate) {
  const date = new Date(isoDate ?? 0)

  if (Number.isNaN(date.getTime())) return 'unknown'

  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** Etiqueta del separador de día: Hoy, Ayer, «lunes, 9 de diciembre»… */
export function formatChatDay(isoDate) {
  if (!isoDate) return ''

  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return ''

  const days = daysBetween(isoDate)

  if (days === 0) return 'Hoy'
  if (days === 1) return 'Ayer'

  const sameYear = date.getFullYear() === new Date().getFullYear()

  return capitalize(
    sameYear
      ? chatDayFormatter.format(date)
      : chatDayYearFormatter.format(date),
  )
}

export function formatLastSeen(isoDate) {
  if (!isoDate) return 'Últ. vez desconocido'
  const days = daysBetween(isoDate)

  if (days === 0) return `Últ. vez ${formatTime(isoDate)}`
  if (days === 1) return 'Últ. vez ayer'
  if (days < 7) {
    return `Últ. vez ${capitalize(weekdayFormatter.format(new Date(isoDate)))}`
  }

  return `Últ. vez ${shortDateFormatter.format(new Date(isoDate))}`
}

export function formatReviewDate(isoDate) {
  if (!isoDate) return ''
  const days = daysBetween(isoDate)

  if (days === 0) return 'Hoy'
  if (days === 1) return 'Ayer'
  if (days < 7) return `Hace ${days} días`

  return fullDateFormatter.format(new Date(isoDate))
}

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function getInitials(name) {
  const words = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()

  return `${words[0][0]}${words[1][0]}`.toUpperCase()
}
