import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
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
import { INITIAL_CONVERSATIONS } from '../data/conversations'
import { INITIAL_REVIEWS } from '../data/reviews'
import { INITIAL_STATUSES } from '../data/statuses'
import { STORES } from '../data/stores'
import {
  deleteConversationRow,
  fetchDirectConversations,
  mapMessage,
  mapProfileToContact,
  markConversationDelivered,
  markConversationRead,
  sendTextMessage,
  startDirectConversation,
  subscribeToMessages,
  unsubscribeFromMessages,
} from '../services/messaging'
import { fetchContacts } from '../services/social'
import { normalizeText } from '../utils/format'
import { AppContext } from './AppContext'
import { useAuth } from './auth'

function createId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }

  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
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
  const [statuses, setStatuses] = useState(INITIAL_STATUSES)
  const [showStatusSlider, setShowStatusSlider] = useState(true)
  const [showActiveUsers, setShowActiveUsers] = useState(true)
  const [shareStatusesInCarousels, setShareStatusesInCarousels] = useState(true)
  const [restrictedCarouselAuthorIds, setRestrictedCarouselAuthorIds] =
    useState(() => new Set())
  const [panel, setPanel] = useState(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [quickStatusId, setQuickStatusId] = useState(null)
  const [toast, setToast] = useState(null)

  const currentNavigationRef = useRef(BASE_NAVIGATION)
  const pendingTabRef = useRef(null)
  const remoteConversationIdsRef = useRef(new Set())

  useEffect(() => {
    remoteConversationIdsRef.current = new Set(
      conversations.map((conversation) => conversation.id),
    )
  }, [conversations])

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
    })

    return () => unsubscribeFromMessages(channel)
  }, [reloadRemoteChats, remoteUserId])

  const selectTab = useCallback(
    (tab) => {
      const nextTab =
        tab === 'stores' ? 'stores' : tab === 'status' ? 'status' : 'chats'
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
        activeTab: 'chats',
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

  const openQuickStatus = useCallback(
    (status) => {
      const statusId = typeof status === 'string' ? status : status?.id
      if (!statusId) return

      navigateTo({
        ...currentNavigationRef.current,
        quickStatusId: statusId,
      })
    },
    [navigateTo],
  )

  const closeQuickStatus = useCallback(() => {
    if (currentNavigationRef.current.quickStatusId) goBack()
  }, [goBack])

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
          showToast(
            error?.message || 'No se pudo abrir la conversación.',
          )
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

  const markChatRead = useCallback(
    (conversationId) => {
      if (!remoteUserId || !conversationId) return
      markConversationRead(conversationId).catch(() => {})
    },
    [remoteUserId],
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
    (rawText) => {
      const text = rawText.trim()

      if (!text) {
        showToast('Escribe algo antes de publicar tu estado.')
        return false
      }

      const status = {
        id: createId('status'),
        userId: currentUser.id,
        author: currentUser.nombre,
        emoji: '🙂',
        accent: '#0b6fd1',
        text,
        createdAt: new Date().toISOString(),
      }

      setStatuses((previous) => [status, ...previous])
      showToast('Tu estado se publicó correctamente.')
      return true
    },
    [currentUser, showToast],
  )

  const value = {
    activeConversationId,
    activeTab,
    addReview,
    addStatus,
    closePanel,
    closeQuickStatus,
    closeSearch,
    closeStoreProfile,
    conversations,
    createContactChat,
    currentUser,
    deleteConversation,
    dismissToast,
    followedStoreIds,
    goBack,
    hasChattedWithStore,
    hasReviewedStore,
    markChatRead,
    openChatForStore,
    openPanel,
    openQuickStatus,
    openSearch,
    openStoreProfile,
    panel,
    quickStatusId,
    reviewsByStore,
    removeSignature,
    restrictedCarouselAuthorIds,
    saveSignature,
    searchOpen,
    selectConversation,
    selectTab,
    selectTheme,
    selectedStoreId,
    sendMessage,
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
    toggleShareStatuses,
    toggleStatusSlider,
    updateProfile,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
