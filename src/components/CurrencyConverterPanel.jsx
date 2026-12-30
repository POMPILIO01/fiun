import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  ChevronDown,
  Copy,
  RefreshCw,
  Share2,
  WifiOff,
} from 'lucide-react'
import fiunLogo from '../assets/fiun-logo.png'
import { useBackOverlay } from '../hooks/useBackOverlay'
import { shareImageWithNativePlugin } from '../services/shareTarget'
import Sheet from './Sheet'

const SHARE_CARD_NAME = 'fiun-cambio.png'
const SHARE_CARD_PATH = `fiun-share/${SHARE_CARD_NAME}`

const CACHE_KEY = 'fiun-currency-rates-v1'
const API_TIMEOUT_MS = 6000
const DOLLAR_API_URL = 'https://ve.dolarapi.com/v1/dolares'
const EURO_API_URL = 'https://ve.dolarapi.com/v1/euros'
const USDT_API_URL = 'https://criptoya.com/api/binancep2p/USDT/VES/1'

const RATE_ROWS = [
  {
    key: 'bcvUsd',
    code: 'BCV',
    badge: 'BCV USD',
    name: 'Dólar BCV',
    label: 'Dólar BCV (USD)',
    currency: 'USD',
  },
  {
    key: 'bcvEur',
    code: 'EUR',
    badge: 'EUR',
    name: 'Euro BCV',
    label: 'Euro BCV (EUR)',
    currency: 'EUR',
  },
  {
    key: 'paralelo',
    code: 'PAR',
    badge: 'PAR',
    name: 'Paralelo',
    label: 'Paralelo',
    currency: 'USD',
  },
  {
    key: 'usdt',
    code: 'USDT',
    badge: 'USDT',
    name: 'USDT',
    label: 'USDT',
    currency: 'USDT',
  },
]

const NUMBER_FORMATTER = new Intl.NumberFormat('es-VE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const DATE_FORMATTER = new Intl.DateTimeFormat('es-VE', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function isValidRate(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function readCache() {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY)
    if (!raw) return null

    const parsed = JSON.parse(raw)
    const rates = parsed?.rates
    const updatedAt = Number(parsed?.updatedAt)

    if (
      !rates ||
      !isValidRate(rates.bcvUsd) ||
      !isValidRate(rates.bcvEur) ||
      !isValidRate(rates.paralelo) ||
      !Number.isFinite(updatedAt) ||
      updatedAt <= 0
    ) {
      return null
    }

    return {
      rates: {
        bcvUsd: rates.bcvUsd,
        bcvEur: rates.bcvEur,
        paralelo: rates.paralelo,
        usdt: isValidRate(rates.usdt) ? rates.usdt : null,
      },
      updatedAt,
    }
  } catch {
    return null
  }
}

function writeCache(snapshot) {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot))
  } catch {
    // Si el almacenamiento no está disponible, las tasas siguen en memoria.
  }
}

function fetchJsonWithTimeout(url, timeoutMs = API_TIMEOUT_MS) {
  let timerId = 0
  const timeout = new Promise((_, reject) => {
    timerId = window.setTimeout(
      () => reject(new Error('Tiempo de espera agotado')),
      timeoutMs,
    )
  })

  const request = fetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response.json()
  })

  return Promise.race([request, timeout]).finally(() => {
    window.clearTimeout(timerId)
  })
}

function pickRate(entries, source) {
  if (!Array.isArray(entries)) return null

  const entry = entries.find(
    (item) => String(item?.fuente ?? '').toLowerCase() === source,
  )
  const value = Number(entry?.promedio ?? entry?.venta)

  return isValidRate(value) ? value : null
}

function pickUsdtRate(payload) {
  const value = Number(payload?.ask ?? payload?.totalAsk ?? payload?.bid)
  return isValidRate(value) ? value : null
}

async function fetchRates() {
  const [dollars, euros, usdt] = await Promise.all([
    fetchJsonWithTimeout(DOLLAR_API_URL),
    fetchJsonWithTimeout(EURO_API_URL),
    fetchJsonWithTimeout(USDT_API_URL),
  ])

  const rates = {
    bcvUsd: pickRate(dollars, 'oficial'),
    bcvEur: pickRate(euros, 'oficial'),
    paralelo: pickRate(dollars, 'paralelo'),
    usdt: pickUsdtRate(usdt),
  }

  if (
    !isValidRate(rates.bcvUsd) ||
    !isValidRate(rates.bcvEur) ||
    !isValidRate(rates.paralelo) ||
    !isValidRate(rates.usdt)
  ) {
    throw new Error('Respuesta de tasas incompleta')
  }

  return rates
}

