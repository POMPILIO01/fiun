import { useMemo } from 'react'
import {
  ChevronRight,
  Eye,
  Image as ImageIcon,
  Play,
  Plus,
  Type,
} from 'lucide-react'
import { getStatusBackground } from '../config/statusPalettes'
import usePaintSettled from '../hooks/usePaintSettled'
import useStatusMediaUrl from '../hooks/useStatusMediaUrl'
import useVideoPoster from '../hooks/useVideoPoster'
import {
  STATUS_DEFAULT_FRAMING,
  framingStyle,
  resolveFraming,
} from '../utils/framing'
import { formatChatListTime } from '../utils/format'
import {
  presenceDotClass,
  presenceStateLabel,
  presenceStateLongLabel,
} from '../utils/presence'
import {
  formatStatusExpiry,
  getStatusTextFontSize,
} from '../utils/status'
import ContactAvatar from './ContactAvatar'
import SafeVideo from './SafeVideo'

/**
 * Miniatura de un estado de vídeo. Muestra un fotograma real extraído del
 * vídeo para que nunca se vea el póster gris con play de Android; si el
 * navegador no permite capturarlo, reproduce el vídeo en silencio y solo lo
 * enseña cuando ya tiene un fotograma listo.
 */
function ChipVideoPreview({ status, src, ready }) {
  const cacheKey = status.id ?? src ?? ''
  const poster = useVideoPoster(cacheKey, src, ready)

  if (poster) {
    return (
      <img
        className="status-own__chip-poster"
        src={poster}
        alt=""
        aria-hidden="true"
        draggable="false"
        decoding="async"
      />
    )
  }

  if (!ready) {
    return <span className="status-own__chip-pending" aria-hidden="true" />
  }

  return (
    <span className="status-own__chip-pending" aria-hidden="true">
      <SafeVideo
        posterKey={cacheKey}
        posterSrc={src}
        className="status-own__chip-video"
        posterClassName="status-own__chip-poster video-guard-poster"
        src={src ?? undefined}
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        tabIndex={-1}
      />
    </span>
  )
}

/**
 * Vista previa del estado propio (héroe o miniatura). Igual que en el visor,
 * intenta primero el archivo local cacheado para que se vea sin conexión.
 */
function OwnStatusMedia({ status, variant = 'hero', ready }) {
  const imageSrc = useStatusMediaUrl(status, 'image', !status.video)
  const videoSrc = useStatusMediaUrl(status, 'video', Boolean(status.video))
  const videoPoster = useVideoPoster(
    status.id ?? '',
    videoSrc,
    Boolean(status.video) && ready,
  )
  const isHero = variant === 'hero'
  const framing = resolveFraming(
    status.framing,
    status.image,
    STATUS_DEFAULT_FRAMING,
  )

  if (status.image) {
    return (
      <img
        className={isHero ? 'status-own__media' : 'status-own__chip-poster'}
        src={imageSrc ?? undefined}
        alt=""
        aria-hidden="true"
        draggable="false"
        decoding="async"
        loading={isHero ? undefined : 'lazy'}
        style={framingStyle(framing)}
      />
    )
  }

  if (status.video) {
    if (isHero) {
      return ready ? (
        <SafeVideo
          key={status.id}
          poster={videoPoster}
          posterKey={status.id}
          posterSrc={videoSrc}
          className="status-own__media"
          posterClassName="status-own__media-poster video-guard-poster"
          src={videoSrc ?? undefined}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          aria-hidden="true"
        />
      ) : (
        videoPoster && (
          <img
            className="status-own__media"
            src={videoPoster}
            alt=""
            aria-hidden="true"
            draggable="false"
            decoding="async"
          />
        )
      )
    }

    return (
      <ChipVideoPreview status={status} src={videoSrc} ready={ready} />
    )
  }

  return null
}

function statusKind(status) {
  if (status?.video || status?.mediaType === 'video') {
    return { icon: Play, label: 'Vídeo' }
  }

  if (status?.image || status?.mediaType === 'image') {
    return { icon: ImageIcon, label: 'Foto' }
  }

  return { icon: Type, label: 'Texto' }
}

function sortNewestFirst(statuses) {
  return [...statuses].sort(
    (first, second) =>
      new Date(second.createdAt).getTime() -
      new Date(first.createdAt).getTime(),
  )
}

/**
 * Bloque superior de la pantalla Estados. Ocupa todo el ancho disponible y
 * muestra lo que la propia persona publicó, con el contador de vistas de cada
 * estado. Debajo queda el carrusel de estados de los demás.
 */
