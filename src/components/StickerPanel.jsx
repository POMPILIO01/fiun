import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  ArrowLeft,
  Bookmark,
  Check,
  ClipboardPaste,
  ImageDown,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Sticker,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react'
import {
  BASE_STICKER_PACKS,
  SAVED_PACK_META,
  STORE_PACK_SUGGESTIONS,
  STORE_RESULTS_PER_PAGE,
} from '../config/stickers'
import {
  buildCustomPack,
  buildSavedPack,
  fetchKlipyStickers,
  getStickerState,
  hydrateStickers,
  importStickerFiles,
  installStorePack,
  saveCustomSticker,
  searchLocalStickers,
  uninstallStorePack,
} from '../services/stickerStore'
import {
  extractClipboardImageFiles,
  readClipboardImageFiles,
} from '../utils/clipboardImages'
import { isBrowserOnline } from '../utils/network'

/**
 * Cuadrícula de stickers memorizada: al escribir en la búsqueda o cambiar de
 * pestaña solo se repinta lo necesario, sin animar cada imagen de la cuadrícula.
 * La respuesta al tocar es una única transformación CSS acelerada por GPU.
 */
const StickerTile = memo(function StickerTile({ sticker, onPick, flashed }) {
  const src = sticker.previewUrl || sticker.url
  const missing = Boolean(sticker.missing || !src)

  return (
    <button
      type="button"
      className={`sticker-tile ${flashed ? 'is-picked' : ''}`.trim()}
      onClick={() => onPick(sticker)}
      disabled={missing}
      aria-label={
        missing
          ? `${sticker.label} no está guardado sin conexión`
          : `Enviar sticker ${sticker.label}`
      }
      title={sticker.label}
    >
      {missing ? (
        <span className="sticker-tile__missing">
          <WifiOff size={16} aria-hidden="true" />
          <span>Sin conexión</span>
        </span>
      ) : (
        <img
          className="sticker-tile__img"
          src={src}
          alt=""
          width="96"
          height="96"
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      )}
    </button>
  )
})

const RemoteStickerGrid = memo(function RemoteStickerGrid({
  items,
  onPick,
  flashingId,
}) {
  return (
    <div className="sticker-grid" role="list" aria-label="Stickers de KLIPY">
      {items.map((sticker) => (
        <div className="sticker-grid__cell" role="listitem" key={sticker.id}>
          <StickerTile
            sticker={sticker}
            onPick={onPick}
            flashed={flashingId === sticker.id}
          />
        </div>
      ))}
    </div>
  )
})

function addUniqueUrls(target, list) {
  for (const sticker of list) {
    if (sticker.hydrated && sticker.url) target.add(sticker.url)
  }
}

function revokeAllUrls(setRef) {
  for (const url of setRef.current) {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // El WebView pudo liberar el object URL antes; no es un error real.
    }
  }
  setRef.current.clear()
}