function formatRate(value) {
  return `Bs. ${NUMBER_FORMATTER.format(value)}`
}

function formatAmount(value) {
  return NUMBER_FORMATTER.format(value)
}

function sanitizeAmountInput(value) {
  return String(value ?? '').replace(/[^\d.,]/g, '')
}

function parseAmount(value) {
  let text = String(value ?? '').trim().replace(/\s+/g, '')
  if (!text) return null

  const hasComma = text.includes(',')
  const hasDot = text.includes('.')

  if (hasComma && hasDot) {
    const decimalSep = text.lastIndexOf(',') > text.lastIndexOf('.') ? ',' : '.'
    const thousandsSep = decimalSep === ',' ? '.' : ','
    text = text.split(thousandsSep).join('').replace(decimalSep, '.')
  } else if (hasComma || hasDot) {
    const sep = hasComma ? ',' : '.'
    const parts = text.split(sep)
    if (parts.length > 2) {
      const last = parts[parts.length - 1]
      text =
        last.length === 3
          ? parts.join('')
          : `${parts.slice(0, -1).join('')}.${last}`
    } else {
      text = parts.join('.')
    }
  }

  const number = Number(text)
  return Number.isFinite(number) && number >= 0 ? number : null
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Se intenta el método alternativo para WebViews sin permiso de portapapeles.
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const copied = document.execCommand('copy')
    textarea.remove()
    return copied
  } catch {
    return false
  }
}

let brandLogoPromise = null

function loadBrandLogo() {
  if (!brandLogoPromise) {
    brandLogoPromise = new Promise((resolve) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => {
        brandLogoPromise = null
        resolve(null)
      }
      image.src = fiunLogo
    })
  }
  return brandLogoPromise
}

function resolveThemeColors() {
  const probe = document.createElement('div')
  probe.style.cssText =
    'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;'
  document.body.appendChild(probe)

  const read = (name) => {
    probe.style.color = `var(${name})`
    return getComputedStyle(probe).color
  }

  const colors = {
    surface: read('--surface'),
    text: read('--text'),
    textSoft: read('--text-soft'),
    border: read('--border'),
    brandStrong: read('--brand-strong'),
    brandSoft: read('--brand-soft'),
  }

  probe.remove()
  return colors
}

function roundRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function fitText(ctx, text, maxWidth, maxSize, minSize, weight, family) {
  let size = maxSize
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`
    if (ctx.measureText(text).width <= maxWidth) break
    size -= 2
  }
  return size
}

function createConversionCard({
  colors,
  logo,
  badge,
  sourceText,
  resultText,
  rateText,
  statusNote,
  statusEmphasis,
  fontFamily,
  brandFont,
}) {
  const width = 1080
  const height = 1200
  const margin = 64
  const innerWidth = width - margin * 2
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.fillStyle = colors.surface
  ctx.fillRect(0, 0, width, height)

  if (logo) {
    ctx.drawImage(logo, margin, 52, 86, 86)
  } else {
    roundRectPath(ctx, margin, 52, 86, 86, 24)
    ctx.fillStyle = colors.brandSoft
    ctx.fill()
    ctx.fillStyle = colors.brandStrong
    ctx.font = `800 44px ${fontFamily}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('F', margin + 43, 96)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
  }

  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillStyle = colors.text
  ctx.font = `400 70px ${brandFont}`
  ctx.fillText('Fiun', margin + 104, 108)

  ctx.fillStyle = colors.textSoft
  ctx.font = `600 24px ${fontFamily}`
  ctx.fillText('Conversor de divisas', margin + 106, 144)

  ctx.font = `700 26px ${fontFamily}`
  const badgeWidth = Math.max(124, ctx.measureText(badge).width + 48)
  const badgeHeight = 56
  const badgeX = width - margin - badgeWidth
  const badgeY = 76
  roundRectPath(ctx, badgeX, badgeY, badgeWidth, badgeHeight, 28)
  ctx.fillStyle = colors.brandSoft
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = colors.brandStrong
  ctx.stroke()
  ctx.fillStyle = colors.brandStrong
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(badge, badgeX + badgeWidth / 2, badgeY + badgeHeight / 2 + 1)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'

  ctx.fillStyle = colors.border
  ctx.fillRect(margin, 188, innerWidth, 2)

  ctx.fillStyle = colors.textSoft
  ctx.font = `700 24px ${fontFamily}`
  ctx.fillText('MONTO ORIGEN', margin, 262)

  const sourceSize = fitText(
    ctx,
    sourceText,
    innerWidth,
    104,
    48,
    800,
    fontFamily,
  )
  ctx.fillStyle = colors.text
  ctx.font = `800 ${sourceSize}px ${fontFamily}`
  ctx.fillText(sourceText, margin, 382)

  const cardY = 446
  const cardHeight = 314
  roundRectPath(ctx, margin, cardY, innerWidth, cardHeight, 36)
  ctx.fillStyle = colors.brandSoft
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = colors.brandStrong
  ctx.stroke()

  ctx.fillStyle = colors.brandStrong
  ctx.font = `700 25px ${fontFamily}`
  ctx.fillText('RESULTADO EN BOLÍVARES', margin + 40, cardY + 64)

  const resultSize = fitText(
    ctx,
    resultText,
    innerWidth - 80,
    104,
    54,
    800,
    fontFamily,
  )
  ctx.font = `800 ${resultSize}px ${fontFamily}`
  ctx.fillText(resultText, margin + 40, cardY + 210)

  ctx.fillStyle = colors.textSoft
  ctx.font = `700 24px ${fontFamily}`
  ctx.fillText('TASA APLICADA', margin, 856)

  const rateSize = fitText(
    ctx,
    rateText,
    innerWidth,
    44,
    28,
    700,
    fontFamily,
  )
  ctx.fillStyle = colors.text
  ctx.font = `700 ${rateSize}px ${fontFamily}`
  ctx.fillText(rateText, margin, 912)

  ctx.fillStyle = colors.border
  ctx.fillRect(margin, 978, innerWidth, 2)

  const statusSize = fitText(
    ctx,
    statusNote,
    innerWidth,
    26,
    18,
    600,
    fontFamily,
  )
  ctx.fillStyle = statusEmphasis ? colors.brandStrong : colors.textSoft
  ctx.font = `600 ${statusSize}px ${fontFamily}`
  ctx.fillText(statusNote, margin, 1052)

  ctx.fillStyle = colors.brandStrong
  roundRectPath(ctx, margin, 1108, 96, 8, 4)
  ctx.fill()

  return canvas
}

function canvasToPngBase64(canvas) {
  const dataUrl = canvas.toDataURL('image/png')
  return dataUrl.slice(dataUrl.indexOf(',') + 1)
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null)
      return
    }
    canvas.toBlob(resolve, 'image/png')
  })
}

function isShareCancel(error) {
  const message = String(error?.message ?? '').toLowerCase()
  return (
    error?.name === 'AbortError' ||
    message.includes('cancel') ||
    message.includes('cancelado')
  )
}

function describeShareError(error) {
  const raw = String(error?.message ?? error ?? '').trim()
  if (!raw) return 'motivo desconocido'
  return raw.length > 150 ? `${raw.slice(0, 147)}…` : raw
}

