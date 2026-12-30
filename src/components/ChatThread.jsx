import {
  Fragment,
  lazy,
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Capacitor } from '@capacitor/core'
import {
  Camera as CameraPlugin,
  CameraDirection,
  EncodingType,
  MediaType,
  MediaTypeSelection,
} from '@capacitor/camera'
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  BellRing,
  BookmarkPlus,
  Camera,
  Copy,
  EllipsisVertical,
  ExternalLink,
  FileAudio,
  FileText,
  Forward,
  Images,
  Link2,
  ListChecks,
  Loader2,
  MapPin,
  Mic,
  Palette,
  Paperclip,
  Plus,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Smile,
  Square,
  Sticker,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useBackOverlay } from '../hooks/useBackOverlay'
import useChatActivity from '../hooks/useChatActivity'
import useVoiceRecorder from '../hooks/useVoiceRecorder'
import { getChatBackground } from '../config/chatBackgrounds'
import { MESSAGE_REACTIONS } from '../config/messageReactions'
import { readChatMediaBlob } from '../services/chatMediaCache'
import {
  canPickChatGalleryNatively,
  pickChatGalleryMedia,
} from '../services/chatGallery'
import {
  getStickerFile,
  prepareStickerFile,
  saveSavedSticker,
} from '../services/stickerStore'
import { formatAudioTime } from '../utils/audio'
import { extractClipboardImageFiles } from '../utils/clipboardImages'
import {
  PRESENCE_LABELS,
  collapseAlbumMessages,
  connectionForStore,
  groupMessagesByDay,
  isVideoMessage,
  messagePreview,
  normalizeChatMessage,
  resolvePresence,
} from '../utils/chat'
import { framingStyle, resolveFraming } from '../utils/framing'
import { formatTime, normalizeText } from '../utils/format'
import { copyToClipboard } from '../utils/media'
import { presenceStateLongLabel } from '../utils/presence'
import { normalizeMediaQuality } from '../utils/chatMediaQuality'
import {
  MAX_GALLERY_SELECTION,
  yieldToMainThread,
} from '../utils/mediaGallery'
import { isAbortError, isBrowserOnline } from '../utils/network'
import { isStatusActive } from '../utils/status'
import AudioMessagePlayer from './AudioMessagePlayer'
import ChatBackgroundArt from './ChatBackgroundArt'
import ChatMediaPreview from './ChatMediaPreview'
import ChatMediaTile from './ChatMediaTile'
import ContactAvatar from './ContactAvatar'
import MessageBubble from './MessageBubble'
import MessagePreview from './MessagePreview'
import MessageReactionPicker from './MessageReactionPicker'
import Sheet from './Sheet'

const loadStickerPanel = () => import('./StickerPanel')
const ChatBackgroundSheet = lazy(() => import('./ChatBackgroundSheet'))
const ForwardSheet = lazy(() => import('./ForwardSheet'))
const ImageLightbox = lazy(() => import('./ImageLightbox'))
const StatusQuickView = lazy(() => import('./StatusQuickView'))
const StickerPanel = lazy(loadStickerPanel)

// Ventana visible inicial de mensajes: los más antiguos se cargan al pedirlo.
const MESSAGE_PAGE_SIZE = 40

// Caja de texto adaptativa estilo WhatsApp: una línea como mínimo y hasta
// cinco líneas visibles; a partir de ahí se desplaza por dentro.
const COMPOSER_MIN_HEIGHT = 46
const COMPOSER_MAX_HEIGHT = 134

function fitComposerInput(input) {
  if (!input) return

  input.style.height = 'auto'
  const minHeight =
    Number.parseFloat(window.getComputedStyle(input).minHeight) ||
    COMPOSER_MIN_HEIGHT
  const borderHeight = Math.max(0, input.offsetHeight - input.clientHeight)
  const contentHeight = input.scrollHeight + borderHeight
  const nextHeight = Math.min(
    Math.max(contentHeight, minHeight),
    COMPOSER_MAX_HEIGHT,
  )

  input.style.height = `${nextHeight}px`
  input.style.overflowY = contentHeight > COMPOSER_MAX_HEIGHT ? 'auto' : 'hidden'
}

// Zonas de lectura al final del hilo para decidir si un mensaje entrante debe
// arrastrar el scroll o quedarse como indicador de mensajes nuevos.
const BOTTOM_ZONE_PX = 24
const NEAR_BOTTOM_ZONE_PX = 100

function isStickerMessage(message) {
  return message?.kind === 'image' && message?.statusMeta?.mediaType === 'sticker'
}

/** Obtiene el archivo real de un sticker del chat, desde caché local o red. */
async function readStickerMessageBlob(message) {
  const url = String(message?.attachmentUrl ?? '').trim()
  if (!url) throw new Error('Este sticker no tiene archivo disponible.')

  if (url.startsWith('blob:') || url.startsWith('data:')) {
    const response = await fetch(url)
    if (!response.ok) throw new Error('No se pudo leer el sticker.')
    return response.blob()
  }

  const cached = await readChatMediaBlob(url)
  if (cached) return cached

  if (!isBrowserOnline()) {
    throw new Error(
      'Sin conexión. Abre el sticker con internet para poder guardarlo.',
    )
  }

  const response = await fetch(url, { mode: 'cors', credentials: 'omit' })
  if (!response.ok) throw new Error('No se pudo descargar el sticker.')
  return response.blob()
}

function vetoedBody(message) {
  if (message.kind === 'audio') return 'Nota de voz'
  if (isStickerMessage(message)) return 'Sticker'
  if (message.kind === 'image') return 'Foto'
  if (message.kind === 'nudge') return 'Zumbido'
  return messagePreview(message)
}

/** Texto legible de un mensaje para la búsqueda y los resultados. */
function mediaCaptionText(message) {
  const text = String(message?.text ?? '').trim()
  if (!text || text === 'Foto' || text === 'Vídeo' || text === 'Video') {
    return ''
  }
  return text
}

/**
 * Texto que se copia de un mensaje. Las notas de voz, zumbidos y stickers no
 * tienen texto; en fotos, vídeos, archivos y álbumes se copia su pie.
 */
function messageCopyText(rawMessage) {
  if (!rawMessage) return ''

  const message = normalizeChatMessage(rawMessage)
  const kind = message.kind ?? 'text'
  const rawText = String(message.text ?? '').trim()

  if (kind === 'audio' || kind === 'nudge') return ''

  if (Array.isArray(message.albumItems) && message.albumItems.length > 1) {
    return message.albumItems
      .filter(
        (item) =>
          !(item.kind === 'image' && item.statusMeta?.mediaType === 'sticker'),
      )
      .map((item) => mediaCaptionText(item))
      .filter(Boolean)
      .join('\n')
  }

  if (isStickerMessage(message)) return ''

  if (kind === 'image' || isVideoMessage(message) || kind === 'file') {
    return mediaCaptionText(message)
  }

  if (!rawText) return ''

  return rawText
}

const MEDIA_TAB_OPTIONS = [
  { id: 'multimedia', label: 'Multimedia', Icon: Images },
  { id: 'archivos', label: 'Archivos', Icon: FileText },
  { id: 'enlaces', label: 'Enlaces', Icon: Link2 },
]

const MESSAGE_LINK_PATTERN = /https?:\/\/[^\s<>"']+/gi

function trimLinkPunctuation(value) {
  let url = String(value ?? '').trim()
  while (/[.,;:!?]$/.test(url)) url = url.slice(0, -1)
  while (
    url.endsWith(')') &&
    (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)
  ) {
    url = url.slice(0, -1)
  }
  return url
}

function extractMessageLinks(text) {
  const value = String(text ?? '')
  if (!value) return []

  const links = []
  const seen = new Set()
  for (const match of value.matchAll(MESSAGE_LINK_PATTERN)) {
    const url = trimLinkPunctuation(match[0])
    if (!url || seen.has(url)) continue
    seen.add(url)
    links.push(url)
  }
  return links
}

function fileKindLabel(fileName, mimeType) {
  const name = String(fileName ?? '').trim()
  const ext = name.includes('.') ? name.split('.').pop().trim().toUpperCase() : ''
  if (ext && ext.length <= 6) return ext
  const subtype = String(mimeType ?? '')
    .split('/')
    .pop()
    ?.split(';')[0]
    ?.trim()
    .toUpperCase()
  return subtype || 'ARCHIVO'
}

function searchMessageText(message) {
  if (message.kind === 'audio') return 'Nota de voz'
  if (isStickerMessage(message)) return `Sticker ${message.statusMeta?.stickerLabel ?? ''}`
  if (message.kind === 'image') return 'Foto'
  if (message.kind === 'nudge') return 'Zumbido'
  if (message.kind === 'file') return messagePreview(message)
  return String(message.text ?? '')
}

function searchableMessageText(message, ...extra) {
  return normalizeText(
    [searchMessageText(message), message.kind ?? '', ...extra].join(' '),
  )
}

const EMOJI_CATEGORIES = [
  { id: 'all', label: 'Todos', icon: '✨' },
  { id: 0, label: 'Caritas y emociones', icon: '😀' },
  { id: 1, label: 'Personas y cuerpo', icon: '👋' },
  { id: 3, label: 'Animales y naturaleza', icon: '🐶' },
  { id: 4, label: 'Comida y bebida', icon: '🍔' },
  { id: 5, label: 'Viajes y lugares', icon: '✈️' },
  { id: 6, label: 'Actividades', icon: '⚽' },
  { id: 7, label: 'Objetos', icon: '💡' },
  { id: 8, label: 'Símbolos', icon: '❤️' },
  { id: 9, label: 'Banderas', icon: '🏳️' },
]

let emojiCatalogPromise = null

/** Carga el catálogo completo de emojis Unicode en español, una sola vez. */
function loadEmojiCatalog() {
  if (!emojiCatalogPromise) {
    emojiCatalogPromise = import('emojibase-data/es/data.json')
      .then((module) => {
        const rows = Array.isArray(module.default) ? module.default : []
        return rows
          .filter(
            (item) =>
              item?.emoji &&
              Number.isFinite(item.group) &&
              item.group !== 2 &&
              Number.isFinite(item.version) &&
              item.version <= 16,
          )
          .map((item) => ({
            id: item.hexcode || item.emoji,
            emoji: item.emoji,
            group: item.group,
            order: Number.isFinite(item.order) ? item.order : 0,
            label: item.label || item.emoji,
            search: normalizeText(
              `${item.label || ''} ${
                Array.isArray(item.tags) ? item.tags.join(' ') : ''
              }`,
            ),
          }))
          .sort(
            (first, second) =>
              first.group - second.group || first.order - second.order,
          )
      })
      .catch((error) => {
        emojiCatalogPromise = null
        throw error
      })
  }

  return emojiCatalogPromise
}

/**
 * Selector completo de emojis, aislado en un componente memorizado: insertar
 * emojis solo actualiza el borrador y no vuelve a reconciliar la cuadrícula.
 */
const QuickEmojiPanel = memo(function QuickEmojiPanel({
  panelRef,
  onPick,
  onClose,
}) {
  const [catalog, setCatalog] = useState(null)
  const [loadError, setLoadError] = useState(false)
  const [activeCategory, setActiveCategory] = useState('all')
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const normalizedQuery = normalizeText(deferredQuery)
  const searching = normalizedQuery.length > 0

  useEffect(() => {
    let active = true

    loadEmojiCatalog()
      .then((items) => {
        if (!active) return
        setCatalog(items)
      })
      .catch(() => {
        if (!active) return
        setLoadError(true)
      })

    return () => {
      active = false
    }
  }, [])

  const visibleEmojis = useMemo(() => {
    if (!catalog) return []
    if (normalizedQuery) {
      return catalog.filter((item) => item.search.includes(normalizedQuery))
    }
    if (activeCategory === 'all') return catalog
    return catalog.filter((item) => item.group === activeCategory)
  }, [activeCategory, catalog, normalizedQuery])

  return (
    <div
      ref={panelRef}
      id="chat-emojis"
      className="composer__emoji-pop"
      role="dialog"
      aria-label="Selector de emojis"
    >
      <div className="composer__emoji-head">
        <span>Emojis</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar selector de emojis"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="composer__emoji-search">
        <Search size={14} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar emoji…"
          aria-label="Buscar emojis"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div
        className="composer__emoji-tabs"
        role="tablist"
        aria-label="Categorías de emojis"
      >
        {EMOJI_CATEGORIES.map((category) => (
          <button
            key={category.id}
            type="button"
            role="tab"
            aria-selected={!searching && activeCategory === category.id}
            className={`composer__emoji-tab ${
              !searching && activeCategory === category.id ? 'is-active' : ''
            }`.trim()}
            onClick={() => {
              setQuery('')
              setActiveCategory(category.id)
            }}
            aria-label={category.label}
            title={category.label}
          >
            {category.icon}
          </button>
        ))}
      </div>
      <div className="composer__emoji-scroll">
        {visibleEmojis.length > 0 ? (
          <div className="composer__emoji-grid">
            {visibleEmojis.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onPick(item.emoji)}
                aria-label={`Insertar ${item.label}`}
                title={item.label}
              >
                {item.emoji}
              </button>
            ))}
          </div>
        ) : (
          <div className="composer__emoji-state">
            {loadError
              ? 'No se pudieron cargar los emojis.'
              : catalog
                ? 'No hay emojis con esa búsqueda.'
                : 'Cargando emojis…'}
          </div>
        )}
      </div>
    </div>
  )
})

/**
 * Lista de burbujas memorizada: escribir o insertar emojis en el compositor no
 * recorre ni reconcilia el historial de mensajes en teléfonos de gama baja.
 */
function ThreadMessageGroups({
  messageGroups,
  initialMessageIds,
  currentUserId,
  senderName,
  messagesById,
  highlightedMessageId,
  selectionMode,
  selectedMessageIds,
  onStartSelection,
  onToggleSelect,
  onOpenActions,
  onOpenMedia,
  onOpenStatus,
  onJumpToMessage,
  onReply,
  onForward,
  onReact,
}) {
  return messageGroups.map((group) => (
    <Fragment key={group.key}>
      <div
        className="thread-day"
        role="separator"
        aria-label={`Mensajes del ${group.label}`}
      >
        <span>{group.label}</span>
      </div>
      {group.messages.map((message) => (
        <MessageBubble
          key={message.id}
          message={message}
          disableEntryAnimation={initialMessageIds.has(message.id)}
          isOwn={message.senderId === currentUserId}
          senderName={senderName}
          currentUserId={currentUserId}
          replyTo={
            message.replyToId
              ? (messagesById.get(message.replyToId) ?? null)
              : null
          }
          highlighted={highlightedMessageId === message.id}
          selectionMode={selectionMode}
          selected={selectedMessageIds.has(message.id)}
          onStartSelection={onStartSelection}
          onToggleSelect={onToggleSelect}
          onOpenActions={onOpenActions}
          onOpenMedia={onOpenMedia}
          onOpenStatus={onOpenStatus}
          onJumpToMessage={onJumpToMessage}
          onReply={onReply}
          onForward={onForward}
          onReact={onReact}
        />
      ))}
    </Fragment>
  ))
}

function areMessageGroupsEqual(previous, next) {
  return (
    previous.messageGroups === next.messageGroups &&
    previous.initialMessageIds === next.initialMessageIds &&
    previous.currentUserId === next.currentUserId &&
    previous.senderName === next.senderName &&
    previous.messagesById === next.messagesById &&
    previous.highlightedMessageId === next.highlightedMessageId &&
    previous.selectionMode === next.selectionMode &&
    previous.selectedMessageIds === next.selectedMessageIds &&
    previous.onOpenStatus === next.onOpenStatus
  )
}

