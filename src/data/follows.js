import { CONNECTION } from '../services/follows'

/**
 * Datos de prueba para poder ver y probar «Vetados» sin una sesión real.
 *
 * Solo se usan cuando la app corre en modo de desarrollo; con una sesión de
 * Supabase el grafo real de seguimientos sustituye por completo a estos datos.
 */

const minutesAgo = (minutes) =>
  new Date(Date.now() - minutes * 60 * 1000).toISOString()

function demoProfile({ id, name, username, online, phrase, lastSeen }) {
  return {
    id,
    username,
    full_name: name,
    avatar_url: '',
    banner_url: '',
    status: online ? 'online' : 'offline',
    status_message: phrase,
    last_seen_at: lastSeen ?? new Date().toISOString(),
  }
}

const lucia = demoProfile({
  id: 'user_demo_lucia',
  name: 'Lucía Fernández',
  username: 'lucia_f',
  online: true,
  phrase: 'Solo mensajes importantes ✨',
})

const andres = demoProfile({
  id: 'user_demo_andres',
  name: 'Andrés Rivas',
  username: 'andres_r',
  online: false,
  phrase: 'Fotos de viajes 📸',
  lastSeen: minutesAgo(45),
})

const maria = demoProfile({
  id: 'user_demo_maria',
  name: 'María Colmenares',
  username: 'maria_c',
  online: false,
  phrase: 'Diseño y café ☕',
  lastSeen: minutesAgo(180),
})

export const DEV_FOLLOW_CONTACTS = [
  {
    id: lucia.id,
    name: lucia.full_name,
    username: lucia.username,
    photo: '',
    emoji: 'L',
    accent: '#d4547c',
    online: true,
    presenceState: 'active',
    presenceNote: 'Activo',
    phrase: lucia.status_message,
    lastSeen: lucia.last_seen_at,
    connection: CONNECTION.pendingIn,
    isCustomContact: true,
  },
  {
    id: andres.id,
    name: andres.full_name,
    username: andres.username,
    photo: '',
    emoji: 'A',
    accent: '#2f7fbf',
    online: false,
    presenceState: 'background',
    presenceNote: 'En segundo plano',
    phrase: andres.status_message,
    lastSeen: andres.last_seen_at,
    connection: CONNECTION.pendingIn,
    isCustomContact: true,
  },
  {
    id: maria.id,
    name: maria.full_name,
    username: maria.username,
    photo: '',
    emoji: 'M',
    accent: '#7b5cc4',
    online: false,
    presenceState: 'offline',
    presenceNote: 'Desconectada',
    phrase: maria.status_message,
    lastSeen: maria.last_seen_at,
    connection: CONNECTION.pendingOut,
    isCustomContact: true,
  },
]

export const DEV_FOLLOW_CONVERSATIONS = [
  {
    id: 'conv_demo_lucia',
    storeId: lucia.id,
    messages: [
      {
        id: 'msg_demo_lucia_1',
        senderId: lucia.id,
        text: '¡Hola! Vi tu estado y me encantó 😊 ¿Cómo estás?',
        sentAt: minutesAgo(14),
        status: 'sent',
      },
      {
        id: 'msg_demo_lucia_2',
        senderId: lucia.id,
        text: 'Cuando puedas, acepta mi solicitud para seguir hablando.',
        sentAt: minutesAgo(9),
        status: 'sent',
      },
    ],
  },
  {
    id: 'conv_demo_andres',
    storeId: andres.id,
    messages: [
      {
        id: 'msg_demo_andres_1',
        senderId: andres.id,
        text: 'Te comparto unas fotos del viaje. 📸',
        sentAt: minutesAgo(66),
        status: 'sent',
      },
    ],
  },
  {
    id: 'conv_demo_maria',
    storeId: maria.id,
    messages: [
      {
        id: 'msg_demo_maria_1',
        senderId: maria.id,
        text: 'Hola, ¿nos conocemos? Creo que coincidimos en el evento.',
        sentAt: minutesAgo(152),
        status: 'sent',
      },
    ],
  },
]

export const DEV_FOLLOW_STATES = new Map([
  [
    lucia.id,
    {
      state: CONNECTION.pendingIn,
      requestId: 'follow_req_demo_lucia',
      edgeId: 'follow_req_demo_lucia',
      direction: 'in',
      profile: lucia,
    },
  ],
  [
    andres.id,
    {
      state: CONNECTION.pendingIn,
      requestId: 'follow_req_demo_andres',
      edgeId: 'follow_req_demo_andres',
      direction: 'in',
      profile: andres,
    },
  ],
  [
    maria.id,
    {
      state: CONNECTION.pendingOut,
      requestId: null,
      edgeId: 'follow_req_demo_maria',
      direction: 'out',
      profile: maria,
    },
  ],
])

export const DEV_FOLLOW_REQUESTS = [
  {
    id: 'follow_req_demo_lucia',
    profile: lucia,
    createdAt: minutesAgo(11),
  },
  {
    id: 'follow_req_demo_andres',
    profile: andres,
    createdAt: minutesAgo(70),
  },
]
