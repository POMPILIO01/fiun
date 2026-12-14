import burgerImage from '../assets/statuses/burger.jpg'
import cafeImage from '../assets/statuses/cafe.jpg'
import panImage from '../assets/statuses/pan.jpg'
import pizzaImage from '../assets/statuses/pizza.jpg'
import verdeImage from '../assets/statuses/verde.jpg'
import { STATUS_BG_PALETTES } from '../config/statusPalettes'

const paletteById = (id) =>
  STATUS_BG_PALETTES.find((item) => item.id === id)?.background ??
  STATUS_BG_PALETTES[0].background

const minutesAgo = (minutes) =>
  new Date(Date.now() - minutes * 60 * 1000).toISOString()

/**
 * Estados ficticios para DEV_MODE. Cada estado puede ir asociado a una tienda
 * (storeId) para poder abrir el chat desde la publicación.
 *
 * Los estados con `image` alimentan el slider superior; los que solo tienen
 * texto se muestran en el panel de Estados y sirven para comprobar que el
 * slider filtra correctamente.
 */
export const INITIAL_STATUSES = [
  {
    id: 'status_pizza_mia_promo',
    storeId: 'store_pizza_mia',
    author: 'Pizza Mía',
    emoji: '🍕',
    accent: '#e4572e',
    bgColor: paletteById('naranja'),
    text: '¡2x1 hoy! 🍕',
    createdAt: minutesAgo(6),
  },
  {
    id: 'status_pizza_mia',
    storeId: 'store_pizza_mia',
    author: 'Pizza Mía',
    emoji: '🍕',
    accent: '#e4572e',
    image: pizzaImage,
    imageAlt: 'Pizza artesanal recién horneada con albahaca fresca',
    text: '¡Hoy tenemos 2x1 en pizzas familiares hasta las 9:00 pm! Recién salidas del horno de leña. Pide la tuya por chat. 🍕',
    createdAt: minutesAgo(18),
  },
  {
    id: 'status_cafe_aurora',
    storeId: 'store_cafe_aurora',
    author: 'Café Aurora',
    emoji: '☕',
    accent: '#a4673d',
    image: cafeImage,
    imageAlt: 'Taza de café de especialidad humeante junto a la ventana',
    text: 'Croissants de almendra recién horneados. El plan perfecto para empezar la tarde. ☕ #CaféAurora',
    location: 'Mirador San Cristóbal',
    music: 'Midnight City — M83',
    createdAt: minutesAgo(42),
  },
  {
    id: 'status_cafe_aurora_2',
    storeId: 'store_cafe_aurora',
    author: 'Café Aurora',
    emoji: '☕',
    accent: '#a4673d',
    bgColor: paletteById('menta'),
    text: 'Croissants recién horneados. Pasa por el mostrador antes de que se acaben.',
    createdAt: minutesAgo(142),
  },
  {
    id: 'status_verde_vivo',
    storeId: 'store_verde_vivo',
    author: 'Verde Vivo',
    emoji: '🥗',
    accent: '#2f9e58',
    image: verdeImage,
    imageAlt: 'Bowl saludable con vegetales frescos, aguacate y semillas',
    text: 'Nuevo bowl de temporada: quinoa, aguacate y aderezo de limón. Ligero y delicioso.',
    createdAt: minutesAgo(125),
  },
  {
    id: 'status_burger_lab',
    storeId: 'store_burger_lab',
    author: 'Burger Lab',
    emoji: '🍔',
    accent: '#cf3b3b',
    image: burgerImage,
    imageAlt: 'Hamburguesa doble con queso fundido y vegetales frescos',
    text: 'Este viernes probamos la smash con queso ahumado. Solo por tiempo limitado.',
    createdAt: minutesAgo(260),
  },
  {
    id: 'status_dulce_trigo',
    storeId: 'store_dulce_trigo',
    author: 'Dulce Trigo',
    emoji: '🥐',
    accent: '#c9811b',
    image: panImage,
    imageAlt: 'Panes artesanales de masa madre recién horneados',
    text: 'La hornada de la mañana ya está lista: pan de masa madre y baguettes crujientes. 🥖',
    createdAt: minutesAgo(320),
  },
  {
    id: 'status_sabor_marino',
    storeId: 'store_sabor_marino',
    author: 'Sabor Marino',
    emoji: '🦐',
    accent: '#0e9f9a',
    bgColor: paletteById('menta'),
    text: 'Ceviche del día con pesca fresca del Lago. Pregunta por la porción para dos.',
    createdAt: minutesAgo(380),
  },
  {
    id: 'status_esquina_criolla',
    storeId: 'store_esquina_criolla',
    author: 'La Esquina Criolla',
    emoji: '🫓',
    accent: '#b8841c',
    bgColor: paletteById('naranja'),
    text: 'Desayuno criollo hasta las 11:00: arepas, perico y café bien caliente.',
    createdAt: minutesAgo(420),
  },
  {
    id: 'status_casa_del_te',
    storeId: 'store_casa_del_te',
    author: 'Casa del Té',
    emoji: '🍵',
    accent: '#6467c9',
    bgColor: paletteById('morado'),
    text: 'Última tanda de blends de otoño. Vuelve pronto por las novedades de la temporada.',
    createdAt: minutesAgo(26 * 60),
  },
]
