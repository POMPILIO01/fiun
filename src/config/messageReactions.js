/**
 * Reacciones típicas que se pueden poner a un mensaje del chat manteniéndolo
 * presionado. Cada cuenta guarda una sola reacción por mensaje.
 */
export const MESSAGE_REACTIONS = [
  { emoji: '👍', label: 'Me gusta' },
  { emoji: '❤️', label: 'Me encanta' },
  { emoji: '😂', label: 'Me divierte' },
  { emoji: '😮', label: 'Me sorprende' },
  { emoji: '😢', label: 'Me entristece' },
  { emoji: '🙏', label: 'Gracias' },
]

export const MESSAGE_REACTION_LABELS = Object.fromEntries(
  MESSAGE_REACTIONS.map((reaction) => [reaction.emoji, reaction.label]),
)
