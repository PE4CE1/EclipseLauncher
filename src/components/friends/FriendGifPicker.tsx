import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Link2, Search, Star, X } from 'lucide-react'
import { chatGifUrl } from '../../services/chatPresentation'
import { searchCommonsGifs, type CommonsGif } from '../../services/commonsGifSearch'
import { gifCatalog, gifCategories } from './chatGifCatalog'
import { ChatGif } from './ChatGif'

const catalog = gifCatalog.map(entry => ({ ...entry, url: `https://media.giphy.com/media/${entry.id}/giphy.gif` }))
const catalogByUrl = new Map(catalog.map(entry => [entry.url, entry]))

function GifTileImages({ url, remoteThumbnail, animate, reduceMotion }: { url: string; remoteThumbnail?: string; animate: boolean; reduceMotion: boolean }) {
  const [thumbnail, setThumbnail] = useState(0)
  if (remoteThumbnail !== undefined) return remoteThumbnail && !reduceMotion ? <img src={remoteThumbnail} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true }}/> : null
  const base = /^https:\/\/media\d?\.giphy\.com\/media\/[a-zA-Z0-9]+\//.exec(url)?.[0]
  if (!base) return !reduceMotion || animate ? <img src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true }}/> : null
  const still = thumbnail === 0 ? '100w_s.gif' : '200_s.gif'

  return <>
    {thumbnail < 2 && <img key={still} src={base + still} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setThumbnail(value => value + 1)}/>}
    {animate && <img className="friends-chat-gif-motion" src={base + '100w.gif'} alt="" decoding="async" referrerPolicy="no-referrer"
      onLoad={event => { event.currentTarget.dataset.ready = 'true' }}/>}
  </>
}