const MemoizedThreadMessageGroups = memo(
  ThreadMessageGroups,
  areMessageGroupsEqual,
)

const MEDIA_FORMAT_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
  mkv: 'video/x-matroska',
  ogv: 'video/ogg',
}

function isCaptureCancel(error) {
  const name = String(error?.name ?? '')
  const message = String(error?.message ?? error?.code ?? '').toLowerCase()
  return (
    name === 'AbortError' ||
    message.includes('cancel') ||
    message.includes('cancelad') ||
    message.includes('no picture') ||
    message.includes('no image')
  )
}

function captureErrorMessage(error, fallback) {
  const message = String(error?.message ?? error?.code ?? '')
  return message && message !== 'User cancelled photos app' ? message : fallback
}

/** Resuelve o cancela al instante la espera de un envío con AbortSignal. */
function waitForSendWithAbort(promise, signal) {
  if (!signal) return promise

  const createAbort = () => {
    const error = new Error('Envío cancelado.')
    error.name = 'AbortError'
    error.code = 'ABORT_ERR'
    return error
  }

  if (signal.aborted) return Promise.reject(createAbort())

  return new Promise((resolve, reject) => {
    function handleAbort() {
      reject(createAbort())
    }

    signal.addEventListener('abort', handleAbort, { once: true })
    Promise.resolve(promise).then(
      (value) => {
        signal.removeEventListener('abort', handleAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', handleAbort)
        reject(error)
      },
    )
  })
}

function mediaFileFromResult(result, fallbackKind = 'image') {
  return (async () => {
    const source =
      result?.webPath ||
      (result?.uri ? Capacitor.convertFileSrc(result.uri) : '')
    if (!source) throw new Error('No se pudo leer el archivo capturado.')

    let blob
    try {
      const response = await fetch(source)
      if (!response.ok) throw new Error('fetch failed')
      blob = await response.blob()
    } catch {
      if (!result?.uri || result.uri === source) throw new Error('No se pudo leer el archivo capturado.')
      const response = await fetch(Capacitor.convertFileSrc(result.uri))
      if (!response.ok) throw new Error('No se pudo leer el archivo capturado.')
      blob = await response.blob()
    }

    const format = String(result?.metadata?.format ?? '')
      .toLowerCase()
      .replace(/^\./, '')
    const blobType = String(blob.type ?? '').toLowerCase().split(';')[0].trim()
    const blobIsVideo = blobType.startsWith('video/')
    const blobIsImage = blobType.startsWith('image/')
    const isVideo =
      blobIsVideo ||
      (!blobIsImage &&
        (result?.type === MediaType.Video || fallbackKind === 'video'))
    const mimeType =
      blobIsVideo || blobIsImage
        ? blobType
        : MEDIA_FORMAT_TYPES[format] || (isVideo ? 'video/mp4' : 'image/jpeg')
    const extension =
      format && /^(jpg|jpeg|png|webp|gif|heic|heif|mp4|m4v|webm|mov|3gp|mkv|ogv)$/.test(format)
        ? format === 'jpeg'
          ? 'jpg'
          : format
        : mimeType === 'video/webm'
          ? 'webm'
          : mimeType === 'video/quicktime'
            ? 'mov'
            : mimeType === 'video/ogg'
              ? 'ogv'
              : mimeType === 'video/3gpp'
                ? '3gp'
                : mimeType === 'image/png'
                  ? 'png'
                  : mimeType === 'image/webp'
                    ? 'webp'
                    : mimeType === 'image/gif'
                      ? 'gif'
                      : isVideo
                        ? 'mp4'
                        : 'jpg'
    const stamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19)

    return new File(
      [blob],
      `fiun-${isVideo ? 'video' : 'foto'}-${stamp}.${extension}`,
      { type: mimeType, lastModified: Date.now() },
    )
  })()
}

let mediaItemSequence = 0

function nextMediaItemId() {
  mediaItemSequence += 1
  return `media-item-${Date.now()}-${mediaItemSequence}`
}

