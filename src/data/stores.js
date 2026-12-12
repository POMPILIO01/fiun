import burgerImage from '../assets/statuses/burger.jpg'
import cafeImage from '../assets/statuses/cafe.jpg'
import panImage from '../assets/statuses/pan.jpg'
import pizzaImage from '../assets/statuses/pizza.jpg'
import verdeImage from '../assets/statuses/verde.jpg'

const minutesAgo = (minutes) =>
  new Date(Date.now() - minutes * 60 * 1000).toISOString()

export const STORES = [
  {
    id: 'store_pizza_mia',
    name: 'Pizza Mía',
    city: 'Caracas',
    category: 'Pizzería',
    emoji: '🍕',
    accent: '#e4572e',
    online: true,
    photo: pizzaImage,
    banner: pizzaImage,
    phrase: 'Masa madre, horno de leña y mucho sabor. 🍕',
    description:
      'Pizza artesanal de masa madre, horneada en leña y con ingredientes frescos. Un clásico de Altamira para compartir en familia o pedir a domicilio.',
    address: 'Av. Francisco de Miranda, Altamira',
    hours: '12:00 – 23:00',
    tags: ['Delivery', 'Horno de leña', 'Para compartir'],
  },
  {
    id: 'store_cafe_aurora',
    name: 'Café Aurora',
    city: 'Caracas',
    category: 'Café y repostería',
    emoji: '☕',
    accent: '#a4673d',
    online: false,
    lastSeen: minutesAgo(72),
    presenceNote: 'Trabajando',
    photo: cafeImage,
    banner: cafeImage,
    phrase: 'Café de especialidad y repostería artesanal. ☕',
    description:
      'Café de especialidad, repostería artesanal y un rincón tranquilo para trabajar o conversar en Los Palos Grandes.',
    address: 'Calle Trinidad, Los Palos Grandes',
    hours: '7:00 – 20:00',
    tags: ['Café de especialidad', 'Brunch', 'Wi-Fi'],
  },
  {
    id: 'store_sabor_marino',
    name: 'Sabor Marino',
    city: 'Maracaibo',
    category: 'Marisquería',
    emoji: '🦐',
    accent: '#0e9f9a',
    online: true,
    phrase: 'Del Lago a tu mesa, fresco cada día. 🦐',
    description:
      'Pescados y mariscos frescos del Lago, preparados al momento. Ceviches, parrillas y el mejor ambiente para una cena especial.',
    address: 'Av. Santa Rita, Sector Bella Vista',
    hours: '11:30 – 22:00',
    tags: ['Mariscos frescos', 'Reservaciones', 'Cena'],
  },
  {
    id: 'store_dulce_trigo',
    name: 'Dulce Trigo',
    city: 'Valencia',
    category: 'Panadería',
    emoji: '🥐',
    accent: '#c9811b',
    online: true,
    photo: panImage,
    banner: panImage,
    phrase: 'Masa madre y hornadas recién salidas. 🥖',
    description:
      'Panes de masa madre, croissants y dulces recién horneados cada mañana. El aroma que alegra tu día desde la primera hora.',
    address: 'Av. Bolívar Norte, San José',
    hours: '6:30 – 19:00',
    tags: ['Masa madre', 'Recién horneado', 'Para llevar'],
  },
  {
    id: 'store_burger_lab',
    name: 'Burger Lab',
    city: 'Barquisimeto',
    category: 'Hamburguesas',
    emoji: '🍔',
    accent: '#cf3b3b',
    online: false,
    lastSeen: minutesAgo(280),
    presenceNote: 'Ocupado',
    photo: burgerImage,
    banner: burgerImage,
    phrase: 'Smash burgers con salsas de la casa. 🍔',
    description:
      'Hamburguesas smash con carne local, pan brioche y salsas de la casa. Un laboratorio de sabor para los amantes de lo clásico.',
    address: 'Calle 20, entre 7 y 8, Centro',
    hours: '12:00 – 00:00',
    tags: ['Smash burgers', 'Delivery', 'Salsas de la casa'],
  },
  {
    id: 'store_verde_vivo',
    name: 'Verde Vivo',
    city: 'Mérida',
    category: 'Comida saludable',
    emoji: '🥗',
    accent: '#2f9e58',
    online: true,
    photo: verdeImage,
    banner: verdeImage,
    phrase: 'Comida fresca que se siente bien. 🥗',
    description:
      'Bowls, jugos naturales y opciones vegetarianas con ingredientes de temporada. Comida ligera que se siente bien.',
    address: 'Av. 4 con Calle 19, Centro',
    hours: '8:00 – 21:00',
    tags: ['Vegetariano', 'Bowls', 'Jugos naturales'],
  },
  {
    id: 'store_esquina_criolla',
    name: 'La Esquina Criolla',
    city: 'Caracas',
    category: 'Comida venezolana',
    emoji: '🫓',
    accent: '#b8841c',
    online: true,
    phrase: 'Sabor de casa, hecho con calma. 🫓',
    description:
      'Arepas, empanadas y platos criollos con recetas de familia. Sabor de casa en el corazón de Sabana Grande.',
    address: 'Av. Casanova, Sabana Grande',
    hours: '7:00 – 18:00',
    tags: ['Arepas', 'Comida casera', 'Desayunos'],
  },
  {
    id: 'store_casa_del_te',
    name: 'Casa del Té',
    city: 'Bogotá',
    category: 'Tés e infusiones',
    emoji: '🍵',
    accent: '#6467c9',
    online: false,
    lastSeen: minutesAgo(1500),
    presenceNote: 'Descansando',
    phrase: 'Blends de autor para una buena taza. 🍵',
    description:
      'Tés a granel, blends de autor y accesorios para preparar una buena taza en casa. Una tienda pensada para los sentidos.',
    address: 'Carrera 11, Zona G',
    hours: '9:00 – 19:30',
    tags: ['Tés a granel', 'Blends de autor', 'Regalos'],
  },
]

export function findStore(storeId) {
  return STORES.find((store) => store.id === storeId) ?? null
}