export function FriendGifPicker({ de, enabled, reduceMotion, send, open, favorites, allowFavorites, toggleFavorite }: {
  de: boolean; enabled: boolean; reduceMotion: boolean; send: (url: string) => Promise<void>
  open: boolean; favorites: ReadonlySet<string>; allowFavorites: boolean; toggleFavorite: (url: string, add: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [mode, setMode] = useState<'grid' | 'link' | 'preview'>('grid')
  const [picked, setPicked] = useState('')
  const [link, setLink] = useState('')
  const [animatedTile, setAnimatedTile] = useState('')
  const [remote, setRemote] = useState<{ term: string; items: CommonsGif[]; next: number | null; status: 'loading' | 'ready' | 'error' }>()
  const request = useRef<AbortController>()
  const search = useRef<HTMLInputElement>(null)
  const linkField = useRef<HTMLInputElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const gridScroll = useRef(0)
  useEffect(() => {
    if (!open) return
    if (mode === 'grid') search.current?.focus({ preventScroll: true })
    if (mode === 'link') linkField.current?.focus({ preventScroll: true })
  }, [open, mode])
  useLayoutEffect(() => {
    gridScroll.current = 0
    if (grid.current) grid.current.scrollTop = 0
  }, [query, category])
  useLayoutEffect(() => {
    if (mode === 'grid' && grid.current) grid.current.scrollTop = gridScroll.current
  }, [mode])
  const remoteTerm = open && category !== 'favorites' ? query.trim() : ''
  const searching = remoteTerm.length >= 2
  const current = searching && remote?.term === remoteTerm ? remote : undefined

  async function loadPage(term: string, offset: number, controller: AbortController) {
    setRemote(previous => ({ term, items: offset > 0 && previous?.term === term ? previous.items : [], next: offset || null, status: 'loading' }))
    try {
      const page = await searchCommonsGifs(term, offset, controller.signal)
      if (controller.signal.aborted) return
      setRemote(previous => {
        const items = offset > 0 && previous?.term === term ? [...previous.items] : []
        const seen = new Set(items.map(item => item.url))
        for (const item of page.items) if (!seen.has(item.url)) { seen.add(item.url); items.push(item) }
        return { term, items, next: page.next, status: 'ready' }
      })
    } catch {
      if (!controller.signal.aborted) setRemote(previous => previous?.term === term ? { ...previous, status: 'error' } : previous)
    }
  }

  useEffect(() => {
    if (remoteTerm.length < 2) return
    const controller = new AbortController()
    request.current = controller
    const timer = setTimeout(() => void loadPage(remoteTerm, 0, controller), 380)
    return () => { clearTimeout(timer); controller.abort() }
  }, [remoteTerm])

  const terms = query.toLocaleLowerCase(de ? 'de-DE' : 'en').trim().split(/\s+/).filter(Boolean)
  const local = (category === 'favorites' ? [...favorites].map(url => catalogByUrl.get(url) || { id: url, url, en: 'Saved GIF', de: 'Gespeichertes GIF', tags: new URL(url).hostname }) : catalog.filter(entry => !category || entry.category === category))
    .filter(entry => terms.every(term => `${entry.en} ${entry.de} ${entry.tags}`.toLowerCase().includes(term)))
    .map(entry => ({ id: entry.id, url: entry.url, title: de ? entry.de : entry.en, thumbnail: undefined as string | undefined }))
  const results = [...local, ...(current?.items || [])]
  const loading = searching && (!current || current.status === 'loading')
  const gif = mode === 'link' ? chatGifUrl(link) : picked
  const back = () => { setAnimatedTile(''); setMode('grid') }
  const star = (url: string) => allowFavorites && <button type="button" className="friends-chat-gif-star" data-chat-gif-favorite aria-pressed={favorites.has(url)} title={de ? 'GIF-Favorit' : 'Favorite GIF'} aria-label={de ? 'GIF-Favorit' : 'Favorite GIF'} onClick={() => toggleFavorite(url, !favorites.has(url))}><Star size={13} fill={favorites.has(url) ? 'currentColor' : 'none'}/></button>

  return <section className="friends-chat-gif-picker" aria-label={de ? 'GIFs auswählen' : 'Choose a GIF'} data-chat-gif-picker>
    {mode === 'grid' ? <>
      <div className="friends-chat-gif-search">
        <label><Search size={13} aria-hidden="true"/><input type="search" ref={search} aria-label={de ? 'GIFs suchen' : 'Search GIFs'} value={query} maxLength={72} placeholder={de ? 'GIFs suchen …' : 'Search GIFs…'} onChange={event => { setQuery(event.target.value); if (category !== 'favorites') setCategory('') }} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}/></label>
        {query && <button type="button" aria-label={de ? 'Suche leeren' : 'Clear search'} onClick={() => { setQuery(''); search.current?.focus({ preventScroll: true }) }}><X size={13}/></button>}
        <button type="button" data-chat-gif-link aria-label={de ? 'GIF-Link einfügen' : 'Paste GIF link'} title={de ? 'GIF-Link einfügen' : 'Paste GIF link'} onClick={() => setMode('link')}><Link2 size={14}/></button>
      </div>
      <div className="friends-chat-gif-categories" aria-label={de ? 'GIF-Kategorien' : 'GIF categories'}>
        <button type="button" aria-pressed={!category && !query} data-chat-gif-all onClick={() => { setQuery(''); setCategory('') }}>{de ? 'Alle' : 'All'}</button>
        <button type="button" data-chat-gif-favorites aria-pressed={category === 'favorites'} onClick={() => { setQuery(''); setCategory('favorites') }}><Star size={11}/>{de ? 'Favoriten' : 'Favorites'}</button>
        {gifCategories.map(item => <button key={item.id} type="button" aria-pressed={category === item.id} onClick={() => { setQuery(''); setCategory(item.id) }}>{de ? item.de : item.en}</button>)}
      </div>
      <div className="friends-chat-gif-grid" ref={grid} tabIndex={0} role="region" aria-label={de ? 'GIF-Ergebnisse' : 'GIF results'} onScroll={event => { gridScroll.current = event.currentTarget.scrollTop }}>
        {results.map(entry => {
          const name = entry.title
          const animate = open && !reduceMotion && animatedTile === entry.id
          return <div className="friends-chat-gif-tile" key={entry.id}><button type="button" className="friends-chat-gif-choice" aria-label={name} title={name} data-chat-gif-result={entry.id} onPointerEnter={() => setAnimatedTile(entry.id)} onPointerLeave={() => setAnimatedTile('')} onFocus={() => setAnimatedTile(entry.id)} onBlur={() => setAnimatedTile('')} onClick={() => { setPicked(entry.url); setMode('preview') }}>
            <span aria-hidden="true">{name}</span>
            <GifTileImages url={entry.url} remoteThumbnail={entry.thumbnail} animate={animate} reduceMotion={reduceMotion}/>
          </button>{star(entry.url)}</div>
        })}
        {loading && <p role="status">{de ? 'GIFs werden gesucht …' : 'Searching for GIFs…'}</p>}
        {current?.status === 'error' && <button type="button" className="friends-chat-gif-page" onClick={() => { if (request.current) void loadPage(remoteTerm, current.next || 0, request.current) }}>{de ? 'Suche erneut versuchen' : 'Retry search'}</button>}
        {!results.length && !loading && current?.status !== 'error' && <p role="status">{category === 'favorites' && !query ? (de ? 'Noch keine GIF-Favoriten.' : 'No favorite GIFs yet.') : (de ? 'Keine Treffer. Versuch einen anderen Suchbegriff.' : 'No results. Try another search term.')}</p>}
        {current?.status === 'ready' && current.next !== null && <button type="button" className="friends-chat-gif-page" data-chat-gif-more onClick={() => { if (request.current && current.next !== null) void loadPage(remoteTerm, current.next, request.current) }}>{de ? 'Weitere Ergebnisse' : 'More results'}</button>}
      </div>
      <div className="friends-chat-gif-footer"><span aria-live="polite">{results.length} GIFs{searching ? ' · Commons' : ''}</span><a className="friends-chat-gif-attribution" href={query.trim() ? `https://giphy.com/search/${encodeURIComponent(query.trim())}` : 'https://giphy.com/reactions'} target="_blank" rel="noreferrer">{de ? 'Mehr auf GIPHY' : 'More on GIPHY'}</a></div>
    </> : <>
      <div className="friends-chat-gif-preview-header">
        <button type="button" aria-label={de ? 'Zur GIF-Auswahl' : 'Back to GIF picker'} onClick={back}><ArrowLeft size={14}/></button>
        {mode === 'link' ? <label htmlFor="friends-chat-gif-url">{de ? 'GIF-Link einfügen' : 'Paste GIF link'}</label> : <span>{de ? 'GIF-Vorschau' : 'GIF preview'}</span>}
      </div>
      {mode === 'link' && <input id="friends-chat-gif-url" ref={linkField} value={link} maxLength={600} placeholder="https://…" onChange={event => setLink(event.target.value)} onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); if (enabled && gif) void send(gif) }
      }}/>}
      {gif ? <ChatGif url={gif} de={de} reduceMotion={reduceMotion}/> : <small>{de ? 'Bei Tenor einen direkten .gif-Link verwenden.' : 'For Tenor, use a direct .gif link.'}</small>}
      <div className="friends-chat-gif-preview-actions">{gif && star(gif)}<button type="button" data-chat-send-gif disabled={!gif || !enabled} onClick={() => { if (gif) void send(gif) }}>{de ? 'GIF senden' : 'Send GIF'}</button></div>
    </>}
  </section>
}
