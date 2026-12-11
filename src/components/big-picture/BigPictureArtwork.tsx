import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Gamepad2 } from 'lucide-react'
import { loadDecodedImage } from '../../services/heroArtwork'
import { getCachedLibraryArtwork, getLibraryArtworkCandidates, getLibrarySteamId, type ArtworkGame } from '../../services/libraryArtwork'
import { CoverLoading } from '../shared/CoverLoading'

export type PictureGame = ArtworkGame & {
  launchUrl?: string
  installed?: boolean
  playTimeMinutes?: number
  heroImage?: string
  headerImage?: string
  genres?: string[]
  store?: { price?: string; discount?: number; description?: string; initialPrice?: string }
}

function artworkCandidates(game: PictureGame, wide: boolean) {
  const shape = wide ? 'landscape' : 'poster'
  const candidates = getLibraryArtworkCandidates(game, shape)
  const cached = getCachedLibraryArtwork(game, shape)
  const id = getLibrarySteamId(game)
  const hero = wide && id ? candidates.find(item => item.url.endsWith('/library_hero.jpg'))?.url : undefined
  const cachedImage = cached && !cached.fallback && (wide || !cached.isWide) ? cached.url : undefined
  const preferred = wide ? [hero, game.heroImage, cachedImage, game.headerImage] : [cachedImage]
  return [...new Set([...preferred, ...candidates.map(item => item.url), game.headerImage].filter((url): url is string => !!url))].slice(0, 6)
}

export function GameArtwork({ game, wide = false, priority = wide }: { game: PictureGame; wide?: boolean; priority?: boolean }) {
  const candidates = useMemo(() => artworkCandidates(game, wide), [game, wide])
  return <PictureImage sources={candidates} eager={priority} fallback={<Gamepad2 aria-hidden="true" className="bp-art-fallback"/>}/>
}

export function PictureImage({ sources, eager = false, fallback }: { sources: string[]; eager?: boolean; fallback: ReactNode }) {
  return <DecodedPicture key={sources.join('\n')} sources={sources} eager={eager} fallback={fallback}/>
}

function DecodedPicture({ sources, eager, fallback }: { sources: string[]; eager: boolean; fallback: ReactNode }) {
  const [index, setIndex] = useState(0)
  const [loadedUrl, setLoadedUrl] = useState<string>()
  const image = useRef<HTMLImageElement>(null)
  const url = sources[index]
  if (!url) return <>{fallback}</>
  const pending = url !== loadedUrl
  return <>
    {pending && <CoverLoading/>}
    <img ref={image} key={url} src={url} alt="" draggable={false} loading={eager ? 'eager' : 'lazy'} decoding="async"
      className="bp-decoded-picture" data-loaded={!pending || undefined}
      onLoad={event => {
        const element = event.currentTarget
        void element.decode().catch(() => {}).then(() => {
          if (element === image.current && element.naturalWidth > 0) setLoadedUrl(url)
        })
      }}
      onError={() => setIndex(current => current + 1)}/>
  </>
}

const readyArtwork = new Map<string, string>()

/** Keep the current title and picture paired while the next hero decodes. */
export function useFeaturedArtwork(game: PictureGame | undefined, onSettled: () => void) {
  const candidates = useMemo(() => game ? artworkCandidates(game, true) : [], [game])
  const [display, setDisplay] = useState<{ game: PictureGame; url?: string }>()
  const key = candidates.join('\n')
  useEffect(() => {
    if (!game) { setDisplay(undefined); onSettled(); return }
    const cached = readyArtwork.get(key)
    if (cached) { setDisplay({ game, url: cached }); onSettled(); return }
    const controller = new AbortController()
    const commit = (url?: string) => {
      if (controller.signal.aborted) return
      if (url) {
        readyArtwork.set(key, url)
        if (readyArtwork.size > 24) readyArtwork.delete(readyArtwork.keys().next().value!)
      }
      setDisplay({ game, url })
      onSettled()
    }
    // Let the layout open on time while the selected image finishes loading.
    const stop = setTimeout(onSettled, 780)
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(4500)])
    void (async () => {
      for (const url of candidates) {
        if (await loadDecodedImage(url, signal, 1450)) { clearTimeout(stop); commit(url); return }
        if (signal.aborted) break
      }
      clearTimeout(stop)
      commit()
    })()
    return () => { clearTimeout(stop); controller.abort() }
  }, [candidates, game, key, onSettled])
  return game ? display ? { ...display, pending: false } : { game, url: readyArtwork.get(key), pending: !readyArtwork.has(key) } : undefined
}

export function Pager({ page, count, onChange, de }: { page: number; count: number; onChange: (page: number) => void; de: boolean }) {
  if (count < 2) return null
  return <div className="bp-pager">
    <button data-bp-focus type="button" aria-disabled={page === 0} aria-label={de ? 'Vorherige Seite' : 'Previous page'} onClick={() => { if (page > 0) onChange(page - 1) }}><ChevronLeft size={20}/></button>
    <span>{page + 1} / {count}</span>
    <button data-bp-focus type="button" aria-disabled={page >= count - 1} aria-label={de ? 'Nächste Seite' : 'Next page'} onClick={() => { if (page < count - 1) onChange(page + 1) }}><ChevronRight size={20}/></button>
  </div>
}