export default function CurrencyConverterPanel({ onClose }) {
  const [snapshot, setSnapshot] = useState(readCache)
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [selectedRateKey, setSelectedRateKey] = useState('bcvUsd')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [sourceSide, setSourceSide] = useState('foreign')
  const [sourceValue, setSourceValue] = useState('')
  const [flipped, setFlipped] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualRateInput, setManualRateInput] = useState('')
  const [copied, setCopied] = useState(false)
  const [shareError, setShareError] = useState('')
  const [sharing, setSharing] = useState(false)
  const [keyboardInset, setKeyboardInset] = useState(0)

  const requestIdRef = useRef(0)
  const mountedRef = useRef(true)
  const copyTimerRef = useRef(0)
  const sharingRef = useRef(false)
  const dropdownRef = useRef(null)
  const focusedFieldRef = useRef(null)

  const rates = snapshot?.rates ?? null
  const updatedAt = snapshot?.updatedAt ?? null
  const selectedRow =
    RATE_ROWS.find((row) => row.key === selectedRateKey) ?? RATE_ROWS[0]
  const availableRates = RATE_ROWS.filter(
    (row) => manualOpen || row.key !== selectedRateKey,
  )
  const selectedRateValue = rates?.[selectedRateKey] ?? null
  const parsedManualRate = parseAmount(manualRateInput)
  const manualRate =
    manualOpen && isValidRate(parsedManualRate) ? parsedManualRate : null
  const activeRate = manualRate ?? selectedRateValue
  const parsedSource = parseAmount(sourceValue)

  const foreignAmount =
    sourceSide === 'foreign'
      ? sourceValue
      : parsedSource !== null && activeRate
        ? formatAmount(parsedSource / activeRate)
        : ''
  const bsAmount =
    sourceSide === 'bs'
      ? sourceValue
      : parsedSource !== null && activeRate
        ? formatAmount(parsedSource * activeRate)
        : ''

  const parsedBs = parseAmount(bsAmount)
  const canCopyBs = parsedBs !== null && parsedBs > 0
  const canShare = canCopyBs && parsedSource !== null && Boolean(activeRate)
  const summaryForeignValue = parseAmount(foreignAmount)
  const resultSummary =
    summaryForeignValue !== null && parsedBs !== null && activeRate
      ? `${formatAmount(summaryForeignValue)} ${selectedRow.currency} = Bs. ${formatAmount(parsedBs)}`
      : ''

  useBackOverlay(dropdownOpen, () => setDropdownOpen(false), {
    kind: 'popover',
    animate: false,
    swipe: false,
    getElement: () => dropdownRef.current,
  })

  function commitRates(nextRates) {
    const nextSnapshot = { rates: nextRates, updatedAt: Date.now() }
    setSnapshot(nextSnapshot)
    setOffline(false)
    writeCache(nextSnapshot)
  }

  async function refreshRates() {
    const requestId = ++requestIdRef.current
    setLoading(true)

    try {
      const nextRates = await fetchRates()
      if (!mountedRef.current || requestId !== requestIdRef.current) return
      commitRates(nextRates)
    } catch {
      if (!mountedRef.current || requestId !== requestIdRef.current) return
      setOffline(true)
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setLoading(false)
      }
    }
  }

  useEffect(() => {
    mountedRef.current = true
    const requestId = ++requestIdRef.current

    fetchRates()
      .then((nextRates) => {
        if (!mountedRef.current || requestId !== requestIdRef.current) return
        commitRates(nextRates)
      })
      .catch(() => {
        if (!mountedRef.current || requestId !== requestIdRef.current) return
        setOffline(true)
      })
      .finally(() => {
        if (mountedRef.current && requestId === requestIdRef.current) {
          setLoading(false)
        }
      })

    return () => {
      mountedRef.current = false
      requestIdRef.current += 1
      window.clearTimeout(copyTimerRef.current)
    }
    // La carga inicial se lanza una sola vez al abrir el panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    const viewport = window.visualViewport

    function updateKeyboardInset() {
      const visualHeight = viewport?.height ?? window.innerHeight
      const offsetTop = viewport?.offsetTop ?? 0
      const inset = Math.max(
        0,
        Math.round(window.innerHeight - visualHeight - offsetTop),
      )
      setKeyboardInset(inset > 100 ? inset : 0)
    }

    updateKeyboardInset()
    viewport?.addEventListener('resize', updateKeyboardInset)
    viewport?.addEventListener('scroll', updateKeyboardInset)
    window.addEventListener('resize', updateKeyboardInset)

    return () => {
      viewport?.removeEventListener('resize', updateKeyboardInset)
      viewport?.removeEventListener('scroll', updateKeyboardInset)
      window.removeEventListener('resize', updateKeyboardInset)
    }
  }, [])

  useEffect(() => {
    if (!keyboardInset) return undefined

    const field = focusedFieldRef.current
    if (!field) return undefined

    const timer = window.setTimeout(() => {
      if (!mountedRef.current) return
      if (document.activeElement !== field) return
      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      field.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'center',
      })
    }, 80)

    return () => window.clearTimeout(timer)
  }, [keyboardInset])

  useEffect(() => {
    if (!dropdownOpen) return undefined

    function handlePointerDown(event) {
      if (!dropdownRef.current?.contains(event.target)) {
        setDropdownOpen(false)
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setDropdownOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown, true)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [dropdownOpen])

  function handleSelectRate(key) {
    setSelectedRateKey(key)
    setDropdownOpen(false)
    setManualOpen(false)
    setManualRateInput('')
  }

  function handleForeignChange(event) {
    setShareError('')
    setSourceSide('foreign')
    setSourceValue(sanitizeAmountInput(event.target.value))
  }

  function handleBsChange(event) {
    setShareError('')
    setSourceSide('bs')
    setSourceValue(sanitizeAmountInput(event.target.value))
  }

  function handleManualRateChange(event) {
    setShareError('')
    setManualRateInput(sanitizeAmountInput(event.target.value))
  }

  function handleAmountFocus(event) {
    const field = event.currentTarget
    focusedFieldRef.current = field

    window.setTimeout(() => {
      if (!mountedRef.current) return
      if (document.activeElement !== field) return
      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      field.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'center',
      })
    }, 180)
  }

  function handleAmountBlur(event) {
    if (focusedFieldRef.current === event.currentTarget) {
      focusedFieldRef.current = null
    }
  }

  function showCopiedFeedback() {
    if (!mountedRef.current) return

    setCopied(true)
    window.clearTimeout(copyTimerRef.current)
    copyTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setCopied(false)
    }, 1500)
  }

  async function handleCopy() {
    if (!canCopyBs) return

    const didCopy = await copyToClipboard(formatAmount(parsedBs))
    if (didCopy) showCopiedFeedback()
  }

  function buildShareText(foreignValue) {
    if (foreignValue === null || parsedBs === null || !activeRate) return ''

    const rateLabel = `${formatRate(activeRate)}${manualRate ? ' (manual)' : ''}`

    return `${formatAmount(foreignValue)} ${selectedRow.currency} → Bs. ${formatAmount(parsedBs)}\nTasa: 1 ${selectedRow.currency} = ${rateLabel}`
  }

  function buildCardStatusNote() {
    if (manualRate && offline) {
      return 'Tasa manual · Sin conexión · tasa guardada'
    }
    if (manualRate) return 'Tasa manual aplicada'
    if (offline) return 'Sin conexión · mostrando última tasa guardada'
    if (updatedAt) return `Actualizado ${DATE_FORMATTER.format(updatedAt)}`
    return 'Conversión Fiun'
  }

  async function handleShare() {
    if (!canShare || sharingRef.current) return

    const foreignValue = parseAmount(foreignAmount)
    const text = buildShareText(foreignValue)
    if (!text) return

    sharingRef.current = true
    setSharing(true)
    setShareError('')
    let canvas = null
    const title = 'Conversión de divisas'
    const dialogTitle = 'Compartir conversión'

    try {
      const rootStyle = getComputedStyle(document.documentElement)
      const colors = resolveThemeColors()
      const logo = await loadBrandLogo()
      const fontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif'
      const brandFont =
        rootStyle.getPropertyValue('--font-brand').trim() || 'cursive'

      canvas = createConversionCard({
        colors,
        logo,
        badge: manualRate ? 'Manual' : selectedRow.badge,
        sourceText: `${formatAmount(foreignValue)} ${selectedRow.currency}`,
        resultText: `Bs. ${formatAmount(parsedBs)}`,
        rateText: `1 ${selectedRow.currency} = ${formatRate(activeRate)}`,
        statusNote: buildCardStatusNote(),
        statusEmphasis: Boolean(manualRate || offline),
        fontFamily,
        brandFont,
      })

      if (!canvas) {
        setShareError('No se pudo generar la tarjeta PNG para compartir.')
        return
      }

      if (Capacitor.isNativePlatform()) {
        const base64 = canvasToPngBase64(canvas)
        let savedUri = ''
        let firstError = null

        try {
          const saved = await Filesystem.writeFile({
            path: SHARE_CARD_PATH,
            data: base64,
            directory: Directory.Cache,
            recursive: true,
          })
          savedUri = String(saved?.uri ?? '')
          if (!savedUri) {
            firstError = new Error('La app no devolvió una URI válida para la imagen')
          }
        } catch (error) {
          firstError = error
        }

        if (savedUri) {
          try {
            await Share.share({
              title,
              text,
              files: [savedUri],
              dialogTitle,
            })
            return
          } catch (error) {
            if (isShareCancel(error)) return
            firstError = firstError ?? error
          }
        }

        // Reintento con URI de FileProvider generada desde la caché de la app.
        try {
          await shareImageWithNativePlugin({
            uri: savedUri,
            path: SHARE_CARD_PATH,
            title,
            text,
            dialogTitle,
            mimeType: 'image/png',
          })
          return
        } catch (error) {
          if (isShareCancel(error)) return
          const reason = describeShareError(error)
          const firstReason = firstError
            ? describeShareError(firstError)
            : ''
          setShareError(
            firstReason
              ? `No se pudo compartir la tarjeta: ${reason} (primer intento: ${firstReason}).`
              : `No se pudo compartir la tarjeta: ${reason}.`,
          )
          return
        }
      }

      if (typeof navigator.share !== 'function') {
        setShareError(
          'No se pudo compartir la tarjeta: este navegador no admite compartir archivos.',
        )
        return
      }

      const blob = await canvasToBlob(canvas)
      if (!blob) {
        setShareError('No se pudo generar la imagen PNG para compartir.')
        return
      }

      const file =
        typeof File !== 'undefined'
          ? new File([blob], SHARE_CARD_NAME, { type: 'image/png' })
          : null

      if (
        file &&
        typeof navigator.canShare === 'function' &&
        !navigator.canShare({ files: [file] })
      ) {
        setShareError(
          'No se pudo compartir la imagen: este navegador no permite adjuntar archivos.',
        )
        return
      }

      try {
        await navigator.share({
          title,
          text,
          ...(file ? { files: [file] } : {}),
        })
      } catch (error) {
        if (error?.name === 'AbortError' || isShareCancel(error)) return
        setShareError(
          `No se pudo compartir la imagen: ${describeShareError(error)}.`,
        )
      }
    } finally {
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
      }
      sharingRef.current = false
      if (mountedRef.current) setSharing(false)
    }
  }

  const foreignField = (
    <label className="currency-field currency-amount-field">
      <span>Monto en {selectedRow.currency}</span>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0,00"
        value={foreignAmount}
        onChange={handleForeignChange}
        onFocus={handleAmountFocus}
        onBlur={handleAmountBlur}
        aria-label={`Monto en ${selectedRow.currency}`}
      />
    </label>
  )

  const bsField = (
    <label className="currency-field currency-amount-field">
      <span>Monto en Bs</span>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0,00"
        value={bsAmount}
        onChange={handleBsChange}
        onFocus={handleAmountFocus}
        onBlur={handleAmountBlur}
        aria-label="Monto en bolívares"
      />
    </label>
  )

  return (
    <Sheet
      title="Cambio"
      subtitle="Conversor de divisas"
      onClose={onClose}
      className="sheet--currency"
      style={{ '--currency-keyboard-inset': `${keyboardInset}px` }}
    >
      <div className="currency-panel">
        {offline && (
          <p
            className="currency-panel__notice currency-panel__notice--offline"
            role="status"
          >
            <WifiOff size={15} aria-hidden="true" />
            <span>
              {rates
                ? 'Sin conexión · mostrando última tasa guardada'
                : 'Sin conexión · no se pudieron cargar las tasas'}
            </span>
          </p>
        )}

        <section
          className="currency-section"
          aria-labelledby="currency-rates-title"
        >
          <div className="currency-section__head">
            <h3 id="currency-rates-title">Tasas de referencia</h3>
            <button
              type="button"
              className="currency-refresh"
              onClick={refreshRates}
              disabled={loading}
              aria-busy={loading}
              aria-label={loading ? 'Actualizando tasas' : 'Actualizar tasas'}
              title="Actualizar tasas"
            >
              <RefreshCw
                size={14}
                className={loading ? 'is-spinning' : undefined}
                aria-hidden="true"
              />
              <span>Actualizar</span>
            </button>
          </div>

          <div className="currency-select" ref={dropdownRef}>
            <button
              type="button"
              className="currency-select__trigger"
              onClick={() => setDropdownOpen((open) => !open)}
              aria-haspopup="listbox"
              aria-expanded={dropdownOpen}
              aria-controls={
                dropdownOpen ? 'currency-rate-options' : undefined
              }
              aria-label={`Seleccionar tasa: ${selectedRow.label}`}
            >
              <span className="currency-rate__code" aria-hidden="true">
                {selectedRow.code}
              </span>
              <span className="currency-rate__name">{selectedRow.name}</span>
              <span className="currency-rate__value">
                {selectedRateValue ? formatRate(selectedRateValue) : '—'}
              </span>
              <ChevronDown
                size={16}
                className={`currency-select__chevron ${
                  dropdownOpen ? 'is-open' : ''
                }`.trim()}
                aria-hidden="true"
              />
            </button>

            {dropdownOpen && (
              <ul
                id="currency-rate-options"
                className="currency-options"
                role="listbox"
                aria-label="Tasas disponibles"
              >
                {availableRates.map((row) => {
                  const value = rates?.[row.key]
                  const isActive = selectedRateKey === row.key
                  return (
                    <li key={row.key} role="presentation">
                      <button
                        type="button"
                        className={`currency-option ${
                          isActive ? 'is-active' : ''
                        }`.trim()}
                        role="option"
                        aria-selected={isActive}
                        onClick={() => handleSelectRate(row.key)}
                      >
                        <span className="currency-rate__code" aria-hidden="true">
                          {row.code}
                        </span>
                        <span className="currency-option__name">
                          {row.label}
                        </span>
                        <span className="currency-rate__value">
                          {value ? formatRate(value) : '—'}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <p className="currency-updated">
            {loading
              ? 'Actualizando tasas…'
              : updatedAt
                ? `Actualizado ${DATE_FORMATTER.format(updatedAt)}`
                : 'Sin tasas guardadas'}
          </p>
        </section>

        <section
          className="currency-section"
          aria-labelledby="currency-calc-title"
        >
          <div className="currency-section__head">
            <h3 id="currency-calc-title">Calculadora</h3>
            <button
              type="button"
              className={`currency-manual-toggle ${
                manualOpen ? 'is-active' : ''
              }`.trim()}
              onClick={() => setManualOpen((open) => !open)}
              aria-pressed={manualOpen}
            >
              Tasa manual
            </button>
          </div>

          {manualOpen && (
            <label className="currency-field currency-manual-field">
              <span>Tasa manual (Bs por {selectedRow.currency})</span>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder={
                  selectedRateValue ? formatAmount(selectedRateValue) : '0,00'
                }
                value={manualRateInput}
                onChange={handleManualRateChange}
              />
            </label>
          )}

          <div className="currency-calc">
            <p className="currency-calc__rate">
              {activeRate ? (
                <>
                  1 {selectedRow.currency} ={' '}
                  <strong>{formatRate(activeRate)}</strong>
                  {manualRate ? ' · Manual' : ''}
                </>
              ) : (
                'Sin tasa disponible'
              )}
            </p>

            <div className="currency-calc__fields">
              {flipped ? bsField : foreignField}
              <button
                type="button"
                className="currency-swap"
                onClick={() => setFlipped((value) => !value)}
                aria-label="Invertir orden de los campos"
                title="Invertir orden de los campos"
              >
                <ArrowUpDown size={16} aria-hidden="true" />
              </button>
              {flipped ? foreignField : bsField}
            </div>

            <div className="currency-calc__actions">
              <button
                type="button"
                className={`currency-copy ${
                  copied ? 'is-copied' : ''
                }`.trim()}
                onClick={handleCopy}
                disabled={!canCopyBs}
                aria-label={
                  copied ? 'Monto copiado' : 'Copiar monto en bolívares'
                }
                title="Copiar monto en bolívares"
              >
                {copied ? (
                  <Check size={15} aria-hidden="true" />
                ) : (
                  <Copy size={15} aria-hidden="true" />
                )}
                <span>{copied ? 'Copiado' : 'Copiar en Bs'}</span>
              </button>

              <button
                type="button"
                className="currency-share"
                onClick={handleShare}
                disabled={!canShare || sharing}
                aria-label={
                  sharing ? 'Preparando tarjeta para compartir' : 'Compartir conversión'
                }
                aria-busy={sharing}
                title="Compartir conversión"
              >
                <Share2 size={16} aria-hidden="true" />
              </button>
            </div>

            {shareError && (
              <p className="currency-share-error" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{shareError}</span>
              </p>
            )}
          </div>
        </section>

        {resultSummary && (
          <div className="currency-result-strip" aria-label="Resultado de la conversión">
            <span className="currency-result-strip__label">Resultado</span>
            <strong className="currency-result-strip__value">
              {resultSummary}
            </strong>
          </div>
        )}
      </div>
    </Sheet>
  )
}
