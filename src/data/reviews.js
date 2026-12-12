const daysAgo = (days) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

/**
 * Reseñas iniciales de la comunidad, agrupadas por tienda.
 * Las reseñas del usuario actual se agregan en tiempo de ejecución.
 */
export const INITIAL_REVIEWS = {
  store_pizza_mia: [
    {
      id: 'rev_pizza_1',
      userId: 'user_ana',
      author: 'Ana Méndez',
      rating: 5,
      comment:
        'La masa es increíble y el sabor de la pizza de pepperoni es el mejor que he probado en Caracas. El delivery llegó caliente y rápido.',
      createdAt: daysAgo(2),
    },
    {
      id: 'rev_pizza_2',
      userId: 'user_luis',
      author: 'Luis Carrillo',
      rating: 4,
      comment:
        'Muy buena pizza y atención amable. Le doy cuatro porque el local estaba lleno, pero valió la pena la espera.',
      createdAt: daysAgo(9),
    },
    {
      id: 'rev_pizza_3',
      userId: 'user_gabi',
      author: 'Gabriela Rojas',
      rating: 5,
      comment:
        'Pedimos la familiar para compartir en casa y quedó perfecta. Los ingredientes se sienten frescos.',
      createdAt: daysAgo(18),
    },
  ],
  store_cafe_aurora: [
    {
      id: 'rev_cafe_1',
      userId: 'user_daniel',
      author: 'Daniel Ortega',
      rating: 5,
      comment:
        'El mejor flat white de la zona. Además el lugar es súper tranquilo para trabajar un rato.',
      createdAt: daysAgo(4),
    },
    {
      id: 'rev_cafe_2',
      userId: 'user_sofia',
      author: 'Sofía Paredes',
      rating: 4,
      comment:
        'Los croissants están deliciosos. Me encantó el ambiente, aunque el espacio es pequeño.',
      createdAt: daysAgo(14),
    },
  ],
  store_sabor_marino: [
    {
      id: 'rev_marino_1',
      userId: 'user_maria',
      author: 'María Fernanda Gil',
      rating: 5,
      comment:
        'El ceviche estaba fresco y muy bien sazonado. La atención para nuestra mesa fue excelente.',
      createdAt: daysAgo(1),
    },
    {
      id: 'rev_marino_2',
      userId: 'user_jose',
      author: 'José Gregorio',
      rating: 4,
      comment:
        'Buen lugar para celebrar. La parrilla de mariscos para dos es abundante y sabrosa.',
      createdAt: daysAgo(12),
    },
  ],
  store_dulce_trigo: [
    {
      id: 'rev_dulce_1',
      userId: 'user_carla',
      author: 'Carla Benítez',
      rating: 4,
      comment:
        'El pan de masa madre es buenísimo y siempre está fresco. Recomiendo llegar temprano los fines de semana.',
      createdAt: daysAgo(6),
    },
  ],
  store_burger_lab: [
    {
      id: 'rev_burger_1',
      userId: 'user_rafa',
      author: 'Rafael Núñez',
      rating: 5,
      comment:
        'La smash burger es brutal y las papas quedan perfectas. El combo tiene muy buen precio.',
      createdAt: daysAgo(3),
    },
    {
      id: 'rev_burger_2',
      userId: 'user_paola',
      author: 'Paola Suárez',
      rating: 4,
      comment:
        'Muy buen servicio y sabor. La salsa de ajo de la casa es un imperdible.',
      createdAt: daysAgo(10),
    },
    {
      id: 'rev_burger_3',
      userId: 'user_iker',
      author: 'Iker Montes',
      rating: 4,
      comment:
        'Pedí a domicilio y llegó caliente. La hamburguesa no se desarmó, ideal para pedir en casa.',
      createdAt: daysAgo(20),
    },
  ],
  store_verde_vivo: [
    {
      id: 'rev_verde_1',
      userId: 'user_valentina',
      author: 'Valentina Ríos',
      rating: 5,
      comment:
        'Los bowls son generosos y sabrosos. Se nota que usan ingredientes frescos de temporada.',
      createdAt: daysAgo(5),
    },
    {
      id: 'rev_verde_2',
      userId: 'user_tomas',
      author: 'Tomás Herrera',
      rating: 4,
      comment:
        'Excelente opción para comer ligero. Los jugos naturales son mi parte favorita.',
      createdAt: daysAgo(16),
    },
  ],
  store_esquina_criolla: [
    {
      id: 'rev_esquina_1',
      userId: 'user_andrea',
      author: 'Andrea Linares',
      rating: 5,
      comment:
        'Las arepas saben como las de casa y el servicio es rápido. Se convirtió en mi desayuno de confianza.',
      createdAt: daysAgo(2),
    },
    {
      id: 'rev_esquina_2',
      userId: 'user_miguel',
      author: 'Miguel Ángel Pérez',
      rating: 4,
      comment:
        'Buena comida criolla y precios justos. Las empanadas de queso están muy bien.',
      createdAt: daysAgo(11),
    },
    {
      id: 'rev_esquina_3',
      userId: 'user_camila',
      author: 'Camila Duarte',
      rating: 5,
      comment:
        'Comida abundante y con mucho sabor. Me atendieron rápido incluso en hora pico.',
      createdAt: daysAgo(22),
    },
  ],
  store_casa_del_te: [],
}
