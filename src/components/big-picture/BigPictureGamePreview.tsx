import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, CalendarDays, Clock3, Film, Gamepad2, Map, Play } from 'lucide-react'
import { useSteamGameDetail } from '../../hooks/useGames'
import { getLibrarySteamId } from '../../services/libraryArtwork'
import { useUIStore } from '../../store/uiStore'
import { useGameStore } from '../../store/gameStore'
import { findWandMapGame } from '../../services/wandMaps'
import { GameArtwork, PictureImage, type PictureGame } from './BigPictureArtwork'
import type { Media } from './BigPictureCaptures'

const WandMapPreview = lazy(() => import('../shared/WandMapsDialog').then(module => ({ default: module.WandMapPreview })))

function publicMedia(url: string | undefined) {
  if (!url) return undefined
  try { return new URL(url).protocol === 'https:' ? url : undefined } catch { return undefined }
}

export function BigPictureGamePreview({ game, de, launching, onBack, onPlay, onMedia, openMapSlug, onMapChange }: {
  game: PictureGame; de: boolean; launching: boolean; onBack: () => void; onPlay: () => void
  onMedia: (media: Media, trigger: HTMLElement) => void
  openMapSlug?: string; onMapChange: (slug?: string) => void
}) {
  const steamId = getLibrarySteamId(game)
  const country = useUIStore(state => state.currency === 'USD' ? 'US' : 'DE')
  const { data, isFetching } = useSteamGameDetail(steamId ?? null, de ? 'german' : 'english', country)
  const mapsEnabled = useGameStore(state => state.settings.wandMapsEnabled !== false)
  const mapGame = mapsEnabled ? findWandMapGame(data?.name || game.name, steamId) : undefined
  const activeMap = mapGame && openMapSlug === mapGame.slug ? mapGame : undefined
  const mapTrigger = useRef<HTMLButtonElement>(null)
  const mapContainer = useRef<HTMLDivElement>(null)
  const mapWasOpen = useRef(false)
  useLayoutEffect(() => {
    if (activeMap && !mapContainer.current?.contains(document.activeElement)) mapContainer.current?.focus({ preventScroll: true })
    if (!activeMap && mapWasOpen.current) mapTrigger.current?.focus({ preventScroll: true })
    mapWasOpen.current = !!activeMap
    if (openMapSlug && !activeMap) onMapChange(undefined)
  }, [activeMap, openMapSlug, onMapChange])
  const genres = (data?.genres?.map(item => item.description) || game.genres || []).slice(0, 3)
  const description = data?.short_description || game.store?.description
  const playtime = Math.max(0, game.playTimeMinutes ?? 0)
  const lastPlayed = game.lastPlayed && Number.isFinite(game.lastPlayed) && Number.isFinite(new Date(game.lastPlayed).getTime())
    ? new Intl.DateTimeFormat(de ? 'de-DE' : 'en-US', { dateStyle: 'medium' }).format(game.lastPlayed)
    : (de ? 'Noch nicht gestartet' : 'Not played yet')
  const playedFor = playtime >= 60 ? `${new Intl.NumberFormat(de ? 'de-DE' : 'en-US', { maximumFractionDigits: 1 }).format(playtime / 60)} h` : `${Math.floor(playtime)} min`
  const supportsController = data?.categories?.some(category => category.id === 28 || category.id === 18)
  const price = data?.price_overview?.final_formatted || (data?.is_free ? (de ? 'Kostenlos' : 'Free') : game.store?.price)
  const trailer = data?.movies?.find(movie => publicMedia(movie.mp4?.[480] || movie.webm?.[480] || movie.mp4?.max || movie.webm?.max))
  const trailerUrl = publicMedia(trailer?.mp4?.[480] || trailer?.webm?.[480] || trailer?.mp4?.max || trailer?.webm?.max)
  const screenshots = (data?.screenshots || []).slice(0, 4)
  const artwork = data?.header_image && !game.headerImage ? { ...game, headerImage: data.header_image } : game
  const [storeFailed, setStoreFailed] = useState(false)
  async function openSteam() {
    if (!steamId) return
    setStoreFailed(false)
    try {
      const result = await window.electronAPI?.openUrl(`steam://store/${steamId}`, `https://store.steampowered.com/app/${steamId}/`)
      if (result === true || result?.success) return
    } catch { /* Keep this page usable if Steam and the browser fail. */ }
    setStoreFailed(true)
  }
  return <article className="bp-game-preview" data-bp-preview>
    {activeMap && <div className="bp-wand-map" ref={mapContainer} tabIndex={-1}>
      <Suspense fallback={<p className="bp-detail-loading" role="status">{de ? 'Karten werden geladen …' : 'Loading maps…'}</p>}>
        <WandMapPreview game={activeMap} de={de} onClose={() => onMapChange(undefined)} />
      </Suspense>
    </div>}
    <div hidden={!!activeMap}>
    <button data-bp-focus type="button" className="bp-back bp-soft-button" onClick={onBack}><ArrowLeft size={19}/>{de ? 'Zurück' : 'Back'}</button>
    <div className="bp-detail-hero">
      <div className="bp-detail-art"><GameArtwork key={game.id} game={artwork} wide/></div>
      <div className="bp-detail-info">
        {genres.length > 0 && <p className="bp-kicker">{genres.join(' · ')}</p>}
        <h1>{game.name}</h1>
        <div className="bp-detail-actions">
          {game.launchUrl && <button data-bp-focus data-bp-preview-default type="button" className="bp-play" disabled={launching} onClick={onPlay}><Play size={20} fill="currentColor"/>{de ? 'Spielen' : 'Play'}</button>}
          {steamId && <button data-bp-focus data-bp-preview-default={!game.launchUrl || undefined} type="button" className="bp-soft-button"
            onClick={() => void openSteam()}><ArrowUpRight size={19}/>{de ? 'Auf Steam ansehen' : 'View on Steam'}</button>}
          {mapGame && <button data-bp-focus data-wand-map-trigger ref={mapTrigger} type="button" className="bp-soft-button" onClick={() => onMapChange(mapGame.slug)}>
            <Map size={19}/>{de ? 'Karte öffnen' : 'Open map'}</button>}
        </div>
        {storeFailed && <p className="bp-action-error" role="status">{de ? 'Die Steam-Seite konnte nicht geöffnet werden.' : 'The Steam page could not be opened.'}</p>}
      </div>
    </div>
    <div className="bp-detail-meta">
      {game.launchUrl ? <>
        <div><Clock3 size={19}/><span>{de ? 'Spielzeit' : 'Play time'}<strong>{playedFor}</strong></span></div>
        <div><CalendarDays size={19}/><span>{de ? 'Zuletzt gespielt' : 'Last played'}<strong>{lastPlayed}</strong></span></div>
      </> : price ? <div><span>{de ? 'Preis auf Steam' : 'Price on Steam'}<strong>{price}</strong></span></div> : null}
      {supportsController && <div><Gamepad2 size={20}/><span>{de ? 'Controller-Unterstützung' : 'Controller support'}</span></div>}
      {data?.developers?.[0] && <div><span>{de ? 'Entwickler' : 'Developer'}<strong>{data.developers[0]}</strong></span></div>}
    </div>
    {(description || isFetching) && <div className="bp-about">
      <h2>{de ? 'Über das Spiel' : 'About the game'}</h2>
      {description ? <p>{description}</p> : <p className="bp-detail-loading" role="status">{de ? 'Spieldetails werden geladen …' : 'Loading game details…'}</p>}
    </div>}
    {(trailerUrl || screenshots.length > 0) && <section className="bp-detail-media">
      <h2>{de ? 'Medien' : 'Media'}</h2>
      <div>
        {trailerUrl && <button data-bp-focus type="button" className="bp-media-card" onClick={event => onMedia({ kind: 'trailer', title: trailer?.name || game.name, url: trailerUrl }, event.currentTarget)}>
          <span className="bp-media-art"><PictureImage sources={trailer?.thumbnail ? [publicMedia(trailer.thumbnail) || ''] : []} fallback={<Film size={30}/>}/></span><span className="bp-media-title">Trailer</span>
        </button>}
        {screenshots.map((screenshot, index) => {
          const source = publicMedia(screenshot.path_full)
          const title = `Screenshot ${index + 1}`
          return source && <button data-bp-focus type="button" className="bp-media-card" key={screenshot.id} onClick={event => onMedia({ kind: 'image', title, url: source }, event.currentTarget)}>
            <span className="bp-media-art"><PictureImage sources={[...new Set([publicMedia(screenshot.path_thumbnail) || source, source])]} fallback={<Film size={30}/>}/></span><span className="bp-media-title">{title}</span>
          </button>
        })}
      </div>
    </section>}
    </div>
  </article>
}