export default function StickerPanel({
  closing = false,
  onClose,
  onSend,
  onNotify,
}) {
  const [stickerState, setStickerState] = useState(() => getStickerState())
  const [view, setView] = useState('packs')
  // La ventana se monta solo al abrirse; el estado del pack activo se conserva
  // mientras esté abierta y se reinicia al volver a pulsar "Stickers".
  const [selectedPackId, setSelectedPackId] = useState(
    () => SAVED_PACK_META.id,
  )
  const [packQuery, setPackQuery] = useState('')
  const [storeQuery, setStoreQuery] = useState('')
  const [gridStickers, setGridStickers] = useState(() => [])
  const [gridLoading, setGridLoading] = useState(false)
  const [flashingId, setFlashingId] = useState('')

  const [storeItems, setStoreItems] = useState([])
  const [storePage, setStorePage] = useState(1)
  const [storeHasMore, setStoreHasMore] = useState(false)
  const [storeLoading, setStoreLoading] = useState(false)
  const [storeLoadingMore, setStoreLoadingMore] = useState(false)
  const [storeError, setStoreError] = useState('')
  const [storeReloadKey, setStoreReloadKey] = useState(0)
  const [installingPackId, setInstallingPackId] = useState('')
  const [installProgress, setInstallProgress] = useState(null)

  const [createFile, setCreateFile] = useState(null)
  const [createPreview, setCreatePreview] = useState('')
  const [createLabel, setCreateLabel] = useState('')
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [pasteBusy, setPasteBusy] = useState(false)
  const [importProgress, setImportProgress] = useState(null)

  const fileInputRef = useRef(null)
  const importInputRef = useRef(null)
  const tabsRef = useRef(null)
  const objectUrlsRef = useRef(new Set())
  const hydrateTokenRef = useRef(0)
  const flashTimerRef = useRef(0)
  const createPreviewRef = useRef('')
  const loadMoreControllerRef = useRef(null)

  const packQueryActive = Boolean(packQuery.trim())
  const storeQueryActive = Boolean(storeQuery.trim())

  const allPacks = useMemo(() => {
    const savedPack = buildSavedPack(stickerState)
    const customPack = buildCustomPack(stickerState)
    const storePacks = stickerState.packs.map((pack) => ({
      ...pack,
      builtIn: false,
      removable: true,
    }))
    return [
      savedPack,
      ...BASE_STICKER_PACKS,
      ...(customPack ? [customPack] : []),
      ...storePacks,
    ]
  }, [stickerState])

  const selectedPack =
    allPacks.find((pack) => pack.id === selectedPackId) ?? allPacks[0] ?? null
  const activePackId = selectedPack?.id ?? BASE_STICKER_PACKS[0]?.id ?? 'fiun'
  const installedPackIds = useMemo(
    () => new Set(stickerState.packs.map((pack) => pack.id)),
    [stickerState],
  )
  const customCount = stickerState.custom.length
  const savedCount = stickerState.saved.length

  // Carga la cuadrícula del pack activo o de los resultados locales de búsqueda.
  useEffect(() => {
    if (view !== 'packs') return undefined

    const query = packQuery.trim()
    let source
    if (query) {
      source = searchLocalStickers(query, BASE_STICKER_PACKS, stickerState)
    } else {
      const pack =
        allPacks.find((item) => item.id === activePackId) ?? allPacks[0]
      source = pack
        ? pack.stickers.map((sticker) => ({
            ...sticker,
            packId: pack.id,
            packTitle: pack.title,
            packIcon: pack.icon,
          }))
        : []
    }

    const token = hydrateTokenRef.current + 1
    hydrateTokenRef.current = token
    revokeAllUrls(objectUrlsRef)

    if (source.every((sticker) => Boolean(sticker.url))) {
      // oxlint-disable-next-line react/set-state-in-effect
      setGridStickers(source)
      setGridLoading(false)
      return undefined
    }

    // oxlint-disable-next-line react/set-state-in-effect
    setGridLoading(true)
    hydrateStickers(source)
      .then((list) => {
        if (hydrateTokenRef.current !== token) {
          for (const sticker of list) {
            if (sticker.hydrated && sticker.url) URL.revokeObjectURL(sticker.url)
          }
          return
        }
        addUniqueUrls(objectUrlsRef.current, list)
        setGridStickers(list)
        setGridLoading(false)
      })
      .catch(() => {
        if (hydrateTokenRef.current === token) {
          setGridStickers([])
          setGridLoading(false)
        }
      })

    return () => {
      if (hydrateTokenRef.current === token) hydrateTokenRef.current += 1
    }
  }, [view, packQuery, activePackId, allPacks, stickerState])

  // Mantiene visible la pestaña activa cuando hay varios packs instalados.
  useEffect(() => {
    if (view !== 'packs' || packQueryActive) return
    const container = tabsRef.current
    const active = container?.querySelector('.sticker-tab.is-active')
    if (!container || !active) return

    const containerRect = container.getBoundingClientRect()
    const activeRect = active.getBoundingClientRect()
    if (
      activeRect.left < containerRect.left ||
      activeRect.right > containerRect.right
    ) {
      container.scrollLeft +=
        activeRect.left -
        containerRect.left -
        (containerRect.width - activeRect.width) / 2
    }
  }, [view, packQueryActive, activePackId, allPacks.length])

  // Libera los object URLs de stickers guardados al cerrar la ventana.
  useEffect(() => {
    const urls = objectUrlsRef.current
    const preview = createPreviewRef
    return () => {
      revokeAllUrls({ current: urls })
      window.clearTimeout(flashTimerRef.current)
      loadMoreControllerRef.current?.abort()
      if (preview.current) URL.revokeObjectURL(preview.current)
    }
  }, [])

  // Tienda KLIPY: tendencias al entrar y búsqueda con retardo corto.
  useEffect(() => {
    if (view !== 'store') return undefined

    const controller = new AbortController()
    let active = true
    const query = storeQuery.trim()

    // oxlint-disable-next-line react/set-state-in-effect
    setStoreLoading(true)
    setStoreError('')
    setStoreLoadingMore(false)
    setStoreItems([])
    setStoreHasMore(false)

    const timer = window.setTimeout(
      () => {
        fetchKlipyStickers({
          query,
          page: 1,
          perPage: STORE_RESULTS_PER_PAGE,
          signal: controller.signal,
        })
          .then((result) => {
            if (!active) return
            setStoreItems(result.items)
            setStorePage(1)
            setStoreHasMore(result.hasMore)
            setStoreLoading(false)
          })
          .catch((error) => {
            if (!active || controller.signal.aborted) return
            setStoreItems([])
            setStoreHasMore(false)
            setStoreError(
              error?.message || 'No se pudo conectar con la tienda KLIPY.',
            )
            setStoreLoading(false)
          })
      },
      query ? 380 : 0,
    )

    return () => {
      active = false
      window.clearTimeout(timer)
      controller.abort()
      loadMoreControllerRef.current?.abort()
    }
  }, [view, storeQuery, storeReloadKey])

  const clearObjectUrls = useCallback(() => {
    revokeAllUrls(objectUrlsRef)
  }, [])

  const refreshState = useCallback(() => {
    setStickerState(getStickerState())
  }, [])

  const handlePick = useCallback(
    (sticker) => {
      setFlashingId(sticker.id)
      window.clearTimeout(flashTimerRef.current)
      flashTimerRef.current = window.setTimeout(() => setFlashingId(''), 230)
      onSend?.(sticker)
      // Enviar desde la ventana de Stickers la cierra/minimiza; el panel de
      // guiños y emojis es independiente y sigue abierto para enviar varios.
      onClose?.()
    },
    [onClose, onSend],
  )

  const handleSelectPack = useCallback((packId) => {
    setPackQuery('')
    setSelectedPackId(packId)
  }, [])

  const openStore = useCallback(
    (initialQuery = '') => {
      clearObjectUrls()
      setGridStickers([])
      setStoreQuery(initialQuery)
      setStoreError('')
      setStoreItems([])
      setView('store')
    },
    [clearObjectUrls],
  )

  const openCreate = useCallback(() => {
    clearObjectUrls()
    setGridStickers([])
    setCreateError('')
    setView('create')
  }, [clearObjectUrls])

  const resetCreatePreview = useCallback(() => {
    if (createPreviewRef.current) {
      URL.revokeObjectURL(createPreviewRef.current)
      createPreviewRef.current = ''
    }
    setCreatePreview('')
  }, [])

  const goBackToPacks = useCallback(() => {
    if (view === 'create') {
      resetCreatePreview()
      setCreateFile(null)
      setCreateLabel('')
      setCreateError('')
    }
    if (view === 'store') setStoreError('')
    clearObjectUrls()
    setView('packs')
  }, [clearObjectUrls, resetCreatePreview, view])

  const handleSearchInStore = useCallback(() => {
    openStore(packQuery.trim())
  }, [openStore, packQuery])

  const handleLoadMore = useCallback(async () => {
    if (storeLoading || storeLoadingMore || !storeHasMore) return

    setStoreLoadingMore(true)
    const controller = new AbortController()
    loadMoreControllerRef.current = controller

    try {
      const result = await fetchKlipyStickers({
        query: storeQuery.trim(),
        page: storePage + 1,
        perPage: STORE_RESULTS_PER_PAGE,
        signal: controller.signal,
      })
      setStoreItems((previous) => {
        const seen = new Set(previous.map((item) => item.id))
        return [
          ...previous,
          ...result.items.filter((item) => !seen.has(item.id)),
        ]
      })
      setStorePage((page) => page + 1)
      setStoreHasMore(result.hasMore)
    } catch (error) {
      if (!controller.signal.aborted) {
        setStoreError(
          error?.message || 'No se pudieron cargar más stickers.',
        )
      }
    } finally {
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null
        setStoreLoadingMore(false)
      }
    }
  }, [storeHasMore, storeLoading, storeLoadingMore, storePage, storeQuery])

  const handleInstallPack = useCallback(
    async (suggestion) => {
      if (installingPackId) return

      if (installedPackIds.has(suggestion.id)) {
        clearObjectUrls()
        setSelectedPackId(suggestion.id)
        setPackQuery('')
        setView('packs')
        return
      }

      if (!isBrowserOnline()) {
        setStoreError('Sin conexión a internet. Prueba los packs base locales.')
        return
      }

      setInstallingPackId(suggestion.id)
      setInstallProgress({ done: 0, total: suggestion.stickers || 8 })
      setStoreError('')

      try {
        const pack = await installStorePack(suggestion, {
          onProgress: (progress) => setInstallProgress(progress),
        })
        refreshState()
        clearObjectUrls()
        setSelectedPackId(pack.id)
        setPackQuery('')
        setView('packs')
        onNotify?.(
          `Pack «${pack.title}» instalado. Ya puedes usarlo sin conexión.`,
        )
      } catch (error) {
        const message = error?.message || 'No se pudo instalar el pack.'
        setStoreError(message)
        onNotify?.(message)
      } finally {
        setInstallingPackId('')
        setInstallProgress(null)
      }
    },
    [
      clearObjectUrls,
      installedPackIds,
      installingPackId,
      onNotify,
      refreshState,
    ],
  )

  const handleUninstallPack = useCallback(async () => {
    if (!selectedPack?.removable || selectedPack.builtIn) return
    const packTitle = selectedPack.title
    try {
      await uninstallStorePack(selectedPack.id)
      refreshState()
      setSelectedPackId(BASE_STICKER_PACKS[0]?.id ?? 'fiun')
      onNotify?.(`Pack «${packTitle}» quitado del teléfono.`)
    } catch {
      onNotify?.('No se pudo quitar el pack.')
    }
  }, [onNotify, refreshState, selectedPack])

  const handleCreateFileChange = useCallback(
    (event) => {
      const file = event.target.files?.[0] ?? null
      event.target.value = ''
      if (!file) return

      if (!String(file.type ?? '').startsWith('image/')) {
        setCreateError('Elige una foto o una imagen compatible.')
        return
      }

      if (createPreviewRef.current) {
        URL.revokeObjectURL(createPreviewRef.current)
      }
      const previewUrl = URL.createObjectURL(file)
      createPreviewRef.current = previewUrl
      setCreatePreview(previewUrl)
      setCreateFile(file)
      setCreateError('')
      setCreateLabel((current) => {
        if (current.trim()) return current
        const clean = String(file.name ?? '')
          .replace(/\.[^.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .trim()
        return clean.slice(0, 24) || 'Mi sticker'
      })
    },
    [],
  )

  const handleSaveCustom = useCallback(async () => {
    if (createBusy) return
    if (!createFile) {
      setCreateError('Elige una foto o imagen primero.')
      return
    }

    setCreateBusy(true)
    setCreateError('')
    try {
      await saveCustomSticker(createFile, { label: createLabel })
      refreshState()
      resetCreatePreview()
      setCreateFile(null)
      setCreateLabel('')
      clearObjectUrls()
      setSelectedPackId('custom')
      setPackQuery('')
      setView('packs')
      onNotify?.('Sticker guardado en «Mis stickers». Ya funciona sin conexión.')
    } catch (error) {
      setCreateError(error?.message || 'No se pudo crear el sticker.')
    } finally {
      setCreateBusy(false)
    }
  }, [
    clearObjectUrls,
    createBusy,
    createFile,
    createLabel,
    onNotify,
    refreshState,
    resetCreatePreview,
  ])

  const finishStickerImport = useCallback(
    (summary, actionLabel) => {
      if (summary.imported > 0) {
        refreshState()
        clearObjectUrls()
        setSelectedPackId(SAVED_PACK_META.id)
        setPackQuery('')
        setView('packs')
        const omitted = summary.skipped + summary.failed
        const omittedText =
          omitted > 0
            ? ` · ${omitted} ${omitted === 1 ? 'archivo omitido' : 'archivos omitidos'}`
            : ''
        const limitText =
          summary.full && summary.lastError
            ? ` ${summary.lastError}`
            : ''
        onNotify?.(
          summary.imported === 1
            ? `${actionLabel === 'paste' ? 'Sticker pegado y guardado' : 'Sticker importado y guardado'} en «Guardados».${omittedText}${limitText}`
            : `${summary.imported} stickers ${
                actionLabel === 'paste'
                  ? 'pegados y guardados'
                  : 'importados'
              } en «Guardados».${omittedText}${limitText}`,
        )
        return true
      }
      if (summary.lastError) onNotify?.(summary.lastError)
      return false
    },
    [clearObjectUrls, onNotify, refreshState],
  )

  const handleImportFiles = useCallback(
    async (event) => {
      const files = Array.from(event.target.files ?? [])
      event.target.value = ''
      if (files.length === 0 || importBusy || pasteBusy) return

      setImportBusy(true)
      setImportProgress({ imported: 0, processed: 0, total: files.length })
      try {
        const summary = await importStickerFiles(files, {
          onProgress: (progress) => setImportProgress(progress),
        })
        finishStickerImport(summary, 'import')
      } catch (error) {
        onNotify?.(
          error?.message || 'No se pudieron importar los stickers.',
        )
      } finally {
        setImportBusy(false)
        setImportProgress(null)
      }
    },
    [finishStickerImport, importBusy, onNotify, pasteBusy],
  )

  const handlePasteImages = useCallback(
    async (files) => {
      if (!Array.isArray(files) || files.length === 0) return
      if (importBusy || pasteBusy) return

      setPasteBusy(true)
      setImportProgress({ imported: 0, processed: 0, total: files.length })
      try {
        const summary = await importStickerFiles(files, {
          defaultLabel: 'Sticker pegado',
          onProgress: (progress) => setImportProgress(progress),
        })
        finishStickerImport(summary, 'paste')
      } catch (error) {
        onNotify?.(error?.message || 'No se pudo pegar el sticker.')
      } finally {
        setPasteBusy(false)
        setImportProgress(null)
      }
    },
    [finishStickerImport, importBusy, onNotify, pasteBusy],
  )

  const handlePasteFromClipboard = useCallback(async () => {
    if (importBusy || pasteBusy) return
    let files = []
    try {
      files = await readClipboardImageFiles()
    } catch {
      files = []
    }
    if (files.length === 0) {
      onNotify?.(
        'No hay imágenes en el portapapeles. Copia un sticker o imagen e inténtalo de nuevo.',
      )
      return
    }
    await handlePasteImages(files)
  }, [handlePasteImages, importBusy, onNotify, pasteBusy])

  const title =
    view === 'store'
      ? 'Tienda gratis'
      : view === 'create'
        ? 'Crear sticker'
        : 'Stickers'
  const subtitle =
    view === 'store'
      ? 'Packs y stickers gratis de KLIPY'
      : view === 'create'
        ? 'Recorta tu foto y guárdala como sticker'
        : 'Toca uno para enviarlo al chat'

  const importStatusText = importBusy
    ? importProgress?.imported
      ? `Importando… ${importProgress.imported} guardados`
      : 'Importando stickers…'
    : pasteBusy
      ? importProgress?.imported
        ? `Pegando… ${importProgress.imported} guardados`
        : 'Guardando sticker pegado…'
      : ''

  // En «Guardados», pegar con el teclado (Ctrl+V o mantener pulsado en el
  // campo) guarda directamente la imagen como sticker.
  useEffect(() => {
    if (view !== 'packs' || selectedPack?.id !== SAVED_PACK_META.id) {
      return undefined
    }

    const listener = (event) => {
      if (event.defaultPrevented) return
      const files = extractClipboardImageFiles(event.clipboardData)
      if (files.length === 0) return
      event.preventDefault()
      handlePasteImages(files)
    }

    document.addEventListener('paste', listener)
    return () => document.removeEventListener('paste', listener)
  }, [view, selectedPack?.id, handlePasteImages])

  return (
    <section
      id="chat-stickers"
      className={`sticker-panel ${closing ? 'is-closing' : ''}`.trim()}
      role="dialog"
      aria-label="Stickers"
    >
      <header className="sticker-panel__head">
        <div className="sticker-panel__heading">
          {view !== 'packs' ? (
            <button
              type="button"
              className="sticker-panel__icon-btn"
              onClick={goBackToPacks}
              aria-label="Volver a mis stickers"
              title="Volver"
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          ) : (
            <span className="sticker-panel__mark" aria-hidden="true">
              <Sticker size={16} />
            </span>
          )}
          <span className="sticker-panel__titles">
            <strong>{title}</strong>
            <small>{subtitle}</small>
          </span>
        </div>
        <button
          type="button"
          className="sticker-panel__icon-btn"
          onClick={onClose}
          aria-label="Cerrar stickers"
          title="Cerrar"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </header>

      {view === 'packs' && (
        <>
          <input
            ref={importInputRef}
            type="file"
            accept="image/*,.webp,.wastickers,application/zip,application/octet-stream"
            multiple
            className="sticker-creator__input"
            onChange={handleImportFiles}
            aria-hidden="true"
            tabIndex={-1}
          />
          <div className="sticker-panel__searchrow">
            <label className="sticker-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={packQuery}
                onChange={(event) => setPackQuery(event.target.value)}
                placeholder="Search KLIPY"
                aria-label="Buscar stickers"
                autoComplete="off"
                enterKeyHint="search"
              />
              {packQuery && (
                <button
                  type="button"
                  className="sticker-search__clear"
                  onClick={() => setPackQuery('')}
                  aria-label="Borrar búsqueda"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </label>
            <button
              type="button"
              className="sticker-action sticker-action--store"
              onClick={() => openStore(packQuery.trim())}
              title="Abrir tienda gratuita"
            >
              <ShoppingBag size={15} aria-hidden="true" />
              <span>Tienda</span>
            </button>
            <button
              type="button"
              className="sticker-action sticker-action--create"
              onClick={openCreate}
              title="Crear un sticker propio"
            >
              <Plus size={15} aria-hidden="true" />
              <span>Crear</span>
            </button>
          </div>

          {!packQueryActive && (
            <div
              ref={tabsRef}
              className="sticker-tabs"
              role="tablist"
              aria-label="Packs de stickers"
            >
              {allPacks.map((pack) => {
                const active = pack.id === selectedPack?.id
                return (
                  <button
                    key={pack.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`sticker-tab ${active ? 'is-active' : ''}`.trim()}
                    onClick={() => handleSelectPack(pack.id)}
                  >
                    <span className="sticker-tab__icon" aria-hidden="true">
                      {pack.id === SAVED_PACK_META.id ? (
                        <Bookmark size={13} strokeWidth={2.4} />
                      ) : (
                        pack.icon
                      )}
                    </span>
                    <span className="sticker-tab__label">{pack.title}</span>
                    {pack.id === SAVED_PACK_META.id && savedCount > 0 && (
                      <span className="sticker-tab__count">{savedCount}</span>
                    )}
                    {pack.id === 'custom' && customCount > 0 && (
                      <span className="sticker-tab__count">{customCount}</span>
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {!packQueryActive &&
            selectedPack?.id === SAVED_PACK_META.id && (
              <div className="sticker-saved-bar">
                <span className="sticker-saved-bar__copy">
                  <span>
                    {savedCount > 0
                      ? `${savedCount} ${
                          savedCount === 1
                            ? 'sticker guardado'
                            : 'stickers guardados'
                        } en tu teléfono`
                      : 'Guarda stickers de tus chats o impórtalos desde tu teléfono'}
                  </span>
                  <small title="Formatos compatibles">
                    {importStatusText || 'WebP, imágenes y .wastickers'}
                  </small>
                </span>
                <span className="sticker-saved-bar__actions">
                  <button
                    type="button"
                    className="sticker-btn sticker-btn--brand sticker-saved-bar__import"
                    onClick={() => importInputRef.current?.click()}
                    disabled={importBusy || pasteBusy}
                    title="Importar WebP, imágenes o packs .wastickers"
                  >
                    {importBusy ? (
                      <Loader2
                        size={14}
                        className="sticker-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <ImageDown size={14} aria-hidden="true" />
                    )}
                    <span>{importBusy ? 'Importando…' : 'Importar'}</span>
                  </button>
                  <button
                    type="button"
                    className="sticker-btn sticker-saved-bar__paste"
                    onClick={handlePasteFromClipboard}
                    disabled={importBusy || pasteBusy}
                    title="Pegar sticker o imagen del portapapeles"
                  >
                    {pasteBusy ? (
                      <Loader2
                        size={14}
                        className="sticker-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <ClipboardPaste size={14} aria-hidden="true" />
                    )}
                    <span>{pasteBusy ? 'Pegando…' : 'Pegar'}</span>
                  </button>
                </span>
              </div>
            )}

          {packQueryActive && (
            <div className="sticker-panel__sectionhead">
              <span>
                Tus stickers · {gridStickers.length}
              </span>
              <button
                type="button"
                className="sticker-link"
                onClick={handleSearchInStore}
              >
                <ShoppingBag size={13} aria-hidden="true" />
                Buscar en tienda KLIPY
              </button>
            </div>
          )}

          <div className="sticker-panel__body">
            {gridLoading ? (
              <div className="sticker-state" role="status">
                <Loader2
                  size={18}
                  className="sticker-spin"
                  aria-hidden="true"
                />
                <span>Cargando tus stickers…</span>
              </div>
            ) : gridStickers.length > 0 ? (
              <div
                className="sticker-grid"
                role="list"
                aria-label="Stickers"
              >
                {gridStickers.map((sticker) => (
                  <div
                    className="sticker-grid__cell"
                    role="listitem"
                    key={sticker.id}
                  >
                    <StickerTile
                      sticker={sticker}
                      onPick={handlePick}
                      flashed={flashingId === sticker.id}
                    />
                  </div>
                ))}
              </div>
            ) : packQueryActive ? (
              <div className="sticker-empty">
                <Search size={20} aria-hidden="true" />
                <strong>Sin resultados guardados</strong>
                <span>
                  {isBrowserOnline()
                    ? 'Prueba a buscar en la tienda gratuita KLIPY.'
                    : 'Sin conexión: solo puedes usar tus stickers guardados.'}
                </span>
                <button
                  type="button"
                  className="sticker-btn sticker-btn--brand"
                  onClick={handleSearchInStore}
                >
                  <ShoppingBag size={14} aria-hidden="true" />
                  Buscar en la tienda
                </button>
              </div>
            ) : selectedPack?.id === SAVED_PACK_META.id ? (
              <div className="sticker-empty">
                <Bookmark size={20} aria-hidden="true" />
                <strong>Aún no tienes stickers guardados</strong>
                <span>
                  Toca o mantén presionado un sticker recibido en tus chats
                  para guardarlo aquí. También puedes importar WebP, imágenes o
                  packs de WhatsApp (.wastickers) o pegar del portapapeles.
                </span>
                <div className="sticker-empty__actions">
                  <button
                    type="button"
                    className="sticker-btn sticker-btn--brand"
                    onClick={() => importInputRef.current?.click()}
                    disabled={importBusy || pasteBusy}
                  >
                    <ImageDown size={14} aria-hidden="true" />
                    Importar desde el teléfono
                  </button>
                  <button
                    type="button"
                    className="sticker-btn"
                    onClick={handlePasteFromClipboard}
                    disabled={importBusy || pasteBusy}
                  >
                    {pasteBusy ? (
                      <Loader2
                        size={14}
                        className="sticker-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <ClipboardPaste size={14} aria-hidden="true" />
                    )}
                    {pasteBusy ? 'Pegando…' : 'Pegar del portapapeles'}
                  </button>
                </div>
              </div>
            ) : selectedPack?.id === 'custom' ? (
              <div className="sticker-empty">
                <Sparkles size={20} aria-hidden="true" />
                <strong>Tu pack está vacío</strong>
                <span>
                  Crea un sticker desde una foto y úsalo sin conexión.
                </span>
                <button
                  type="button"
                  className="sticker-btn sticker-btn--brand"
                  onClick={openCreate}
                >
                  <Plus size={14} aria-hidden="true" />
                  Crear sticker
                </button>
              </div>
            ) : (
              <div className="sticker-empty">
                <Sticker size={20} aria-hidden="true" />
                <strong>Este pack no tiene stickers</strong>
                <span>Prueba con otro pack o instala uno en la tienda.</span>
              </div>
            )}
          </div>

          <footer className="sticker-panel__foot">
            {selectedPack?.removable &&
            !selectedPack.builtIn &&
            !packQueryActive ? (
              <>
                <span>Pack guardado en tu teléfono · funciona sin conexión</span>
                <button
                  type="button"
                  className="sticker-link sticker-link--danger"
                  onClick={handleUninstallPack}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  Quitar pack
                </button>
              </>
            ) : (
              <span>
                {packQueryActive
                  ? 'Resultados guardados en tu teléfono'
                  : selectedPack?.id === SAVED_PACK_META.id
                    ? 'Tus stickers guardados en WebP ligero · disponibles sin conexión'
                    : selectedPack?.id === 'custom' && !selectedPack.builtIn
                      ? 'Tus stickers propios · guardados sin conexión'
                      : 'Packs base incluidos · funcionan sin conexión'}
              </span>
            )}
          </footer>
        </>
      )}

      {view === 'store' && (
        <>
          <div className="sticker-panel__searchrow">
            <label className="sticker-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={storeQuery}
                onChange={(event) => setStoreQuery(event.target.value)}
                placeholder="Search KLIPY"
                aria-label="Buscar en la tienda KLIPY"
                autoComplete="off"
                enterKeyHint="search"
              />
              {storeQuery && (
                <button
                  type="button"
                  className="sticker-search__clear"
                  onClick={() => setStoreQuery('')}
                  aria-label="Borrar búsqueda de la tienda"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </label>
            <button
              type="button"
              className="sticker-action sticker-action--store"
              onClick={() => setStoreReloadKey((key) => key + 1)}
              title="Actualizar tienda"
              aria-label="Actualizar tienda"
            >
              <RefreshCw
                size={15}
                className={storeLoading ? 'sticker-spin' : ''}
                aria-hidden="true"
              />
              <span>Actualizar</span>
            </button>
          </div>

          <div className="sticker-panel__body">
            {!storeQueryActive && (
              <section
                className="sticker-store-packs"
                aria-label="Packs gratis para instalar"
              >
                <div className="sticker-panel__sectionhead">
                  <span>Packs gratis para usar sin conexión</span>
                </div>
                <div className="sticker-packcards">
                  {STORE_PACK_SUGGESTIONS.map((suggestion) => {
                    const installed = installedPackIds.has(suggestion.id)
                    const installing = installingPackId === suggestion.id
                    const progress = installing ? installProgress : null
                    return (
                      <article
                        key={suggestion.id}
                        className={`sticker-packcard ${
                          installed ? 'is-installed' : ''
                        }`.trim()}
                      >
                        <span
                          className="sticker-packcard__icon"
                          aria-hidden="true"
                        >
                          {suggestion.icon}
                        </span>
                        <span className="sticker-packcard__copy">
                          <strong>{suggestion.title}</strong>
                          <small>
                            {installing && progress
                              ? `Descargando ${progress.done}/${progress.total}…`
                              : installed
                                ? 'Instalado en tu teléfono'
                                : `${suggestion.stickers} stickers KLIPY`}
                          </small>
                        </span>
                        <button
                          type="button"
                          className={`sticker-packcard__btn ${
                            installed ? 'is-installed' : ''
                          }`.trim()}
                          onClick={() => handleInstallPack(suggestion)}
                          disabled={
                            Boolean(installingPackId) && !installing
                          }
                        >
                          {installing ? (
                            <Loader2
                              size={13}
                              className="sticker-spin"
                              aria-hidden="true"
                            />
                          ) : installed ? (
                            <Check size={13} aria-hidden="true" />
                          ) : (
                            <Plus size={13} aria-hidden="true" />
                          )}
                          <span>
                            {installing
                              ? 'Instalando'
                              : installed
                                ? 'Ver pack'
                                : 'Instalar'}
                          </span>
                        </button>
                      </article>
                    )
                  })}
                </div>
              </section>
            )}

            <div className="sticker-panel__sectionhead">
              <span>
                {storeQueryActive
                  ? `Resultados para «${storeQuery.trim()}»`
                  : 'Tendencias en KLIPY'}
              </span>
              <span className="sticker-klipy-mark">Powered by KLIPY</span>
            </div>

            {storeLoading ? (
              <div className="sticker-state" role="status">
                <Loader2
                  size={18}
                  className="sticker-spin"
                  aria-hidden="true"
                />
                <span>Conectando con la tienda KLIPY…</span>
              </div>
            ) : storeError ? (
              <div className="sticker-empty sticker-empty--offline" role="status">
                <WifiOff size={20} aria-hidden="true" />
                <strong>Tienda KLIPY no disponible</strong>
                <span>
                  {storeError} Mientras tanto puedes usar los packs base
                  locales, que ya están en tu teléfono.
                </span>
                <div className="sticker-empty__actions">
                  <button
                    type="button"
                    className="sticker-btn sticker-btn--brand"
                    onClick={() => setStoreReloadKey((key) => key + 1)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Reintentar
                  </button>
                  <button
                    type="button"
                    className="sticker-btn"
                    onClick={goBackToPacks}
                  >
                    <Sticker size={14} aria-hidden="true" />
                    Usar packs base
                  </button>
                </div>
              </div>
            ) : storeItems.length > 0 ? (
              <>
                <RemoteStickerGrid
                  items={storeItems}
                  onPick={handlePick}
                  flashingId={flashingId}
                />
                {storeHasMore && (
                  <div className="sticker-more">
                    <button
                      type="button"
                      className="sticker-btn"
                      onClick={handleLoadMore}
                      disabled={storeLoadingMore}
                    >
                      {storeLoadingMore && (
                        <Loader2
                          size={14}
                          className="sticker-spin"
                          aria-hidden="true"
                        />
                      )}
                      {storeLoadingMore ? 'Cargando…' : 'Ver más stickers'}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="sticker-empty">
                <Search size={20} aria-hidden="true" />
                <strong>Sin resultados en KLIPY</strong>
                <span>Prueba con otra palabra o vuelve a tendencias.</span>
                <button
                  type="button"
                  className="sticker-btn"
                  onClick={() => setStoreQuery('')}
                >
                  Ver tendencias
                </button>
              </div>
            )}
          </div>

          <footer className="sticker-panel__foot">
            <span>
              Toca un sticker para enviarlo. Instala un pack para usarlo sin
              conexión.
            </span>
            <a
              className="sticker-link"
              href="https://klipy.com"
              target="_blank"
              rel="noreferrer noopener"
            >
              Powered by KLIPY
            </a>
          </footer>
        </>
      )}

      {view === 'create' && (
        <>
          <div className="sticker-panel__body sticker-creator">
            <div
              className={`sticker-creator__preview ${
                createPreview ? 'has-image' : ''
              }`.trim()}
            >
              {createPreview ? (
                <img
                  src={createPreview}
                  alt="Vista previa de tu sticker"
                  draggable={false}
                />
              ) : (
                <span className="sticker-creator__placeholder">
                  <ImagePlus size={28} aria-hidden="true" />
                  <strong>Elige una foto</strong>
                  <small>Se recorta al centro y se guarda como WebP</small>
                </span>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="sticker-creator__input"
              onChange={handleCreateFileChange}
              aria-hidden="true"
              tabIndex={-1}
            />

            <div className="sticker-creator__row">
              <button
                type="button"
                className="sticker-btn sticker-btn--brand"
                onClick={() => fileInputRef.current?.click()}
                disabled={createBusy}
              >
                <ImagePlus size={15} aria-hidden="true" />
                {createFile ? 'Cambiar foto' : 'Elegir foto'}
              </button>
              <label className="sticker-creator__label">
                <span className="sr-only">Nombre del sticker</span>
                <input
                  type="text"
                  value={createLabel}
                  onChange={(event) =>
                    setCreateLabel(event.target.value.slice(0, 24))
                  }
                  placeholder="Nombre del sticker"
                  maxLength={24}
                  disabled={createBusy}
                  autoComplete="off"
                />
              </label>
            </div>

            {createError && (
              <p className="sticker-creator__error" role="status">
                {createError}
              </p>
            )}

            <p className="sticker-creator__hint">
              Se guarda en «Mis stickers» dentro de tu teléfono y puedes
              enviarlo aunque no tengas conexión.
            </p>
          </div>

          <footer className="sticker-panel__foot sticker-creator__foot">
            <button
              type="button"
              className="sticker-btn"
              onClick={goBackToPacks}
              disabled={createBusy}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="sticker-btn sticker-btn--brand"
              onClick={handleSaveCustom}
              disabled={!createFile || createBusy}
            >
              {createBusy ? (
                <Loader2
                  size={14}
                  className="sticker-spin"
                  aria-hidden="true"
                />
              ) : (
                <Check size={14} aria-hidden="true" />
              )}
              {createBusy ? 'Guardando…' : 'Guardar sticker'}
            </button>
          </footer>
        </>
      )}
    </section>
  )
}
