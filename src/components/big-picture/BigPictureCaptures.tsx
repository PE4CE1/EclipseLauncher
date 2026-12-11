import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Camera, ChevronDown, Film, Pause, Play, RotateCcw, RotateCw, X } from 'lucide-react'
import { useMediaCleanup } from '../../hooks/useMediaCleanup'
import { createClipAudioClock } from '../../services/clipAudioClock'
import { useScreenshots } from '../../services/screenshots'
import { useClipStore } from '../../store/clipStore'
import type { EclipseClip } from '../../types/game'
import { CoverLoading } from '../shared/CoverLoading'
import { PictureImage } from './BigPictureArtwork'

export type Media = { kind: 'clip'; clip: EclipseClip; title: string; url: string } | { kind: 'image' | 'trailer'; title: string; url: string }
const PAGE_SIZE = 18
export const MEDIA_CLOSE_MS = 230

export function clipClock(value: number) {
  const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return [hours || null, String(minutes).padStart(2, '0'), String(seconds % 60).padStart(2, '0')].filter(value => value !== null).join(':')
}

export function CaptureGrid({ kind, de, open }: { kind: 'clip' | 'image'; de: boolean; open: (media: Media, trigger: HTMLElement) => void }) {
  const [limit, setLimit] = useState(PAGE_SIZE)
  const clips = useClipStore(state => state.clips)
  const loadingClips = useClipStore(state => state.isLoading)
  const { data: screenshots = [], isPending, isError, refetch } = useScreenshots(kind === 'image')
  useEffect(() => { if (kind === 'clip') void useClipStore.getState().refreshClips() }, [kind])
  const date = useMemo(() => new Intl.DateTimeFormat(de ? 'de-DE' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }), [de])
  const total = kind === 'clip' ? clips.length : screenshots.length
  const more = useRef<HTMLButtonElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (limit >= total || !more.current || !window.IntersectionObserver) return
    const button = more.current
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && document.activeElement !== button) setLimit(value => Math.min(value + PAGE_SIZE, total))
    }, { root: button.closest('.bp-main'), rootMargin: '0px 0px 240px 0px' })
    observer.observe(button)
    return () => observer.disconnect()
  }, [limit, total])
  const entries: (Media & { id: string; subline: string; art: string; duration?: number })[] = kind === 'clip'
    ? clips.slice(0, limit).map(clip => ({ kind, clip, id: clip.id, title: clip.title, subline: clip.gameTitle, art: clip.thumbnailUrl, url: clip.videoUrl, duration: clip.duration }))
    : screenshots.slice(0, limit).map(shot => ({ kind, id: shot.id, title: date.format(shot.createdAt), subline: 'PNG', art: shot.imageUrl, url: shot.imageUrl }))
  return <section className="bp-capture-list">
    {total > 0 && <p className="bp-capture-count">{total.toLocaleString(de ? 'de-DE' : 'en-US')} {kind === 'image' ? 'Screenshot' : 'Clip'}{total === 1 ? '' : 's'}</p>}
    {entries.length ? <div className="bp-media-grid" ref={grid}>{entries.map(entry => <button data-bp-focus type="button" className="bp-media-card" key={entry.id} disabled={!entry.url} onClick={event => open(entry, event.currentTarget)}>
      <span className="bp-media-art">
        <PictureImage sources={entry.art ? [entry.art] : []} fallback={<Film size={32}/>}/>
        {entry.duration !== undefined && <span className="bp-clip-duration">{clipClock(entry.duration)}</span>}
      </span>
      <span className="bp-media-title">{entry.title}</span><span className="bp-media-subtitle">{entry.subline}</span>
    </button>)}</div> : <div className="bp-empty"><Camera size={38} strokeWidth={1.4}/><p role="status">{kind === 'image' && isPending ? (de ? 'Screenshots werden geladen…' : 'Loading screenshots…') : kind === 'image' ? (de ? 'Noch keine Screenshots' : 'No screenshots yet') : loadingClips ? (de ? 'Clips werden geladen …' : 'Loading clips…') : (de ? 'Noch keine Clips' : 'No clips yet')}</p>
      {kind === 'image' && isError && <button data-bp-focus type="button" onClick={() => void refetch()}>{de ? 'Erneut versuchen' : 'Try again'}</button>}
    </div>}
    {limit < total && <button ref={more} data-bp-focus type="button" className="bp-soft-button bp-capture-more" onClick={() => {
      setLimit(Math.min(limit + PAGE_SIZE, total))
      requestAnimationFrame(() => grid.current?.querySelectorAll('button')[limit]?.focus())
    }}>{de ? 'Weitere anzeigen' : 'Show more'}<ChevronDown size={17}/></button>}
  </section>
}