export default function StatusOwnSpotlight({
  statuses = [],
  currentUser,
  presenceState = 'active',
  onOpen,
  onCreate,
  active = true,
}) {
  const settled = usePaintSettled({ delay: 120, timeout: 1200 })
  const ready = settled && active
  const ordered = useMemo(() => sortNewestFirst(statuses), [statuses])
  const latest = ordered[0] ?? null
  const views = Math.max(0, Number(latest?.views) || 0)
  const ownContact = {
    name: currentUser?.nombre ?? 'Tú',
    photo: currentUser?.photo ?? '',
    photoOriginal: currentUser?.photoOriginal || currentUser?.photo || '',
    photoFraming: currentUser?.photoFraming ?? null,
    emoji: '🙂',
    accent: '#1379d8',
  }

  if (!latest) {
    return (
      <section
        className="status-own status-own--empty"
        aria-label="Comparte tu estado"
      >
        <button
          type="button"
          className="status-own__empty"
          onClick={onCreate}
        >
          <span className="status-own__empty-avatar">
            <ContactAvatar contact={ownContact} size="lg" />
            <span className="status-own__empty-plus" aria-hidden="true">
              <Plus size={15} strokeWidth={3} />
            </span>
          </span>

          <span className="status-own__empty-copy">
            <strong>Comparte lo que estás pensando</strong>
            <span>
              Publica una foto, un vídeo o un texto. Se verá aquí durante 24
              horas.
            </span>
          </span>

          <span className="status-own__empty-cta">
            Crear estado
            <ChevronRight size={16} aria-hidden="true" />
          </span>
        </button>
      </section>
    )
  }

  const latestKind = statusKind(latest)
  const LatestKindIcon = latestKind.icon
  const latestBackground = getStatusBackground(latest)

  return (
    <section
      className="status-own"
      aria-label="Tus estados publicados"
    >
      <button
        type="button"
        className="status-own__hero"
        style={{ background: latestBackground }}
        onClick={() => onOpen(latest)}
        aria-label={`Ver tu estado, ${views} ${
          views === 1 ? 'vista' : 'vistas'
        }`}
      >
        <OwnStatusMedia status={latest} variant="hero" ready={ready} />

        <span className="status-own__veil" aria-hidden="true" />

        <span className="status-own__top">
          <span className="status-own__avatar">
            <ContactAvatar contact={ownContact} size="md" />
            <span
              className={`status-own__presence presence-dot ${presenceDotClass(
                presenceState,
              )}`}
              title={presenceStateLongLabel(presenceState)}
              aria-hidden="true"
            />
          </span>

          <span className="status-own__who">
            <strong>
              Tú
              <span className="status-own__presence-label">
                {' '}
                · {presenceStateLabel(presenceState)}
              </span>
            </strong>
            <span>
              {formatChatListTime(latest.createdAt)} ·{' '}
              {formatStatusExpiry(latest)}
            </span>
          </span>

          <span
            className="status-own__views"
            title={`${views} ${views === 1 ? 'vista' : 'vistas'}`}
          >
            <Eye size={14} aria-hidden="true" />
            <strong>{views}</strong>
            <span>{views === 1 ? 'vista' : 'vistas'}</span>
          </span>
        </span>

        <span className="status-own__content">
          {latest.text ? (
            <span
              className="status-own__text"
              style={{ fontSize: getStatusTextFontSize(latest.text) }}
            >
              {latest.text}
            </span>
          ) : (
            <span className="status-own__kind-pill">
              <LatestKindIcon size={15} aria-hidden="true" />
              {latestKind.label}
            </span>
          )}
        </span>

        <span className="status-own__bottom">
          <span className="status-own__counter">
            {ordered.length}{' '}
            {ordered.length === 1
              ? 'estado publicado'
              : 'estados publicados'}
          </span>

          <span className="status-own__open">
            Ver mi estado
            <ChevronRight size={15} aria-hidden="true" />
          </span>
        </span>
      </button>

      {ordered.length > 1 && (
        <div className="status-own__rail" aria-label="Todos tus estados">
          {ordered.map((status) => {
            const kind = statusKind(status)
            const KindIcon = kind.icon
            const statusViews = Math.max(0, Number(status.views) || 0)

            return (
              <button
                key={status.id}
                type="button"
                className="status-own__chip"
                style={{
                  '--chip-accent': status.accent ?? '#0b6fd1',
                  '--chip-bg': getStatusBackground(status),
                }}
                onClick={() => onOpen(status)}
                aria-label={`Ver tu estado de ${kind.label.toLowerCase()}, ${statusViews} ${
                  statusViews === 1 ? 'vista' : 'vistas'
                }`}
              >
                <span className="status-own__chip-preview">
                  <OwnStatusMedia status={status} variant="chip" ready={ready} />
                  {!status.image && !status.video && (
                    <KindIcon size={18} aria-hidden="true" />
                  )}
                  <span className="status-own__chip-type">
                    <KindIcon size={10} aria-hidden="true" />
                  </span>
                </span>

                <span className="status-own__chip-views">
                  <Eye size={11} aria-hidden="true" />
                  {statusViews}
                </span>
                <span className="status-own__chip-time">
                  {formatChatListTime(status.createdAt)}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
