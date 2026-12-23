import {
  SUPABASE_ANON_KEY,
  SUPABASE_CONFIGURED,
  SUPABASE_URL,
} from '../config/supabase'
import { getNativeServerTime, isNativeApp } from './nativeAlerts'

/**
 * Desfase de reloj del dispositivo respecto al servidor.
 *
 * `clockOffset = serverTime - Date.now()` se calcula a partir de la cabecera
 * `Date` de una respuesta ligera de Supabase y se mantiene en memoria. Las
 * alertas comparan los timestamps del servidor contra `Date.now() + offset`
 * para que un reloj Android atrasado o adelantado no descarte eventos reales.
 */

const CLOCK_SYNC_INTERVAL_MS = 5 * 60_000
const CLOCK_STORAGE_KEY = 'fiun-clock-offset:v1'
const CLOCK_CACHE_NAME = 'fiun-clock-v1'
const CLOCK_CACHE_URL = '/__fiun_clock_offset__'

function readStoredOffset() {
  if (typeof window === 'undefined') return 0

  try {
    const value = Number(window.localStorage.getItem(CLOCK_STORAGE_KEY))
    return Number.isFinite(value) && Math.abs(value) <= 24 * 60 * 60_000
      ? Math.round(value)
      : 0
  } catch {
    return 0
  }
}

function writeStoredOffset(offset) {
  if (typeof window === 'undefined') return

  try {
    window.localStorage.setItem(CLOCK_STORAGE_KEY, String(offset))
  } catch {
    // Sin almacenamiento disponible: el offset sigue en memoria.
  }
}

let clockOffsetMs = readStoredOffset()
let clockSyncedAt = 0
let clockSyncPromise = null

export function getClockOffset() {
  return clockOffsetMs
}

/** Hora actual corregida con el desfase del servidor. */
export function getServerNow() {
  return Date.now() + clockOffsetMs
}

export function parseServerTime(value) {
  if (value === null || value === undefined || value === '') return 0
  const time = typeof value === 'number' ? value : Date.parse(String(value))
  return Number.isFinite(time) && time > 0 ? time : 0
}

function applyServerTime(serverTime) {
  if (!Number.isFinite(serverTime) || serverTime <= 0) return clockOffsetMs

  const nextOffset = Math.round(serverTime - Date.now())
  if (nextOffset !== clockOffsetMs) {
    clockOffsetMs = nextOffset
    writeStoredOffset(nextOffset)
  }
  clockSyncedAt = Date.now()
  return clockOffsetMs
}

/**
 * Sincroniza el reloj con la cabecera `Date` del servidor. Coalesce llamadas
 * simultáneas y evita repetir la petición durante 5 minutos; no usa timers.
 */
export async function syncServerClock() {
  if (!SUPABASE_CONFIGURED || typeof fetch !== 'function') {
    return clockOffsetMs
  }

  if (clockSyncPromise) return clockSyncPromise

  const now = Date.now()
  if (clockSyncedAt && now - clockSyncedAt < CLOCK_SYNC_INTERVAL_MS) {
    return clockOffsetMs
  }

  clockSyncPromise = (async () => {
    const baseUrl = String(SUPABASE_URL).replace(/\/+$/, '')
    const sources = []

    if (typeof location !== 'undefined' && location.origin) {
      const baseUri =
        typeof document !== 'undefined' && document.baseURI
          ? document.baseURI
          : location.href
      sources.push([
        new URL('version.json', baseUri).href,
        { method: 'GET', cache: 'no-store' },
      ])
    }

    sources.push([
      `${baseUrl}/auth/v1/health`,
      {
        method: 'GET',
        headers: { apikey: SUPABASE_ANON_KEY },
        cache: 'no-store',
      },
    ])

    try {
      if (isNativeApp) {
        try {
          const result = await getNativeServerTime(
            baseUrl,
            SUPABASE_ANON_KEY,
          )
          const serverTime = parseServerTime(
            result?.serverTime ?? result?.date ?? '',
          )
          if (serverTime) applyServerTime(serverTime)
        } catch {
          // Se intentan las fuentes web como respaldo.
        }
      }

      if (!clockSyncedAt || Date.now() - clockSyncedAt >= CLOCK_SYNC_INTERVAL_MS) {
        for (const [url, options] of sources) {
          try {
            const response = await fetch(url, options)
            const header =
              response?.headers?.get?.('date') ||
              response?.headers?.get?.('x-server-time')
            const serverTime = parseServerTime(header)
            if (serverTime) {
              applyServerTime(serverTime)
              break
            }
          } catch {
            // Se intenta la siguiente fuente.
          }
        }
      }
    } finally {
      clockSyncPromise = null
    }

    return clockOffsetMs
  })()

  return clockSyncPromise
}

/**
 * Comparte el offset con el Service Worker mediante Cache Storage (ligero y
 * disponible cuando la PWA está en segundo plano).
 */
export function persistSharedClockOffset(offset = clockOffsetMs) {
  if (typeof caches === 'undefined' || typeof location === 'undefined') return

  try {
    const url = new URL(CLOCK_CACHE_URL, location.origin).href
    const value = Number(offset) || 0
    caches
      .open(CLOCK_CACHE_NAME)
      .then((cache) =>
        cache.put(
          url,
          new Response(JSON.stringify({ offsetMs: value }), {
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      )
      .catch(() => {})
  } catch {
    // Cache Storage no disponible: el resto de la app sigue funcionando.
  }
}