function clipAudioUrls(clip: EclipseClip) {
  if (clip.mediaVersion !== 2) return []
  const file = clip.filePath.replace(/\\/g, '/')
  const directory = file.slice(0, file.lastIndexOf('/') + 1)
  // A desktop recording already includes game and Discord audio.
  const names = clip.desktopAudioFileName
    ? [clip.desktopAudioFileName, clip.micFileName]
    : [clip.gameAudioFileName, clip.discordFileName, clip.micFileName]
  return names.filter((name): name is string => !!name && /^[^/\\:\x00]+\.(m4a|webm|wav|ogg)$/i.test(name))
    .map(name => 'local-media://file/' + encodeURIComponent(directory + name))
}

function VideoPreview({ clip, url, de, closing, close }: { clip?: EclipseClip; url: string; de: boolean; closing: boolean; close: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const buffering = useRef(true)
  const [playing, setPlaying] = useState(false)
  const [audioFailed, setAudioFailed] = useState(false)
  const [videoFailed, setVideoFailed] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(clip?.duration || 0)
  const [frameReady, setFrameReady] = useState(false)
  const [audioClock] = useState(() => createClipAudioClock(() => setAudioFailed(true)))
  const sources = useMemo(() => clip ? clipAudioUrls(clip) : [], [clip])
  useMediaCleanup(stage, true)
  useLayoutEffect(() => {
    if (closing) {
      video.current?.pause()
      stage.current?.querySelectorAll('audio').forEach(track => track.pause())
    }
  }, [closing])

  function syncAudio(discontinuity = false) {
    const player = video.current
    if (!player) return
    const state = { playing: !closing && !player.paused && !player.ended, seeking: player.seeking, currentTime: player.currentTime, playbackRate: player.playbackRate }
    stage.current?.querySelectorAll('audio').forEach(track => audioClock(state, track, buffering.current, discontinuity))
  }

  const toggle = () => {
    const element = video.current
    if (!element || closing || videoFailed) return
    if (element.paused) void element.play().catch(error => { if (error?.name !== 'AbortError') setVideoFailed(true) })
    else element.pause()
  }
  const seekTo = (time: number) => {
    const element = video.current
    if (!element || !Number.isFinite(element.duration)) return
    element.currentTime = Math.min(element.duration, Math.max(0, time))
    setPosition(element.currentTime)
  }
  const seek = (seconds: number) => { if (video.current) seekTo(video.current.currentTime + seconds) }
  const progress = duration > 0 ? Math.min(100, 100 * position / duration) : 0
  const playLabel = playing ? 'Pause' : (de ? 'Abspielen' : 'Play')
  return <div className="bp-clip-preview" ref={stage}>
    <button data-bp-focus type="button" className="bp-video-surface" aria-label={playLabel} disabled={videoFailed} onClick={event => {
      const player = video.current
      if (event.detail && player?.videoWidth && player.videoHeight) {
        const bounds = event.currentTarget.getBoundingClientRect()
        const imageWidth = Math.min(bounds.width, bounds.height * player.videoWidth / player.videoHeight)
        if (Math.abs(event.clientX - bounds.left - bounds.width / 2) > imageWidth / 2) { close(); return }
      }
      toggle()
    }}>
      <video ref={video} src={url} autoPlay={!closing} playsInline muted={clip?.mediaVersion === 2} data-loaded={frameReady || undefined}
        onLoadedMetadata={event => { if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration) }}
        onLoadedData={() => setFrameReady(true)}
        onPlay={event => { if (closing) event.currentTarget.pause(); else setPlaying(true) }}
        onPlaying={() => { buffering.current = false; setFrameReady(true); syncAudio() }}
        onPause={() => { setPlaying(false); syncAudio() }} onEnded={() => { setPlaying(false); syncAudio() }}
        onWaiting={() => { buffering.current = true; syncAudio() }} onSeeking={() => syncAudio()}
        onSeeked={event => { buffering.current = event.currentTarget.readyState < 2; syncAudio(true) }}
        onTimeUpdate={event => { setPosition(event.currentTarget.currentTime); syncAudio() }}
        onError={() => { setVideoFailed(true); buffering.current = true; syncAudio() }}/>
      {!frameReady && !videoFailed && <CoverLoading/>}
      {frameReady && !playing && !videoFailed && <span className="bp-video-play-mark" aria-hidden="true"><Play size={30} fill="currentColor"/></span>}
    </button>
    {sources.map(url => <audio key={url} src={url} preload="auto" onCanPlay={() => syncAudio()} onSeeked={() => syncAudio()} onError={() => setAudioFailed(true)}/>)}
    {(videoFailed || audioFailed) && <p role="status">{videoFailed ? (de ? 'Das Video konnte nicht abgespielt werden.' : 'Could not play this video.') : (de ? 'Eine Tonspur ist nicht verfügbar.' : 'An audio track is unavailable.')}</p>}
    <div className="bp-playback-panel">
      <div className="bp-playback-timeline">
        <span>{clipClock(position)}</span>
        <div className="bp-timeline-rail" style={{ '--bp-played': `${progress}%` } as CSSProperties}>
          <input data-bp-focus data-bp-seek type="range" min={0} max={duration || 1} step="any" value={Math.min(position, duration)} disabled={!duration || videoFailed}
            aria-label={de ? 'Wiedergabeposition' : 'Playback position'} aria-valuetext={`${clipClock(position)} / ${clipClock(duration)}`}
            onChange={event => seekTo(event.target.valueAsNumber)} onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              seek(event.key === 'ArrowLeft' ? -5 : 5)
            }}/>
        </div>
        <span title={de ? 'Verbleibende Zeit' : 'Time remaining'}>−{clipClock(Math.ceil(duration - position))}</span>
      </div>
      <div className="bp-playback">
        <button data-bp-focus type="button" onClick={() => seek(-10)} aria-label={de ? '10 Sekunden zurück' : 'Back 10 seconds'}><RotateCcw size={16}/>10 s</button>
        <button data-bp-focus type="button" className="bp-playback-toggle" onClick={toggle} aria-label={playLabel} disabled={videoFailed}>{playing ? <Pause size={20} fill="currentColor"/> : <Play size={20} fill="currentColor"/>}</button>
        <button data-bp-focus type="button" onClick={() => seek(10)} aria-label={de ? '10 Sekunden vor' : 'Forward 10 seconds'}><RotateCw size={16}/>10 s</button>
      </div>
    </div>
  </div>
}

