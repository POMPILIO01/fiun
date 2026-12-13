import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import {
  getInitialProfile,
  getProfileStorageKey,
  normalizeProfile,
} from '../config/profile'
import {
  DEFAULT_SIGNATURE,
  normalizeSignature,
  SIGNATURE_STORAGE_KEY,
} from '../config/signature'
import {
  DEFAULT_THEME_ID,
  getThemeById,
  THEME_PRESETS,
  THEME_STORAGE_KEY,
} from '../config/themes'
import {
  DEFAULT_STATUS_BG_COLOR,
  normalizeStatusBackground,
} from '../config/statusPalettes'
import { supabase } from '../config/supabase'
import { INITIAL_CONVERSATIONS } from '../data/conversations'
import { INITIAL_REVIEWS } from '../data/reviews'
import { INITIAL_STATUSES } from '../data/statuses'
import { STORES } from '../data/stores'
import {
  createAudioMessage,
  deleteConversationRow,
  fetchDirectConversations,
  mapMessage,
  mapProfileToContact,
  markConversationDelivered,
  markConversationRead,
  sendNudgeMessage,
  sendTextMessage,
  startDirectConversation,
  subscribeToMessages,
  unsubscribeFromMessages,
  uploadChatAudio,
} from '../services/messaging'
import {
  clearPendingNudge,
  consumePendingNudge,
  ensureNativePriority,
  isNativeApp,
  notifyNativeNudge,
  playNativeNudgeFeedback,
  setNudgesEnabled as setNativeNudgesEnabled,
} from '../services/nativeAlerts'
import {
  activityNotificationMessage,
  fetchActivityNotification,
  subscribeToActivityNotifications,
  unsubscribeFromActivityNotifications,
} from '../services/notifications'
import { fetchContacts } from '../services/social'
import {
  createStatus,
  createStatusComment,
  deleteStatusRow,
  fetchStatusComments,
  fetchStatusReactions,
  fetchStatuses,
  fetchStatusViewers,
  registerStatusView,
  saveStatusReaction,
  subscribeToStatuses,
  unsubscribeFromStatuses,
  uploadStatusMedia,
} from '../services/statuses'
import { normalizeText } from '../utils/format'
import { getStatusAuthorId } from '../utils/status'
import {
  playNudgeSound,
  playReceiveBeep,
  shakeScreen,
  showActivityNotification,
  showMessageNotification,
  showNudgeNotification,
  vibrateNudge,
  wakeScreenForNudge,
} from '../utils/nudge'
import { AppContext } from './AppContext'
import { useAuth } from './auth'

const NUDGE_STORAGE_KEY = 'fiun-nudges-enabled'
const SEEN_STATUSES_STORAGE_KEY = 'fiun-seen-statuses'

function getInitialSeenStatusIds() {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(SEEN_STATUSES_STORAGE_KEY) ?? '[]',
    )

    return new Set(
      Array.isArray(stored)
        ? stored.filter((id) => typeof id === 'string').slice(-600)
        : [],
    )
  } catch {
    return new Set()
  }
}

