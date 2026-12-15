import { useCallback, useEffect, useRef, useState } from 'react'
import useVideoPoster from '../hooks/useVideoPoster'
import { VIDEO_PLACEHOLDER_POSTER } from '../utils/videoPoster'

/**
 * Vídeo que nunca enseña el póster nativo gris de Android con el triángulo de
 * play. Mientras no hay un fotograma real listo se queda invisible (opacity 0)
 * y muestra encima la miniatura extraída del propio vídeo; además usa un póster
 * oscuro mínimo como respaldo para que el WebView no pinte su marcador nativo.
 */
export default function SafeVideo({
  src,
  posterKey,
  posterSrc,
  poster,
  className,
  posterClassName,
  controls = false,
  autoPlay = false,
  loop = false,
  muted = true,
  playsInline = true,
  preload = 'auto',
  revealOn = 'playing',
  videoRef,
  style,
  ...rest
}) {
  const internalRef = useRef(null)
  const [readyState, setReadyState] = useState({ key: null, value: false })
  const hookKey = posterKey || src || ''
  const hookPoster = useVideoPoster(
    hookKey,
    posterSrc ?? src,
    !poster,
  )
  const visiblePoster = poster || hookPoster
  const mediaKey = `${src ?? ''}|${posterKey ?? ''}|${revealOn}`
  const frameReady = readyState.key === mediaKey && readyState.value

  const assignRef = useCallback(
    (node) => {
      internalRef.current = node
      if (typeof videoRef === 'function') videoRef(node)
    },
    [videoRef],
  )

  useEffect(() => {
    const video = internalRef.current
    if (!video || !src) return undefined

    let cancelled = false
    let frameCallback = 0
    let fallbackTimer = 0
    let didReveal = false

    function markReadyNow() {
      if (cancelled || didReveal) return
      if (video.readyState < 2 || !video.videoWidth) return
      if (revealOn === 'playing' && video.paused) return

      didReveal = true
      setReadyState({ key: mediaKey, value: true })
    }

    function scheduleFrame() {
      if (cancelled || didReveal) return

      if (typeof video.requestVideoFrameCallback === 'function') {
        if (frameCallback) return
        try {
          frameCallback = video.requestVideoFrameCallback(() => {
            frameCallback = 0
            if (cancelled) return
            markReadyNow()
            if (!didReveal) scheduleFrame()
          })
        } catch {
          fallbackTimer = window.setTimeout(markReadyNow, 80)
        }
        return
      }

      window.clearTimeout(fallbackTimer)
      fallbackTimer = window.setTimeout(() => {
        if (revealOn === 'data' || !video.paused) markReadyNow()
      }, 80)
    }

    function handlePlaying() {
      scheduleFrame()

      // Respaldo por si el WebView no entrega requestVideoFrameCallback.
      window.clearTimeout(fallbackTimer)
      fallbackTimer = window.setTimeout(() => {
        if (!didReveal && !video.paused && video.readyState >= 2) {
          markReadyNow()
        }
      }, 700)
    }

    function handleLoadedData() {
      if (revealOn === 'data') markReadyNow()
    }

    function handleCanPlay() {
      if (revealOn === 'data') markReadyNow()
    }

    function handleTimeUpdate() {
      if (video.paused || didReveal) return
      if (typeof video.requestVideoFrameCallback === 'function') {
        scheduleFrame()
      } else {
        markReadyNow()
      }
    }

    video.addEventListener('playing', handlePlaying)
    video.addEventListener('loadeddata', handleLoadedData)
    video.addEventListener('canplay', handleCanPlay)
    video.addEventListener('timeupdate', handleTimeUpdate)

    if (!video.paused) {
      handlePlaying()
    } else if (revealOn === 'data' && video.readyState >= 2) {
      markReadyNow()
    }

    return () => {
      cancelled = true
      window.clearTimeout(fallbackTimer)

      if (frameCallback && typeof video.cancelVideoFrameCallback === 'function') {
        try {
          video.cancelVideoFrameCallback(frameCallback)
        } catch {
          // El callback ya no estaba activo.
        }
      }

      video.removeEventListener('playing', handlePlaying)
      video.removeEventListener('loadeddata', handleLoadedData)
      video.removeEventListener('canplay', handleCanPlay)
      video.removeEventListener('timeupdate', handleTimeUpdate)
    }
  }, [mediaKey, revealOn, src])

  return (
    <>
      <video
        ref={assignRef}
        className={className}
        src={src ?? undefined}
        poster={visiblePoster || VIDEO_PLACEHOLDER_POSTER}
        controls={controls}
        autoPlay={autoPlay}
        loop={loop}
        muted={muted}
        playsInline={playsInline}
        preload={preload}
        style={{
          ...style,
          opacity: frameReady ? (style?.opacity ?? 1) : 0,
        }}
        {...rest}
      />
      {visiblePoster && posterClassName && (
        <img
          className={`${posterClassName}`.trim()}
          src={visiblePoster}
          alt=""
          aria-hidden="true"
          draggable="false"
          style={{ opacity: frameReady ? 0 : 1 }}
        />
      )}
    </>
  )
}
