import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Gamepad2, LibraryBig, Search, Star } from 'lucide-react'
import { CURATED_HERO_GAMES } from '../../hooks/useGames'
import { useHomeStoreFeed } from '../../hooks/useHomeStoreFeed'
import { localizeCuratedGame } from '../../i18n/gameContent'
import { CoverLoading } from '../shared/CoverLoading'
import { GameArtwork, Pager, useFeaturedArtwork, type PictureGame } from './BigPictureArtwork'
import { shopPictureGame } from './bigPictureLibrary'

export type OpenPictureGame = (game: PictureGame, trigger: HTMLElement) => void

export function CoverCard({ game, onPreview, priority, wide, selected, onFocus, onHover }: {
  game: PictureGame; onPreview: OpenPictureGame; priority?: boolean; wide?: boolean; selected?: boolean
  onFocus?: () => void; onHover?: (inside: boolean) => void
}) {
  return <button type="button" data-bp-focus className="bp-game-card" data-selected={selected || undefined} data-wide={wide || undefined}
    onFocus={onFocus} onPointerEnter={event => { if (event.pointerType !== 'touch') onHover?.(true) }} onPointerLeave={() => onHover?.(false)}
    onClick={event => onPreview(game, event.currentTarget)}>
    <span className="bp-game-art">
      <GameArtwork game={game} wide={wide} priority={!!priority}/>
      {game.isFavorite && <span className="bp-card-favorite" aria-hidden="true"><Star size={15} fill="currentColor"/></span>}
      {!!game.store?.discount && game.store.discount > 0 && <span className="bp-discount">−{game.store.discount}%</span>}
    </span>
    <span className="bp-card-caption"><span className="bp-game-name">{game.name}</span>
      {game.store?.price && <strong className="bp-card-price">{game.store.price}</strong>}
      <ArrowUpRight size={17} className="bp-card-arrow" aria-hidden="true"/>
    </span>
  </button>
}

export function Spotlight({ game, de, label, onReady, onPreview }: {
  game?: PictureGame; de: boolean; label: string; onReady: () => void; onPreview: OpenPictureGame
}) {
  const featured = useFeaturedArtwork(game, onReady)
  if (!featured) return null
  return <section className="bp-feature">
    <div key={featured.url || featured.game.id} className="bp-feature-art">
      {featured.url ? <img src={featured.url} alt="" draggable={false}/> : featured.pending ? <CoverLoading/> : <Gamepad2 aria-hidden="true" className="bp-art-fallback"/>}
    </div>
    <div className="bp-feature-details">
      <span className="bp-kicker">{label}</span>
      <h2 title={featured.game.name}>{featured.game.name}</h2>
      {featured.game.store?.price && <span className="bp-spotlight-price">
        {!!featured.game.store.discount && <b>−{featured.game.store.discount}%</b>}
        {featured.game.store.initialPrice && !!featured.game.store.discount && <s>{featured.game.store.initialPrice}</s>}
        <strong>{featured.game.store.price}</strong>
      </span>}
      <button data-bp-focus type="button" className="bp-play bp-feature-action" onClick={event => onPreview(featured.game, event.currentTarget)}>
        {de ? 'Spiel ansehen' : 'View game'}<ArrowUpRight size={19}/>
      </button>
    </div>
  </section>
}

export function GameShelf({ title, games, de, onPreview, onMore, wide = false }: {
  title: string; games: PictureGame[]; de: boolean; onPreview: OpenPictureGame; onMore?: () => void; wide?: boolean
}) {
  if (!games.length) return null
  return <section className="bp-shelf">
    <div className="bp-section-heading"><h2>{title}</h2>{onMore && <button data-bp-focus type="button" className="bp-soft-button" onClick={onMore}>{de ? 'Alle ansehen' : 'View all'}<ArrowRight size={17}/></button>}</div>
    <div className="bp-shelf-track" data-wide={wide || undefined}>
      {games.map(game => <CoverCard key={game.id} game={game} onPreview={onPreview} wide={wide}/>)}
    </div>
  </section>
}

const NOOP = () => {}