function getInitialNudgesEnabled() {
  try {
    return window.localStorage.getItem(NUDGE_STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

function createId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }

  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/** Traduce errores crudos de Postgres/Supabase a algo entendible. */
function conversationErrorMessage(error) {
  const message = String(error?.message ?? '').trim()
  const code = String(error?.code ?? '')

  if (
    code === '23503' ||
    /foreign key|violates|perfil|profile|sesión/i.test(message)
  ) {
    return 'No se pudo abrir el chat. Vuelve a iniciar sesión para actualizar tu perfil.'
  }

  return message || 'No se pudo abrir la conversación.'
}

const BASE_NAVIGATION = {
  activeTab: 'chats',
  activeConversationId: null,
  selectedStoreId: null,
  panel: null,
  searchOpen: false,
  quickStatusId: null,
}

function getInitialThemeId() {
  try {
    const storedThemeId = window.localStorage.getItem(THEME_STORAGE_KEY)

    if (THEME_PRESETS.some((theme) => theme.id === storedThemeId)) {
      return storedThemeId
    }
  } catch {
    // El almacenamiento puede no estar disponible.
  }

  return DEFAULT_THEME_ID
}

function getInitialSignature() {
  try {
    const storedSignature = window.localStorage.getItem(SIGNATURE_STORAGE_KEY)

    if (storedSignature) {
      return normalizeSignature(JSON.parse(storedSignature))
    }
  } catch {
    // El almacenamiento puede no estar disponible.
  }

  return DEFAULT_SIGNATURE
}

function normalizeNavigation(snapshot = {}) {
  const next = {
    ...BASE_NAVIGATION,
    ...snapshot,
  }

  // Compatibilidad con versiones anteriores que abrían Estados como panel.
  if (next.panel === 'status') {
    next.panel = null
    next.activeTab = 'status'
  }

  next.activeTab =
    next.activeTab === 'stores'
      ? 'stores'
      : next.activeTab === 'status'
        ? 'status'
        : next.activeTab === 'tools'
          ? 'tools'
          : 'chats'

  return next
}

export function AppProvider({ children, authUser = null }) {
  const auth = useAuth()
  const remoteUserId = !auth.isDev && auth.user?.id ? auth.user.id : null
  const isRemoteChat = Boolean(remoteUserId)
  const [localCurrentUser, setLocalCurrentUser] = useState(() =>
    getInitialProfile(authUser),
  )

  // En una sesión real el perfil de Supabase es la fuente de verdad. En modo
  // desarrollo seguimos usando el perfil guardado en localStorage.
  const currentUser = useMemo(() => {
    const authProfile = auth.isDev ? null : auth.profile

    if (!authProfile) return localCurrentUser

    return {
      ...localCurrentUser,
      id: authProfile.id,
      nombre:
        authProfile.full_name?.trim() ||
        authProfile.username ||
        authUser?.email ||
        localCurrentUser.nombre,
      email: authProfile.email || authUser?.email || localCurrentUser.email,
      phrase: authProfile.status_message ?? '',
      photo: authProfile.avatar_url ?? '',
      banner: authProfile.banner_url ?? '',
      username: authProfile.username ?? null,
      status: authProfile.status ?? 'online',
      statusMessage: authProfile.status_message ?? '',
    }
  }, [auth.profile, auth.isDev, authUser, localCurrentUser])

  const [themeId, setThemeId] = useState(getInitialThemeId)
  const [signature, setSignature] = useState(getInitialSignature)
  const [activeTab, setActiveTab] = useState('chats')
  const [stores, setStores] = useState(() => (isRemoteChat ? [] : STORES))
  const [conversations, setConversations] = useState(() =>
    isRemoteChat ? [] : INITIAL_CONVERSATIONS,
  )
  const [activeConversationId, setActiveConversationId] = useState(null)
  const [selectedStoreId, setSelectedStoreId] = useState(null)
  const [followedStoreIds, setFollowedStoreIds] = useState(
    () => new Set(['store_pizza_mia', 'store_burger_lab']),
  )
  const [reviewsByStore, setReviewsByStore] = useState(INITIAL_REVIEWS)
  const [statuses, setStatuses] = useState(() =>
    isRemoteChat ? [] : INITIAL_STATUSES,
  )
  // En modo de prueba las reacciones, comentarios y vistas viven en memoria
  // para poder probar toda la experiencia sin base de datos.
  const [, setLocalStatusReactions] = useState({})
  const [, setLocalStatusComments] = useState({})
  const [, setLocalStatusViewers] = useState({})
  const [seenStatusIds, setSeenStatusIds] = useState(getInitialSeenStatusIds)
  const [showStatusSlider, setShowStatusSlider] = useState(true)
  const [showActiveUsers, setShowActiveUsers] = useState(true)
  const [shareStatusesInCarousels, setShareStatusesInCarousels] = useState(true)
  const [nudgesEnabled, setNudgesEnabled] = useState(getInitialNudgesEnabled)
  const [restrictedCarouselAuthorIds, setRestrictedCarouselAuthorIds] =
    useState(() => new Set())
  const [panel, setPanel] = useState(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [quickStatusId, setQuickStatusId] = useState(null)
  const [toast, setToast] = useState(null)
  const [nudgeNotice, setNudgeNotice] = useState(null)

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SEEN_STATUSES_STORAGE_KEY,
        JSON.stringify([...seenStatusIds].slice(-600)),
      )
    } catch {
      // El almacenamiento puede no estar disponible.
    }
  }, [seenStatusIds])

  const currentNavigationRef = useRef(BASE_NAVIGATION)
  const pendingTabRef = useRef(null)
  const remoteConversationIdsRef = useRef(new Set())
  const conversationsRef = useRef([])
  const storesRef = useRef([])
  const viewedStatusIdsRef = useRef(new Set())
  const localStatusReactionsRef = useRef({})
  const localStatusCommentsRef = useRef({})
  const localStatusViewersRef = useRef({})
  const nudgeSeenRef = useRef(new Set())
  const nudgeTimerRef = useRef(0)
  const nudgeBannerTimerRef = useRef(0)
  const lastNudgeSentAtRef = useRef(0)
  // En Android, document.visibilityState puede seguir en «visible» con la
  // pantalla apagada. Capacitor sí sabe si la app está realmente en primer
  // plano, así que lo usamos para no duplicar avisos.
  const nativeAppActiveRef = useRef(true)
  const messageSoundRef = useRef(new Set())
  const messageSoundTimerRef = useRef(0)
  const activitySeenRef = useRef(new Set())
  const [realtimeKey, setRealtimeKey] = useState(0)

  useEffect(() => {
    remoteConversationIdsRef.current = new Set(
      conversations.map((conversation) => conversation.id),
    )
    conversationsRef.current = conversations
  }, [conversations])

  useEffect(() => {
    storesRef.current = stores
  }, [stores])

  useLayoutEffect(() => {
    const theme = getThemeById(themeId)
    const root = document.documentElement

    root.style.setProperty('--ui-h', String(theme.hue))
    root.style.setProperty(
      '--ui-header-scrim',
      String(theme.headerScrim ?? 0),
    )
    root.style.setProperty(
      '--ui-strong-scrim',
      String(theme.strongScrim ?? 0),
    )
    root.style.setProperty(
      '--ui-panel-scrim',
      String(theme.panelScrim ?? 0),
    )

    const themeColorMeta = document.querySelector('meta[name="theme-color"]')
    themeColorMeta?.setAttribute(
      'content',
      `hsl(${theme.hue}, 90%, 38%)`,
    )

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme.id)
    } catch {
      // El almacenamiento puede no estar disponible.
    }
  }, [themeId])

  useEffect(() => {
    currentNavigationRef.current = normalizeNavigation({
      activeTab,
      activeConversationId,
      selectedStoreId,
      panel,
      searchOpen,
      quickStatusId,
    })
  }, [
    activeTab,
    activeConversationId,
    selectedStoreId,
    panel,
    searchOpen,
    quickStatusId,
  ])

  const applyNavigation = useCallback((snapshot) => {
    const next = normalizeNavigation(snapshot)

    currentNavigationRef.current = next
    setActiveTab(next.activeTab)
    setActiveConversationId(next.activeConversationId)
    setSelectedStoreId(next.selectedStoreId)
    setPanel(next.panel)
    setSearchOpen(next.searchOpen)
    setQuickStatusId(next.quickStatusId)
  }, [])

  const navigateTo = useCallback(
    (snapshot, { replace = false } = {}) => {
      const next = normalizeNavigation(snapshot)
      const depth = Number(window.history.state?.fiun?.depth ?? 0)
      const nextDepth = replace ? depth : depth + 1

      window.history[replace ? 'replaceState' : 'pushState'](
        { fiun: { depth: nextDepth, snapshot: next } },
        '',
      )

      currentNavigationRef.current = next
      applyNavigation(next)
    },
    [applyNavigation],
  )

  const goBack = useCallback(() => {
    const depth = Number(window.history.state?.fiun?.depth ?? 0)

    if (depth > 0) {
      window.history.back()
      return
    }

    currentNavigationRef.current = BASE_NAVIGATION
    applyNavigation(BASE_NAVIGATION)
  }, [applyNavigation])

  useEffect(() => {
    if (!window.history.state?.fiun) {
      window.history.replaceState(
        { fiun: { depth: 0, snapshot: BASE_NAVIGATION } },
        '',
      )
    }

    function handlePopState(event) {
      const snapshot = normalizeNavigation(
        event.state?.fiun?.snapshot ?? BASE_NAVIGATION,
      )
      applyNavigation(snapshot)

      const pendingTab = pendingTabRef.current
      if (!pendingTab) return

      const depth = Number(event.state?.fiun?.depth ?? 0)
      if (depth > 0) {
        window.history.go(-depth)
        return
      }

      pendingTabRef.current = null
      const next = normalizeNavigation({ activeTab: pendingTab })
      window.history.replaceState({ fiun: { depth: 0, snapshot: next } }, '')
      currentNavigationRef.current = next
      applyNavigation(next)
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [applyNavigation])

  const showToast = useCallback((message) => {
    setToast({ id: createId('toast'), message })
  }, [])

  const dismissToast = useCallback(() => {
    setToast(null)
  }, [])

  const dismissNudgeNotice = useCallback(() => {
    setNudgeNotice(null)
    window.clearTimeout(nudgeBannerTimerRef.current)
  }, [])

  // En Android pedimos una vez prioridad para notificaciones y batería.
  useEffect(() => {
    if (!isNativeApp) return undefined

    const timer = window.setTimeout(() => {
      ensureNativePriority().catch(() => {})
    }, 2200)

    return () => window.clearTimeout(timer)
  }, [])

  // Mantiene el plugin nativo sincronizado con el interruptor de Herramientas.
  useEffect(() => {
    if (!isNativeApp) return
    setNativeNudgesEnabled(nudgesEnabled)
  }, [nudgesEnabled])

  const markDeliveredForConversations = useCallback(
    (list) => {
      if (!remoteUserId) return

      for (const conversation of list) {
        if (
          !conversation.messages.some(
            (message) => message.senderId !== remoteUserId,
          )
        ) {
          continue
        }

        markConversationDelivered(conversation.id).catch(() => {})
      }
    },
    [remoteUserId],
  )

  const reloadRemoteChats = useCallback(async () => {
    if (!remoteUserId) return

    try {
      const [chatData, savedContacts] = await Promise.all([
        fetchDirectConversations(remoteUserId),
        fetchContacts(remoteUserId).catch(() => []),
      ])

      const contactsById = new Map()

      for (const profile of chatData.profiles) {
        if (profile.id === remoteUserId) continue
        const contact = mapProfileToContact(profile)
        if (contact) contactsById.set(contact.id, contact)
      }

      for (const savedContact of savedContacts) {
        if (savedContact.profile?.id === remoteUserId) continue
        const contact = mapProfileToContact(savedContact.profile)
        if (contact) contactsById.set(contact.id, contact)
      }

      setStores([...contactsById.values()])
      setConversations(chatData.conversations)
      markDeliveredForConversations(chatData.conversations)
    } catch (error) {
      showToast(
        error?.message || 'No se pudieron cargar tus conversaciones.',
      )
    }
  }, [markDeliveredForConversations, remoteUserId, showToast])

  const triggerNudge = useCallback((message) => {
    if (!message?.id) return
    if (nudgeSeenRef.current.has(message.id)) return

    const senderId = message.senderId ?? message.sender_id

    // Un zumbido enviado desde esta misma cuenta nunca debe sonar en el
    // teléfono que lo envía.
    if (senderId && senderId === remoteUserId) return

    nudgeSeenRef.current.add(message.id)

    window.clearTimeout(nudgeTimerRef.current)
    nudgeTimerRef.current = window.setTimeout(() => {
      nudgeSeenRef.current.clear()
    }, 60_000)

    // Los zumbidos desactivados desde Herramientas no suenan ni vibran.
    if (!nudgesEnabled) return

    const sender = storesRef.current.find((item) => item.id === senderId)
    const senderName = sender?.name ?? 'Alguien'
    const appVisible = isNativeApp
      ? nativeAppActiveRef.current && document.visibilityState === 'visible'
      : document.visibilityState === 'visible'

    if (isNativeApp && !appVisible) {
      // App minimizada o teléfono bloqueado: el aviso nativo enciende la
      // pantalla 4 s, suena y vibra sin abrir Fiun. Dejamos que el zumbido
      // pendiente se consuma al volver para mostrar el banner y la sacudida.
      nudgeSeenRef.current.delete(message.id)
      notifyNativeNudge(senderName, message.id)
      return
    }

    // En primer plano: sonido nativo al máximo + vibración (~0,65 s), o el
    // sintetizador Web Audio en escritorio. La sacudida visual dura lo mismo.
    if (isNativeApp) {
      playNativeNudgeFeedback()
    } else {
      vibrateNudge()
      playNudgeSound()
      showNudgeNotification(senderName)
      wakeScreenForNudge()
    }
    shakeScreen()

    if (isNativeApp) clearPendingNudge(message.id)

    setNudgeNotice({
      id: createId('nudge'),
      senderName,
    })

    window.clearTimeout(nudgeBannerTimerRef.current)
    nudgeBannerTimerRef.current = window.setTimeout(() => {
      setNudgeNotice(null)
    }, 8000)
  }, [nudgesEnabled, remoteUserId])

  /** Aviso y bip para mensajes recibidos; nunca para los enviados. */
  const playIncomingMessageSound = useCallback((message) => {
    const messageId =
      typeof message === 'string' ? message : message?.id ?? null

    if (!messageId || messageSoundRef.current.has(messageId)) return

    messageSoundRef.current.add(messageId)

    const isObject = typeof message === 'object'
    const senderId = isObject
      ? message.senderId ?? message.sender_id
      : null
    const conversationId = isObject
      ? message.conversationId ?? message.conversation_id
      : null
    const sender = storesRef.current.find((item) => item.id === senderId)
    const senderName = sender?.name?.trim() || 'Alguien'
    const kind = isObject ? message.kind : 'text'
    const rawBody = isObject ? message.body ?? message.text : ''
    const preview =
      kind === 'audio'
        ? 'Nota de voz'
        : String(rawBody ?? '').trim().slice(0, 140) || 'Nuevo mensaje'

    const appVisible = isNativeApp
      ? nativeAppActiveRef.current && document.visibilityState === 'visible'
      : document.visibilityState === 'visible' && document.hasFocus()

    // Con Fiun en segundo plano, el servicio nativo ya muestra el aviso, hace
    // vibrar y suena; la WebView no debe duplicarlo.
    if (isNativeApp && !appVisible) return

    playReceiveBeep()

    const viewingConversation =
      conversationId &&
      currentNavigationRef.current.activeConversationId === conversationId

    if (appVisible && !viewingConversation) {
      showToast(`${senderName}: ${preview}`)
    }

    if (!appVisible) {
      if (showMessageNotification(senderName, preview)) {
        wakeScreenForNudge()
      }
    }

    window.clearTimeout(messageSoundTimerRef.current)
    messageSoundTimerRef.current = window.setTimeout(() => {
      messageSoundRef.current.clear()
    }, 120_000)
  }, [showToast])

  /**
   * Si el servicio nativo recibió el zumbido con la app cerrada, al abrir Fiun
   * mostramos el banner y hacemos temblar la interfaz. El sonido y la vibración
   * ya los ejecutó el servicio.
   */
  const showNativePendingNudge = useCallback(async () => {
    if (!isNativeApp) return

    try {
      const pending = await consumePendingNudge()
      if (!pending?.nudgeId) return

      const at = Number(pending.at) || 0
      if (at > 0 && Date.now() - at > 60_000) return
      if (nudgeSeenRef.current.has(pending.nudgeId)) return

      nudgeSeenRef.current.add(pending.nudgeId)
      shakeScreen()

      setNudgeNotice({
        id: createId('nudge'),
        senderName: pending.senderName || 'Alguien',
      })

      window.clearTimeout(nudgeBannerTimerRef.current)
      nudgeBannerTimerRef.current = window.setTimeout(() => {
        setNudgeNotice(null)
      }, 8000)

      window.clearTimeout(nudgeTimerRef.current)
      nudgeTimerRef.current = window.setTimeout(() => {
        nudgeSeenRef.current.clear()
      }, 60_000)
    } catch {
      // El aviso nativo se reintenta al volver a la app.
    }
  }, [])

  useEffect(() => {
    if (!isNativeApp) return undefined

    const timer = window.setTimeout(() => {
      showNativePendingNudge()
    }, 350)

    return () => window.clearTimeout(timer)
  }, [showNativePendingNudge])

  const refreshRemoteChats = useCallback(
    async ({ silent = true } = {}) => {
      if (!remoteUserId) return

      try {
        const chatData = await fetchDirectConversations(remoteUserId)
        const knownIds = new Set(
          conversationsRef.current.flatMap((conversation) =>
            conversation.messages.map((message) => message.id),
          ),
        )

        setStores((previous) => {
          const byId = new Map(
            previous.map((contact) => [contact.id, contact]),
          )

          for (const profile of chatData.profiles) {
            if (profile.id === remoteUserId) continue

            const contact = mapProfileToContact(profile)
            if (contact) byId.set(contact.id, contact)
          }

          return byId.size === previous.length
            ? previous
            : [...byId.values()]
        })

        const incomingNudges = []
        const incomingMessages = []

        for (const conversation of chatData.conversations) {
          for (const message of conversation.messages) {
            if (
              knownIds.has(message.id) ||
              message.senderId === remoteUserId
            ) {
              continue
            }

            if (message.kind === 'nudge') {
              incomingNudges.push(message)
            } else {
              incomingMessages.push(message)
            }
          }
        }

        setConversations((previous) => {
          let changed = false
          const byId = new Map(
            previous.map((conversation) => [conversation.id, conversation]),
          )

          for (const incoming of chatData.conversations) {
            const existing = byId.get(incoming.id)

            if (!existing) {
              byId.set(incoming.id, incoming)
              changed = true
              continue
            }

            const existingIds = new Set(
              existing.messages.map((message) => message.id),
            )
            const added = incoming.messages.filter(
              (message) => !existingIds.has(message.id),
            )

            if (added.length > 0) {
              byId.set(incoming.id, {
                ...existing,
                ...incoming,
                messages: [...existing.messages, ...added].sort(
                  (first, second) =>
                    new Date(first.sentAt).getTime() -
                    new Date(second.sentAt).getTime(),
                ),
              })
              changed = true
            }
          }

          return changed ? [...byId.values()] : previous
        })

        for (const message of incomingNudges) triggerNudge(message)
        for (const message of incomingMessages) {
          playIncomingMessageSound(message)
        }
      } catch (error) {
        if (!silent) {
          showToast(
            error?.message || 'No se pudieron actualizar tus conversaciones.',
          )
        }
      }
    },
    [
      playIncomingMessageSound,
      remoteUserId,
      showToast,
      triggerNudge,
    ],
  )

  const refreshStatuses = useCallback(async () => {
    if (!remoteUserId) return

    try {
      const rows = await fetchStatuses()
      setStatuses(rows)
    } catch {
      // Se reintenta al recuperar el foco o en el siguiente sondeo.
    }
  }, [remoteUserId])

  useEffect(() => {
    if (!remoteUserId) return undefined

    let active = true
    const initialTimer = window.setTimeout(() => {
      if (active) refreshStatuses()
    }, 0)

    const channel = subscribeToStatuses(() => {
      if (active) refreshStatuses()
    })

    return () => {
      active = false
      window.clearTimeout(initialTimer)
      unsubscribeFromStatuses(channel)
    }
  }, [refreshStatuses, remoteUserId])

  useEffect(() => {
    if (!remoteUserId) return undefined

    let active = true
    let appListener = null

    function tick() {
      if (!active || document.visibilityState !== 'visible') return
      refreshRemoteChats({ silent: true })
      refreshStatuses()
      showNativePendingNudge()
    }

    function handleVisible() {
      if (document.visibilityState !== 'visible') return

      try {
        supabase?.realtime?.connect?.()
      } catch {
        // El canal se recrea solo si Realtime lo necesita.
      }

      tick()
    }

    const timer = window.setInterval(tick, 6000)

    document.addEventListener('visibilitychange', handleVisible)
    window.addEventListener('focus', handleVisible)

    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        nativeAppActiveRef.current = Boolean(isActive)
        if (isActive) handleVisible()
      }).then((handle) => {
        if (active) appListener = handle
        else handle.remove()
      })
    }

    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisible)
      window.removeEventListener('focus', handleVisible)
      appListener?.remove()
      window.clearTimeout(nudgeTimerRef.current)
      window.clearTimeout(nudgeBannerTimerRef.current)
      window.clearTimeout(messageSoundTimerRef.current)
    }
  }, [
    refreshRemoteChats,
    refreshStatuses,
    remoteUserId,
    showNativePendingNudge,
  ])

  useEffect(() => {
    if (!remoteUserId) return undefined

    let active = true

    fetchDirectConversations(remoteUserId)
      .then(async (chatData) => {
        if (!active) return

        const savedContacts = await fetchContacts(remoteUserId).catch(() => [])
        if (!active) return

        const contactsById = new Map()

        for (const profile of chatData.profiles) {
          if (profile.id === remoteUserId) continue
          const contact = mapProfileToContact(profile)
          if (contact) contactsById.set(contact.id, contact)
        }

        for (const savedContact of savedContacts) {
          if (savedContact.profile?.id === remoteUserId) continue
          const contact = mapProfileToContact(savedContact.profile)
          if (contact) contactsById.set(contact.id, contact)
        }

        setStores([...contactsById.values()])
        setConversations(chatData.conversations)
        markDeliveredForConversations(chatData.conversations)
      })
      .catch((error) => {
        if (!active) return
        showToast(
          error?.message || 'No se pudieron cargar tus conversaciones.',
        )
      })

    return () => {
      active = false
    }
  }, [markDeliveredForConversations, remoteUserId, showToast])

  useEffect(() => {
    if (!remoteUserId) return undefined

    const channel = subscribeToMessages(remoteUserId, {
      onInsert: (row) => {
        if (row.sender_id !== remoteUserId) {
          markConversationDelivered(row.conversation_id).catch(() => {})

          if (row.kind === 'nudge') triggerNudge(row)
          else playIncomingMessageSound(row)
        }

        if (!remoteConversationIdsRef.current.has(row.conversation_id)) {
          reloadRemoteChats()
          return
        }

        const message = mapMessage(row)

        setConversations((previous) =>
          previous.map((conversation) => {
            if (conversation.id !== row.conversation_id) return conversation
            if (
              conversation.messages.some(
                (existingMessage) => existingMessage.id === message.id,
              )
            ) {
              return conversation
            }

            return {
              ...conversation,
              messages: [...conversation.messages, message],
            }
          }),
        )
      },
      onUpdate: (row) => {
        const updatedMessage = mapMessage(row)

        setConversations((previous) =>
          previous.map((conversation) => {
            if (conversation.id !== row.conversation_id) return conversation

            return {
              ...conversation,
              messages: conversation.messages.map((message) =>
                message.id === row.id
                  ? { ...message, status: updatedMessage.status }
                  : message,
              ),
            }
          }),
        )
      },
      onStatus: (status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          window.setTimeout(() => {
            setRealtimeKey((previous) => previous + 1)
          }, 2500)
        }
      },
    })

    return () => unsubscribeFromMessages(channel)
  }, [
    playIncomingMessageSound,
    realtimeKey,
    reloadRemoteChats,
    remoteUserId,
    triggerNudge,
  ])

  // Avisos cuando alguien reacciona o comenta uno de tus estados.
  useEffect(() => {
    if (!remoteUserId) return undefined

    const channel = subscribeToActivityNotifications(remoteUserId, {
      onInsert: (row) => {
        if (!row?.id || activitySeenRef.current.has(row.id)) return

        activitySeenRef.current.add(row.id)
        if (activitySeenRef.current.size > 200) {
          activitySeenRef.current.clear()
        }

        fetchActivityNotification(row.id)
          .then((notification) => {
            if (!notification) return

            const message = activityNotificationMessage(notification)
            const appVisible = isNativeApp
              ? nativeAppActiveRef.current &&
                document.visibilityState === 'visible'
              : document.visibilityState === 'visible' &&
                document.hasFocus()

            // En Android con la app cerrada el servicio nativo muestra el
            // aviso; evitamos duplicarlo desde la WebView.
            if (isNativeApp && !appVisible) return

            playReceiveBeep()

            if (appVisible) {
              showToast(message)
              return
            }

            const title =
              notification.kind === 'status_comment'
                ? 'Nuevo comentario en tu estado'
                : 'Nueva reacción en tu estado'

            if (
              showActivityNotification(
                title,
                message,
                `fiun-activity-${notification.statusId ?? notification.id}`,
              )
            ) {
              wakeScreenForNudge()
            }
          })
          .catch(() => {
            // Si falla la consulta, el servicio nativo lo reintenta.
          })
      },
      onStatus: (status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          window.setTimeout(() => {
            setRealtimeKey((previous) => previous + 1)
          }, 2500)
        }
      },
    })

    return () => unsubscribeFromActivityNotifications(channel)
  }, [remoteUserId, realtimeKey, showToast])

  const selectTab = useCallback(
    (tab) => {
      const nextTab =
        tab === 'stores'
          ? 'stores'
          : tab === 'status'
            ? 'status'
            : tab === 'tools'
              ? 'tools'
              : 'chats'
      const current = currentNavigationRef.current
      const isSameRoot =
        nextTab === current.activeTab &&
        !current.activeConversationId &&
        !current.selectedStoreId &&
        !current.panel &&
        !current.searchOpen &&
        !current.quickStatusId

      if (isSameRoot) return

      const depth = Number(window.history.state?.fiun?.depth ?? 0)

      if (depth > 0) {
        pendingTabRef.current = nextTab
        window.history.go(-depth)
        return
      }

      navigateTo({ activeTab: nextTab }, { replace: true })
    },
    [navigateTo],
  )

  const selectConversation = useCallback(
    (conversationId) => {
      if (!conversationId) {
        goBack()
        return
      }

      navigateTo({
        ...currentNavigationRef.current,
        activeConversationId: conversationId,
        panel: null,
        searchOpen: false,
        quickStatusId: null,
      })
    },
    [goBack, navigateTo],
  )

  const openPanel = useCallback(
    (panelName) => {
      const current = currentNavigationRef.current
      if (current.panel === panelName) return

      navigateTo({
        ...current,
        panel: panelName,
        searchOpen: false,
        quickStatusId: null,
      })
    },
    [navigateTo],
  )

  const closePanel = useCallback(() => {
    if (currentNavigationRef.current.panel) goBack()
  }, [goBack])

  const openSearch = useCallback(() => {
    const current = currentNavigationRef.current
    if (current.searchOpen) return

    navigateTo({ ...current, searchOpen: true })
  }, [navigateTo])

  const closeSearch = useCallback(() => {
    if (currentNavigationRef.current.searchOpen) goBack()
  }, [goBack])

  const markStatusSeen = useCallback((statusIds) => {
    const ids = [...new Set(statusIds ?? [])].filter(Boolean)
    if (!ids.length) return

    setSeenStatusIds((previous) => {
      if (ids.every((id) => previous.has(id))) return previous

      const next = new Set(previous)
      ids.forEach((id) => next.add(id))
      return next
    })
  }, [])

  const openQuickStatus = useCallback(
    (status) => {
      const statusId = typeof status === 'string' ? status : status?.id
      if (!statusId) return

      const record =
        typeof status === 'string'
          ? statuses.find((item) => item.id === statusId)
          : status
      const authorId = getStatusAuthorId(record)
      const authorStatusIds = authorId
        ? statuses
            .filter((item) => getStatusAuthorId(item) === authorId)
            .map((item) => item.id)
        : [statusId]

      markStatusSeen(authorStatusIds)
      navigateTo({
        ...currentNavigationRef.current,
        quickStatusId: statusId,
      })
    },
    [markStatusSeen, navigateTo, statuses],
  )

  const closeQuickStatus = useCallback(() => {
    if (currentNavigationRef.current.quickStatusId) goBack()
  }, [goBack])

  /** Suma una vista real al estado (una por persona) y refresca el contador. */
  const markStatusViewed = useCallback(
    (statusId) => {
      if (!statusId) return
      if (viewedStatusIdsRef.current.has(statusId)) return

      const record = statuses.find((item) => item.id === statusId)
      if (!record) return

      const authorId = getStatusAuthorId(record)
      const currentUserId = remoteUserId ?? currentUser.id

      // Las vistas propias no cuentan.
      if (authorId === currentUserId) {
        viewedStatusIdsRef.current.add(statusId)
        return
      }

      viewedStatusIdsRef.current.add(statusId)

      if (!remoteUserId) {
        setStatuses((previous) =>
          previous.map((item) =>
            item.id === statusId
              ? { ...item, views: Math.max(0, Number(item.views) || 0) + 1 }
              : item,
          ),
        )

        const viewer = {
          id: currentUser.id,
          name: currentUser.nombre,
          username: currentUser.username ?? '',
          photo: currentUser.photo ?? '',
          viewedAt: new Date().toISOString(),
        }
        const nextViewers = {
          ...localStatusViewersRef.current,
          [statusId]: [
            viewer,
            ...(localStatusViewersRef.current[statusId] ?? []).filter(
              (item) => item.id !== viewer.id,
            ),
          ],
        }

        localStatusViewersRef.current = nextViewers
        setLocalStatusViewers(nextViewers)
        return
      }

      registerStatusView(statusId)
        .then((count) => {
          if (typeof count !== 'number') return

          setStatuses((previous) => {
            let changed = false
            const next = previous.map((item) => {
              if (item.id !== statusId) return item
              if ((item.views ?? 0) >= count) return item

              changed = true
              return { ...item, views: count }
            })

            return changed ? next : previous
          })
        })
        .catch(() => {
          // Si falla la red, permitimos volver a intentarlo al reabrir.
          viewedStatusIdsRef.current.delete(statusId)
        })
    },
    [currentUser, remoteUserId, statuses],
  )

  /** Contadores de «me gusta» / «me divierte» y la reacción de esta cuenta. */
  const getStatusReactions = useCallback(
    async (statusId) => {
      if (!statusId) return { like: 0, funny: 0, mine: null }

      if (remoteUserId) {
        try {
          return await fetchStatusReactions(statusId, remoteUserId)
        } catch {
          return { like: 0, funny: 0, mine: null }
        }
      }

      return (
        localStatusReactionsRef.current[statusId] ?? {
          like: 0,
          funny: 0,
          mine: null,
        }
      )
    },
    [remoteUserId],
  )

  /** Cambia o quita la reacción del usuario y devuelve los contadores nuevos. */
  const reactToStatus = useCallback(
    async (statusId, reaction) => {
      if (!statusId) return null

      if (remoteUserId) {
        try {
          const current = await fetchStatusReactions(statusId, remoteUserId)
          const nextReaction = current.mine === reaction ? null : reaction

          await saveStatusReaction(statusId, remoteUserId, nextReaction)
          return await fetchStatusReactions(statusId, remoteUserId)
        } catch (error) {
          showToast(error?.message || 'No se pudo guardar tu reacción.')
          return null
        }
      }

      const current = localStatusReactionsRef.current[statusId] ?? {
        like: 0,
        funny: 0,
        mine: null,
      }
      const next = {
        like: Math.max(0, Number(current.like) || 0),
        funny: Math.max(0, Number(current.funny) || 0),
        mine: current.mine ?? null,
      }

      if (next.mine === reaction) {
        next[reaction] = Math.max(0, next[reaction] - 1)
        next.mine = null
      } else {
        if (next.mine) next[next.mine] = Math.max(0, next[next.mine] - 1)
        next[reaction] += 1
        next.mine = reaction
      }

      const map = { ...localStatusReactionsRef.current, [statusId]: next }
      localStatusReactionsRef.current = map
      setLocalStatusReactions(map)
      return next
    },
    [remoteUserId, showToast],
  )

  const getStatusComments = useCallback(
    async (statusId) => {
      if (!statusId) return []

      if (remoteUserId) {
        try {
          return await fetchStatusComments(statusId)
        } catch {
          return []
        }
      }

      return localStatusCommentsRef.current[statusId] ?? []
    },
    [remoteUserId],
  )

  const addStatusComment = useCallback(
    async (statusId, rawText) => {
      const body = String(rawText ?? '').trim()
      if (!statusId || !body) return null

      if (remoteUserId) {
        try {
          return await createStatusComment(statusId, remoteUserId, body)
        } catch (error) {
          showToast(error?.message || 'No se pudo enviar tu comentario.')
          return null
        }
      }

      const comment = {
        id: createId('status_comment'),
        statusId,
        authorId: currentUser.id,
        author: currentUser.nombre,
        photo: currentUser.photo ?? '',
        body,
        createdAt: new Date().toISOString(),
      }
      const next = {
        ...localStatusCommentsRef.current,
        [statusId]: [...(localStatusCommentsRef.current[statusId] ?? []), comment],
      }

      localStatusCommentsRef.current = next
      setLocalStatusComments(next)
      return comment
    },
    [currentUser, remoteUserId, showToast],
  )

  const getStatusViewers = useCallback(
    async (statusId) => {
      if (!statusId) return []

      if (remoteUserId) {
        try {
          return await fetchStatusViewers(statusId)
        } catch {
          return []
        }
      }

      return localStatusViewersRef.current[statusId] ?? []
    },
    [remoteUserId],
  )

  const deleteStatus = useCallback(
    async (statusId) => {
      const record = statuses.find((item) => item.id === statusId)
      if (!record) return false

      if (getStatusAuthorId(record) !== currentUser.id) {
        showToast('Solo puedes eliminar tus propios estados.')
        return false
      }

      if (remoteUserId) {
        try {
          await deleteStatusRow(statusId)
        } catch (error) {
          showToast(error?.message || 'No se pudo eliminar el estado.')
          return false
        }
      }

      setStatuses((previous) =>
        previous.filter((item) => item.id !== statusId),
      )
      setLocalStatusReactions((previous) => {
        const next = { ...previous }
        delete next[statusId]
        return next
      })
      setLocalStatusComments((previous) => {
        const next = { ...previous }
        delete next[statusId]
        return next
      })
      setLocalStatusViewers((previous) => {
        const next = { ...previous }
        delete next[statusId]
        return next
      })

      const reactions = { ...localStatusReactionsRef.current }
      const comments = { ...localStatusCommentsRef.current }
      const viewers = { ...localStatusViewersRef.current }
      delete reactions[statusId]
      delete comments[statusId]
      delete viewers[statusId]
      localStatusReactionsRef.current = reactions
      localStatusCommentsRef.current = comments
      localStatusViewersRef.current = viewers

      showToast('Tu estado se eliminó.')
      return true
    },
    [currentUser.id, remoteUserId, showToast, statuses],
  )

  const toggleStatusSlider = useCallback(() => {
    const next = !showStatusSlider
    setShowStatusSlider(next)
    showToast(
      next ? 'Slider de estados activado' : 'Slider de estados desactivado',
    )
  }, [showStatusSlider, showToast])

  const selectTheme = useCallback(
    (nextThemeId) => {
      const theme = THEME_PRESETS.find((item) => item.id === nextThemeId)

      if (!theme) return

      setThemeId(theme.id)
      showToast(`Color de la interfaz: ${theme.label}`)
    },
    [showToast],
  )

  const saveSignature = useCallback(
    (nextSignature) => {
      const normalized = normalizeSignature(nextSignature)

      if (!normalized.text) {
        showToast('Escribe tu nombre antes de guardar la firma.')
        return false
      }

      setSignature(normalized)

      try {
        window.localStorage.setItem(
          SIGNATURE_STORAGE_KEY,
          JSON.stringify(normalized),
        )
      } catch {
        // El almacenamiento puede no estar disponible.
      }

      showToast('Tu firma se guardó correctamente.')
      return true
    },
    [showToast],
  )

  const removeSignature = useCallback(() => {
    setSignature(DEFAULT_SIGNATURE)

    try {
      window.localStorage.removeItem(SIGNATURE_STORAGE_KEY)
    } catch {
      // El almacenamiento puede no estar disponible.
    }

    showToast('Tu firma se eliminó.')
  }, [showToast])

  const updateProfile = useCallback(
    (rawProfile) => {
      const profile = normalizeProfile(rawProfile, authUser)

      if (!profile.nombre) {
        showToast('Escribe tu nombre antes de guardar el perfil.')
        return false
      }

      setLocalCurrentUser(profile)

      try {
        window.localStorage.setItem(
          getProfileStorageKey(profile.id),
          JSON.stringify(profile),
        )
      } catch {
        // El almacenamiento puede no estar disponible.
      }

      showToast('Tu perfil se actualizó correctamente.')
      return true
    },
    [authUser, showToast],
  )

  const toggleActiveUsers = useCallback(() => {
    const next = !showActiveUsers
    setShowActiveUsers(next)
    showToast(
      next ? 'Pantalla Activos visible' : 'Pantalla Activos oculta',
    )
  }, [showActiveUsers, showToast])

  const toggleShareStatuses = useCallback(() => {
    const next = !shareStatusesInCarousels
    setShareStatusesInCarousels(next)
    showToast(
      next
        ? 'Estados compartidos en otros carruseles'
        : 'Estados ocultos en otros carruseles',
    )
  }, [shareStatusesInCarousels, showToast])

  const toggleNudges = useCallback(() => {
    const next = !nudgesEnabled

    setNudgesEnabled(next)

    try {
      window.localStorage.setItem(NUDGE_STORAGE_KEY, next ? '1' : '0')
    } catch {
      // El almacenamiento puede no estar disponible.
    }

    if (isNativeApp) setNativeNudgesEnabled(next)

    showToast(
      next
        ? 'Zumbidos activados: sonarán fuerte y vibrarán'
        : 'Zumbidos desactivados',
    )
  }, [nudgesEnabled, showToast])

  const toggleCarouselRestriction = useCallback(
    (authorId) => {
      const isRestricted = restrictedCarouselAuthorIds.has(authorId)

      setRestrictedCarouselAuthorIds((previous) => {
        const next = new Set(previous)

        if (isRestricted) next.delete(authorId)
        else next.add(authorId)

        return next
      })

      showToast(
        isRestricted
          ? 'Estados habilitados en el carrusel'
          : 'Estados restringidos del carrusel',
      )
    },
    [restrictedCarouselAuthorIds, showToast],
  )

  const openStoreProfile = useCallback(
    (storeId) => {
      const current = currentNavigationRef.current

      if (
        current.activeTab === 'stores' &&
        current.selectedStoreId === storeId
      ) {
        return
      }

      navigateTo({
        ...current,
        activeTab: 'stores',
        selectedStoreId: storeId,
        panel: null,
        searchOpen: false,
        quickStatusId: null,
      })
    },
    [navigateTo],
  )

  const closeStoreProfile = useCallback(() => {
    if (currentNavigationRef.current.selectedStoreId) goBack()
  }, [goBack])

  const openChatForStore = useCallback(
    async (storeOrId) => {
      const storeId =
        typeof storeOrId === 'string' ? storeOrId : storeOrId?.id ?? null
      if (!storeId) return

      const inlineContact =
        typeof storeOrId === 'string' ? null : storeOrId

      if (inlineContact?.name) {
        setStores((previous) =>
          previous.some((contact) => contact.id === storeId)
            ? previous
            : [inlineContact, ...previous],
        )
      }

      function openConversation(conversationId) {
        const current = currentNavigationRef.current
        const hasOverlay = Boolean(
          current.panel || current.searchOpen || current.quickStatusId,
        )
        const replace =
          hasOverlay ||
          (current.activeTab === 'chats' &&
            Boolean(current.activeConversationId))

        navigateTo(
          {
            ...current,
            activeTab: 'chats',
            activeConversationId: conversationId,
            selectedStoreId: null,
            panel: null,
            searchOpen: false,
            quickStatusId: null,
          },
          { replace },
        )
      }

      if (remoteUserId) {
        try {
          let conversation = conversations.find(
            (item) => item.storeId === storeId,
          )

          if (!conversation) {
            const conversationId = await startDirectConversation(storeId)
            conversation =
              conversations.find((item) => item.id === conversationId) ?? {
                id: conversationId,
                storeId,
                createdBy: remoteUserId,
                messages: [],
              }

            setConversations((previous) =>
              previous.some((item) => item.id === conversation.id)
                ? previous
                : [conversation, ...previous],
            )
          }

          openConversation(conversation.id)
        } catch (error) {
          showToast(conversationErrorMessage(error))
        }

        return
      }

      const existingConversation = conversations.find(
        (conversation) => conversation.storeId === storeId,
      )

      let conversationId = existingConversation?.id

      if (!conversationId) {
        const newConversation = {
          id: createId('conv'),
          storeId,
          messages: [],
        }

        setConversations((previous) => [newConversation, ...previous])
        conversationId = newConversation.id
      }

      openConversation(conversationId)
    },
    [conversations, navigateTo, remoteUserId, showToast],
  )

  const createContactChat = useCallback(
    (rawName) => {
      const name = rawName.trim().replace(/\s+/g, ' ')

      if (!name) return null

      const normalizedName = normalizeText(name)
      const existingStore = stores.find(
        (store) => normalizeText(store.name) === normalizedName,
      )

      if (existingStore) return existingStore.id

      const contact = {
        id: createId('contact'),
        name,
        city: 'Contacto nuevo',
        category: 'Contacto',
        emoji: name.charAt(0).toUpperCase(),
        accent: '#0b6fd1',
        online: true,
        lastSeen: new Date().toISOString(),
        presenceNote: 'Nuevo contacto',
        description: 'Contacto agregado desde el botón CHAT.',
        address: '',
        hours: '',
        tags: [],
        isCustomContact: true,
      }

      setStores((previous) => [contact, ...previous])
      showToast(`Contacto ${name} creado`)

      return contact.id
    },
    [showToast, stores],
  )

  const sendMessage = useCallback(
    async (conversationId, rawText) => {
      const text = rawText.trim()
      if (!conversationId || !text) return

      if (remoteUserId) {
        try {
          const row = await sendTextMessage(
            conversationId,
            remoteUserId,
            text,
          )
          const message = mapMessage(row)

          setConversations((previous) =>
            previous.map((conversation) => {
              if (conversation.id !== conversationId) return conversation
              if (
                conversation.messages.some(
                  (existingMessage) => existingMessage.id === message.id,
                )
              ) {
                return conversation
              }

              return {
                ...conversation,
                messages: [...conversation.messages, message],
              }
            }),
          )
        } catch (error) {
          showToast(
            error?.message || 'No se pudo enviar el mensaje. Inténtalo de nuevo.',
          )
        }

        return
      }

      const message = {
        id: createId('msg'),
        senderId: currentUser.id,
        text,
        sentAt: new Date().toISOString(),
        status: 'sent',
      }

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, messages: [...conversation.messages, message] }
            : conversation,
        ),
      )
    },
    [currentUser.id, remoteUserId, showToast],
  )

  const sendAudioMessage = useCallback(
    async (conversationId, { file, durationMs = 0 } = {}) => {
      if (!conversationId || !file) return false

      const audioDurationMs = Math.max(0, Math.round(Number(durationMs) || 0))

      if (remoteUserId) {
        try {
          const audioUrl = await uploadChatAudio(
            remoteUserId,
            conversationId,
            file,
          )
          const row = await createAudioMessage(conversationId, remoteUserId, {
            audioUrl,
            durationMs: audioDurationMs,
          })
          const message = mapMessage(row)

          setConversations((previous) =>
            previous.map((conversation) => {
              if (conversation.id !== conversationId) return conversation
              if (
                conversation.messages.some(
                  (existingMessage) => existingMessage.id === message.id,
                )
              ) {
                return conversation
              }

              return {
                ...conversation,
                messages: [...conversation.messages, message],
              }
            }),
          )

          return true
        } catch (error) {
          showToast(
            error?.message ||
              'No se pudo enviar la nota de voz. Inténtalo de nuevo.',
          )
          return false
        }
      }

      const message = {
        id: createId('msg'),
        senderId: currentUser.id,
        text: 'Nota de voz',
        kind: 'audio',
        attachmentUrl: URL.createObjectURL(file),
        audioDurationMs,
        sentAt: new Date().toISOString(),
        status: 'sent',
      }

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, messages: [...conversation.messages, message] }
            : conversation,
        ),
      )

      return true
    },
    [currentUser.id, remoteUserId, showToast],
  )

  const sendNudge = useCallback(
    async (conversationId) => {
      if (!conversationId) return false

      if (Date.now() - lastNudgeSentAtRef.current < 5000) {
        showToast('Espera unos segundos antes de enviar otro zumbido.')
        return false
      }

      if (remoteUserId) {
        try {
          const row = await sendNudgeMessage(conversationId, remoteUserId)
          lastNudgeSentAtRef.current = Date.now()
          const message = mapMessage(row)

          setConversations((previous) =>
            previous.map((conversation) => {
              if (conversation.id !== conversationId) return conversation
              if (
                conversation.messages.some(
                  (existingMessage) => existingMessage.id === message.id,
                )
              ) {
                return conversation
              }

              return {
                ...conversation,
                messages: [...conversation.messages, message],
              }
            }),
          )

          showToast('Zumbido enviado.')
          return true
        } catch (error) {
          showToast(error?.message || 'No se pudo enviar el zumbido.')
          return false
        }
      }

      const message = {
        id: createId('msg'),
        senderId: currentUser.id,
        text: 'Zumbido',
        kind: 'nudge',
        sentAt: new Date().toISOString(),
        status: 'sent',
      }

      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, messages: [...conversation.messages, message] }
            : conversation,
        ),
      )
      lastNudgeSentAtRef.current = Date.now()
      showToast('Zumbido enviado.')
      return true
    },
    [currentUser.id, remoteUserId, showToast],
  )

  const markChatRead = useCallback(
    (conversationId) => {
      if (!conversationId) return

      setConversations((previous) =>
        previous.map((conversation) => {
          if (conversation.id !== conversationId) return conversation

          let changed = false
          const messages = conversation.messages.map((message) => {
            if (
              message.senderId === currentUser.id ||
              message.status === 'read'
            ) {
              return message
            }

            changed = true
            return { ...message, status: 'read' }
          })

          return changed ? { ...conversation, messages } : conversation
        }),
      )

      if (!remoteUserId) return
      markConversationRead(conversationId).catch(() => {})
    },
    [currentUser.id, remoteUserId],
  )

  const deleteConversation = useCallback(
    async (conversationId) => {
      const conversation = conversations.find(
        (item) => item.id === conversationId,
      )

      if (!conversation) return

      if (remoteUserId) {
        if (
          conversation.createdBy &&
          conversation.createdBy !== remoteUserId
        ) {
          showToast('Solo quien inició el chat puede eliminar la conversación.')
          return
        }

        try {
          await deleteConversationRow(conversationId)
        } catch (error) {
          showToast(
            error?.message || 'No se pudo eliminar la conversación.',
          )
          return
        }
      }

      const store = stores.find((item) => item.id === conversation.storeId)

      setConversations((previous) =>
        previous.filter((item) => item.id !== conversationId),
      )

      if (
        currentNavigationRef.current.activeConversationId === conversationId
      ) {
        goBack()
      }

      showToast(
        store
          ? `Conversación con ${store.name} eliminada`
          : 'Conversación eliminada',
      )
    },
    [conversations, goBack, remoteUserId, showToast, stores],
  )

  const toggleFollow = useCallback(
    (storeId) => {
      const wasFollowing = followedStoreIds.has(storeId)
      const store = stores.find((item) => item.id === storeId)

      setFollowedStoreIds((previous) => {
        const next = new Set(previous)

        if (wasFollowing) next.delete(storeId)
        else next.add(storeId)

        return next
      })

      showToast(
        wasFollowing
          ? `Dejaste de seguir a ${store?.name ?? 'la tienda'}`
          : `Ahora sigues a ${store?.name ?? 'la tienda'}`,
      )
    },
    [followedStoreIds, showToast, stores],
  )

  const hasChattedWithStore = useCallback(
    (storeId) =>
      conversations.some(
        (conversation) =>
          conversation.storeId === storeId &&
          conversation.messages.some(
            (message) => message.senderId === currentUser.id,
          ),
      ),
    [conversations, currentUser.id],
  )

  const hasReviewedStore = useCallback(
    (storeId) =>
      (reviewsByStore[storeId] ?? []).some(
        (review) => review.userId === currentUser.id,
      ),
    [reviewsByStore, currentUser.id],
  )

  const addReview = useCallback(
    (storeId, rating, rawComment) => {
      if (!hasChattedWithStore(storeId)) {
        showToast('Envía al menos un mensaje a la tienda para poder reseñar.')
        return false
      }

      const comment = rawComment.trim()
      if (!comment) {
        showToast('Escribe un comentario antes de publicar.')
        return false
      }

      const review = {
        id: createId('rev'),
        userId: currentUser.id,
        author: currentUser.nombre,
        rating: Number(rating),
        comment,
        createdAt: new Date().toISOString(),
      }

      setReviewsByStore((previous) => ({
        ...previous,
        [storeId]: [review, ...(previous[storeId] ?? [])],
      }))
      showToast('Tu reseña se publicó correctamente.')
      return true
    },
    [currentUser, hasChattedWithStore, showToast],
  )

  const addStatus = useCallback(
    async (payload) => {
      const draft =
        typeof payload === 'string' ? { text: payload } : payload ?? {}
      const text = String(draft.text ?? '').trim()
      const mediaFile = draft.mediaFile ?? null
      const mediaType =
        draft.mediaType === 'video'
          ? 'video'
          : draft.mediaType === 'image'
            ? 'image'
            : mediaFile
              ? String(mediaFile.type).startsWith('video/')
                ? 'video'
                : 'image'
              : 'text'
      const videoDurationMs =
        Number.isFinite(Number(draft.videoDurationMs)) &&
        Number(draft.videoDurationMs) > 0
          ? Number(draft.videoDurationMs)
          : null
      const bgColor = normalizeStatusBackground(
        draft.bgColor ?? DEFAULT_STATUS_BG_COLOR,
      )
      const accent = /^#[0-9a-fA-F]{6}$/.test(String(draft.accent ?? ''))
        ? String(draft.accent)
        : '#0b6fd1'

      if (mediaType === 'text' && !text) {
        showToast('Escribe algo antes de publicar tu estado.')
        return false
      }

      if (mediaType !== 'text' && !mediaFile) {
        showToast('Adjunta la foto o el vídeo de tu estado.')
        return false
      }

      if (remoteUserId) {
        try {
          const mediaUrl = mediaFile
            ? await uploadStatusMedia(remoteUserId, mediaFile)
            : ''
          const status = await createStatus(remoteUserId, {
            text,
            mediaUrl,
            mediaType,
            videoDurationMs,
            bgColor,
            accent,
          })

          if (status) {
            setStatuses((previous) =>
              previous.some((item) => item.id === status.id)
                ? previous
                : [status, ...previous],
            )
          }

          showToast('Tu estado se publicó correctamente.')
          return true
        } catch (error) {
          const message = String(error?.message ?? '')
          const networkError =
            /failed to fetch|fetch failed|load failed|network request failed/i.test(
              message,
            )

          showToast(
            networkError
              ? 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'
              : message || 'No se pudo publicar tu estado.',
          )
          return false
        }
      }

      const localUrl = mediaFile ? URL.createObjectURL(mediaFile) : ''
      const status = {
        id: createId('status'),
        userId: currentUser.id,
        author: currentUser.nombre,
        name: currentUser.nombre,
        emoji: '🙂',
        accent,
        bgColor,
        mediaType,
        image: mediaType === 'image' ? localUrl : null,
        video: mediaType === 'video' ? localUrl : null,
        videoDurationMs,
        text,
        createdAt: new Date().toISOString(),
      }

      setStatuses((previous) => [status, ...previous])
      showToast('Tu estado se publicó correctamente.')
      return true
    },
    [currentUser, remoteUserId, showToast],
  )

  const value = {
    activeConversationId,
    activeTab,
    addReview,
    addStatus,
    addStatusComment,
    closePanel,
    closeQuickStatus,
    closeSearch,
    closeStoreProfile,
    conversations,
    createContactChat,
    currentUser,
    deleteConversation,
    deleteStatus,
    dismissNudgeNotice,
    dismissToast,
    followedStoreIds,
    getStatusComments,
    getStatusReactions,
    getStatusViewers,
    goBack,
    hasChattedWithStore,
    hasReviewedStore,
    markChatRead,
    markStatusViewed,
    nudgeNotice,
    nudgesEnabled,
    openChatForStore,
    openPanel,
    openQuickStatus,
    openSearch,
    openStoreProfile,
    panel,
    quickStatusId,
    reactToStatus,
    reviewsByStore,
    removeSignature,
    restrictedCarouselAuthorIds,
    saveSignature,
    searchOpen,
    seenStatusIds,
    selectConversation,
    selectTab,
    selectTheme,
    selectedStoreId,
    sendAudioMessage,
    sendMessage,
    sendNudge,
    shareStatusesInCarousels,
    showActiveUsers,
    showStatusSlider,
    showToast,
    signature,
    statuses,
    stores,
    themeId,
    toast,
    toggleActiveUsers,
    toggleCarouselRestriction,
    toggleFollow,
    toggleNudges,
    toggleShareStatuses,
    toggleStatusSlider,
    updateProfile,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
