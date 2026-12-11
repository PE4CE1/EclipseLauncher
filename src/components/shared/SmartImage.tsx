import { useState, useMemo, useEffect, useRef } from 'react'
import { getHeaderUrl, getHeroUrl, getPlaceholderHero } from '../../services/assetHelper'
import { PosterArt } from './PosterArt'
import { CoverLoading } from './CoverLoading'
import { getNonSteamGame } from '../../services/nonSteamGames'
import { getNonSteamArtwork } from '../../services/nonSteamArtwork'
import { getSteamArtwork, type SteamArtwork } from '../../services/steamArtwork'

interface SmartImageProps {
  appId?: number | string
  type: 'poster' | 'hero' | 'header'
  alt?: string
  className?: string
  fallbackScreenshotUrl?: string
  resolveSteamArtwork?: boolean
}

export function SmartImage(props: SmartImageProps) {
  if (props.type === 'poster') return <PosterArt className={props.className} game={{ id: String(props.appId || props.alt || ''), steamId: Number(props.appId) || undefined, name: props.alt || '', platform: 'steam', iconUrl: props.fallbackScreenshotUrl }} />
  return <LandscapeImage key={`${props.appId}:${props.type}:${props.alt}`} {...props} />
}

function LandscapeImage({ appId, type, alt = '', className = '', fallbackScreenshotUrl, resolveSteamArtwork = false }: SmartImageProps) {
  const steamId = getNonSteamGame(alt) ? undefined : appId
  const [storeArtwork, setStoreArtwork] = useState<SteamArtwork | null | undefined>(undefined)
  useEffect(() => {
    if (!resolveSteamArtwork || !steamId || Number(steamId) === 999001) return
    let active = true
    void getSteamArtwork(Number(steamId)).then(artwork => { if (active) setStoreArtwork(artwork) })
    return () => { active = false }
  }, [resolveSteamArtwork, steamId])
  const sources = useMemo(() => [...new Set([
    getNonSteamArtwork(alt)?.hero,
    getNonSteamGame(alt)?.hero,
    ...(steamId ? [type === 'hero' ? getHeroUrl(steamId) : getHeaderUrl(steamId)] : []),
    type === 'hero' ? storeArtwork?.hero : storeArtwork?.header,
    fallbackScreenshotUrl,
    storeArtwork?.header,
    ...(steamId ? [getHeaderUrl(steamId)] : []),
    (!resolveSteamArtwork || !steamId || Number(steamId) === 999001 || storeArtwork !== undefined) ? getPlaceholderHero(alt) : undefined,
  ].filter((source): source is string => !!source))], [steamId, type, alt, fallbackScreenshotUrl, storeArtwork, resolveSteamArtwork])
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const [visible, setVisible] = useState<string>()
  const image = useRef<HTMLImageElement>(null)
  const src = visible || sources.find(source => !failed.has(source))
  const pending = src ? src !== visible : resolveSteamArtwork && !!steamId && storeArtwork === undefined
  useEffect(() => { if (src && image.current?.complete && image.current.naturalWidth > 0) setVisible(src) }, [src])
  return <div className="relative w-full h-full overflow-hidden bg-[#08090d]" aria-busy={pending}>
    {pending && <CoverLoading />}
    {src && <img ref={image} key={src} src={src} alt={alt}
      className={'w-full h-full object-cover transition-opacity duration-200 ' + (pending ? 'opacity-0 ' : 'opacity-100 ') + className}
      decoding="async" loading={type === 'hero' ? 'eager' : 'lazy'}
      onLoad={() => setVisible(src)} onError={() => { setVisible(undefined); setFailed(previous => new Set([...previous, src])) }} />}
  </div>
}
