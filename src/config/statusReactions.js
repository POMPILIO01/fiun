/**
 * Reacciones rápidas a los estados. Se usan en el visor del estado, en los
 * avisos y en el mensaje que queda registrado dentro del chat.
 */
export const STATUS_REACTIONS = [
  { key: 'like', emoji: '👍', label: 'Me gusta' },
  { key: 'love', emoji: '❤️', label: 'Me encanta' },
  { key: 'funny', emoji: '😂', label: 'Me divierte' },
  { key: 'wow', emoji: '😮', label: 'Me sorprende' },
]

export const STATUS_REACTION_KEYS = new Set(
  STATUS_REACTIONS.map((reaction) => reaction.key),
)

export function getStatusReactionOption(key) {
  return (
    STATUS_REACTIONS.find((reaction) => reaction.key === key) ??
    STATUS_REACTIONS[0]
  )
}
