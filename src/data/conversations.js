import { DEV_USER } from '../config/devAuth'

const minutesAgo = (minutes) =>
  new Date(Date.now() - minutes * 60 * 1000).toISOString()

/**
 * Conversaciones de ejemplo. El usuario actual ya escribió en Pizza Mía y
 * Sabor Marino, así que puede dejarles reseña. En Café Aurora solo hay un
 * mensaje de la tienda: primero hay que responder para poder reseñar.
 */
export const INITIAL_CONVERSATIONS = [
  {
    id: 'conv_pizza_mia',
    storeId: 'store_pizza_mia',
    messages: [
      {
        id: 'msg_pizza_1',
        senderId: 'store_pizza_mia',
        text: '¡Hola! Gracias por escribir a Pizza Mía 🍕 ¿Te ayudo con tu pedido?',
        sentAt: minutesAgo(128),
        status: 'sent',
      },
      {
        id: 'msg_pizza_2',
        senderId: DEV_USER.id,
        text: 'Hola, ¿tienen delivery en Altamira?',
        sentAt: minutesAgo(121),
        status: 'sent',
      },
      {
        id: 'msg_pizza_3',
        senderId: 'store_pizza_mia',
        text: '¡Sí! Entregamos en Altamira, Chacao y Los Palos Grandes. El pedido mínimo es de $8.',
        sentAt: minutesAgo(116),
        status: 'sent',
      },
      {
        id: 'msg_pizza_4',
        senderId: DEV_USER.id,
        text: 'Perfecto, ¿me compartes el menú?',
        sentAt: minutesAgo(111),
        status: 'sent',
      },
      {
        id: 'msg_pizza_5',
        senderId: 'store_pizza_mia',
        text: 'Claro: pizzas desde $9 y combos familiares desde $22. ¿Quieres que te recomiende algo?',
        sentAt: minutesAgo(104),
        status: 'sent',
      },
    ],
  },
  {
    id: 'conv_cafe_aurora',
    storeId: 'store_cafe_aurora',
    messages: [
      {
        id: 'msg_cafe_1',
        senderId: 'store_cafe_aurora',
        text: '¡Buenas tardes! ☕ Hoy tenemos croissants de almendra recién horneados. ¿Te gustaría conocer el menú?',
        sentAt: minutesAgo(305),
        status: 'sent',
      },
    ],
  },
  {
    id: 'conv_sabor_marino',
    storeId: 'store_sabor_marino',
    messages: [
      {
        id: 'msg_marino_1',
        senderId: DEV_USER.id,
        text: 'Buenas, ¿tienen disponibilidad para 4 personas el viernes?',
        sentAt: minutesAgo(1560),
        status: 'sent',
      },
      {
        id: 'msg_marino_2',
        senderId: 'store_sabor_marino',
        text: '¡Hola! Sí, tenemos mesa para 4 a las 7:30 pm. ¿Te la reservamos?',
        sentAt: minutesAgo(1512),
        status: 'sent',
      },
      {
        id: 'msg_marino_3',
        senderId: DEV_USER.id,
        text: 'Sí, por favor. Muchas gracias.',
        sentAt: minutesAgo(1470),
        status: 'sent',
      },
    ],
  },
]
