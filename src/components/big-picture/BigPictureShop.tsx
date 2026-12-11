import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Search, ShoppingBag } from 'lucide-react'
import { CURATED_HERO_GAMES, useSearchGames } from '../../hooks/useGames'
import { useHomeStoreFeed } from '../../hooks/useHomeStoreFeed'
import { localizeCuratedGame } from '../../i18n/gameContent'
import { getLibrarySteamId } from '../../services/libraryArtwork'
import { searchItemToGame, type SteamGame } from '../../services/steamService'
import { Pager, type PictureGame } from './BigPictureArtwork'
import { artworkReady, CoverCard, GameShelf, Spotlight, type OpenPictureGame } from './BigPictureBrowse'
import { shopPictureGame } from './bigPictureLibrary'

const departments = [
  { id: 'releases', de: 'Neu erschienen', en: 'New releases' },
  { id: 'specials', de: 'Angebote', en: 'Specials' },
  { id: 'sellers', de: 'Bestseller', en: 'Top sellers' },
  { id: 'upcoming', de: 'Demnächst', en: 'Coming soon' },
] as const
type Department = (typeof departments)[number]['id']
const PAGE_SIZE = 18

export function BigPictureShop({ de, installed, onPreview }: { de: boolean; installed: PictureGame[]; onPreview: OpenPictureGame }) {
  const language = de ? 'de' : 'en'
  const feed = useHomeStoreFeed(language)
  const [category, setCategory] = useState<Department | 'discover'>('discover')
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [searched, setSearched] = useState('')
  const query = search.trim()
  useEffect(() => {
    const timer = setTimeout(() => setSearched(query), 260)
    return () => clearTimeout(timer)
  }, [query])
  const results = useSearchGames(query.length >= 2 ? searched : '')
  const local = useMemo(() => new Map(installed.map(game => [getLibrarySteamId(game), game])), [installed])
  const convert = (game: SteamGame) => shopPictureGame(game, de, local.get(game.steamId))
  const mainGame = feed.data?.sellers[0] ?? localizeCuratedGame(CURATED_HERO_GAMES[0], language)
  const searching = query.length >= 2
  const entries = searching ? (searched === query ? results.data?.pages.flat().map(searchItemToGame) || [] : []) : category === 'discover' ? [] : feed.data?.[category] || []
  const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const browse = (value: Department | 'discover') => { setSearch(''); setPage(0); setCategory(value) }
  return <section className="bp-store" data-bp-shop>
    <div className="bp-page-head">
      <div><span className="bp-kicker"><ShoppingBag size={17}/> Steam</span><h1>{de ? 'Shop' : 'Store'}</h1></div>
      <label className="bp-search"><Search size={18}/><input data-bp-focus type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} aria-label={de ? 'Shop durchsuchen' : 'Search the store'} placeholder={de ? 'Im Shop suchen' : 'Search the store'}/></label>
    </div>
    <div className="bp-browse-toolbar">
      <div className="bp-capture-tabs bp-store-tabs" role="group" aria-label={de ? 'Shop-Kategorien' : 'Store categories'}>
        <button data-bp-focus type="button" aria-pressed={!searching && category === 'discover'} onClick={() => browse('discover')}>{de ? 'Entdecken' : 'Discover'}</button>
        {departments.map(item => <button data-bp-focus type="button" key={item.id} aria-pressed={!searching && item.id === category}
          onClick={() => browse(item.id)}>{de ? item.de : item.en}</button>)}
      </div>
      <Pager page={current} count={pages} onChange={setPage} de={de}/>
    </div>
    {!searching && category === 'discover' ? <>
      <Spotlight game={convert(mainGame)} de={de} label={de ? 'Im Shop im Fokus' : 'Store spotlight'} onPreview={onPreview} onReady={artworkReady}/>
      {departments.map(item => <GameShelf key={item.id} title={de ? item.de : item.en} games={(feed.data?.[item.id] || []).slice(0, 9).map(convert)}
        de={de} onPreview={onPreview} onMore={() => browse(item.id)}/>)}
      {!feed.data && <div className="bp-store-status" role="status"><span>{feed.isFetching ? (de ? 'Shop wird geladen …' : 'Loading the store…') : (de ? 'Shop-Daten sind gerade nicht verfügbar.' : 'Store data is temporarily unavailable.')}</span>
        {!feed.isFetching && <button data-bp-focus type="button" className="bp-soft-button" onClick={() => void feed.refetch()}>{de ? 'Neu laden' : 'Reload'}</button>}
      </div>}
    </> : entries.length ? <div key={searching ? searched : category} className="bp-game-grid bp-filter-results">
      {entries.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map(game => <CoverCard key={game.steamId} game={convert(game)} onPreview={onPreview}/>)}
    </div> : <div className="bp-empty">
      <ShoppingBag size={35} strokeWidth={1.4}/>
      <p role="status">{searching
        ? query !== searched || results.isFetching ? (de ? 'Suche läuft …' : 'Searching…') : (de ? 'Keine Spiele gefunden' : 'No games found')
        : feed.isFetching ? (de ? 'Shop wird geladen …' : 'Loading the store…') : (de ? 'Hier sind gerade keine Spiele verfügbar.' : 'No games are currently available here.')}</p>
      {searching && <button data-bp-focus type="button" onClick={() => setSearch('')}><ArrowLeft size={16}/>{de ? 'Zur Übersicht' : 'Back to the store'}</button>}
    </div>}
  </section>
}