/** Valida una foto o vídeo local y corrige el tipo si viene vacío. */
function normalizeLocalMediaFile(file) {
  if (!file) return null

  let type = String(file.type ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()
  let mediaFile = file
  let kind = type.startsWith('video/')
    ? 'video'
    : type.startsWith('image/')
      ? 'image'
      : ''

  if (!kind) {
    const name = String(file.name ?? '').toLowerCase()
    const extension = name.includes('.') ? name.split('.').pop() : ''
    const guessed = MEDIA_FORMAT_TYPES[extension] ?? ''
    if (guessed) {
      type = guessed
      kind = type.startsWith('video/') ? 'video' : 'image'
      mediaFile = new File([file], file.name || `fiun-${kind}`, {
        type,
        lastModified: file.lastModified || Date.now(),
      })
    }
  }

  if (!kind) return null
  return { mediaFile, kind }
}

function createLocalMediaItem(file, { resolution = '' } = {}) {
  const normalized = normalizeLocalMediaFile(file)
  if (!normalized) return null

  return {
    id: nextMediaItemId(),
    file: normalized.mediaFile,
    kind: normalized.kind,
    size: Math.max(0, Number(normalized.mediaFile.size) || 0),
    resolution,
    name:
      normalized.mediaFile.name ||
      (normalized.kind === 'video' ? 'Vídeo' : 'Foto'),
  }
}

/**
 * Convierte un resultado de la galería nativa en un elemento ligero: no lee
 * el archivo todavía. Solo guarda la ruta y la miniatura nativa (si existe);
 * el archivo pesado se materializa de uno en uno al enviar o encolar.
 */
function createNativeGalleryItem(result) {
  if (!result) return null

  const source = String(
    result.webPath ||
      (result.uri ? Capacitor.convertFileSrc(result.uri) : '') ||
      '',
  ).trim()
  if (!source) return null

  const format = String(result?.metadata?.format ?? '')
    .toLowerCase()
    .replace(/^\./, '')
  const guessed = MEDIA_FORMAT_TYPES[format] ?? ''
  const kind =
    result.type === MediaType.Video || guessed.startsWith('video/')
      ? 'video'
      : 'image'
  const rawThumbnail = String(result?.thumbnail ?? '').trim()
  const thumbnailUrl = rawThumbnail
    ? rawThumbnail.startsWith('data:')
      ? rawThumbnail
      : `data:image/jpeg;base64,${rawThumbnail}`
    : ''

  return {
    id: nextMediaItemId(),
    nativeItem: result,
    sourceUrl: source,
    kind,
    size: Math.max(0, Number(result?.metadata?.size) || 0),
    resolution: result?.metadata?.resolution ?? '',
    thumbnailUrl,
    name: kind === 'video' ? 'Vídeo' : 'Foto',
  }
}

export default function ChatThread({ conversation, store, onBack }) {
  const {
    ackChatFocus,
    acceptFollowFromStore,
    acceptFollowRequest,
    blockContact,
    chatDecorations,
    chatFocus,
    clearConversationMessages,
    currentUser,
    deleteMessages,
    deleteMessagesForEveryone,
    forwardMessage,
    followStates,
    markChatRead,
    mutedConversationIds,
    openChatForStore,
    reactToMessage,
    rejectFollowRequest,
    remoteChatsEnabled,
    statuses,
    sendAudioMessage,
    sendImageMessage,
    sendMessage,
    sendNudge,
    sendStickerMessage,
    sendVideoMessage,
    showToast,
    toggleConversationMute,
  } = useApp()
  const [draft, setDraft] = useState('')
  const [preview, setPreview] = useState(null)
  const [viewerMessageId, setViewerMessageId] = useState(null)
  const [openedStatusId, setOpenedStatusId] = useState(null)
  const [vetoedOpen, setVetoedOpen] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [stickerOpen, setStickerOpen] = useState(false)
  const [stickerClosing, setStickerClosing] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false)
  const [capturingMedia, setCapturingMedia] = useState(false)
  const [mediaPreview, setMediaPreview] = useState(null)
  const [sendingPreview, setSendingPreview] = useState(false)
  const [previewFailed, setPreviewFailed] = useState(false)
  const [sendProgress, setSendProgress] = useState(null)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [locating, setLocating] = useState(false)
  const [replyTarget, setReplyTarget] = useState(null)
  const [actionsMessage, setActionsMessage] = useState(null)
  const [savingSticker, setSavingSticker] = useState(false)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedMessageIds, setSelectedMessageIds] = useState(
    () => new Set(),
  )
  const [selectionReaction, setSelectionReaction] = useState(null)
  const [deletingSelected, setDeletingSelected] = useState(false)
  const [forwardTarget, setForwardTarget] = useState(null)
  const [highlightedMessageId, setHighlightedMessageId] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [mediaOpen, setMediaOpen] = useState(false)
  const [mediaTab, setMediaTab] = useState('multimedia')
  const [customizeOpen, setCustomizeOpen] = useState(false)
  const [confirmAction, setConfirmAction] = useState(null)
  const [newIncomingCount, setNewIncomingCount] = useState(0)
  const newIncomingCountRef = useRef(0)
  const [messageWindow, setMessageWindow] = useState(MESSAGE_PAGE_SIZE)
  const bodyRef = useRef(null)
  const inputRef = useRef(null)
  const draftRef = useRef('')
  const cursorRef = useRef(null)
  const pendingCursorRef = useRef(null)
  const emojiButtonRef = useRef(null)
  const imageInputRef = useRef(null)
  const photoCaptureInputRef = useRef(null)
  const videoCaptureInputRef = useRef(null)
  const galleryInputRef = useRef(null)
  const cameraWrapRef = useRef(null)
  const cameraBusyRef = useRef(false)
  const pastingStickerRef = useRef(false)
  const mediaPreviewRef = useRef(null)
  const previewAbortRef = useRef(null)
  const previewSendTokenRef = useRef(0)
  const previewCloseRequestedRef = useRef(false)
  const emojiPanelRef = useRef(null)
  const stickerPanelRef = useRef(null)
  const stickerCloseTimerRef = useRef(0)
  const toolsPanelRef = useRef(null)
  const toolsButtonRef = useRef(null)
  const menuRef = useRef(null)
  const menuButtonRef = useRef(null)
  const threadSearchRef = useRef(null)
  const cameraMenuRef = useRef(null)
  const selectBarRef = useRef(null)
  const searchInputRef = useRef(null)
  const highlightTimerRef = useRef(0)
  const pinnedToBottomRef = useRef(true)
  const olderScrollAdjustRef = useRef(null)
  const lastRenderedSignatureRef = useRef('')
  const resizeObserverRef = useRef(null)
  const [initialMessageIds] = useState(
    () => new Set(conversation.messages.map((message) => message.id)),
  )
  const statusesRef = useRef(statuses)
  useLayoutEffect(() => {
    statusesRef.current = statuses
  }, [statuses])
  // Solo se muestran publicaciones vigentes: las caducadas no deben aparecer
  // en las barras de progreso ni al deslizar entre los estados del autor.
  const activeStatuses = useMemo(
    () => (statuses ?? []).filter((status) => isStatusActive(status)),
    [statuses],
  )
  const openedStatus = useMemo(
    () =>
      activeStatuses.find((status) => status.id === openedStatusId) ?? null,
    [activeStatuses, openedStatusId],
  )

  const dismissStickerPanel = useCallback(() => {
    window.clearTimeout(stickerCloseTimerRef.current)
    setStickerOpen(false)
    setStickerClosing(false)
  }, [])

  // Salida ágil con transform/opacidad: primero se anima el panel y 150 ms
  // después se desmonta para no dejar animaciones corriendo en la cuadrícula.
  const closeStickerPanel = useCallback(() => {
    window.clearTimeout(stickerCloseTimerRef.current)
    setStickerClosing(true)
    stickerCloseTimerRef.current = window.setTimeout(() => {
      setStickerOpen(false)
      setStickerClosing(false)
    }, 150)
  }, [])

  const openStickerPanel = useCallback(() => {
    window.clearTimeout(stickerCloseTimerRef.current)
    setStickerClosing(false)
    setStickerOpen(true)
  }, [])

  // Precarga el chunk de stickers en tiempo libre para que abrir la ventana
  // desde "Opciones del chat" sea inmediato incluso en teléfonos de gama baja.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadStickerPanel().catch(() => {})
    }, 700)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(stickerCloseTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!toolsOpen) return
    loadStickerPanel().catch(() => {})
  }, [toolsOpen])

  const threadOverlayActive = Boolean(
    emojiOpen ||
      stickerOpen ||
      toolsOpen ||
      cameraMenuOpen ||
      menuOpen ||
      searchOpen ||
      selectionMode,
  )

  useBackOverlay(
    threadOverlayActive,
    () => {
      if (emojiOpen) {
        setEmojiOpen(false)
        return
      }
      if (stickerOpen) {
        closeStickerPanel()
        return
      }
      if (toolsOpen) {
        setToolsOpen(false)
        return
      }
      if (cameraMenuOpen) {
        setCameraMenuOpen(false)
        return
      }
      if (menuOpen) {
        setMenuOpen(false)
        return
      }
      if (searchOpen) {
        setSearchOpen(false)
        setSearchQuery('')
        return
      }
      if (selectionMode) {
        setSelectionMode(false)
        setSelectedMessageIds(new Set())
        setSelectionReaction(null)
      }
    },
    {
      kind: 'popover',
      getElement: () => {
        if (emojiOpen) return emojiPanelRef.current
        if (stickerOpen) return stickerPanelRef.current
        if (toolsOpen) return toolsPanelRef.current
        if (cameraMenuOpen) return cameraMenuRef.current
        if (menuOpen) return menuRef.current
        if (searchOpen) return threadSearchRef.current
        if (selectionMode) return selectBarRef.current
        return null
      },
    },
  )

  const hasDraft = Boolean(draft.trim())
  const isMuted = mutedConversationIds.has(conversation.id)
  const chatBackground = getChatBackground(
    chatDecorations[store.id]?.backgroundId,
  )

  const connection = connectionForStore(store, followStates)
  const connected = connection === 'accepted'
  const followState = followStates.get(store.id) ?? null
  const requestId = followState?.requestId ?? null
  const canAcceptRelation =
    connection === 'pending_in' ||
    (connection === 'rejected' && followState?.direction !== 'out')

  const {
    remoteActivity,
    setTypingActive,
    setRecordingActive,
  } = useChatActivity({
    conversationId: conversation.id,
    currentUserId: currentUser.id,
    peerId: store.id,
    enabled: connected,
  })

  useEffect(() => {
    setTypingActive(Boolean(draft.trim()))
  }, [draft, setTypingActive])

  const peerMessages = useMemo(
    () =>
      conversation.messages.filter(
        (message) => message.senderId !== currentUser.id,
      ),
    [conversation.messages, currentUser.id],
  )
  const vetoed = useMemo(
    () => (connected ? [] : peerMessages),
    [connected, peerMessages],
  )
  const visibleMessages = useMemo(
    () =>
      connected
        ? conversation.messages
        : conversation.messages.filter(
            (message) => message.senderId === currentUser.id,
          ),
    [connected, conversation.messages, currentUser.id],
  )
  const messagesById = useMemo(
    () => new Map(conversation.messages.map((message) => [message.id, message])),
    [conversation.messages],
  )
  const renderedMessages = useMemo(
    () =>
      visibleMessages.length > messageWindow
        ? visibleMessages.slice(-messageWindow)
        : visibleMessages,
    [messageWindow, visibleMessages],
  )
  const olderMessageCount = visibleMessages.length - renderedMessages.length
  const hasOlderMessages = olderMessageCount > 0
  const displayMessages = useMemo(
    () => collapseAlbumMessages(renderedMessages),
    [renderedMessages],
  )
  const albumCoverByMessageId = useMemo(() => {
    const map = new Map()

    for (const message of displayMessages) {
      if (!Array.isArray(message.albumItems) || message.albumItems.length < 2) {
        continue
      }
      for (const item of message.albumItems) {
        map.set(item.id, message.id)
      }
    }

    return map
  }, [displayMessages])
  const messageGroups = useMemo(
    () => groupMessagesByDay(displayMessages),
    [displayMessages],
  )
  const selectableMessageIds = useMemo(
    () => visibleMessages.map((message) => message.id),
    [visibleMessages],
  )
  const selectedCount = selectedMessageIds.size
  const selectedMessages = useMemo(
    () =>
      visibleMessages.filter((message) =>
        selectedMessageIds.has(message.id),
      ),
    [selectedMessageIds, visibleMessages],
  )
  const selectedCopyText = useMemo(
    () =>
      selectedMessages
        .map((message) => messageCopyText(message))
        .filter(Boolean)
        .join('\n'),
    [selectedMessages],
  )
  const selectedOwnCount = selectedMessages.filter(
    (message) =>
      message.senderId === currentUser.id &&
      !message.pending &&
      !message.failed,
  ).length
  const allSelectedAreOwn =
    selectedCount > 0 && selectedOwnCount === selectedMessages.length
  const canDeleteForEveryone = Boolean(
    remoteChatsEnabled && allSelectedAreOwn,
  )
  const deleteForEveryoneHint = !remoteChatsEnabled
    ? 'Solo disponible en chats sincronizados con tu cuenta.'
    : !allSelectedAreOwn
      ? 'Solo puedes eliminar para todos tus propios mensajes ya enviados.'
      : ''
  const allMessagesSelected =
    selectableMessageIds.length > 0 &&
    selectableMessageIds.every((id) => selectedMessageIds.has(id))
  const mediaMessages = useMemo(
    () =>
      visibleMessages.filter(
        (message) =>
          Boolean(message.attachmentUrl) &&
          (message.kind === 'image' || isVideoMessage(message)) &&
          message.statusMeta?.mediaType !== 'sticker',
      ),
    [visibleMessages],
  )
  const mediaItems = useMemo(
    () =>
      mediaMessages.map((message) => {
        const own = message.senderId === currentUser.id
        const video = isVideoMessage(message)

        return {
          id: message.id,
          kind: video ? 'video' : 'image',
          src: message.attachmentUrl,
          alt: video
            ? own
              ? 'Vídeo enviado'
              : `Vídeo enviado por ${store.name}`
            : own
              ? 'Foto enviada'
              : `Foto enviada por ${store.name}`,
          title: own ? 'Tú' : store.name,
          subtitle: formatTime(message.sentAt),
          message,
        }
      }),
    [currentUser.id, mediaMessages, store.name],
  )
  const voiceMessages = useMemo(
    () =>
      visibleMessages.filter(
        (message) => message.kind === 'audio' && message.attachmentUrl,
      ),
    [visibleMessages],
  )
  const fileMessages = useMemo(
    () =>
      visibleMessages.filter(
        (message) =>
          message.kind === 'file' &&
          !isVideoMessage(message) &&
          (message.attachmentUrl ||
            message.statusMeta?.fileName ||
            message.text),
      ),
    [visibleMessages],
  )
  const linkItems = useMemo(() => {
    const items = []

    for (const message of visibleMessages) {
      if (!message || message.kind === 'audio' || message.kind === 'nudge') {
        continue
      }
      const text = String(message.text ?? '')
      const links = extractMessageLinks(text)
      if (links.length === 0) continue

      links.forEach((url, index) => {
        let host = url
        try {
          host = new URL(url).hostname.replace(/^www\./i, '') || url
        } catch {
          // Si la URL no se puede analizar, se muestra completa.
        }
        const snippet =
          links.length === 1
            ? text
                .replace(url, ' ')
                .replace(/\s+([.,;:!?])/g, '$1')
                .replace(/\s+/g, ' ')
                .trim()
            : text.replace(/\s+/g, ' ').trim()
        items.push({
          id: `${message.id}:${index}`,
          url,
          host,
          snippet,
          message,
        })
      })
    }

    return items
  }, [visibleMessages])
  const multimediaCount = mediaItems.length + voiceMessages.length
  const mediaTabCounts = {
    multimedia: multimediaCount,
    archivos: fileMessages.length,
    enlaces: linkItems.length,
  }
  const searchResults = useMemo(() => {
    const query = normalizeText(searchQuery)
    if (!query) return []

    return [...visibleMessages]
      .reverse()
      .filter((message) =>
        searchableMessageText(
          message,
          message.senderId === currentUser.id ? 'tú' : store.name,
        ).includes(query),
      )
      .slice(0, 80)
  }, [currentUser.id, searchQuery, store.name, visibleMessages])
  const viewerIndex = mediaItems.findIndex(
    (item) => item.id === viewerMessageId,
  )
  const viewerItem = viewerIndex >= 0 ? mediaItems[viewerIndex] : null
  const viewerReaction =
    viewerItem?.message?.reactions?.find(
      (reaction) => reaction.userId === currentUser.id,
    )?.emoji ?? null
  const actionsReaction =
    actionsMessage?.reactions?.find(
      (reaction) => reaction.userId === currentUser.id,
    )?.emoji ?? null
  const selectionReactionMessage = selectionReaction?.messageId
    ? (visibleMessages.find(
        (message) => message.id === selectionReaction.messageId,
      ) ?? null)
    : null
  const selectionReactionEmoji =
    selectionReactionMessage?.reactions?.find(
      (reaction) => reaction.userId === currentUser.id,
    )?.emoji ?? null
  // Las reacciones solo acompañan cuando hay exactamente un mensaje
  // seleccionado; al sumar un segundo mensaje desaparecen de la pantalla.
  const selectionReactionAnchor =
    selectionMode &&
    !confirmAction &&
    !actionsMessage &&
    selectedCount === 1 &&
    selectionReactionMessage &&
    selectedMessageIds.has(selectionReactionMessage.id)
      ? selectionReaction.anchor
      : null

  const lockText =
    connection === 'pending_out'
      ? `Esperando que ${store.name} acepte tu solicitud.`
      : connection === 'pending_in'
        ? `${store.name} quiere seguirte.`
        : connection === 'rejected'
          ? followState?.direction === 'in'
            ? `Eliminaste la solicitud de ${store.name}.`
            : `${store.name} no aceptó tu solicitud.`
          : `Aún no sigues a ${store.name}.`

  const voice = useVoiceRecorder({
    onSend: async (file, durationMs) => {
      const replyToId = replyTarget?.id ?? null
      const sent = await sendAudioMessage(conversation.id, {
        file,
        durationMs,
        replyToId,
      })

      if (sent) setReplyTarget(null)
      return sent
    },
    onError: showToast,
  })

  const voiceActive = voice.status !== 'idle'

  useEffect(() => {
    setRecordingActive(voice.status === 'recording')
  }, [setRecordingActive, voice.status])

  useEffect(() => {
    if (!emojiOpen) return undefined

    function handlePointerDown(event) {
      if (emojiPanelRef.current?.contains(event.target)) return
      if (emojiButtonRef.current?.contains(event.target)) return
      if (toolsButtonRef.current?.contains(event.target)) return
      setEmojiOpen(false)
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') setEmojiOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [emojiOpen])

  useEffect(() => {
    if (!stickerOpen) return undefined

    function handlePointerDown(event) {
      if (stickerPanelRef.current?.contains(event.target)) return
      if (toolsButtonRef.current?.contains(event.target)) return
      closeStickerPanel()
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') closeStickerPanel()
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [stickerOpen, closeStickerPanel])

  useEffect(() => {
    if (!toolsOpen) return undefined

    function handlePointerDown(event) {
      if (toolsPanelRef.current?.contains(event.target)) return
      if (toolsButtonRef.current?.contains(event.target)) return
      setToolsOpen(false)
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') setToolsOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [toolsOpen])

  useEffect(() => {
    if (!cameraMenuOpen) return undefined

    function handlePointerDown(event) {
      if (cameraWrapRef.current?.contains(event.target)) return
      setCameraMenuOpen(false)
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') setCameraMenuOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [cameraMenuOpen])

  useEffect(() => {
    mediaPreviewRef.current = mediaPreview
  }, [mediaPreview])

  useEffect(() => {
    if (!menuOpen) return undefined

    function handlePointerDown(event) {
      if (menuRef.current?.contains(event.target)) return
      if (menuButtonRef.current?.contains(event.target)) return
      setMenuOpen(false)
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') setMenuOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!searchOpen) return undefined

    const frame = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus()
    })

    function handleKeyDown(event) {
      if (event.key !== 'Escape') return
      setSearchOpen(false)
      setSearchQuery('')
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [searchOpen])

  useEffect(() => {
    function markIfVisible() {
      if (!connected) return
      if (document.visibilityState !== 'visible') return
      if (
        !conversation.messages.some(
          (message) => message.senderId !== currentUser.id,
        )
      ) {
        return
      }

      markChatRead(conversation.id)
    }

    markIfVisible()
    document.addEventListener('visibilitychange', markIfVisible)
    window.addEventListener('focus', markIfVisible)

    return () => {
      document.removeEventListener('visibilitychange', markIfVisible)
      window.removeEventListener('focus', markIfVisible)
    }
  }, [
    connected,
    conversation.id,
    conversation.messages,
    currentUser.id,
    markChatRead,
  ])

  // Nuevos mensajes/zumbidos recibidos con este chat abierto:
  // - En el fondo o muy cerca del final: se mantiene el scroll abajo y no se
  //   muestra la flecha ni el contador.
  // - Leyendo historial más arriba: no se fuerza el scroll; solo se acumula el
  //   contador para que la persona decida bajar tocando la flecha.
  useEffect(() => {
    function handleIncoming(event) {
      const detail = event?.detail
      if (!detail || detail.conversationId !== conversation.id) return
      if (!detail.senderId || detail.senderId === currentUser.id) return
      const amount = Math.max(1, Number(detail.count) || 1)

      const body = bodyRef.current
      const distance = body
        ? Math.max(0, body.scrollHeight - body.scrollTop - body.clientHeight)
        : 0

      if (distance <= NEAR_BOTTOM_ZONE_PX) {
        pinnedToBottomRef.current = true
        if (newIncomingCountRef.current !== 0) {
          newIncomingCountRef.current = 0
          setNewIncomingCount(0)
        }
        return
      }

      pinnedToBottomRef.current = false
      const nextCount = Math.min(
        999,
        newIncomingCountRef.current + amount,
      )
      newIncomingCountRef.current = nextCount
      setNewIncomingCount(nextCount)
    }

    window.addEventListener('fiun:incoming-chat', handleIncoming)
    return () =>
      window.removeEventListener('fiun:incoming-chat', handleIncoming)
  }, [conversation.id, currentUser.id])

  // Coloca el hilo en el último mensaje antes de que el navegador pinte el
  // primer frame. Así no se ve la conversación arriba ni salta después.
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return

    const lastMessage = visibleMessages[visibleMessages.length - 1] ?? null
    const signature = `${conversation.id}:${visibleMessages.length}:${
      lastMessage?.id ?? ''
    }`
    const isInitial =
      !lastRenderedSignatureRef.current ||
      !lastRenderedSignatureRef.current.startsWith(`${conversation.id}:`)

    if (olderScrollAdjustRef.current) {
      const adjust = olderScrollAdjustRef.current
      olderScrollAdjustRef.current = null
      body.scrollTop =
        adjust.previousTop + (body.scrollHeight - adjust.previousHeight)
      lastRenderedSignatureRef.current = signature
      return
    }

    if (isInitial) {
      pinnedToBottomRef.current = true
      scrollBodyToBottom(body)
      lastRenderedSignatureRef.current = signature
      return
    }

    if (signature !== lastRenderedSignatureRef.current) {
      const lastIsOwn = lastMessage?.senderId === currentUser.id
      if (pinnedToBottomRef.current || lastIsOwn) {
        pinnedToBottomRef.current = true
        scrollBodyToBottom(body)
      }
      lastRenderedSignatureRef.current = signature
    }
  }, [conversation.id, currentUser.id, messageWindow, visibleMessages])

  // Si el chat se abrió desde una notificación, reacción o zumbido, lleva el
  // scroll directo al mensaje/evento reciente y lo resalta sin animación lenta.
  useLayoutEffect(() => {
    if (!chatFocus || chatFocus.conversationId !== conversation.id) return

    const body = bodyRef.current
    if (!body) return

    const focusMessageId = chatFocus.messageId
    if (!focusMessageId) {
      pinnedToBottomRef.current = true
      scrollBodyToBottom(body)
      ackChatFocus?.(chatFocus.id)
      return
    }

    const index = visibleMessages.findIndex(
      (message) => message.id === focusMessageId,
    )

    if (index >= 0) {
      const positionFromEnd = visibleMessages.length - index
      if (positionFromEnd > messageWindow) {
        window.requestAnimationFrame(() => setMessageWindow(positionFromEnd))
        return
      }
    }

    const focusCoverId =
      albumCoverByMessageId.get(focusMessageId) ?? focusMessageId
    const target = document.getElementById(`message-${focusCoverId}`)
    if (target) {
      scrollBodyToMessage(body, target, { smooth: false })
      highlightMessage(focusCoverId)
      const distance = body.scrollHeight - body.scrollTop - body.clientHeight
      pinnedToBottomRef.current = distance <= 90
      ackChatFocus?.(chatFocus.id)
    } else {
      pinnedToBottomRef.current = true
      scrollBodyToBottom(body)
      ackChatFocus?.(chatFocus.id)
    }
  }, [
    ackChatFocus,
    albumCoverByMessageId,
    chatFocus,
    conversation.id,
    messageWindow,
    visibleMessages,
  ])

  useEffect(
    () => () => window.clearTimeout(highlightTimerRef.current),
    [],
  )

  // Mantiene el fondo fijo mientras cambian alturas (fotos, notas de voz,
  // composer) solo si la persona ya estaba al final del chat.
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return undefined

    let frame = 0

    function pin() {
      if (!pinnedToBottomRef.current) return
      if (body.scrollHeight - body.scrollTop - body.clientHeight > 0) {
        body.scrollTop = body.scrollHeight
      }
    }

    function schedulePin() {
      if (!pinnedToBottomRef.current || frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        pin()
      })
    }

    function handleScroll() {
      const distance = body.scrollHeight - body.scrollTop - body.clientHeight
      pinnedToBottomRef.current = distance <= 90
      if (
        distance <= BOTTOM_ZONE_PX &&
        newIncomingCountRef.current !== 0
      ) {
        newIncomingCountRef.current = 0
        setNewIncomingCount(0)
      }
    }

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => pin())
        : null

    resizeObserverRef.current = observer
    observer?.observe(body)
    for (const child of body.children) observer?.observe(child)

    body.addEventListener('scroll', handleScroll, { passive: true })
    body.addEventListener('load', schedulePin, true)
    body.addEventListener('loadedmetadata', schedulePin, true)

    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      observer?.disconnect()
      resizeObserverRef.current = null
      body.removeEventListener('scroll', handleScroll)
      body.removeEventListener('load', schedulePin, true)
      body.removeEventListener('loadedmetadata', schedulePin, true)
    }
  }, [])

  useLayoutEffect(() => {
    const body = bodyRef.current
    const observer = resizeObserverRef.current
    if (!body || !observer) return

    observer.disconnect()
    observer.observe(body)
    for (const child of body.children) observer.observe(child)
  }, [renderedMessages])

  // Al abrir el teclado la vista se encoge: mantenemos el último mensaje visible.
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return undefined

    let frame = 0
    let timer = 0

    function pinToBottom() {
      fitComposerInput(inputRef.current)
      const inputFocused = document.activeElement === inputRef.current
      if (!pinnedToBottomRef.current && !inputFocused) return

      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      frame = window.requestAnimationFrame(() => {
        pinnedToBottomRef.current = true
        body.scrollTop = body.scrollHeight
      })
      timer = window.setTimeout(() => {
        pinnedToBottomRef.current = true
        body.scrollTop = body.scrollHeight
      }, 180)
    }

    const viewport = window.visualViewport
    window.addEventListener('resize', pinToBottom)
    viewport?.addEventListener('resize', pinToBottom)

    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      window.removeEventListener('resize', pinToBottom)
      viewport?.removeEventListener('resize', pinToBottom)
    }
  }, [])

  // Coloca el cursor tras el último emoji insertado sin enfocar el campo:
  // así el teclado táctil no se abre mientras se eligen varios seguidos.
  useLayoutEffect(() => {
    const pending = pendingCursorRef.current
    if (pending === null) return
    pendingCursorRef.current = null
    inputRef.current?.setSelectionRange(pending, pending)
  }, [draft])

  useLayoutEffect(() => {
    fitComposerInput(inputRef.current)
  }, [draft, voiceActive])

  function handleSubmit(event) {
    event.preventDefault()

    if (!draftRef.current.trim()) return

    sendMessage(conversation.id, draftRef.current, {
      replyToId: replyTarget?.id ?? null,
    })
    draftRef.current = ''
    cursorRef.current = null
    pendingCursorRef.current = null
    setDraft('')
    setTypingActive(false)
    setReplyTarget(null)
    setToolsOpen(false)
    setEmojiOpen(false)
    dismissStickerPanel()
  }

  function handleDraftChange(event) {
    const { value, selectionStart, selectionEnd } = event.target
    draftRef.current = value
    cursorRef.current = { start: selectionStart, end: selectionEnd }
    setDraft(value)
  }

  function handleDraftKeyDown(event) {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent?.isComposing) return
    event.preventDefault()
    if (!draftRef.current.trim()) return
    event.currentTarget.form?.requestSubmit()
  }

  function handleDraftSelect(event) {
    const input = event.currentTarget
    cursorRef.current = {
      start: input.selectionStart,
      end: input.selectionEnd,
    }
  }

  function handleDraftBlur(event) {
    handleDraftSelect(event)
    setTypingActive(false)
  }

  const closeEmojiPanel = useCallback(() => setEmojiOpen(false), [])

  const handleSendSticker = useCallback(
    async (sticker) => {
      const replyToId = replyTarget?.id ?? null
      try {
        const file = await getStickerFile(sticker)
        const sent = await sendStickerMessage(conversation.id, file, {
          replyToId,
          stickerId: sticker.id,
          label: sticker.label,
        })
        if (sent && replyToId) setReplyTarget(null)
        return sent
      } catch (error) {
        showToast(error?.message || 'No se pudo preparar el sticker.')
        return false
      }
    },
    [conversation.id, replyTarget, sendStickerMessage, showToast],
  )

  // Pega una o varias imágenes del portapapeles como stickers ligeros (WebP
  // de máximo 256 px) y las envía al chat.
  const sendPastedStickerFiles = useCallback(
    async (files) => {
      if (!Array.isArray(files) || files.length === 0) return false
      if (pastingStickerRef.current) return false

      pastingStickerRef.current = true
      const replyToId = replyTarget?.id ?? null
      let sentCount = 0

      try {
        for (let index = 0; index < files.length; index += 1) {
          const label =
            files.length > 1
              ? `Sticker pegado ${index + 1}`
              : 'Sticker pegado'
          const file = await prepareStickerFile(files[index], { label })
          const sent = await sendStickerMessage(conversation.id, file, {
            replyToId,
            stickerId: '',
            label,
          })
          if (sent) sentCount += 1
        }

        if (sentCount > 0) {
          if (replyToId) setReplyTarget(null)
          showToast(
            sentCount === 1
              ? 'Sticker pegado y enviado.'
              : `${sentCount} stickers pegados y enviados.`,
          )
          return true
        }
        return false
      } catch (error) {
        showToast(error?.message || 'No se pudo pegar el sticker.')
        return false
      } finally {
        pastingStickerRef.current = false
      }
    },
    [conversation.id, replyTarget, sendStickerMessage, showToast],
  )

  const handleComposerPaste = useCallback(
    (event) => {
      if (event.defaultPrevented) return
      const files = extractClipboardImageFiles(event.clipboardData)
      if (files.length === 0) return
      event.preventDefault()
      sendPastedStickerFiles(files)
    },
    [sendPastedStickerFiles],
  )

  // Estable para que el panel memorizado no se vuelva a renderizar al elegir
  // emojis: lee el borrador y el cursor de refs y conserva el panel abierto.
  const insertEmoji = useCallback((emoji) => {
    const input = inputRef.current
    const currentDraft = draftRef.current
    const saved = cursorRef.current
    let start = currentDraft.length
    let end = currentDraft.length

    if (input && document.activeElement === input) {
      start = input.selectionStart ?? currentDraft.length
      end = input.selectionEnd ?? start
    } else if (saved) {
      start = saved.start
      end = saved.end
    }

    start = Math.min(Math.max(start, 0), currentDraft.length)
    end = Math.min(Math.max(end, start), currentDraft.length)

    const nextDraft = `${currentDraft.slice(0, start)}${emoji}${currentDraft.slice(end)}`
    const nextPosition = start + emoji.length

    draftRef.current = nextDraft
    cursorRef.current = { start: nextPosition, end: nextPosition }
    pendingCursorRef.current = nextPosition
    setDraft(nextDraft)
  }, [])

  function toggleEmojiPanel() {
    setCameraMenuOpen(false)
    setToolsOpen(false)
    dismissStickerPanel()
    setEmojiOpen((open) => !open)
  }

  function handlePickImage() {
    if (uploadingImage) return
    setCameraMenuOpen(false)
    setToolsOpen(false)
    setEmojiOpen(false)
    dismissStickerPanel()
    imageInputRef.current?.click()
  }

  function openMediaSelection(items) {
    if (!Array.isArray(items) || items.length === 0) return

    previewAbortRef.current?.abort()
    previewAbortRef.current = null
    previewSendTokenRef.current += 1
    previewCloseRequestedRef.current = false

    const next = { items, index: 0 }
    mediaPreviewRef.current = next
    setMediaPreview(next)
    setPreviewFailed(false)
    setSendProgress(null)
    setEmojiOpen(false)
    setToolsOpen(false)
    setCameraMenuOpen(false)
  }

  function openMediaPreview(file, { resolution = '' } = {}) {
    if (!file) return
    const item = createLocalMediaItem(file, { resolution })
    if (!item) {
      showToast('Elige una foto o un vídeo compatible.')
      return
    }
    openMediaSelection([item])
  }

  function handleGalleryInputChange(event) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return

    let selected = files
    if (files.length > MAX_GALLERY_SELECTION) {
      selected = files.slice(0, MAX_GALLERY_SELECTION)
      showToast(
        `Puedes seleccionar hasta ${MAX_GALLERY_SELECTION} archivos a la vez. Se añadieron los primeros ${MAX_GALLERY_SELECTION}.`,
      )
    }

    const items = []
    let skipped = 0
    for (const file of selected) {
      const item = createLocalMediaItem(file)
      if (item) items.push(item)
      else skipped += 1
    }

    if (items.length === 0) {
      showToast('Elige fotos o vídeos compatibles.')
      return
    }

    if (skipped > 0 && files.length <= MAX_GALLERY_SELECTION) {
      showToast(
        skipped === 1
          ? 'Se omitió un archivo que no es una foto o un vídeo compatible.'
          : `Se omitieron ${skipped} archivos que no son fotos o vídeos compatibles.`,
      )
    }

    openMediaSelection(items)
  }

  function handleSelectPreviewItem(index) {
    if (sendingPreview) return
    const current = mediaPreviewRef.current
    if (!current?.items?.length) return

    const clamped = Math.min(Math.max(index, 0), current.items.length - 1)
    if (clamped === current.index) return

    const next = { ...current, index: clamped }
    mediaPreviewRef.current = next
    setMediaPreview(next)
  }

  function handleRemovePreviewItem(id) {
    if (sendingPreview) return
    const current = mediaPreviewRef.current
    if (!current?.items?.length) return

    const removedIndex = current.items.findIndex((item) => item.id === id)
    if (removedIndex < 0) return

    const items = current.items.filter((item) => item.id !== id)
    if (items.length === 0) {
      mediaPreviewRef.current = null
      setMediaPreview(null)
      setPreviewFailed(false)
      setSendProgress(null)
      return
    }

    let index = current.index
    if (removedIndex < current.index) index -= 1
    index = Math.min(Math.max(index, 0), items.length - 1)

    const next = { items, index }
    mediaPreviewRef.current = next
    setMediaPreview(next)
  }

  function closeMediaPreview() {
    const wasSending = sendingPreview
    previewSendTokenRef.current += 1
    previewCloseRequestedRef.current = true
    previewAbortRef.current?.abort()
    previewAbortRef.current = null
    mediaPreviewRef.current = null
    setMediaPreview(null)
    setPreviewFailed(false)
    setSendProgress(null)
    setSendingPreview(false)
    if (wasSending) showToast('Envío cancelado.')
  }

  function cancelPreviewSend() {
    if (!previewAbortRef.current) return
    previewCloseRequestedRef.current = false
    previewAbortRef.current.abort()
  }

  async function handleSendPreview(captionValues, qualityValue) {
    const current = mediaPreviewRef.current
    if (!current?.items?.length || sendingPreview) return

    const items = [...current.items]
    const quality = normalizeMediaQuality(qualityValue)
    const captions = Array.isArray(captionValues)
      ? captionValues
      : [String(captionValues ?? '')]
    const replyToId = replyTarget?.id ?? null
    const batch = items.length > 1
    const albumId = batch
      ? `album_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      : ''
    const offline = !isBrowserOnline()
    const failedItems = []
    const controller = new AbortController()
    const sendToken = previewSendTokenRef.current + 1
    previewSendTokenRef.current = sendToken
    previewCloseRequestedRef.current = false
    previewAbortRef.current = controller
    let sentCount = 0
    let completed = 0

    setPreviewFailed(false)
    setSendingPreview(true)
    setSendProgress({ current: 1, total: items.length })

    try {
      for (let index = 0; index < items.length; index += 1) {
        if (controller.signal.aborted) break

        const item = items[index]
        const caption = String(captions[index] ?? '').trim().slice(0, 1000)
        setSendProgress({ current: index + 1, total: items.length })

        try {
          // Los elementos nativos se leen de uno en uno, nunca todos de golpe.
          const file =
            item.file ?? (await mediaFileFromResult(item.nativeItem, item.kind))
          if (controller.signal.aborted) break
          if (!file) throw new Error('No se pudo leer el archivo seleccionado.')

          const options = {
            replyToId,
            caption,
            silent: batch,
            album: batch
              ? { id: albumId, index, total: items.length }
              : null,
            quality,
            signal: controller.signal,
          }
          const sent = await waitForSendWithAbort(
            item.kind === 'video'
              ? sendVideoMessage(conversation.id, file, options)
              : sendImageMessage(conversation.id, file, options),
            controller.signal,
          )

          if (controller.signal.aborted) {
            if (sent) {
              sentCount += 1
              completed = index + 1
            }
            break
          }

          if (sent) sentCount += 1
          else failedItems.push(item)
          completed = index + 1
        } catch (error) {
          if (controller.signal.aborted || isAbortError(error)) break
          failedItems.push(item)
          completed = index + 1
          if (!batch) {
            showToast(
              error?.message || 'No se pudo preparar el archivo seleccionado.',
            )
          }
        }

        // En gama baja se deja respirar a la interfaz entre archivo y archivo.
        if (index < items.length - 1) await yieldToMainThread()
      }

      if (controller.signal.aborted && completed < items.length) {
        if (
          sendToken !== previewSendTokenRef.current ||
          previewCloseRequestedRef.current
        ) {
          return
        }

        const remaining = items.slice(completed)
        if (remaining.length === 0) {
          mediaPreviewRef.current = null
          setMediaPreview(null)
        } else {
          const next = { items: remaining, index: 0 }
          mediaPreviewRef.current = next
          setMediaPreview(next)
        }
        setPreviewFailed(false)
        setSendProgress(null)
        if (sentCount > 0) setReplyTarget(null)
        showToast('Envío cancelado.')
        return
      }

      if (sendToken !== previewSendTokenRef.current) return

      if (batch) {
        if (failedItems.length === 0) {
          showToast(
            offline
              ? `Sin conexión. ${sentCount} ${
                  sentCount === 1 ? 'archivo quedó' : 'archivos quedaron'
                } pendientes y se enviarán al reconectar.`
              : `${sentCount} ${
                  sentCount === 1 ? 'archivo enviado' : 'archivos enviados'
                } en orden.`,
          )
        } else if (sentCount > 0) {
          showToast(
            `${sentCount} de ${items.length} archivos ${
              offline ? 'quedaron pendientes' : 'se enviaron'
            }. Revisa el resto e inténtalo de nuevo.`,
          )
        } else {
          showToast(
            offline
              ? 'Sin conexión. No se pudieron preparar los archivos seleccionados.'
              : 'No se pudieron enviar los archivos seleccionados. Inténtalo de nuevo.',
          )
        }
      }

      if (failedItems.length === 0) {
        mediaPreviewRef.current = null
        setMediaPreview(null)
        setPreviewFailed(false)
        setSendProgress(null)
        setReplyTarget(null)
      } else {
        const next = { items: failedItems, index: 0 }
        mediaPreviewRef.current = next
        setMediaPreview(next)
        setPreviewFailed(true)
        setSendProgress(null)
        if (sentCount > 0) setReplyTarget(null)
      }
    } finally {
      if (previewAbortRef.current === controller) {
        previewAbortRef.current = null
      }
      if (sendToken === previewSendTokenRef.current) {
        setSendingPreview(false)
      }
    }
  }

  function handleCapturedInputChange(event) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    if (!file) return
    openMediaPreview(file)
  }

  async function handleTakePhoto() {
    if (cameraBusyRef.current) return
    setCameraMenuOpen(false)
    setEmojiOpen(false)
    setToolsOpen(false)

    if (!Capacitor.isNativePlatform()) {
      photoCaptureInputRef.current?.click()
      return
    }

    cameraBusyRef.current = true
    setCapturingMedia(true)
    try {
      const result = await CameraPlugin.takePhoto({
        quality: 100,
        editable: 'no',
        correctOrientation: true,
        encodingType: EncodingType.JPEG,
        saveToGallery: false,
        cameraDirection: CameraDirection.Rear,
        includeMetadata: true,
      })
      const file = await mediaFileFromResult(result, 'image')
      openMediaPreview(file, {
        resolution: result?.metadata?.resolution ?? '',
      })
    } catch (error) {
      if (!isCaptureCancel(error)) {
        showToast(
          captureErrorMessage(
            error,
            'No se pudo tomar la foto. Inténtalo de nuevo.',
          ),
        )
      }
    } finally {
      cameraBusyRef.current = false
      setCapturingMedia(false)
    }
  }

  async function handleRecordVideo() {
    if (cameraBusyRef.current) return
    setCameraMenuOpen(false)
    setEmojiOpen(false)
    setToolsOpen(false)

    if (!Capacitor.isNativePlatform()) {
      videoCaptureInputRef.current?.click()
      return
    }

    cameraBusyRef.current = true
    setCapturingMedia(true)
    try {
      if (typeof CameraPlugin.recordVideo !== 'function') {
        videoCaptureInputRef.current?.click()
        return
      }

      const result = await CameraPlugin.recordVideo({
        saveToGallery: false,
        includeMetadata: true,
        isPersistent: false,
      })
      const file = await mediaFileFromResult(result, 'video')
      openMediaPreview(file, {
        resolution: result?.metadata?.resolution ?? '',
      })
    } catch (error) {
      if (isCaptureCancel(error)) return
      const message = String(error?.message ?? error?.code ?? '').toLowerCase()
      if (
        message.includes('not implemented') ||
        message.includes('unimplemented') ||
        message.includes('not available')
      ) {
        videoCaptureInputRef.current?.click()
        return
      }
      showToast(
        captureErrorMessage(
          error,
          'No se pudo grabar el vídeo. Inténtalo de nuevo.',
        ),
      )
    } finally {
      cameraBusyRef.current = false
      setCapturingMedia(false)
    }
  }

  async function handleChooseFromGallery() {
    if (cameraBusyRef.current) return
    setCameraMenuOpen(false)
    setEmojiOpen(false)
    setToolsOpen(false)

    if (!Capacitor.isNativePlatform()) {
      galleryInputRef.current?.click()
      return
    }

    cameraBusyRef.current = true
    setCapturingMedia(true)
    try {
      if (typeof CameraPlugin.chooseFromGallery !== 'function') {
        galleryInputRef.current?.click()
        return
      }

      const result = canPickChatGalleryNatively()
        ? await pickChatGalleryMedia({ limit: MAX_GALLERY_SELECTION })
        : await CameraPlugin.chooseFromGallery({
            mediaType: MediaTypeSelection.All,
            allowMultipleSelection: true,
            limit: MAX_GALLERY_SELECTION,
            editable: 'no',
            quality: 100,
            includeMetadata: true,
          })
      const rawItems = Array.isArray(result?.results)
        ? result.results
        : result
          ? [result]
          : []
      if (rawItems.length === 0) return

      let selected = rawItems
      if (rawItems.length > MAX_GALLERY_SELECTION) {
        selected = rawItems.slice(0, MAX_GALLERY_SELECTION)
        showToast(
          `Puedes seleccionar hasta ${MAX_GALLERY_SELECTION} archivos a la vez. Se añadieron los primeros ${MAX_GALLERY_SELECTION}.`,
        )
      }

      // No se leen los archivos pesados aquí: la vista previa usa la miniatura
      // nativa y cada archivo se materializa después, de uno en uno.
      const items = selected.map(createNativeGalleryItem).filter(Boolean)
      if (items.length === 0) return
      openMediaSelection(items)
    } catch (error) {
      if (isCaptureCancel(error)) return
      const message = String(error?.message ?? error?.code ?? '').toLowerCase()
      if (
        message.includes('not implemented') ||
        message.includes('unimplemented') ||
        message.includes('not available')
      ) {
        galleryInputRef.current?.click()
        return
      }
      showToast(
        captureErrorMessage(
          error,
          'No se pudo abrir la galería. Inténtalo de nuevo.',
        ),
      )
    } finally {
      cameraBusyRef.current = false
      setCapturingMedia(false)
    }
  }

  function startVoice() {
    setEmojiOpen(false)
    setToolsOpen(false)
    setCameraMenuOpen(false)
    voice.start()
  }

  async function handleImageChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) return

    const replyToId = replyTarget?.id ?? null

    setUploadingImage(true)
    try {
      const sent = await sendImageMessage(conversation.id, file, {
        replyToId,
      })
      if (sent) setReplyTarget(null)
    } finally {
      setUploadingImage(false)
    }
  }

  function handleLocation() {
    if (locating) return
    setToolsOpen(false)
    setEmojiOpen(false)
    setCameraMenuOpen(false)

    if (!navigator.geolocation) {
      showToast('Este dispositivo no permite compartir la ubicación.')
      return
    }

    const replyToId = replyTarget?.id ?? null

    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords
        const lat = latitude.toFixed(5)
        const lng = longitude.toFixed(5)
        const url = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`

        setLocating(false)
        sendMessage(conversation.id, `📍 Ubicación compartida\n${url}`, {
          replyToId,
        })
        if (replyToId) setReplyTarget(null)
      },
      () => {
        setLocating(false)
        showToast(
          'No se pudo obtener tu ubicación. Revisa los permisos del dispositivo.',
        )
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }

  function startSelectionFromMessage(message, anchor) {
    if (!message?.id) return
    setMenuOpen(false)
    setEmojiOpen(false)
    setToolsOpen(false)
    setCameraMenuOpen(false)
    setSearchOpen(false)
    setSearchQuery('')
    setPreview(null)
    setViewerMessageId(null)
    setForwardTarget(null)
    setActionsMessage(null)
    setReplyTarget(null)
    setSelectionMode(true)
    setSelectedMessageIds(new Set([message.id]))
    setSelectionReaction({ messageId: message.id, anchor })
  }

  async function handleCopySelectedMessages() {
    if (!selectedCopyText) {
      showToast('Los mensajes seleccionados no tienen texto para copiar.')
      return
    }

    const copied = await copyToClipboard(selectedCopyText)
    if (!copied) {
      showToast('No se pudo copiar el texto de los mensajes.')
      return
    }

    showToast(
      selectedCount === 1 ? 'Mensaje copiado' : 'Mensajes copiados',
    )
    exitSelectionMode()
  }

  function openMessageActions(message) {
    if (!message) return
    setEmojiOpen(false)
    setToolsOpen(false)
    setActionsMessage(message)
  }

  function startReply(message) {
    if (!message) return

    if (message.pending || message.failed) {
      showToast('Espera a que el mensaje se envíe antes de responderlo.')
      return
    }

    setActionsMessage(null)
    setEmojiOpen(false)
    setToolsOpen(false)
    setReplyTarget(message)
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }

  function startForward(message) {
    if (!message) return

    if (message.kind === 'nudge') {
      showToast('Los zumbidos no se pueden reenviar.')
      return
    }

    // Si el mensaje reenvía una respuesta, conservamos la cita para que se
    // entienda el contexto en la conversación de destino.
    const quoted = message.replyToId
      ? (messagesById.get(message.replyToId) ?? null)
      : null
    const inheritedQuote =
      !quoted && message.forwardQuote ? message.forwardQuote : null

    setActionsMessage(null)
    setEmojiOpen(false)
    setToolsOpen(false)
    setForwardTarget({
      ...message,
      forwardQuote: quoted
        ? {
            kind: quoted.kind ?? 'text',
            body: quoted.text ?? '',
            attachmentUrl: quoted.attachmentUrl ?? '',
            audioDurationMs: quoted.audioDurationMs ?? 0,
            senderId: quoted.senderId ?? null,
            senderName:
              quoted.senderId === currentUser.id ? 'Tú' : store.name,
          }
        : inheritedQuote,
    })
  }

  function openMedia(message) {
    if (!message?.attachmentUrl) return
    setEmojiOpen(false)
    setToolsOpen(false)
    setViewerMessageId(message.id)
  }

  // Abre la publicación citada en una reacción o respuesta a un estado sin
  // salir del chat: el visor se muestra encima y al cerrarlo se vuelve al hilo.
  const handleOpenStatusFromMessage = useCallback(
    (statusId) => {
      const id = String(statusId ?? '').trim()
      if (!id) return
      const target = (statusesRef.current ?? []).find(
        (status) => status.id === id && isStatusActive(status),
      )
      if (!target) {
        showToast('Esta publicación ya no está disponible.')
        return
      }
      setActionsMessage(null)
      setEmojiOpen(false)
      setToolsOpen(false)
      setOpenedStatusId(id)
    },
    [showToast],
  )

  function handleViewerIndexChange(nextIndex) {
    const nextItem = mediaItems[nextIndex]
    setViewerMessageId(nextItem ? nextItem.id : null)
  }

  function handleViewerReply(item) {
    if (!item?.message) return
    setViewerMessageId(null)
    startReply(item.message)
  }

  function handleViewerForward(item) {
    if (!item?.message) return
    setViewerMessageId(null)
    startForward(item.message)
  }

  function handleViewerOpenMessage(item) {
    if (!item?.message) return
    const messageId = item.message.id
    setViewerMessageId(null)
    window.requestAnimationFrame(() => jumpToMessage(messageId))
  }

  async function handleViewerReact(emoji, item) {
    if (!item?.message) return { ok: false }
    return reactToMessage(conversation.id, item.message.id, emoji)
  }

  function handleMessageReact(message, emoji) {
    if (!message) return Promise.resolve({ ok: false })
    return reactToMessage(conversation.id, message.id, emoji)
  }

  async function handleSaveStickerMessage() {
    if (!actionsMessage || savingSticker) return
    const target = actionsMessage
    setSavingSticker(true)
    try {
      const blob = await readStickerMessageBlob(target)
      await saveSavedSticker(blob, {
        label: target.statusMeta?.stickerLabel || 'Sticker',
        source: 'chat',
      })
      setActionsMessage(null)
      showToast(
        'Sticker guardado en «Guardados». Ya puedes usarlo sin conexión.',
      )
    } catch (error) {
      showToast(error?.message || 'No se pudo guardar el sticker.')
    } finally {
      setSavingSticker(false)
    }
  }

  function scrollBodyToBottom(body) {
    if (!body) return
    body.scrollTop = body.scrollHeight
  }

  function scrollBodyToMessage(body, target, { smooth = false } = {}) {
    if (!body || !target) return

    const bodyRect = body.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    const desired =
      body.scrollTop +
      (targetRect.top - bodyRect.top) -
      (body.clientHeight - targetRect.height) / 2
    const max = Math.max(0, body.scrollHeight - body.clientHeight)
    const top = Math.min(max, Math.max(0, desired))

    if (smooth && typeof body.scrollTo === 'function') {
      body.scrollTo({ top, behavior: 'smooth' })
    } else {
      body.scrollTop = top
    }
  }

  function highlightMessage(messageId) {
    setHighlightedMessageId(messageId)
    window.clearTimeout(highlightTimerRef.current)
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMessageId(null)
    }, 1600)
  }

  function loadOlderMessages() {
    const body = bodyRef.current
    if (!body) return

    olderScrollAdjustRef.current = {
      previousHeight: body.scrollHeight,
      previousTop: body.scrollTop,
    }
    setMessageWindow((count) => count + MESSAGE_PAGE_SIZE)
  }

  function jumpToMessage(messageId, { smooth = true } = {}) {
    if (!messageId) return

    const index = visibleMessages.findIndex(
      (message) => message.id === messageId,
    )
    const positionFromEnd = index >= 0 ? visibleMessages.length - index : 0
    const needsMore =
      positionFromEnd > 0 && positionFromEnd > messageWindow

    function scrollAndHighlight() {
      const body = bodyRef.current
      const coverId = albumCoverByMessageId.get(messageId) ?? messageId
      const target = document.getElementById(`message-${coverId}`)
      if (!body || !target) return

      scrollBodyToMessage(body, target, { smooth })
      highlightMessage(coverId)
    }

    if (needsMore) {
      setMessageWindow(positionFromEnd)
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(scrollAndHighlight)
      })
      return
    }

    scrollAndHighlight()
  }

  function handleJumpToNewMessages() {
    const body = bodyRef.current
    if (body) {
      pinnedToBottomRef.current = true
      scrollBodyToBottom(body)
    }
    newIncomingCountRef.current = 0
    setNewIncomingCount(0)
  }

  function handleNudge() {
    setToolsOpen(false)
    setEmojiOpen(false)
    dismissStickerPanel()
    setCameraMenuOpen(false)
    if (!connected) {
      showToast(
        connection === 'pending_in'
          ? `Acepta la solicitud de ${store.name} para enviarse zumbidos.`
          : `Podrás enviar zumbidos a ${store.name} cuando acepte tu solicitud.`,
      )
      return
    }

    sendNudge(conversation.id)
  }

  async function handleAcceptRequest() {
    if (connection === 'pending_in' && requestId) {
      await acceptFollowRequest(requestId)
      return
    }

    await acceptFollowFromStore(store.id)
  }

  async function handleRejectRequest() {
    if (!requestId) return
    await rejectFollowRequest(requestId)
    setVetoedOpen(false)
  }

  function openMenu() {
    setEmojiOpen(false)
    setToolsOpen(false)
    setCameraMenuOpen(false)
    setMenuOpen((open) => !open)
  }

  function handleOpenSearch() {
    setMenuOpen(false)
    setSearchQuery('')
    setSearchOpen(true)
  }

  function handleOpenMedia() {
    setMenuOpen(false)
    setMediaTab('multimedia')
    setMediaOpen(true)
  }

  function handleMediaTabKeyDown(event, index) {
    let nextIndex = index

    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % MEDIA_TAB_OPTIONS.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex =
        (index - 1 + MEDIA_TAB_OPTIONS.length) % MEDIA_TAB_OPTIONS.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = MEDIA_TAB_OPTIONS.length - 1
    } else {
      return
    }

    event.preventDefault()
    const nextTab = MEDIA_TAB_OPTIONS[nextIndex]
    setMediaTab(nextTab.id)
    window.requestAnimationFrame(() => {
      document.getElementById(`chat-media-tab-${nextTab.id}`)?.focus()
    })
  }

  function handleOpenCustomize() {
    setMenuOpen(false)
    setSearchOpen(false)
    setCustomizeOpen(true)
  }

  function handleToggleMute() {
    setMenuOpen(false)
    toggleConversationMute(conversation.id)
  }

  function handleSearchResult(message) {
    setSearchOpen(false)
    setSearchQuery('')
    window.requestAnimationFrame(() => jumpToMessage(message.id))
  }

  function openGalleryItem(messageId) {
    setMediaOpen(false)
    setViewerMessageId(messageId)
  }

  async function handleConfirmBlock() {
    setConfirmAction(null)
    // Cerramos el chat antes de bloquear para que el hilo no quede abierto
    // mientras la conversación desaparece de la lista.
    onBack?.()
    await blockContact(store)
  }

  function handleConfirmClear() {
    setConfirmAction(null)
    clearConversationMessages(conversation.id)
  }

  function exitSelectionMode() {
    setSelectionMode(false)
    setSelectedMessageIds(new Set())
    setSelectionReaction(null)
  }

  function handleSelectionReactionPick(emoji) {
    const target = selectionReactionMessage
    setSelectionReaction(null)
    exitSelectionMode()
    if (target && emoji) handleMessageReact(target, emoji)
  }

  function toggleMessageSelection(messageId) {
    if (!messageId) return

    setSelectedMessageIds((previous) => {
      const next = new Set(previous)
      if (next.has(messageId)) next.delete(messageId)
      else next.add(messageId)
      return next
    })
  }

  function toggleSelectAllMessages() {
    if (allMessagesSelected) {
      setSelectedMessageIds(new Set())
      return
    }

    setSelectedMessageIds(new Set(selectableMessageIds))
  }

  function handleDeleteSelectedForMe() {
    if (selectedMessageIds.size === 0) {
      setConfirmAction(null)
      return
    }

    deleteMessages(conversation.id, [...selectedMessageIds])
    setConfirmAction(null)
    exitSelectionMode()
  }

  async function handleDeleteSelectedForEveryone() {
    if (!canDeleteForEveryone || deletingSelected) return

    setDeletingSelected(true)
    try {
      const deleted = await deleteMessagesForEveryone(
        conversation.id,
        [...selectedMessageIds],
      )
      if (deleted) {
        setConfirmAction(null)
        exitSelectionMode()
      }
    } finally {
      setDeletingSelected(false)
    }
  }

  const presence = resolvePresence(store)
  const presenceLabel = PRESENCE_LABELS[presence]
  const presenceTitle = presenceStateLongLabel(presence)
  const personalStatus =
    String(store.phrase ?? store.statusMessage ?? '').trim() || presenceLabel
  const subStatus =
    personalStatus.toLocaleLowerCase('es') === presenceLabel.toLocaleLowerCase('es')
      ? 'Sin frase personal'
      : personalStatus
  const banner = String(store.banner ?? '').trim()
  const bannerOriginal = String(store.bannerOriginal || banner).trim()
  const photoOriginal = String(store.photoOriginal || store.photo || '').trim()
  const bannerFraming = resolveFraming(store.bannerFraming, banner)

  return (
    <div className="chat-thread">
      <header
        className={`thread-head thread-head--${presence} ${
          banner ? 'has-banner' : ''
        }`.trim()}
        aria-label={`Conversación con ${store.name}, ${presenceTitle}`}
      >
        {banner && (
          <>
            <img
              className="thread-head__banner"
              src={banner}
              alt=""
              aria-hidden="true"
              draggable="false"
              decoding="async"
              style={framingStyle(bannerFraming)}
            />
            <button
              type="button"
              className="thread-head__banner-open"
              onClick={() =>
                setPreview({
                  src: bannerOriginal,
                  alt: `Banner de ${store.name}`,
                  title: `Banner de ${store.name}`,
                })
              }
              aria-label={`Ampliar el banner de ${store.name}`}
              title="Ampliar banner"
            />
          </>
        )}
        <span className="thread-head__veil" aria-hidden="true" />

        <div className="thread-head__topbar">
          <button
            type="button"
            className="icon-btn thread-head__back"
            onClick={onBack}
            aria-label="Volver a la lista de chats"
            title="Volver a los chats"
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>

          <div className="thread-head__actions">
            {isMuted && (
              <span
                className="thread-head__muted"
                title="Notificaciones silenciadas"
                aria-label="Notificaciones silenciadas"
              >
                <BellOff size={15} aria-hidden="true" />
              </span>
            )}
            <button
              ref={menuButtonRef}
              type="button"
              className={`icon-btn thread-head__menu ${
                menuOpen ? 'is-active' : ''
              }`.trim()}
              onClick={openMenu}
              aria-label="Más opciones del chat"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls="thread-options-menu"
              title="Más opciones"
            >
              <EllipsisVertical size={20} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="thread-head__content">
          <span className="thread-head__avatar-frame">
            {store.photo ? (
              <button
                type="button"
                className="thread-head__avatar-open"
                onClick={() =>
                  setPreview({
                    src: photoOriginal,
                    alt: `Foto de perfil de ${store.name}`,
                    title: `Foto de perfil de ${store.name}`,
                  })
                }
                aria-label={`Ampliar la foto de perfil de ${store.name}`}
                title="Ampliar foto de perfil"
              >
                <ContactAvatar
                  contact={store}
                  size="lg"
                  className="thread-head__avatar"
                />
              </button>
            ) : (
              <ContactAvatar
                contact={store}
                size="lg"
                className="thread-head__avatar"
              />
            )}
            <span className="thread-head__presence" aria-hidden="true" />
          </span>

          <div className="thread-head__identity">
            <div className="thread-head__title-row">
              <h2 className="thread-head__name">{store.name}</h2>
              <span className="thread-head__state" title={presenceTitle}>
                <span className="thread-head__state-dot" aria-hidden="true" />
                {presenceLabel}
              </span>
            </div>
            {remoteActivity ? (
              <p
                className={`thread-head__activity is-${remoteActivity}`}
                role="status"
                aria-live="polite"
              >
                <span className="thread-head__activity-text">
                  {remoteActivity === 'recording'
                    ? 'grabando audio'
                    : 'escribiendo'}
                </span>
                <span
                  className="thread-head__activity-dots"
                  aria-hidden="true"
                >
                  <span>.</span>
                  <span>.</span>
                  <span>.</span>
                </span>
              </p>
            ) : (
              <p className="thread-head__status" title={subStatus}>
                {subStatus}
              </p>
            )}
          </div>
        </div>
      </header>

      {selectionMode && (
        <div
          ref={selectBarRef}
          className={`thread-select-bar ${
            selectedCount > 0 ? 'has-selection' : ''
          }`.trim()}
          role="toolbar"
          aria-label="Acciones de los mensajes seleccionados"
        >
          <button
            type="button"
            className="thread-select-bar__cancel"
            onClick={exitSelectionMode}
            aria-label="Cancelar selección"
            title="Cancelar selección"
          >
            <X size={18} aria-hidden="true" />
          </button>
          <span className="thread-select-bar__badge" aria-hidden="true">
            <ListChecks size={17} />
          </span>
          <span className="thread-select-bar__info">
            <strong className="thread-select-bar__count" aria-live="polite">
              {selectedCount === 0
                ? 'Elige mensajes'
                : `${selectedCount} seleccionado${
                    selectedCount === 1 ? '' : 's'
                  }`}
            </strong>
            <span className="thread-select-bar__hint">
              {selectedCount === 0
                ? 'Toca los mensajes que quieras copiar o eliminar'
                : 'Toca otro mensaje para sumarlo o quitarlo'}
            </span>
          </span>
          <button
            type="button"
            className="thread-select-bar__all"
            onClick={toggleSelectAllMessages}
            disabled={selectableMessageIds.length === 0}
          >
            {allMessagesSelected ? 'Quitar' : 'Todos'}
          </button>
          <button
            type="button"
            className="thread-select-bar__copy"
            onClick={handleCopySelectedMessages}
            disabled={selectedCount === 0 || !selectedCopyText}
            aria-label="Copiar mensajes seleccionados"
            title={
              selectedCount === 0
                ? 'Selecciona mensajes para copiar'
                : !selectedCopyText
                  ? 'Los mensajes seleccionados no tienen texto para copiar'
                  : selectedCount === 1
                    ? 'Copiar mensaje'
                    : `Copiar ${selectedCount} mensajes`
            }
          >
            <Copy size={16} aria-hidden="true" />
            <span className="thread-select-bar__action-label">Copiar</span>
          </button>
          <button
            type="button"
            className="thread-select-bar__delete"
            onClick={() => setConfirmAction('delete-selected')}
            disabled={selectedCount === 0}
            aria-label="Eliminar mensajes seleccionados"
            aria-haspopup="dialog"
            title="Eliminar mensajes seleccionados"
          >
            <Trash2 size={16} aria-hidden="true" />
            <span className="thread-select-bar__action-label">Eliminar</span>
          </button>
        </div>
      )}

      {menuOpen && (
        <div
          ref={menuRef}
          id="thread-options-menu"
          className="thread-menu"
          role="menu"
          aria-label={`Opciones de la conversación con ${store.name}`}
        >
          <button
            type="button"
            className="thread-menu__item"
            role="menuitem"
            onClick={handleOpenSearch}
          >
            <Search size={18} aria-hidden="true" />
            <span>Buscar en el chat</span>
          </button>
          <button
            type="button"
            className="thread-menu__item"
            role="menuitem"
            onClick={handleOpenMedia}
          >
            <Images size={18} aria-hidden="true" />
            <span>Fotos, videos y archivos</span>
          </button>
          <button
            type="button"
            className="thread-menu__item"
            role="menuitem"
            onClick={handleOpenCustomize}
          >
            <Palette size={18} aria-hidden="true" />
            <span>Personalizar</span>
          </button>
          <button
            type="button"
            className="thread-menu__item"
            role="menuitem"
            onClick={handleToggleMute}
          >
            {isMuted ? (
              <Bell size={18} aria-hidden="true" />
            ) : (
              <BellOff size={18} aria-hidden="true" />
            )}
            <span>
              {isMuted ? 'Activar notificaciones' : 'Silenciar notificaciones'}
            </span>
          </button>
          <button
            type="button"
            className="thread-menu__item thread-menu__item--danger"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              setConfirmAction('block')
            }}
          >
            <Ban size={18} aria-hidden="true" />
            <span>Vetar / Bloquear</span>
            <span className="thread-menu__dot" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="thread-menu__item thread-menu__item--danger"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              setConfirmAction('clear')
            }}
          >
            <Trash2 size={18} aria-hidden="true" />
            <span>Vaciar conversación</span>
          </button>
        </div>
      )}

      <div
        className={`thread-body-shell ${
          chatBackground ? 'has-custom-bg' : ''
        } ${newIncomingCount > 0 ? 'has-new-messages' : ''}`.trim()}
      >
        {chatBackground && (
          <ChatBackgroundArt
            background={chatBackground}
            variant="chat"
            className="thread-wallpaper"
          />
        )}
        {searchOpen && (
          <div ref={threadSearchRef} className="thread-search" role="search">
            <div className="thread-search__bar">
              <Search size={17} aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Buscar en el chat…"
                aria-label="Buscar mensajes en esta conversación"
                autoComplete="off"
              />
              {searchQuery.trim() && (
                <span className="thread-search__count" aria-live="polite">
                  {searchResults.length}
                </span>
              )}
              <button
                type="button"
                className="thread-search__close"
                onClick={() => {
                  setSearchOpen(false)
                  setSearchQuery('')
                }}
                aria-label="Cerrar la búsqueda"
                title="Cerrar búsqueda"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            {searchQuery.trim() && (
              <div className="thread-search__panel">
                {searchResults.length === 0 ? (
                  <p className="thread-search__empty">
                    No hay mensajes que coincidan con «{searchQuery.trim()}».
                  </p>
                ) : (
                  <ul className="thread-search__results">
                    {searchResults.map((message) => (
                      <li key={message.id}>
                        <button
                          type="button"
                          className="thread-search__result"
                          onClick={() => handleSearchResult(message)}
                        >
                          <span className="thread-search__result-top">
                            <strong>
                              {message.senderId === currentUser.id
                                ? 'Tú'
                                : store.name}
                            </strong>
                            <time dateTime={message.sentAt}>
                              {formatTime(message.sentAt)}
                            </time>
                          </span>
                          <span className="thread-search__result-text">
                            {searchMessageText(message)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {!chatBackground && (
          <span className="thread-body__watermark" aria-hidden="true">
            <svg viewBox="0 0 240 240" fill="none">
              <path
                d="M10 176c38 0 50-44 94-44s54 34 100 16 36-26 44-26"
                stroke="currentColor"
                strokeWidth="11"
                strokeLinecap="round"
                opacity="0.55"
              />
              <path
                d="M18 210c40 0 54-38 98-38s56 28 98 12"
                stroke="currentColor"
                strokeWidth="8"
                strokeLinecap="round"
                opacity="0.4"
              />
              <circle
                cx="158"
                cy="62"
                r="21"
                stroke="currentColor"
                strokeWidth="8"
                opacity="0.45"
              />
              <circle
                cx="198"
                cy="96"
                r="10"
                stroke="currentColor"
                strokeWidth="6"
                opacity="0.4"
              />
              <circle
                cx="122"
                cy="40"
                r="8"
                stroke="currentColor"
                strokeWidth="5"
                opacity="0.32"
              />
            </svg>
          </span>
        )}

        <div
          ref={bodyRef}
          className="thread-body"
          role="log"
          aria-label={`Conversación con ${store.name}`}
        >
          {visibleMessages.length === 0 && vetoed.length === 0 && (
            <div className="thread-empty">
              <ContactAvatar contact={store} size="lg" />
              <h3>Aún no hay mensajes</h3>
              <p>Envía el primero y empieza a conversar con {store.name}.</p>
            </div>
          )}

          {!connected && vetoed.length > 0 && (
            <div className="thread-vetoed-hint">
              <ShieldAlert size={18} aria-hidden="true" />
              <p>
                {vetoed.length === 1
                  ? `${store.name} te envió 1 mensaje`
                  : `${store.name} te envió ${vetoed.length} mensajes`}
                , pero quedan en <strong>Vetado</strong> hasta que aceptes la
                solicitud.
              </p>
              <button type="button" onClick={() => setVetoedOpen(true)}>
                Ver vetados
              </button>
            </div>
          )}

          {hasOlderMessages && (
            <button
              type="button"
              className="thread-load-older"
              onClick={loadOlderMessages}
            >
              Ver mensajes anteriores ({olderMessageCount})
            </button>
          )}

          <MemoizedThreadMessageGroups
            messageGroups={messageGroups}
            initialMessageIds={initialMessageIds}
            currentUserId={currentUser.id}
            senderName={store.name}
            messagesById={messagesById}
            highlightedMessageId={highlightedMessageId}
            selectionMode={selectionMode}
            selectedMessageIds={selectedMessageIds}
            onStartSelection={startSelectionFromMessage}
            onToggleSelect={toggleMessageSelection}
            onOpenActions={openMessageActions}
            onOpenMedia={openMedia}
            onOpenStatus={handleOpenStatusFromMessage}
            onJumpToMessage={jumpToMessage}
            onReply={startReply}
            onForward={startForward}
            onReact={handleMessageReact}
          />
        </div>

        {newIncomingCount > 0 && (
          <button
            type="button"
            className="thread-new-messages"
            onClick={handleJumpToNewMessages}
            aria-label={`Ir a ${
              newIncomingCount === 1
                ? '1 mensaje nuevo'
                : `${newIncomingCount} mensajes nuevos`
            }`}
            title="Ir a los mensajes nuevos"
          >
            <span>
              {newIncomingCount > 99 ? '99+' : newIncomingCount}{' '}
              {newIncomingCount === 1 ? 'mensaje nuevo' : 'mensajes nuevos'}
            </span>
            <ArrowDown size={15} strokeWidth={2.6} aria-hidden="true" />
          </button>
        )}
      </div>

      {!connected && (
        <div className="thread-lockbar" role="status">
          <ShieldAlert size={15} aria-hidden="true" />
          <span>{lockText}</span>
          {canAcceptRelation && (
            <button type="button" onClick={handleAcceptRequest}>
              {connection === 'rejected' ? 'Aceptar de nuevo' : 'Aceptar'}
            </button>
          )}
        </div>
      )}

      {vetoed.length > 0 && (
        <button
          type="button"
          className="vetoed-chip"
          onClick={() => setVetoedOpen(true)}
          aria-label={`Abrir mensajes vetados de ${store.name}`}
        >
          <ShieldAlert size={14} aria-hidden="true" />
          <span>Vetado</span>
          <span className="vetoed-chip__count">{vetoed.length}</span>
        </button>
      )}

      {!selectionMode && (
        <div className="thread-composer">
        {voice.error && (
          <div className="composer__voice-error" role="alert">
            <AlertCircle size={15} aria-hidden="true" />
            <span>{voice.error}</span>
            <button
              type="button"
              onClick={voice.clearError}
              aria-label="Descartar aviso de audio"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )}

        {replyTarget && (
          <div className="composer-reply" role="status">
            <span className="composer-reply__icon" aria-hidden="true">
              <Reply size={16} />
            </span>
            <span className="composer-reply__body">
              <span className="composer-reply__title">
                {replyTarget.senderId === currentUser.id
                  ? 'Respondiendo a tu mensaje'
                  : `Respondiendo a ${store.name}`}
              </span>
              <MessagePreview message={replyTarget} variant="composer" />
            </span>
            <button
              type="button"
              className="composer-reply__close"
              onClick={() => setReplyTarget(null)}
              aria-label="Cancelar la respuesta"
              title="Cancelar respuesta"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="composer__file-input"
          onChange={handleImageChange}
          aria-hidden="true"
          tabIndex={-1}
        />
        <input
          ref={photoCaptureInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="composer__file-input"
          onChange={handleCapturedInputChange}
          aria-hidden="true"
          tabIndex={-1}
        />
        <input
          ref={videoCaptureInputRef}
          type="file"
          accept="video/*"
          capture="environment"
          className="composer__file-input"
          onChange={handleCapturedInputChange}
          aria-hidden="true"
          tabIndex={-1}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="composer__file-input"
          onChange={handleGalleryInputChange}
          aria-hidden="true"
          tabIndex={-1}
        />

        <form
          className={`composer ${voiceActive ? 'composer--voice' : ''}`.trim()}
          onSubmit={handleSubmit}
        >
          {voice.status === 'idle' ? (
            <>
              <label className="sr-only" htmlFor="chat-message">
                Escribe un mensaje a {store.name}
              </label>
              <div className="composer__field">
                <button
                  ref={toolsButtonRef}
                  type="button"
                  className={`composer__menu-toggle ${
                    toolsOpen ? 'is-active' : ''
                  }`.trim()}
                  onClick={() => {
                    setCameraMenuOpen(false)
                    setEmojiOpen(false)
                    dismissStickerPanel()
                    setToolsOpen((open) => !open)
                  }}
                  aria-label="Abrir opciones del chat"
                  aria-haspopup="dialog"
                  aria-expanded={toolsOpen}
                  aria-controls="chat-tools-menu"
                  title="Opciones del chat"
                >
                  <Plus size={19} aria-hidden="true" />
                </button>
                <textarea
                  ref={inputRef}
                  id="chat-message"
                  className="composer__input"
                  rows={1}
                  value={draft}
                  onChange={handleDraftChange}
                  onKeyDown={handleDraftKeyDown}
                  onSelect={handleDraftSelect}
                  onBlur={handleDraftBlur}
                  onPaste={handleComposerPaste}
                  onFocus={() => setEmojiOpen(false)}
                  placeholder="Escribe…"
                  autoComplete="off"
                  enterKeyHint="send"
                />
                <button
                  ref={emojiButtonRef}
                  type="button"
                  className={`composer__emoji-toggle ${
                    emojiOpen ? 'is-active' : ''
                  }`.trim()}
                  onClick={toggleEmojiPanel}
                  aria-label={
                    emojiOpen
                      ? 'Cerrar selector de emojis'
                      : 'Abrir selector de emojis'
                  }
                  aria-haspopup="dialog"
                  aria-expanded={emojiOpen}
                  aria-controls="chat-emojis"
                  title={emojiOpen ? 'Cerrar emojis' : 'Emojis'}
                >
                  <Smile size={19} aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                className={`composer__nudge ${
                  connected ? '' : 'is-locked'
                }`.trim()}
                onClick={handleNudge}
                aria-label={
                  connected
                    ? `Enviar un zumbido a ${store.name}`
                    : `Zumbidos bloqueados hasta que ${store.name} acepte tu solicitud`
                }
                aria-disabled={!connected}
                title={
                  connected
                    ? 'Enviar zumbido'
                    : 'Los zumbidos se activan cuando acepten tu solicitud'
                }
              >
                <BellRing size={20} aria-hidden="true" />
                <span className="sr-only">Zumbido</span>
              </button>
              <div ref={cameraWrapRef} className="composer__camera-wrap">
                <button
                  type="button"
                  className={`composer__camera ${
                    cameraMenuOpen ? 'is-open' : ''
                  }`.trim()}
                  onClick={() => {
                    setEmojiOpen(false)
                    setToolsOpen(false)
                    dismissStickerPanel()
                    setCameraMenuOpen((open) => !open)
                  }}
                  aria-label="Abrir cámara y medios"
                  aria-haspopup="menu"
                  aria-expanded={cameraMenuOpen}
                  aria-controls="chat-camera-menu"
                  title="Cámara y medios"
                  disabled={capturingMedia}
                >
                  {capturingMedia ? (
                    <Loader2
                      size={19}
                      className="composer__voice-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Camera size={20} aria-hidden="true" />
                  )}
                </button>

                {cameraMenuOpen && (
                  <div
                    ref={cameraMenuRef}
                    id="chat-camera-menu"
                    className="camera-menu"
                    role="menu"
                    aria-label="Cámara y medios"
                  >
                    <span className="camera-menu__title">Cámara y medios</span>
                    <button
                      type="button"
                      role="menuitem"
                      className="camera-menu__item"
                      onClick={handleTakePhoto}
                    >
                      <span className="camera-menu__icon camera-menu__icon--photo">
                        <Camera size={16} aria-hidden="true" />
                      </span>
                      <span className="camera-menu__copy">
                        <strong>Tomar foto</strong>
                        <small>Cámara nativa · máxima resolución</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="camera-menu__item"
                      onClick={handleRecordVideo}
                    >
                      <span className="camera-menu__icon camera-menu__icon--video">
                        <Video size={16} aria-hidden="true" />
                      </span>
                      <span className="camera-menu__copy">
                        <strong>Grabar video</strong>
                        <small>Video original con sonido</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="camera-menu__item"
                      onClick={handleChooseFromGallery}
                    >
                      <span className="camera-menu__icon camera-menu__icon--gallery">
                        <Images size={16} aria-hidden="true" />
                      </span>
                      <span className="camera-menu__copy">
                        <strong>Elegir de la galería</strong>
                        <small>
                          Hasta {MAX_GALLERY_SELECTION} fotos o videos
                        </small>
                      </span>
                    </button>
                  </div>
                )}
              </div>
              <button
                type={hasDraft ? 'submit' : 'button'}
                className={hasDraft ? 'composer__send' : 'composer__mic'}
                onClick={hasDraft ? undefined : startVoice}
                aria-label={
                  hasDraft ? 'Enviar mensaje' : 'Grabar una nota de voz'
                }
                title={hasDraft ? 'Enviar mensaje' : 'Grabar nota de voz'}
              >
                {hasDraft ? (
                  <Send size={19} aria-hidden="true" />
                ) : (
                  <Mic size={19} aria-hidden="true" />
                )}
              </button>
            </>
          ) : voice.status === 'preview' && voice.draft ? (
            <div className="composer__voice-preview">
              <Suspense fallback={<div className="audio-player" aria-hidden="true" />}>
                <AudioMessagePlayer
                  key={voice.draft.url}
                  src={voice.draft.url}
                  durationMs={voice.draft.durationMs}
                  label="Vista previa"
                />
              </Suspense>
              <div className="composer__voice-actions">
                <button
                  type="button"
                  className="composer__voice-btn is-cancel"
                  onClick={voice.discard}
                  aria-label="Descartar nota de voz"
                  title="Descartar"
                >
                  <X size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="composer__voice-btn is-send"
                  onClick={voice.sendDraft}
                  aria-label="Enviar nota de voz"
                  title="Enviar nota de voz"
                >
                  <Send size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`composer__voice-status ${
                voice.status === 'recording' ? 'is-recording' : ''
              }`.trim()}
              aria-live="polite"
            >
              {voice.status === 'recording' ? (
                <>
                  <span className="composer__rec-dot" aria-hidden="true" />
                  <span className="composer__rec-time">
                    {formatAudioTime(voice.elapsedMs / 1000)}
                  </span>
                  <span className="composer__rec-hint">
                    Grabando nota de voz…
                  </span>
                  <button
                    type="button"
                    className="composer__voice-btn is-cancel"
                    onClick={voice.cancel}
                    aria-label="Cancelar la grabación"
                    title="Cancelar"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="composer__voice-btn is-stop"
                    onClick={() => voice.stop()}
                    aria-label="Detener y escuchar antes de enviar"
                    title="Detener y escuchar"
                  >
                    <Square size={15} fill="currentColor" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="composer__voice-btn is-send"
                    onClick={voice.sendNow}
                    aria-label="Enviar la nota de voz"
                    title="Enviar ahora"
                  >
                    <Send size={18} aria-hidden="true" />
                  </button>
                </>
              ) : (
                <>
                  <Loader2
                    size={17}
                    className="composer__voice-spin"
                    aria-hidden="true"
                  />
                  <span className="composer__rec-hint">
                    {voice.status === 'requesting'
                      ? 'Pidiendo permiso del micrófono…'
                      : voice.status === 'sending'
                        ? 'Enviando nota de voz…'
                        : 'Preparando nota de voz…'}
                  </span>
                  {voice.status === 'requesting' && (
                    <button
                      type="button"
                      className="composer__voice-btn is-cancel"
                      onClick={voice.cancel}
                      aria-label="Cancelar la solicitud del micrófono"
                    >
                      <X size={18} aria-hidden="true" />
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </form>

        {toolsOpen && (
          <div
            ref={toolsPanelRef}
            id="chat-tools-menu"
            className="composer__tools-sheet"
            role="dialog"
            aria-label="Opciones del chat"
          >
            <div className="composer__tools-head">
              <span>Opciones del chat</span>
              <button
                type="button"
                onClick={() => setToolsOpen(false)}
                aria-label="Cerrar opciones del chat"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="composer__tools-grid">
              <button
                type="button"
                className="composer__tools-item"
                onClick={() => {
                  setToolsOpen(false)
                  setCameraMenuOpen(false)
                  setEmojiOpen(false)
                  openStickerPanel()
                }}
                title="Stickers"
              >
                <span className="composer__tools-icon composer__tools-icon--sticker">
                  <Sticker size={19} aria-hidden="true" />
                </span>
                <span className="composer__tools-copy">
                  <strong>Stickers</strong>
                  <small>Envía y crea</small>
                </span>
              </button>
              <button
                type="button"
                className={`composer__tools-item ${
                  uploadingImage ? 'is-busy' : ''
                }`.trim()}
                onClick={handlePickImage}
                aria-disabled={uploadingImage}
                title="Adjuntar una foto"
              >
                <span className="composer__tools-icon composer__tools-icon--attach">
                  {uploadingImage ? (
                    <Loader2
                      size={19}
                      className="composer__voice-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Paperclip size={19} aria-hidden="true" />
                  )}
                </span>
                <span className="composer__tools-copy">
                  <strong>{uploadingImage ? 'Subiendo…' : 'Adjuntar'}</strong>
                  <small>Foto o video</small>
                </span>
              </button>
              <button
                type="button"
                className={`composer__tools-item ${
                  locating ? 'is-busy' : ''
                }`.trim()}
                onClick={handleLocation}
                aria-disabled={locating}
                title="Compartir mi ubicación"
              >
                <span className="composer__tools-icon composer__tools-icon--location">
                  {locating ? (
                    <Loader2
                      size={19}
                      className="composer__voice-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <MapPin size={19} aria-hidden="true" />
                  )}
                </span>
                <span className="composer__tools-copy">
                  <strong>{locating ? 'Buscando…' : 'Ubicación'}</strong>
                  <small>Tu ubicación</small>
                </span>
              </button>
            </div>
          </div>
        )}

        {emojiOpen && (
          <QuickEmojiPanel
            panelRef={emojiPanelRef}
            onPick={insertEmoji}
            onClose={closeEmojiPanel}
          />
        )}
        {stickerOpen && (
          <div ref={stickerPanelRef} className="sticker-panel-host">
            <Suspense fallback={null}>
              <StickerPanel
                closing={stickerClosing}
                onClose={closeStickerPanel}
                onSend={handleSendSticker}
                onNotify={showToast}
              />
            </Suspense>
          </div>
        )}
        </div>
      )}

      {vetoedOpen && (
        <Sheet
          title="Vetado"
          subtitle={`Mensajes de ${store.name}`}
          onClose={() => setVetoedOpen(false)}
          className="sheet--vetoed"
        >
          <div className="sheet__body vetoed-sheet">
            <div className="vetoed-sheet__person">
              <ContactAvatar contact={store} size="md" />
              <div>
                <strong>{store.name}</strong>
                <span>
                  @{store.username ?? store.name} ·{' '}
                  {vetoed.length === 1
                    ? '1 mensaje vetado'
                    : `${vetoed.length} mensajes vetados`}
                </span>
              </div>
            </div>

            <p className="vetoed-sheet__note">
              {connection === 'pending_in'
                ? `Acepta la solicitud de ${store.name} para que estos mensajes pasen a tu chat normal, con zumbidos y estados.`
                : connection === 'pending_out'
                  ? `Tu solicitud sigue pendiente. Cuando ${store.name} la acepte, estos mensajes se unirán al chat.`
                  : connection === 'rejected'
                    ? followState?.direction === 'in'
                      ? `Eliminaste la solicitud de ${store.name}. Puedes aceptarla de nuevo para recuperar el chat.`
                      : `${store.name} no aceptó tu solicitud. Puedes volver a pedirle seguir desde Contactos.`
                    : `Sigue a ${store.name} para desbloquear el chat completo.`}
            </p>

            <ul className="vetoed-sheet__list">
              {vetoed.map((message) => (
                <li
                  key={message.id}
                  className={`vetoed-item vetoed-item--${message.kind ?? 'text'}`}
                >
                  <ContactAvatar contact={store} size="sm" />
                  <div className="vetoed-item__body">
                    <div className="vetoed-item__head">
                      <strong>{store.name}</strong>
                      <time dateTime={message.sentAt}>
                        {formatTime(message.sentAt)}
                      </time>
                    </div>
                    <p className="vetoed-item__text">
                      {vetoedBody(message)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            {connection === 'pending_in' && requestId && (
              <div className="vetoed-sheet__actions">
                <button
                  type="button"
                  className="vetoed-sheet__accept"
                  onClick={async () => {
                    await handleAcceptRequest()
                    setVetoedOpen(false)
                  }}
                >
                  Aceptar y desbloquear
                </button>
                <button
                  type="button"
                  className="vetoed-sheet__reject"
                  onClick={handleRejectRequest}
                >
                  Rechazar
                </button>
              </div>
            )}

            {vetoedOpen && connection === 'pending_in' && !requestId && (
              <p className="vetoed-sheet__note">
                La solicitud ya no está disponible.
              </p>
            )}
          </div>
        </Sheet>
      )}

      {customizeOpen && (
        <Suspense fallback={null}>
          <ChatBackgroundSheet
            store={store}
            onClose={() => setCustomizeOpen(false)}
          />
        </Suspense>
      )}

      {mediaOpen && (
        <Sheet
          title="Fotos, videos y archivos"
          subtitle={`Compartido con ${store.name}`}
          onClose={() => setMediaOpen(false)}
          className="sheet--chat-media"
        >
          <div
            className="chat-media__tabs"
            role="tablist"
            aria-label="Contenido compartido en el chat"
          >
            {MEDIA_TAB_OPTIONS.map((tab, index) => {
              const active = mediaTab === tab.id
              const Icon = tab.Icon

              return (
                <button
                  key={tab.id}
                  id={`chat-media-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  className={`chat-media__tab ${active ? 'is-active' : ''}`.trim()}
                  aria-selected={active}
                  aria-controls={`chat-media-panel-${tab.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setMediaTab(tab.id)}
                  onKeyDown={(event) => handleMediaTabKeyDown(event, index)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{tab.label}</span>
                  <span className="chat-media__tab-count">
                    {mediaTabCounts[tab.id]}
                  </span>
                </button>
              )
            })}
          </div>

          <div
            id={`chat-media-panel-${mediaTab}`}
            className="sheet__body chat-media"
            role="tabpanel"
            aria-labelledby={`chat-media-tab-${mediaTab}`}
          >
            {mediaTab === 'multimedia' && (
              <>
                <section className="chat-media__section">
                  <h3 className="chat-media__title">
                    <Images size={16} aria-hidden="true" />
                    <span>Fotos y videos</span>
                    <span className="chat-media__count">
                      {mediaItems.length}
                    </span>
                  </h3>
                  {mediaItems.length === 0 ? (
                    <p className="chat-media__empty">
                      Todavía no hay fotos ni videos en este chat.
                    </p>
                  ) : (
                    <div className="chat-media__grid">
                      {mediaItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="chat-media__tile"
                          onClick={() => openGalleryItem(item.id)}
                          aria-label={`Abrir ${item.alt}`}
                          title={`${item.alt} · ${item.subtitle}`}
                        >
                          <ChatMediaTile item={item} />
                          {item.kind !== 'video' && (
                            <span className="chat-media__stamp">
                              {item.subtitle}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="chat-media__section">
                  <h3 className="chat-media__title">
                    <FileAudio size={16} aria-hidden="true" />
                    <span>Notas de voz</span>
                    <span className="chat-media__count">
                      {voiceMessages.length}
                    </span>
                  </h3>
                  {voiceMessages.length === 0 ? (
                    <p className="chat-media__empty">
                      No hay notas de voz guardadas en este chat.
                    </p>
                  ) : (
                    <ul className="chat-media__voices">
                      {voiceMessages.map((message) => (
                        <li key={message.id} className="chat-media__voice">
                          <div className="chat-media__voice-meta">
                            <strong>
                              {message.senderId === currentUser.id
                                ? 'Tú'
                                : store.name}
                            </strong>
                            <time dateTime={message.sentAt}>
                              {formatTime(message.sentAt)}
                            </time>
                          </div>
                          <Suspense
                            fallback={
                              <div
                                className="audio-player"
                                aria-hidden="true"
                              />
                            }
                          >
                            <AudioMessagePlayer
                              src={message.attachmentUrl}
                              durationMs={message.audioDurationMs}
                              isOwn={message.senderId === currentUser.id}
                            />
                          </Suspense>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}

            {mediaTab === 'archivos' && (
              <section className="chat-media__section">
                <h3 className="chat-media__title">
                  <FileText size={16} aria-hidden="true" />
                  <span>Archivos</span>
                  <span className="chat-media__count">
                    {fileMessages.length}
                  </span>
                </h3>
                {fileMessages.length === 0 ? (
                  <p className="chat-media__empty">
                    No hay archivos compartidos en este chat.
                  </p>
                ) : (
                  <ul className="chat-media__list">
                    {fileMessages.map((message) => {
                      const fileName =
                        String(
                          message.statusMeta?.fileName ||
                            message.text ||
                            'Archivo',
                        ).trim() || 'Archivo'
                      const mimeType = String(
                        message.statusMeta?.mimeType ?? '',
                      ).trim()
                      const kind = fileKindLabel(fileName, mimeType)
                      const own = message.senderId === currentUser.id
                      const url = String(message.attachmentUrl ?? '').trim()
                      const content = (
                        <>
                          <span
                            className="chat-media__item-icon"
                            aria-hidden="true"
                          >
                            <FileText size={18} />
                          </span>
                          <span className="chat-media__item-body">
                            <strong>{fileName}</strong>
                            <span className="chat-media__item-meta">
                              {own ? 'Tú' : store.name} ·{' '}
                              {formatTime(message.sentAt)} · {kind}
                            </span>
                          </span>
                          {url && (
                            <span
                              className="chat-media__item-action"
                              aria-hidden="true"
                            >
                              <ExternalLink size={15} />
                            </span>
                          )}
                        </>
                      )

                      return (
                        <li key={message.id}>
                          {url ? (
                            <a
                              className="chat-media__item chat-media__item--file"
                              href={url}
                              target="_blank"
                              rel="noreferrer noopener"
                              download={fileName}
                              title={`Abrir ${fileName}`}
                              onClick={() => {
                                ensureChatMediaCached(url, {
                                  kind: 'file',
                                  mode: 'force',
                                  fileName,
                                }).catch(() => {})
                              }}
                            >
                              {content}
                            </a>
                          ) : (
                            <div
                              className="chat-media__item chat-media__item--file"
                              title={fileName}
                            >
                              {content}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )}

            {mediaTab === 'enlaces' && (
              <section className="chat-media__section">
                <h3 className="chat-media__title">
                  <Link2 size={16} aria-hidden="true" />
                  <span>Enlaces</span>
                  <span className="chat-media__count">
                    {linkItems.length}
                  </span>
                </h3>
                {linkItems.length === 0 ? (
                  <p className="chat-media__empty">
                    No hay enlaces compartidos en este chat.
                  </p>
                ) : (
                  <ul className="chat-media__list">
                    {linkItems.map((item) => {
                      const own = item.message.senderId === currentUser.id

                      return (
                        <li key={item.id}>
                          <a
                            className="chat-media__item chat-media__item--link"
                            href={item.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            title={`Abrir ${item.url}`}
                          >
                            <span
                              className="chat-media__item-icon"
                              aria-hidden="true"
                            >
                              <Link2 size={18} />
                            </span>
                            <span className="chat-media__item-body">
                              <strong>{item.host}</strong>
                              <span className="chat-media__item-url">
                                {item.url}
                              </span>
                              <span className="chat-media__item-meta">
                                {own ? 'Tú' : store.name} ·{' '}
                                {formatTime(item.message.sentAt)}
                                {item.snippet ? ` · ${item.snippet}` : ''}
                              </span>
                            </span>
                            <span
                              className="chat-media__item-action"
                              aria-hidden="true"
                            >
                              <ExternalLink size={15} />
                            </span>
                          </a>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )}
          </div>
        </Sheet>
      )}

      {confirmAction && (
        <Sheet
          title={
            confirmAction === 'block'
              ? `Vetar / Bloquear a ${store.name}`
              : confirmAction === 'delete-selected'
                ? selectedCount === 1
                  ? '¿Eliminar este mensaje?'
                  : `¿Eliminar ${selectedCount} mensajes?`
                : 'Vaciar conversación'
          }
          subtitle={
            confirmAction === 'block'
              ? 'Dejará de poder contactarte'
              : confirmAction === 'delete-selected'
                ? `${selectedCount} seleccionado${selectedCount === 1 ? '' : 's'} · ${store.name}`
                : `Mensajes con ${store.name}`
          }
          onClose={() => {
            if (!deletingSelected) setConfirmAction(null)
          }}
          canBack={() => !deletingSelected}
          className="sheet--chat-confirm sheet--delete-choice"
        >
          {confirmAction === 'delete-selected' ? (
            <div className="sheet__body chat-confirm chat-delete-choice">
              <p>
                Elige si quieres ocultar la selección solo en este dispositivo
                o retirarla también para {store.name}.
              </p>
              <div className="chat-delete-choice__options">
                <button
                  type="button"
                  className="chat-delete-option chat-delete-option--me"
                  onClick={handleDeleteSelectedForMe}
                  disabled={deletingSelected}
                >
                  <span className="chat-delete-option__icon" aria-hidden="true">
                    <Trash2 size={18} />
                  </span>
                  <span className="chat-delete-option__text">
                    <strong>Eliminar para mí</strong>
                    <small>
                      Se oculta solo en este dispositivo. El resto de la
                      conversación no cambia.
                    </small>
                  </span>
                </button>
                <button
                  type="button"
                  className="chat-delete-option chat-delete-option--all"
                  onClick={handleDeleteSelectedForEveryone}
                  disabled={!canDeleteForEveryone || deletingSelected}
                  title={deleteForEveryoneHint || 'Eliminar para ambos'}
                >
                  <span className="chat-delete-option__icon" aria-hidden="true">
                    <Users size={18} />
                  </span>
                  <span className="chat-delete-option__text">
                    <strong>Eliminar para todos</strong>
                    <small>
                      {deleteForEveryoneHint ||
                        `Desaparecerá del chat de ${store.name} y del tuyo.`}
                    </small>
                  </span>
                </button>
              </div>
              <div className="chat-confirm__actions">
                <button
                  type="button"
                  className="chat-confirm__cancel"
                  onClick={() => setConfirmAction(null)}
                  disabled={deletingSelected}
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <div className="sheet__body chat-confirm">
              <p>
                {confirmAction === 'block'
                  ? `No podrá enviarte mensajes ni solicitudes de seguimiento. Podrás desbloquearlo más tarde desde Vetados.`
                  : 'Se ocultarán todos los mensajes de este chat en este dispositivo. Los mensajes que lleguen después seguirán apareciendo con normalidad.'}
              </p>
              <div className="chat-confirm__actions">
                <button
                  type="button"
                  className="chat-confirm__cancel"
                  onClick={() => setConfirmAction(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="chat-confirm__danger"
                  onClick={
                    confirmAction === 'block'
                      ? handleConfirmBlock
                      : handleConfirmClear
                  }
                >
                  {confirmAction === 'block' ? 'Vetar / Bloquear' : 'Vaciar'}
                </button>
              </div>
            </div>
          )}
        </Sheet>
      )}

      {actionsMessage && (
        <Sheet
          title="Opciones del mensaje"
          subtitle={
            actionsMessage.senderId === currentUser.id
              ? 'Tu mensaje'
              : `Mensaje de ${store.name}`
          }
          onClose={() => setActionsMessage(null)}
          className="sheet--message-actions"
        >
          <div className="sheet__body message-actions-sheet">
            <div className="message-actions__preview">
              <strong>
                {actionsMessage.senderId === currentUser.id
                  ? 'Tú'
                  : store.name}
              </strong>
              <MessagePreview message={actionsMessage} variant="sheet" />
            </div>

            <div
              className="message-actions__reactions"
              role="group"
              aria-label="Reaccionar al mensaje"
            >
              {MESSAGE_REACTIONS.map((reaction) => {
                const active = actionsReaction === reaction.emoji
                const blocked = Boolean(
                  actionsMessage.pending || actionsMessage.failed,
                )

                return (
                  <button
                    key={reaction.emoji}
                    type="button"
                    className={`message-reaction-option ${
                      active ? 'is-active' : ''
                    }`.trim()}
                    onClick={() => {
                      const target = actionsMessage
                      setActionsMessage(null)
                      handleMessageReact(target, reaction.emoji)
                    }}
                    disabled={blocked}
                    aria-label={
                      active
                        ? `Quitar reacción: ${reaction.label}`
                        : `Reaccionar con ${reaction.label}`
                    }
                    aria-pressed={active}
                    title={
                      blocked
                        ? 'Espera a que el mensaje se envíe'
                        : active
                          ? `${reaction.label} · Toca para quitar`
                          : reaction.label
                    }
                  >
                    <span aria-hidden="true">{reaction.emoji}</span>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              className="chat-actions-sheet__item"
              onClick={() => startReply(actionsMessage)}
              disabled={Boolean(
                actionsMessage.pending || actionsMessage.failed,
              )}
              title={
                actionsMessage.pending || actionsMessage.failed
                  ? 'Espera a que el mensaje se envíe'
                  : 'Responder citando este mensaje'
              }
            >
              <Reply size={18} aria-hidden="true" />
              <span>Responder</span>
            </button>

            <button
              type="button"
              className="chat-actions-sheet__item"
              onClick={() => startForward(actionsMessage)}
              disabled={actionsMessage.kind === 'nudge'}
              title={
                actionsMessage.kind === 'nudge'
                  ? 'Los zumbidos no se pueden reenviar'
                  : 'Reenviar a otra persona'
              }
            >
              <Forward size={18} aria-hidden="true" />
              <span>Reenviar</span>
            </button>

            {isStickerMessage(actionsMessage) && (
              <button
                type="button"
                className="chat-actions-sheet__item"
                onClick={handleSaveStickerMessage}
                disabled={
                  savingSticker ||
                  Boolean(actionsMessage.pending || actionsMessage.failed)
                }
                title={
                  actionsMessage.pending || actionsMessage.failed
                    ? 'Espera a que el sticker se envíe'
                    : 'Guardar en la pestaña Guardados para usarlo sin conexión'
                }
              >
                {savingSticker ? (
                  <Loader2
                    size={18}
                    className="sticker-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <BookmarkPlus size={18} aria-hidden="true" />
                )}
                <span>{savingSticker ? 'Guardando…' : 'Guardar sticker'}</span>
              </button>
            )}

            <button
              type="button"
              className="chat-actions-sheet__item chat-actions-sheet__item--ghost"
              onClick={() => setActionsMessage(null)}
            >
              <X size={18} aria-hidden="true" />
              <span>Cancelar</span>
            </button>
          </div>
        </Sheet>
      )}

      {selectionReactionAnchor && selectionReactionMessage && (
        <MessageReactionPicker
          anchor={selectionReactionAnchor}
          isOwn={selectionReactionMessage.senderId === currentUser.id}
          activeEmoji={selectionReactionEmoji}
          nonModal
          topInset={72}
          onPick={handleSelectionReactionPick}
          onClose={() => setSelectionReaction(null)}
        />
      )}

      {forwardTarget && (
        <Suspense fallback={null}>
          <ForwardSheet
            message={forwardTarget}
            excludeStoreId={store.id}
            onClose={() => setForwardTarget(null)}
            onForward={forwardMessage}
          />
        </Suspense>
      )}

      {mediaPreview && (
        <ChatMediaPreview
          items={mediaPreview.items}
          activeIndex={mediaPreview.index}
          sending={sendingPreview}
          failed={previewFailed}
          progress={sendProgress}
          onClose={closeMediaPreview}
          onCancelSend={cancelPreviewSend}
          onSend={handleSendPreview}
          onSelect={handleSelectPreviewItem}
          onRemove={handleRemovePreviewItem}
        />
      )}

      {preview && (
        <Suspense fallback={null}>
          <ImageLightbox
            image={preview.src}
            alt={preview.alt}
            title={preview.title}
            subtitle={preview.subtitle}
            onClose={() => setPreview(null)}
          />
        </Suspense>
      )}

      {viewerItem && (
        <Suspense fallback={null}>
          <ImageLightbox
            items={mediaItems}
            index={viewerIndex}
            onIndexChange={handleViewerIndexChange}
            onClose={() => setViewerMessageId(null)}
            onReply={handleViewerReply}
            onReact={handleViewerReact}
            onForward={handleViewerForward}
            onOpenMessage={handleViewerOpenMessage}
            myReaction={viewerReaction}
            backLabel="Volver al chat"
          />
        </Suspense>
      )}

      {openedStatus && (
        <Suspense fallback={null}>
          <StatusQuickView
            key={openedStatus.id}
            status={openedStatus}
            statuses={activeStatuses}
            onClose={() => setOpenedStatusId(null)}
            onOpenChat={(storeOrId) => {
              setOpenedStatusId(null)
              openChatForStore(storeOrId)
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
