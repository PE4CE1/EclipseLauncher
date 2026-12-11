import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ExternalLink, Map, Search, X } from 'lucide-react'
import { openExternalUrl } from '../../services/keyforsteamService'
import { filterWandMapGames, loadWandMapLinks, wandMapBrowserUrl, wandMapGames, wandMapUrl, type WandMapLink } from '../../services/wandMaps'
import './wand-maps.css'

function useWandMaps(game?: WandMapLink) {
  return useQuery({
    queryKey: ['wand-maps', game?.slug ?? null],
    queryFn: ({ signal }) => loadWandMapLinks(game, signal),
    staleTime: 30 * 60_000,
    retry: false,
  })
}

function WandMapFrame({ url, title, de }: { url: string; title: string; de: boolean }) {
  const [loaded, setLoaded] = useState(false)
  return <>
    <iframe src={url} title={title} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" onLoad={() => setLoaded(true)} />
    {!loaded && <p className="wand-map-loading" role="status">{de ? 'Karte wird geladen …' : 'Loading map…'}</p>}
  </>
}

function WandMapViewer({ game, de, headingId, onClose, onBack, inPreview = false }: {
  game: WandMapLink; de: boolean; headingId: string; onClose: () => void; onBack?: () => void; inPreview?: boolean
}) {
  const directory = useWandMaps(game)
  const [selectedMap, setSelectedMap] = useState<WandMapLink>()
  const maps = directory.data ?? []
  const currentMap = selectedMap ?? maps[0]
  const mapUrl = wandMapUrl(game, currentMap)

  return <div className="wand-map-shell">
    <header className="wand-map-header">
      {inPreview && <button type="button" data-bp-focus className="wand-map-back" autoFocus onClick={onClose}>
        <ArrowLeft size={16} /><span>{de ? 'Zum Spiel' : 'Back to game'}</span>
      </button>}
      <div className="wand-map-heading"><Map size={17} /><div>
        <h2 id={headingId}>{game.title}</h2><p>Wand Maps</p>
      </div></div>
      <div className="wand-map-actions">
        <button type="button" data-bp-focus aria-label={de ? 'Auf Wand öffnen' : 'Open on Wand'} onClick={() => openExternalUrl(wandMapBrowserUrl(game, currentMap))}>
          <ExternalLink size={14} /><span>{de ? 'Auf Wand öffnen' : 'Open on Wand'}</span>
        </button>
        {!inPreview && <button type="button" aria-label={de ? 'Schließen' : 'Close'} className="wand-map-close" onClick={onClose}><X size={19} /></button>}
      </div>
    </header>
    <div className="wand-map-view" data-has-areas={onBack || maps.length > 1 ? true : undefined}>
      {(onBack || maps.length > 1) && <nav className="wand-map-locations" aria-label={de ? 'Kartenbereiche' : 'Map areas'}>
        {onBack && <button type="button" className="wand-map-back" autoFocus onClick={onBack}><ArrowLeft size={15} />{de ? 'Alle Spiele' : 'All games'}</button>}
        {maps.length > 1 && maps.map(map => <button key={map.slug} type="button" data-bp-focus aria-current={currentMap?.slug === map.slug ? 'true' : undefined}
          onClick={() => setSelectedMap(map)}>{map.title}</button>)}
      </nav>}
      <div className="wand-map-canvas">
        {currentMap ? <WandMapFrame key={mapUrl} url={mapUrl} title={`${game.title} · ${currentMap.title}`} de={de} />
          : directory.isPending ? <p role="status">{de ? 'Karten werden geladen …' : 'Loading maps…'}</p>
          : <p role="status">{de ? 'Die Kartenliste ist gerade nicht erreichbar. Du kannst das Spiel auf Wand öffnen oder es erneut versuchen.' : 'The map list is unavailable. Open the game on Wand or try again.'}
            <button className="wand-map-retry" type="button" data-bp-focus onClick={() => void directory.refetch()} disabled={directory.isFetching}>
              {de ? 'Erneut versuchen' : 'Try again'}
            </button>
          </p>}
      </div>
    </div>
  </div>
}

export function WandMapPreview({ game, de, onClose }: { game: WandMapLink; de: boolean; onClose: () => void }) {
  const headingId = useId()
  return <section className="wand-map-preview" aria-labelledby={headingId} data-wand-map-preview>
    <WandMapViewer key={game.slug} game={game} de={de} headingId={headingId} onClose={onClose} inPreview />
  </section>
}

function WandMapDirectory({ de, headingId, search, onSearch, onSelect, onClose }: {
  de: boolean; headingId: string; search: string; onSearch: (value: string) => void
  onSelect: (game: WandMapLink) => void; onClose: () => void
}) {
  const directory = useWandMaps()
  const games = filterWandMapGames(directory.data ?? wandMapGames, search)
  return <div className="wand-map-shell">
    <header className="wand-map-header">
      <div className="wand-map-heading"><Map size={17} /><h2 id={headingId}>{de ? 'Interaktive Karten' : 'Interactive maps'}</h2></div>
      <div className="wand-map-actions">
        <button type="button" onClick={() => openExternalUrl(wandMapBrowserUrl())}><ExternalLink size={14} /><span>{de ? 'Auf Wand öffnen' : 'Open on Wand'}</span></button>
        <button type="button" aria-label={de ? 'Schließen' : 'Close'} className="wand-map-close" onClick={onClose}><X size={19} /></button>
      </div>
    </header>
    <div className="wand-map-directory">
      <label className="wand-map-search"><Search size={16} /><input autoFocus value={search} onChange={event => onSearch(event.target.value)}
        placeholder={de ? 'Spiel suchen …' : 'Find a game…'} aria-label={de ? 'Spiel suchen' : 'Find a game'} /></label>
      <div className="wand-map-games">
        {games.map(game => <button key={game.slug} type="button" onClick={() => onSelect(game)}><span>{game.title}</span><Map size={14} /></button>)}
        {games.length === 0 && <p role="status">{de ? 'Kein passendes Spiel gefunden.' : 'No matching game found.'}</p>}
      </div>
    </div>
  </div>
}

export function WandMapsDialog({ de, onClose }: { de: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [game, setGame] = useState<WandMapLink>()
  const [search, setSearch] = useState('')

  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close() }
  }, [])

  return createPortal(<dialog ref={dialog} className="wand-map-dialog" aria-labelledby={headingId}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.currentTarget === event.target) onClose() }}>
    {game ? <WandMapViewer key={game.slug} game={game} de={de} headingId={headingId} onBack={() => setGame(undefined)} onClose={onClose} />
      : <WandMapDirectory de={de} headingId={headingId} search={search} onSearch={setSearch} onSelect={setGame} onClose={onClose} />}
  </dialog>, document.body)
}