export function MediaViewer({ media, de, close, closing }: { media: Media; de: boolean; close: () => void; closing: boolean }) {
  const [photo, setPhoto] = useState<'loading' | 'ready' | 'error'>('loading')
  const viewer = useRef<HTMLElement>(null)
  const backdropPointer = useRef<number>()
  useLayoutEffect(() => { if (viewer.current) viewer.current.inert = closing }, [closing])
  return <section ref={viewer} className="bp-viewer" role="dialog" aria-modal="true" aria-label={media.title} data-bp-viewer data-closing={closing || undefined}
    style={{ '--bp-media-close': `${MEDIA_CLOSE_MS}ms` } as CSSProperties}
    onPointerDown={event => { backdropPointer.current = event.target === event.currentTarget && event.button === 0 ? event.pointerId : undefined }}
    onPointerUp={event => { if (event.target !== event.currentTarget || event.pointerId !== backdropPointer.current) backdropPointer.current = undefined }}
    onPointerCancel={() => { backdropPointer.current = undefined }}
    onClick={event => {
      const startedOutside = backdropPointer.current !== undefined
      backdropPointer.current = undefined
      if (startedOutside && event.target === event.currentTarget) close()
    }}>
    <div className="bp-viewer-panel">
    <div className="bp-viewer-heading"><h2>{media.title}</h2><button data-bp-focus data-bp-default type="button" aria-label={de ? 'Vorschau schließen' : 'Close preview'} onClick={close}><X size={24}/></button></div>
    {media.kind === 'image' ? <div className="bp-viewer-image">
      {photo !== 'error' && <img src={media.url} alt={media.title} decoding="async" data-loaded={photo === 'ready' || undefined} onLoad={() => setPhoto('ready')} onError={() => setPhoto('error')}/>}
      {photo !== 'ready' && <p role="status">{photo === 'loading' ? (de ? 'Bild wird geladen …' : 'Loading image…') : (de ? 'Das Bild konnte nicht geladen werden.' : 'The image could not be loaded.')}</p>}
    </div> : <VideoPreview url={media.url} clip={media.kind === 'clip' ? media.clip : undefined} de={de} closing={closing} close={close}/>}
    </div>
  </section>
}