export function BigPictureHome({ games, de, onReady, onPreview, onLibrary, onShop }: {
  games: PictureGame[]; de: boolean; onReady: () => void; onPreview: OpenPictureGame; onLibrary: () => void; onShop: () => void
}) {
  const language = de ? 'de' : 'en'
  const feed = useHomeStoreFeed(language)
  const [selected, setSelected] = useState('')
  const hover = useRef<ReturnType<typeof setTimeout>>()
  const featuredGames = useMemo(() => {
    const locallyInstalled = games.filter(game => game.installed)
    return (locallyInstalled.length ? locallyInstalled : games.length ? games : CURATED_HERO_GAMES.map(game => shopPictureGame(localizeCuratedGame(game, language), de))).slice(0, 6)
  }, [games, language, de])
  const newGames = useMemo(() => (feed.data?.releases.length ? feed.data.releases : CURATED_HERO_GAMES.slice(0, 7).map(game => localizeCuratedGame(game, language)))
    .slice(0, 9).map(game => shopPictureGame(game, de)), [feed.data, language, de])
  const selectedGame = featuredGames.find(game => game.id === selected) ?? featuredGames[0]
  useEffect(() => () => clearTimeout(hover.current), [])
  return <div className="bp-home" data-bp-home>
    <div className="bp-page-head"><h1>{de ? 'Startseite' : 'Home'}</h1><button data-bp-focus type="button" className="bp-soft-button" onClick={onLibrary}><LibraryBig size={18}/>{de ? 'Zur Bibliothek' : 'Open library'}</button></div>
    <div className="bp-home-stage" data-count={featuredGames.length}>
      <Spotlight game={selectedGame} de={de} label={selectedGame?.installed ? (de ? 'Aus deiner Bibliothek' : 'From your library') : (de ? 'Im Fokus' : 'In the spotlight')} onReady={onReady} onPreview={onPreview}/>
      {featuredGames.length > 1 && <div className="bp-home-queue" aria-label={de ? 'Spiele in der Auswahl' : 'Featured games'}>
        {featuredGames.map((game, index) => <CoverCard key={game.id} game={game} onPreview={onPreview} priority={index < 3} selected={game.id === selectedGame?.id}
          onFocus={() => { clearTimeout(hover.current); setSelected(game.id) }}
          onHover={inside => { clearTimeout(hover.current); if (inside) hover.current = setTimeout(() => setSelected(game.id), 110) }}/>)}
      </div>}
    </div>
    <GameShelf title={feed.data?.releases.length ? (de ? 'Neu im Shop' : 'New in the shop') : (de ? 'Spiele entdecken' : 'Discover games')} games={newGames} de={de} onPreview={onPreview} onMore={onShop} wide/>
  </div>
}

const filters = [
  { id: 'installed', de: 'Installiert', en: 'Installed' },
  { id: 'favorites', de: 'Favoriten', en: 'Favorites' },
  { id: 'all', de: 'Alle Spiele', en: 'All games' },
] as const
const PAGE_SIZE = 18

export function BigPictureLibrary({ games, de, onPreview }: { games: PictureGame[]; de: boolean; onPreview: OpenPictureGame }) {
  const [filter, setFilter] = useState<(typeof filters)[number]['id']>('installed')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const groups = useMemo(() => ({ all: games, installed: games.filter(game => game.installed), favorites: games.filter(game => game.isFavorite) }), [games])
  const normalized = search.trim().toLocaleLowerCase()
  const results = normalized ? groups[filter].filter(game => game.name.toLocaleLowerCase().includes(normalized)) : groups[filter]
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  return <section className="bp-library" data-bp-library>
    <div className="bp-page-head"><h1>{de ? 'Bibliothek' : 'Library'}</h1>
      <label className="bp-search"><Search size={18}/><input data-bp-focus type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} aria-label={de ? 'Bibliothek durchsuchen' : 'Search library'} placeholder={de ? 'Spiele suchen' : 'Find a game'}/></label>
    </div>
    <div className="bp-browse-toolbar">
      <div className="bp-capture-tabs" role="group" aria-label={de ? 'Bibliotheksfilter' : 'Library filters'}>
        {filters.map(item => <button key={item.id} type="button" data-bp-focus aria-pressed={filter === item.id} onClick={() => { setFilter(item.id); setPage(0) }}>
          {de ? item.de : item.en}<small>{groups[item.id].length}</small>
        </button>)}
      </div>
      <Pager page={current} count={pages} onChange={setPage} de={de}/>
    </div>
    {results.length ? <div key={filter} className="bp-game-grid bp-filter-results">
      {results.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map((game, index) => <CoverCard key={game.id} game={game} onPreview={onPreview} priority={index < 4}/>)}
    </div> : <div className="bp-empty"><LibraryBig size={32}/><p>{de ? 'Keine Spiele in dieser Auswahl' : 'No games in this selection'}</p></div>}
  </section>
}

export { NOOP as artworkReady }
