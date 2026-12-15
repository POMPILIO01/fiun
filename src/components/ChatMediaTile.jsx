import { Play } from 'lucide-react'
import useChatMediaSrc from '../hooks/useChatMediaSrc'
import { useVideoMedia } from '../hooks/useVideoPoster'
import { formatAudioTime } from '../utils/audio'

function VideoGalleryTile({ item }) {
  const resolvedSrc = useChatMediaSrc(item.src, {
    kind: 'video',
    mode: 'none',
  })
  const media = useVideoMedia(
    `chat:${item.id || item.src}`,
    resolvedSrc,
    Boolean(resolvedSrc),
  )
  const durationLabel =
    media.duration > 0 ? formatAudioTime(media.duration) : ''

  return (
    <>
      {media.poster ? (
        <img
          className="chat-media__poster"
          src={media.poster}
          alt=""
          aria-hidden="true"
          loading="lazy"
          draggable={false}
          decoding="async"
        />
      ) : (
        <span className="chat-media__skeleton" aria-hidden="true" />
      )}
      <span className="chat-media__play" aria-hidden="true">
        <Play size={12} fill="currentColor" />
      </span>
      <span className="chat-media__stamp chat-media__stamp--video">
        {durationLabel || item.subtitle}
      </span>
    </>
  )
}

function ImageGalleryTile({ item }) {
  const src = useChatMediaSrc(item.src, { kind: 'image', mode: 'auto' })

  if (!src) {
    return <span className="chat-media__skeleton" aria-hidden="true" />
  }

  return <img src={src} alt={item.alt} loading="lazy" />
}

/** Miniatura de la galería del chat: fotos normales y vídeos con póster real. */
export default function ChatMediaTile({ item }) {
  if (item.kind === 'video') {
    return <VideoGalleryTile item={item} />
  }

  return <ImageGalleryTile item={item} />
}
