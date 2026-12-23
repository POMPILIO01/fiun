import { Capacitor, registerPlugin } from '@capacitor/core'
import { cleanStickerLabel } from '../utils/stickerImport'

const NativeFiunStickerFolder = registerPlugin('FiunStickerFolder')

export const STICKER_FOLDER_PAGE_SIZE = 40
export const STICKER_FOLDER_MAX_ITEMS = 160

function normalizeFolderItem(item) {
  if (!item?.url || !item?.name) return null

  const mimeType = String(item.mimeType ?? '').toLowerCase()
  const type = ['image/webp', 'image/gif', 'image/png'].includes(mimeType)
    ? mimeType
    : 'application/octet-stream'
  const label = cleanStickerLabel(item.name, 'Sticker')
  const id = `folder:${String(item.id ?? item.name)}`

  return {
    id,
    name: String(item.name),
    label,
    blobKey: '',
    width: 0,
    height: 0,
    source: 'folder',
    folder: true,
    nativeUri: String(item.nativeUri ?? ''),
    mimeType: type,
    size: Math.max(0, Number(item.size) || 0),
    addedAt: Math.max(0, Number(item.modifiedAt) || 0),
    local: true,
    url: item.url,
    previewUrl: item.url,
  }
}

function mapFolderResponse(raw) {
  const items = (Array.isArray(raw?.items) ? raw.items : [])
    .map(normalizeFolderItem)
    .filter(Boolean)

  return {
    linked: Boolean(raw?.linked),
    needsPermission: Boolean(raw?.needsPermission),
    name: String(raw?.name ?? '').trim() || 'Carpeta vinculada',
    offset: Math.max(0, Number(raw?.offset) || 0),
    nextOffset: Math.max(0, Number(raw?.nextOffset) || 0),
    total: Math.max(0, Number(raw?.total) || 0),
    hasMore: Boolean(raw?.hasMore),
    items,
  }
}

/** El selector de carpetas persistente solo existe en la app Android. */
export function canLinkStickerFolder() {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable('FiunStickerFolder')
  )
}

export async function pickLinkedStickerFolder({
  offset = 0,
  limit = STICKER_FOLDER_PAGE_SIZE,
} = {}) {
  const raw = await NativeFiunStickerFolder.pickFolder({ offset, limit })
  return mapFolderResponse(raw)
}

export async function getLinkedStickerFolder({
  offset = 0,
  limit = STICKER_FOLDER_PAGE_SIZE,
} = {}) {
  const raw = await NativeFiunStickerFolder.getLinkedFolder({ offset, limit })
  return mapFolderResponse(raw)
}

export async function unlinkStickerFolder() {
  const raw = await NativeFiunStickerFolder.unlinkFolder()
  return mapFolderResponse(raw)
}
