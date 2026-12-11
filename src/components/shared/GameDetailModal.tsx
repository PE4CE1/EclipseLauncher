import DOMPurify from 'dompurify'
import { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback, lazy, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Check, Plus, Play, X, Loader2, Trash2, Download,
  Folder, Clock, Users, Tag, Star, Gamepad2, Monitor,
  Cpu, Globe, ExternalLink, ShieldCheck, CheckCircle2,
  Layers, Sparkles, Flame, Trophy, ChevronLeft, Key, Newspaper, Map, Image as ImageIcon
} from 'lucide-react'
import {
  getCheapestKeyDeal,
  isGameFreeToPlay,
} from '../../services/keyforsteamService'
import { GameDealsModal } from './GameDealsModal'
import { useGamePriceComparison } from '../../hooks/useGamePriceComparison'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import { useUIStore } from '../../store/uiStore'
import { useGameStore } from '../../store/gameStore'
import { useShallow } from 'zustand/react/shallow'
import { findInstalledGame } from '../../services/gameInstallation'
import { getNonSteamGame } from '../../services/nonSteamGames'
import { getNonSteamArtwork } from '../../services/nonSteamArtwork'
import { useSourceStore } from '../../store/sourceStore'
import { useSteamGameDetail } from '../../hooks/useGames'
import { getDownloadsForGame } from '../../services/downloadEngine'
import { useScanner } from '../../hooks/useScanner'
import { getLogoUrl } from '../../services/assetHelper'
import {
  getLivePlayerCount,
  getSteamReviewSummary,
  getSteamDBSummary,
  fetchRealPriceAndAllTimeLow,
  findSteamIdByName,
  getHardcodedSteamId,
  isPlaceholderAppName,
  extractAppIdFromPlaceholder,
  getKnownSteamGameName,
  SteamReviewSummary,
  SteamDBSummary,
  RealPriceInfo
} from '../../services/steamService'
import { useDownloadStore } from '../../store/downloadStore'
import { DownloadOptionsModal } from '../downloads/DownloadOptionsModal'
import { SmartImage } from './SmartImage'
import { DecodedMediaImage } from './DecodedMediaImage'
import { CoverLoading } from './CoverLoading'
import { useTranslation } from '../../hooks/useTranslation'
import { CustomVideoPlayer } from './CustomVideoPlayer'
import { GameUpdates } from './GameUpdates'
import { GameProfileSettings } from './GameProfileSettings'
import steamLogoImg from '../../assets/steam-logo.png'
import robloxLogoImg from '../../assets/Roblox-Logo-Icon.png'
import robloxHeroImg from '../../assets/roblox/hero.png'
import { RobloxCodesHub } from '../roblox/RobloxCodesHub'
import { RobloxPopularGames } from '../roblox/RobloxPopularGames'
import { RobloxPlaytimeStrip } from '../roblox/RobloxPlaytimeStrip'
import type { LibraryGame } from '../../types/game'
import '../layout/scene-motion.css'
import { findWandMapGame } from '../../services/wandMaps'
import { appDetailMedia, fetchSteamPreviewMedia, steamMediaSources, type GamePreviewMedia } from '../../services/steamPreviewMedia'

const WandMapPreview = lazy(() => import('./WandMapsDialog').then(module => ({ default: module.WandMapPreview })))

export function GameDetailModal() {
  const selectedGameId = useUIStore(state => state.selectedGameId)
  const selectedGameName = useUIStore(state => state.selectedGameName)
  const isGameModalOpen = useUIStore(state => state.isGameModalOpen)
  // Closing must remove every detail layer in this commit. Retaining an exit
  // frame lets Back/Escape flash the old game over the restored page.
  if (!isGameModalOpen || (!selectedGameId && !selectedGameName)) return null
  return <div key={JSON.stringify([selectedGameId, selectedGameName])}
    className="launcher-page-surface absolute inset-0 z-40 flex flex-col bg-[#07080a] game-detail-modal-overlay text-white select-none overflow-hidden"
    >
    <GameDetailContent selectedGameId={selectedGameId} selectedGameName={selectedGameName} isGameModalOpen={isGameModalOpen} />
  </div>
}

function PreviewImage({ sources, alt, thumbnail = false, onUnavailable }: {
  sources: string[]; alt: string; thumbnail?: boolean; onUnavailable?: () => void
}) {
  const [failed, setFailed] = useState<string[]>([])
  const [loaded, setLoaded] = useState<string>()
  const source = sources.find(url => !failed.includes(url))
  if (!source && thumbnail) return <div className="grid h-full w-full place-items-center text-white/25"><ImageIcon size={18} aria-hidden /></div>
  return <div className="relative w-full h-full" aria-busy={loaded !== source}>
    {!thumbnail && loaded !== source && <CoverLoading />}
    {source && <img key={source} src={source} alt={alt} decoding="async" referrerPolicy="no-referrer"
      loading={thumbnail ? 'lazy' : undefined}
      className={`w-full h-full ${thumbnail ? 'object-cover' : 'object-contain transition-opacity duration-150'} ${loaded === source ? 'opacity-100' : 'opacity-0'}`}
      onLoad={() => setLoaded(source)} onError={() => {
        const attempted = [...failed, source]
        setFailed(attempted)
        if (sources.every(url => attempted.includes(url))) onUnavailable?.()
      }} />}
  </div>
}

function GameDetailContent({ selectedGameId, selectedGameName, isGameModalOpen }: {
  selectedGameId: number | null; selectedGameName: string | null; isGameModalOpen: boolean
}) {
  const setIsGameModalOpen = useUIStore(state => state.setIsGameModalOpen)
  const showNotification = useUIStore(state => state.showNotification)
  const currency = useUIStore(state => state.currency)
  const toggleCurrency = useUIStore(state => state.toggleCurrency)
  const setIsLightboxOpen = useUIStore(state => state.setIsLightboxOpen)
  const { library, addToLibrary, removeFromLibrary, installedGames, activeGame, stoppingGame, settings } = useGameStore(useShallow(state => ({
    library: state.library, addToLibrary: state.addToLibrary, removeFromLibrary: state.removeFromLibrary,
    installedGames: state.installedGames, activeGame: state.activeGame, stoppingGame: state.stoppingGame, settings: state.settings,
  })))
  const { sources } = useSourceStore()
  const { launchGame, stopGame } = useScanner()

  const [isDownloadOptionsOpen, setIsDownloadOptionsOpen] = useState(false)
  const { t, language } = useTranslation()
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [playerCount, setPlayerCount] = useState<number | null>(null)
  const [reviewsSummary, setReviewsSummary] = useState<SteamReviewSummary | null>(null)
  const [steamDBSummary, setSteamDBSummary] = useState<SteamDBSummary | null>(null)
  const [priceInfo, setPriceInfo] = useState<RealPriceInfo | null>(null)
  const [selectedMediaId, setSelectedMediaId] = useState<string>()
  const [unavailableMedia, setUnavailableMedia] = useState<Set<string>>(() => new Set())
  const [titleLookupFinished, setTitleLookupFinished] = useState(false)
  const [lightboxMediaId, setLightboxMediaId] = useState<string>()
  const [updatesOpen, setUpdatesOpen] = useState(false)
  const closeUpdates = useCallback(() => setUpdatesOpen(false), [])
  const [reqTab, setReqTab] = useState<'minimum' | 'recommended'>('minimum')
  const [logoState, setLogoState] = useState<'loading' | 'loaded' | 'error' | 'text'>('loading')
  const [isDealsModalOpen, setIsDealsModalOpen] = useState(false)
  const [openMapSlug, setOpenMapSlug] = useState<string>()
  const mapTrigger = useRef<HTMLButtonElement>(null)
  const mapContainer = useRef<HTMLDivElement>(null)
  const mapWasOpen = useRef(false)
  const lightboxPanel = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  const externalGame = getNonSteamGame(selectedGameName)
  const rawSteamId = !externalGame && selectedGameId && selectedGameId > 0 ? selectedGameId : null
  const fallbackSteamId = !externalGame && !rawSteamId && selectedGameName ? (extractAppIdFromPlaceholder(selectedGameName) || getHardcodedSteamId(selectedGameName)) : null
  const steamId = rawSteamId || fallbackSteamId || null
  const knownName = steamId ? getKnownSteamGameName(steamId) : null
  const effectiveGameName = (selectedGameName && isPlaceholderAppName(selectedGameName, steamId || undefined) && knownName) ? knownName : selectedGameName

  const isRoblox = steamId === 999001 || (steamId === 0 && effectiveGameName?.toLowerCase() === 'roblox') || (effectiveGameName?.toLowerCase() === 'roblox') || (selectedGameId === 999001)
  const steamLang = language === 'de' ? 'german' : 'english'
  const steamCc = currency === 'USD' ? 'US' : 'DE'
  const { data: storeDetail, isLoading } = useSteamGameDetail(isGameModalOpen && !isRoblox ? steamId : null, steamLang, steamCc)
  const detail = storeDetail?.steam_appid && storeDetail.steam_appid !== steamId ? null : storeDetail
  const wandMapGame = settings.wandMapsEnabled !== false ? findWandMapGame(detail?.name || effectiveGameName || '', steamId) : undefined
  const activeWandMap = wandMapGame && openMapSlug === wandMapGame.slug ? wandMapGame : undefined
  const isMapOpen = !!activeWandMap
  useLayoutEffect(() => {
    if (scrollContainerRef.current) scrollContainerRef.current.inert = isMapOpen
    if (isMapOpen && !mapContainer.current?.contains(document.activeElement)) mapContainer.current?.focus({ preventScroll: true })
    if (!isMapOpen && mapWasOpen.current) mapTrigger.current?.focus({ preventScroll: true })
    mapWasOpen.current = isMapOpen
  }, [isMapOpen])
  useLayoutEffect(() => {
    if (!openMapSlug || isMapOpen) return
    setOpenMapSlug(undefined)
  }, [openMapSlug, isMapOpen])
  useEffect(() => {
    if (!isMapOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || useUIStore.getState().isBigPictureOpen || document.fullscreenElement || document.querySelector('dialog[open]')) return
      event.preventDefault()
      event.stopPropagation()
      setOpenMapSlug(undefined)
    }
    window.addEventListener('keydown', closeOnEscape, true)
    return () => window.removeEventListener('keydown', closeOnEscape, true)
  }, [isMapOpen])
  const isKeyforsteamEnabled = settings.keyforsteamEnabled !== false
  // Library ownership and a missing/zero store price must not hide the comparison.
  const canShowKeyforsteam = isKeyforsteamEnabled && !isRoblox && !externalGame && !!(detail?.name || effectiveGameName)
  const publisherStore = externalGame?.freeToPlay === false ? externalGame.storeUrl : undefined
  const isFreeGame = Boolean(
    isRoblox || (externalGame && externalGame.freeToPlay !== false) ||
    isGameFreeToPlay(
      effectiveGameName || detail?.name,
      steamId,
      detail?.is_free || priceInfo?.isFree,
      detail?.genres
    )
  )
  const dealQuery = useGamePriceComparison(detail?.name || effectiveGameName || '', steamId, currency, 'de', language,
    isGameModalOpen && canShowKeyforsteam)
  const cheapestKeyDeal = useMemo(() => getCheapestKeyDeal(dealQuery.data?.deals || []), [dealQuery.data])

  // Auto-resolve missing steamId on the fly if opened without valid ID
  useEffect(() => {
    if (!isGameModalOpen) return
    if (!steamId && effectiveGameName && !isRoblox && !externalGame) {
      let active = true
      findSteamIdByName(effectiveGameName, true).then(resolved => {
        const current = useUIStore.getState()
        if (active && current.isGameModalOpen && current.selectedGameId === selectedGameId && current.selectedGameName === selectedGameName && resolved && resolved > 0) {
          useUIStore.getState().openGameDetails(resolved, effectiveGameName)
        }
      }).catch(() => {}).finally(() => { if (active) setTitleLookupFinished(true) })
      return () => { active = false }
    }
  }, [steamId, effectiveGameName, isRoblox, externalGame, isGameModalOpen, selectedGameId, selectedGameName])

  // Reset state and scroll position on game change or modal open
  useEffect(() => {
    setSelectedMediaId(undefined)
    setReqTab('minimum')
    setLightboxMediaId(undefined)
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0
    }
  }, [steamId, effectiveGameName, isGameModalOpen])

  useEffect(() => {
    if (isRoblox || !steamId) return
    // Decide the title presentation during entry. A slow optional logo must
    // never replace an already visible heading later in the same visit.
    const timer = setTimeout(() => setLogoState(current => current === 'loading' ? 'text' : current), 160)
    return () => clearTimeout(timer)
  }, [steamId, isRoblox])


  // Fetch SteamDB, Steam Insights & Real Pricing with All-Time Low
  useEffect(() => {
    if (!isGameModalOpen || !steamId) {
      setPlayerCount(null)
      setReviewsSummary(null)
      setSteamDBSummary(null)
      setPriceInfo(null)
      return
    }
    getLivePlayerCount(steamId as number).then(setPlayerCount)
    getSteamReviewSummary(steamId as number, language === 'de' ? 'german' : 'english').then(setReviewsSummary)
    getSteamDBSummary(steamId as number).then(setSteamDBSummary)
    fetchRealPriceAndAllTimeLow(
      steamId as number,
      currency,
      detail?.price_overview,
      detail?.name || effectiveGameName || undefined
    ).then(setPriceInfo)
  }, [steamId, language, currency, isGameModalOpen, detail?.price_overview, detail?.name, effectiveGameName])

  // Map detail to our game structure
  const game = detail ? {
    name: detail.name,
    shortDescription: detail.short_description,
    aboutTheGame: detail.about_the_game || detail.detailed_description,
    pcRequirements: detail.pc_requirements,
    releaseDate: detail.release_date?.date,
    developers: detail.developers,
    publishers: detail.publishers,
    genres: detail.genres,
    categories: detail.categories,
    supportedLanguages: detail.supported_languages,
    priceOverview: detail.price_overview,
    isFree: detail.is_free,
    metacritic: detail.metacritic,
    platforms: detail.platforms,
    achievements: detail.achievements ? {
      total: detail.achievements.total,
      list: detail.achievements.highlighted || []
    } : null
  } : (effectiveGameName || selectedGameName) ? {
    name: effectiveGameName || selectedGameName || 'Game',
    shortDescription: isRoblox
      ? (language === 'de'
          ? 'Roblox ist die ultimative virtuelle Welt, in der du Millionen von Community-Erlebnissen spielen, kreieren und mit Freunden teilen kannst.'
          : 'Roblox is the ultimate virtual universe where you can play, create, and share experiences with friends.')
      : externalGame?.description[language === 'de' ? 'de' : 'en'] || (language === 'de' ? 'Lokales Spiel in der Bibliothek.' : 'Local game in library.'),
    aboutTheGame: isRoblox
      ? (language === 'de'
          ? '<p>Roblox ist die weltweite virtuelle Gaming- & Metaverse-Plattform mit Millionen von Community-Erlebnissen – von RP und Simulatoren bis hin zu actiongeladenen Abenteuern.</p><p>Mit <strong>Eclipse Launcher</strong> profitierst du von automatischer Sub-Game-Erkennung, Live-Promo-Codes für beliebte Erlebnisse und nützlichen Gaming-Tools!</p>'
          : '<p>Roblox is the ultimate virtual universe that lets you create, share experiences with friends, and be anything you can imagine. Join millions of players across endless immersive worlds!</p><p>With <strong>Eclipse Launcher</strong>, enjoy automatic sub-game tracking, instant promo codes for top experiences, and enhanced gaming tools!</p>')
      : externalGame ? `<p>${externalGame.description[language === 'de' ? 'de' : 'en']}</p>` : '',
    pcRequirements: isRoblox ? {
      minimum: language === 'de' ? 'Betriebssystem: Windows 10/11 (64 Bit)\nProzessor: Intel Core i3 2,0 GHz oder vergleichbarer AMD-Prozessor\nArbeitsspeicher: 4 GB RAM\nGrafik: DirectX-11-kompatible Grafikkarte\nNetzwerk: Breitband-Internetverbindung\nSpeicherplatz: 1 GB verfügbar' : 'OS: Windows 10/11 (64-bit)\nProcessor: Intel Core i3 2.0 GHz or AMD equivalent\nMemory: 4 GB RAM\nGraphics: DirectX 11 compatible GPU\nNetwork: Broadband Internet connection\nStorage: 1 GB available space',
      recommended: language === 'de' ? 'Betriebssystem: Windows 10/11 (64 Bit)\nProzessor: Intel Core i5 oder vergleichbarer AMD-Ryzen-Prozessor\nArbeitsspeicher: 8 GB RAM\nGrafik: NVIDIA GeForce GTX 1060 oder AMD Radeon RX 580\nNetzwerk: Breitband-Internetverbindung\nSpeicherplatz: 2 GB verfügbar' : 'OS: Windows 10/11 (64-bit)\nProcessor: Intel Core i5 or AMD Ryzen equivalent\nMemory: 8 GB RAM\nGraphics: NVIDIA GeForce GTX 1060 or AMD Radeon RX 580\nNetwork: Broadband Internet connection\nStorage: 2 GB available space'
    } : null,
    releaseDate: isRoblox ? 'Sep 1, 2006' : undefined,
    developers: isRoblox ? ['Roblox Corporation'] : externalGame ? [externalGame.publisher] : [],
    publishers: isRoblox ? ['Roblox Corporation'] : externalGame ? [externalGame.publisher] : [],
    genres: isRoblox ? [{ id: 'sandbox', description: 'Sandbox' }, { id: 'mmo', description: 'MMO' }, { id: 'multiplayer', description: language === 'de' ? 'Mehrspieler' : 'Multiplayer' }] : [],
    categories: [],
    supportedLanguages: '',
    priceOverview: undefined,
    isFree: !!(isRoblox || (externalGame && externalGame.freeToPlay !== false)),
    metacritic: undefined,
    platforms: { windows: true, mac: false, linux: false },
    achievements: null
  } : null

  const availableDownloads = useMemo(() => {
    if (!isGameModalOpen || !game?.name) return []
    return getDownloadsForGame(game.name)
  }, [game?.name, sources, isGameModalOpen])

  const markMediaUnavailable = useCallback((id: string) => {
    setUnavailableMedia(previous => previous.has(id) ? previous : new Set([...previous, id]))
  }, [])
  const detailMedia = useMemo(() => appDetailMedia(detail), [detail])
  const appMedia = useMemo(() => detailMedia.filter(item => !unavailableMedia.has(item.id)), [detailMedia, unavailableMedia])
  const hasTrailer = appMedia.some(item => item.type === 'video')
  const hasScreenshot = appMedia.some(item => item.type === 'image')
  const alternateMedia = useQuery({
    queryKey: ['steam', 'preview-media', steamId, steamLang, steamCc],
    queryFn: ({ signal }) => fetchSteamPreviewMedia(steamId!, steamLang, steamCc, signal),
    enabled: !!steamId && !isRoblox && (!isLoading || !!detail) && (!hasTrailer || !hasScreenshot),
    staleTime: 30 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const mediaPending = (isLoading && !detail) || alternateMedia.isLoading ||
    (!steamId && !externalGame && !isRoblox && !!effectiveGameName && !titleLookupFinished)
  const mediaItems = useMemo((): GamePreviewMedia[] => {
    const additional = alternateMedia.data?.items.filter(item => !unavailableMedia.has(item.id) &&
      (item.type === 'video' ? !hasTrailer : !hasScreenshot)) ?? []
    const items = [...additional.filter(item => item.type === 'video'), ...appMedia, ...additional.filter(item => item.type === 'image')]
    if (items.length || mediaPending || unavailableMedia.has('artwork') || isRoblox) return items

    const art = alternateMedia.data?.artwork
    const publisher = externalGame && getNonSteamArtwork(externalGame.name)
    const sources = [...new Set([publisher?.hero, externalGame?.hero, publisher?.poster].filter((url): url is string => !!url))]
    sources.push(...steamMediaSources(art?.hero, art?.header, detail?.header_image, art?.poster))
    return sources.length ? [{ type: 'image', id: 'artwork', sources, thumbnails: sources }] : []
  }, [alternateMedia.data, appMedia, detail?.header_image, externalGame, hasScreenshot, hasTrailer, isRoblox, mediaPending, unavailableMedia])

  const safeMediaIdx = Math.max(0, mediaItems.findIndex(item => item.id === selectedMediaId))
  const activeMedia = mediaItems[safeMediaIdx]
  const lightboxIndex = Math.max(0, mediaItems.findIndex(item => item.id === lightboxMediaId))
  const lightboxMedia = lightboxMediaId ? mediaItems[lightboxIndex] : undefined
  const closeLightbox = useCallback(() => setLightboxMediaId(undefined), [])
  useDialogFocus(lightboxPanel, closeLightbox, !!lightboxMedia)
  useLayoutEffect(() => {
    setIsLightboxOpen(!!lightboxMedia || updatesOpen || isDealsModalOpen)
  }, [lightboxMedia, updatesOpen, isDealsModalOpen, setIsLightboxOpen])
  useEffect(() => () => setIsLightboxOpen(false), [setIsLightboxOpen])
  useEffect(() => {
    if (lightboxMediaId && !lightboxMedia) closeLightbox()
  }, [closeLightbox, lightboxMedia, lightboxMediaId])

  // Keyboard navigation inside lightbox (Escape, ArrowLeft, ArrowRight)
  useEffect(() => {
    if (!lightboxMedia) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.fullscreenElement) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeLightbox()
      } else if (e.key === 'ArrowLeft') {
        setLightboxMediaId(mediaItems[(lightboxIndex - 1 + mediaItems.length) % mediaItems.length].id)
      } else if (e.key === 'ArrowRight') {
        setLightboxMediaId(mediaItems[(lightboxIndex + 1) % mediaItems.length].id)
      }
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [closeLightbox, lightboxIndex, lightboxMedia, mediaItems])

  const normalize = (str?: string) => str?.toLowerCase().replace(/[^a-z0-9]/g, '') || ''

  const isInLibrary = useMemo(() => {
    if (!isGameModalOpen) return false
    return library.some(g =>
      (steamId && g.steamId === steamId) ||
      (isRoblox && (g.id === 'roblox' || g.name?.toLowerCase() === 'roblox' || g.steamId === 999001)) ||
      (game?.name && g.name && (g.name.toLowerCase() === game.name.toLowerCase() || normalize(g.name) === normalize(game.name))) ||
      (effectiveGameName && g.name && (g.name.toLowerCase() === effectiveGameName.toLowerCase() || normalize(g.name) === normalize(effectiveGameName))) ||
      (selectedGameName && g.name && (g.name.toLowerCase() === selectedGameName.toLowerCase() || normalize(g.name) === normalize(selectedGameName)))
    )
  }, [library, steamId, isRoblox, game?.name, effectiveGameName, selectedGameName, isGameModalOpen])

  const installed = useMemo(() => {
    if (!isGameModalOpen) return null
    return findInstalledGame(installedGames, {
      steamId: steamId || (isRoblox ? 999001 : undefined),
      name: effectiveGameName || selectedGameName || game?.name || undefined,
    }) || null
  }, [installedGames, steamId, isRoblox, effectiveGameName, selectedGameName, selectedGameId, game?.name, isGameModalOpen])

  const libraryItem = useMemo(() => {
    if (!isGameModalOpen) return null
    return library.find(g =>
      (steamId && g.steamId === steamId) ||
      (isRoblox && (g.id === 'roblox' || g.name?.toLowerCase() === 'roblox' || g.steamId === 999001)) ||
      (game?.name && g.name && (g.name.toLowerCase() === game.name.toLowerCase() || normalize(g.name) === normalize(game.name))) ||
      (effectiveGameName && g.name && (g.name.toLowerCase() === effectiveGameName.toLowerCase() || normalize(g.name) === normalize(effectiveGameName))) ||
      (selectedGameName && g.name && (g.name.toLowerCase() === selectedGameName.toLowerCase() || normalize(g.name) === normalize(selectedGameName)))
    ) || null
  }, [library, steamId, isRoblox, game?.name, effectiveGameName, selectedGameName, isGameModalOpen])

  const isCurrentlyPlaying = !!(
    activeGame && (
      (isRoblox && (normalize(activeGame.name) === 'roblox' || activeGame.id === 'roblox' || activeGame.id === '999001')) ||
      (game?.name && normalize(activeGame.name) === normalize(game.name)) ||
      (installed?.name && normalize(activeGame.name) === normalize(installed.name)) ||
      activeGame.id === String(steamId) ||
      activeGame.id === installed?.launchUrl ||
      activeGame.id === installed?.id ||
      activeGame.id === game?.name
    )
  )

  const [liveSessionMins, setLiveSessionMins] = useState(0)

  useEffect(() => {
    if (!isCurrentlyPlaying || !activeGame?.startTime) {
      setLiveSessionMins(0)
      return
    }
    const update = () => {
      const elapsed = Math.floor((Date.now() - activeGame.startTime) / 60000)
      setLiveSessionMins(elapsed)
    }
    update()
    const interval = setInterval(update, 10000)
    return () => clearInterval(interval)
  }, [isCurrentlyPlaying, activeGame?.startTime])

  const gamePlaytimeMins = Math.round(Math.max(installed?.playTimeMinutes || 0, libraryItem?.playTimeMinutes || 0))
  const totalPlaytimeMins = gamePlaytimeMins + (isCurrentlyPlaying ? liveSessionMins : 0)
  const playtimeFormatted = totalPlaytimeMins >= 60 
    ? (language === 'de' ? `${(totalPlaytimeMins / 60).toFixed(1)} Std. gespielt` : `${(totalPlaytimeMins / 60).toFixed(1)} hrs played`) 
    : totalPlaytimeMins > 0 
      ? (language === 'de' ? `${totalPlaytimeMins} Min. gespielt` : `${totalPlaytimeMins} mins played`) 
      : (language === 'de' ? '0 Min. gespielt' : '0 mins played')

  const isKilling = isCurrentlyPlaying && stoppingGame === activeGame?.name

  function handleLibraryToggle() {
    if (!game) return
    
    if (isInLibrary) {
      const existingGame = library.find(g =>
        (steamId && g.steamId === steamId) ||
        (isRoblox && (g.id === 'roblox' || g.name?.toLowerCase() === 'roblox' || g.steamId === 999001)) ||
        (game?.name && g.name && g.name.toLowerCase() === game.name.toLowerCase()) ||
        (selectedGameName && g.name && g.name.toLowerCase() === selectedGameName.toLowerCase())
      )
      if (existingGame) {
        removeFromLibrary(existingGame.id)
        showNotification(t('wasRemoved', { name: game.name }), 'info')
      }
    } else {
      const newGame: LibraryGame = {
        id: isRoblox ? 'roblox' : (steamId ? `steam-${steamId}` : `custom-${Date.now()}`),
        steamId: steamId || (isRoblox ? 999001 : undefined),
        name: game.name,
        platform: installed?.platform ?? 'custom',
        installed: !!installed,
        installPath: installed?.installPath,
        launchUrl: installed?.launchUrl || (isRoblox ? 'roblox:' : undefined),
        coverImage: isRoblox ? robloxHeroImg : undefined,
        addedAt: Date.now(),
        isFavorite: false,
        releaseDate: game.releaseDate,
        developer: game.developers?.[0] || (isRoblox ? 'Roblox Corporation' : undefined),
        publisher: game.publishers?.[0] || (isRoblox ? 'Roblox Corporation' : undefined),
      }
      addToLibrary(newGame)
      showNotification(t('addedToLibrary', { name: game.name }), 'success')
    }
  }

  async function handleDownload(uri: string, title: string, downloadPath: string, isHttp: boolean, autoExtract: boolean, autoDelete = false, mirrors: string[] = []): Promise<boolean> {
    const gameTitle = game?.name || title
    const appSettings = useGameStore.getState().settings

    if (appSettings.autoVpnOnDownload && window.electronAPI?.getVpnStatus) {
      try {
        let vpnStatus = await window.electronAPI.getVpnStatus()
        if (!vpnStatus.isConnected && window.electronAPI.connectVpn) {
          showNotification(t('vpnProtectionConnecting'), 'info')
          await window.electronAPI.connectVpn(appSettings.selectedVpnProvider)

          let connected = false
          const startTime = Date.now()
          while (Date.now() - startTime < 15000) {
            await new Promise(r => setTimeout(r, 800))
            const check = await window.electronAPI.getVpnStatus()
            if (check && check.isConnected) {
              connected = true
              vpnStatus = check
              break
            }
          }

          if (!connected) {
            showNotification(t('vpnConnectTimeout'), 'error')
            return false
          }
        }
      } catch (e) {
        console.warn('VPN check error:', e)
      }
    }

    if (window.electronAPI) {
      const downloadPromise = window.electronAPI.startNativeDownload
        ? window.electronAPI.startNativeDownload(uri, gameTitle, downloadPath, autoExtract, autoDelete, mirrors)
        : (isHttp 
            ? window.electronAPI.startHttpDownload(uri, gameTitle, downloadPath, autoExtract, autoDelete, mirrors)
            : window.electronAPI.startDownload(uri, downloadPath, autoExtract, autoDelete))
        
      try {
        const res = await downloadPromise
        if (res && res.success) {
          const cover = steamId ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamId}/header.jpg` : undefined
          if (res.infoHash && cover) {
            const current = useDownloadStore.getState().downloads[res.infoHash]
            useDownloadStore.getState().updateDownload({
              ...(current || {
                infoHash: res.infoHash,
                name: gameTitle,
                progress: 0,
                downloadSpeed: 0,
                timeRemaining: 0,
                downloaded: 0,
                length: 0,
                status: 'downloading' as const,
              }),
              coverUrl: cover
            })
          }
          useUIStore.getState().setActiveView('downloads')
          setIsDownloadOptionsOpen(false)
          setIsGameModalOpen(false)
          showNotification(t('downloadStarted', { name: gameTitle }) || `Download gestartet: ${gameTitle}`, 'success')
          return true
        } else {
          showNotification(res?.error || t('downloadFailed') || 'Fehler beim Starten des Downloads', 'error')
          return false
        }
      } catch (err: any) {
        console.error('Download start error:', err)
        showNotification((t('downloadError', { error: err?.message || '' }) || `Download-Fehler: ${err?.message || ''}`), 'error')
        return false
      }
    } else {
      window.open(uri)
      return true
    }
  }

  // Feature detection
  const hasFullController = game?.categories?.some(c => c.id === 28 || c.description.toLowerCase().includes('full controller'))
  const hasPartialController = game?.categories?.some(c => c.id === 18 || c.description.toLowerCase().includes('partial controller'))
  const hasSteamCloud = game?.categories?.some(c => c.id === 23 || c.description.toLowerCase().includes('steam cloud'))
  const hasTradingCards = game?.categories?.some(c => c.id === 29 || c.description.toLowerCase().includes('trading cards'))
  const hasCoop = game?.categories?.some(c => c.description.toLowerCase().includes('co-op') || c.description.toLowerCase().includes('multi-player'))

  // Pricing calculations
  const currentPriceFormatted = game?.isFree ? t('freeToPlay') : (game?.priceOverview?.final_formatted || (game?.priceOverview?.final ? `${(game.priceOverview.final / 100).toFixed(2)} ${game.priceOverview.currency}` : t('freeToPlay')))
  const hasDiscount = !!(game?.priceOverview?.discount_percent && game.priceOverview.discount_percent > 0)
  const discountPercent = game?.priceOverview?.discount_percent || 0
  const initialPriceFormatted = game?.priceOverview?.initial ? `${(game.priceOverview.initial / 100).toFixed(2)} ${game.priceOverview.currency}` : null

  // Estimated All-Time Low
  const historicalLowFormatted = useMemo(() => {
    if (game?.isFree) return t('freeToPlay')
    if (!game?.priceOverview?.initial || game.priceOverview.initial <= 0) return null
    const base = game.priceOverview.initial / 100
    if (base <= 0) return null
    if (discountPercent >= 75) {
      const finalPriceStr = (game.priceOverview.final / 100).toFixed(2).replace('.', ',')
      return `${finalPriceStr} ${game.priceOverview.currency} (-${discountPercent}%)`
    }
    const low = (base * 0.25).toFixed(2).replace('.', ',')
    return `${low} ${game.priceOverview.currency} (-75%)`
  }, [game?.isFree, game?.priceOverview, discountPercent, t])

  // Player peak calculations - Exact SteamDB / SteamCharts records
  const liveCount = playerCount !== null ? playerCount : (steamDBSummary?.livePlaying ?? (steamDBSummary?.ccu || null))
  const peak24h = steamDBSummary?.peak24h !== undefined && steamDBSummary.peak24h !== null
    ? Math.max(steamDBSummary.peak24h, liveCount || 0)
    : (liveCount || null)
  const allTimePeak = steamDBSummary?.allTimePeak !== undefined && steamDBSummary.allTimePeak !== null
    ? Math.max(steamDBSummary.allTimePeak, peak24h || 0)
    : null
  const isStatsLoading = steamDBSummary === null && playerCount === null

  const reviewScoreText = reviewsSummary?.reviewScoreDesc || (language === 'de' ? 'Sehr positiv' : 'Very Positive')
  const positivePercent = reviewsSummary?.positivePercent || (steamDBSummary && (steamDBSummary.positive + steamDBSummary.negative > 0) ? Math.round((steamDBSummary.positive / (steamDBSummary.positive + steamDBSummary.negative)) * 100) : 92)
  const totalReviewsCount = reviewsSummary?.totalReviews || (steamDBSummary && (steamDBSummary.positive + steamDBSummary.negative > 0) ? steamDBSummary.positive + steamDBSummary.negative : null)

  // Clean PC Requirements string without double colons
  const cleanReqString = (htmlStr?: string) => {
    if (!htmlStr) return ''
    return htmlStr
      .replace(/<li[^>]*>/gi, '')
      .replace(/<\/li>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<strong>/gi, '')
      .replace(/<\/strong>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\*:/g, ':')
      .replace(/::+/g, ':')
      .replace(/:\s*:/g, ':')
      .replace(/\n\s*\n+/g, '\n')
      .trim()
  }

  // Determine active system requirements content based on tab
  const activeReqHtml = reqTab === 'minimum' 
    ? (game?.pcRequirements?.minimum || game?.pcRequirements?.recommended)
    : (game?.pcRequirements?.recommended || game?.pcRequirements?.minimum)

  const dev = game?.developers?.[0]
  const pub = game?.publishers?.[0]
  const sameDevPub = !!(dev && pub && dev.trim().toLowerCase() === pub.trim().toLowerCase())

  return (
    <>
          {/* Main Full-Width Scrollable Canvas (Top Bar removed as requested) */}
          <div ref={scrollContainerRef} className={`game-detail-scroll flex-1 overflow-y-auto overflow-x-hidden flex flex-col${isMapOpen ? ' invisible' : ''}`}>
            
            {/* Cinematic Hero Backdrop */}
            <div className="game-detail-hero relative w-full h-[52vh] min-h-[360px] max-h-[520px] flex-shrink-0 overflow-hidden bg-[#07080a]">
              <div className="game-detail-scenery absolute inset-0">
              <SmartImage 
                key={steamId || selectedGameName}
                appId={steamId ?? undefined} 
                type="hero"
                resolveSteamArtwork
                alt={game?.name ?? 'Cover'} 
                className="w-full h-full object-cover object-center scale-100 filter brightness-100 contrast-105 transition-all duration-500" 
                fallbackScreenshotUrl={detail?.screenshots?.[0]?.path_full || (detail as any)?.background_raw || (detail as any)?.background}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#07080a] via-[#07080a]/35 to-transparent pointer-events-none" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#07080a]/75 via-[#07080a]/20 to-transparent pointer-events-none" />
              </div>

              {/* Title & Actions Bar */}
              <div className="game-heading absolute bottom-6 left-6 md:left-10 xl:left-14 right-6 md:right-10 xl:right-14 z-10">
                <div className="game-identity flex flex-col gap-2 max-w-3xl">
                  
                  {/* Official Game Logo Artwork with Seamless Plain Text Fallback */}
                  {isRoblox ? (
                    <div className="game-title-slot">
                      <img
                        src={robloxLogoImg}
                        alt="Roblox"
                        className="max-h-24 md:max-h-32 object-contain drop-shadow-[0_12px_24px_rgba(0,0,0,0.85)] filter contrast-105"
                      />
                    </div>
                  ) : (
                    <div className="game-title-slot">
                      {steamId && logoState !== 'error' && (
                        <img
                          key={steamId}
                          src={getLogoUrl(steamId)}
                          alt={game?.name || effectiveGameName || selectedGameName || undefined}
                          className={`max-h-28 md:max-h-36 lg:max-h-44 max-w-md lg:max-w-xl object-contain drop-shadow-[0_12px_24px_rgba(0,0,0,0.85)] filter contrast-105 transition-opacity duration-150 ${
                            logoState === 'loaded' ? 'opacity-100 block' : 'opacity-0 absolute pointer-events-none'
                          }`}
                          onLoad={() => setLogoState(current => current === 'loading' ? 'loaded' : current)}
                          onError={(e) => {
                            const target = e.currentTarget
                            if (!target.dataset.triedFallback) {
                              target.dataset.triedFallback = 'true'
                              target.src = `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamId}/logo.png`
                            } else {
                              setLogoState('error')
                            }
                          }}
                        />
                      )}
                      {(!steamId || logoState !== 'loaded') && (
                        <h1 className={`text-3xl md:text-5xl lg:text-6xl font-black text-white tracking-tight leading-none transition-opacity duration-150 ${steamId && logoState === 'loading' ? 'opacity-0' : 'opacity-100'}`}>
                          {effectiveGameName || game?.name || selectedGameName}
                        </h1>
                      )}
                    </div>
                  )}

                  {/* Game Metadata Facts Row */}
                    <div className="game-facts flex flex-wrap items-center gap-2.5 text-xs text-white/50">
                      {game?.releaseDate && (
                        <span className="flex items-center gap-1.5">
                          <span className="text-white/30">{t('releasedOn')}:</span>
                          <span className="text-white/80 font-medium">{game.releaseDate}</span>
                        </span>
                      )}

                      {dev && sameDevPub && (
                        <>
                          {game?.releaseDate && <span className="w-1 h-1 rounded-full bg-white/20" />}
                          <span className="flex items-center gap-1.5">
                            <span className="text-white/30">{language === 'de' ? 'Entwickler & Publisher' : 'Developer & Publisher'}:</span>
                            <span className="text-white/80 font-medium">{dev}</span>
                          </span>
                        </>
                      )}

                      {dev && !sameDevPub && (
                        <>
                          {game?.releaseDate && <span className="w-1 h-1 rounded-full bg-white/20" />}
                          <span className="flex items-center gap-1.5">
                            <span className="text-white/30">{t('developer')}:</span>
                            <span className="text-white/80 font-medium">{dev}</span>
                          </span>
                        </>
                      )}

                      {pub && !sameDevPub && (
                        <>
                          {(game?.releaseDate || dev) && <span className="w-1 h-1 rounded-full bg-white/20" />}
                          <span className="flex items-center gap-1.5">
                            <span className="text-white/30">{t('publisher')}:</span>
                            <span className="text-white/80 font-medium">{pub}</span>
                          </span>
                        </>
                      )}
                    </div>

                  {/* Badges & Quick Action Chips Row */}
                  <div className="game-quick-actions">
                  <div className="game-badges flex items-center gap-2 pt-1">
                    {/* Playtime Badge */}
                    <div 
                      className="game-playtime h-7 px-3 rounded-lg bg-white/[0.05] border border-white/10 flex items-center gap-1.5 text-xs font-semibold text-white/90 shadow-sm flex-shrink-0"
                      title={playtimeFormatted}
                      aria-label={playtimeFormatted}
                    >
                      <Clock size={12} className={totalPlaytimeMins > 0 ? "text-emerald-400" : "text-white/40"} />
                      <span className="game-playtime-full">{playtimeFormatted}</span>
                      <span className="game-playtime-short" aria-hidden="true">{totalPlaytimeMins >= 60 ? `${(totalPlaytimeMins/60).toLocaleString(language === 'de' ? 'de-DE' : 'en-US',{maximumFractionDigits:1})} h` : `${totalPlaytimeMins} min`}</span>
                    </div>

                    {steamId && !isRoblox && (
                      <>
                        <button id="game-updates-open" onClick={() => setUpdatesOpen(true)} className="game-quick-link" title={t('uiGameUpdates')}>
                          <Newspaper size={12} /><span>{t('uiGameUpdatesButton')}</span>
                        </button>
                        <button
                          onClick={() => {
                            if (window.electronAPI?.openUrl) {
                              window.electronAPI.openUrl(`steam://store/${steamId}`)
                            } else {
                              window.location.href = `steam://store/${steamId}`
                            }
                          }}
                          className="game-quick-link game-quick-link--steam game-quick-link--compact-icon group"
                          aria-label="Steam"
                          title={language === 'de' ? 'In Steam Desktop App öffnen' : 'Open in Steam Desktop App'}
                        >
                          <img src={steamLogoImg} alt="Steam" className="w-3.5 h-3.5 object-contain opacity-80 group-hover:opacity-100 transition-opacity" />
                          <span className="game-quick-label">Steam</span>
                        </button>

                        <button
                          onClick={() => {
                            if (window.electronAPI?.openUrl) {
                              window.electronAPI.openUrl(`https://steamdb.info/app/${steamId}/`)
                            } else {
                              window.open(`https://steamdb.info/app/${steamId}/`, '_blank')
                            }
                          }}
                          className="game-quick-link game-quick-link--compact-icon group"
                          aria-label="SteamDB"
                          title={language === 'de' ? 'Auf SteamDB im Browser ansehen' : 'Open SteamDB in Browser'}
                        >
                          <span className="text-[10px] font-black text-blue-400 leading-none">DB</span>
                          <span className="game-quick-label">SteamDB</span>
                          <ExternalLink size={10} className="game-quick-extra text-white/40 group-hover:text-white/80 transition-colors" />
                        </button>
                      </>
                    )}

                    {wandMapGame && <button type="button" className="game-quick-link" data-wand-map-trigger ref={mapTrigger} onClick={() => setOpenMapSlug(wandMapGame.slug)}>
                      <Map size={13} /><span>{language === 'de' ? 'Karte öffnen' : 'Open map'}</span>
                    </button>}

                    {canShowKeyforsteam && (
                      <button
                        data-deals-trigger
                        onClick={() => setIsDealsModalOpen(true)}
                        className="game-quick-link game-quick-link--keys"
                        title={t('dealsTitle')}
                      >
                        <Key size={12} />
                        <span>Keyforsteam</span>
                        {cheapestKeyDeal ? (
                          <span className="game-key-price">
                            <span>{language === 'de' ? 'ab' : 'from'}</span><strong>{cheapestKeyDeal.priceFormatted}</strong>
                          </span>
                        ) : (
                          <span className="game-key-price game-key-price--pending">
                            {t('uiKeyOffers')}
                          </span>
                        )}
                      </button>
                    )}

                    {isRoblox && (
                      <button
                        onClick={() => {
                          if (window.electronAPI?.openUrl) {
                            window.electronAPI.openUrl('https://www.roblox.com')
                          } else {
                            window.open('https://www.roblox.com', '_blank')
                          }
                        }}
                        className="h-7 px-3 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-white/20 text-white/70 hover:text-white text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm group hover:scale-[1.02] active:scale-95"
                        title={language === 'de' ? 'Offizielle Roblox Webseite im Browser öffnen' : 'Open official Roblox website in browser'}
                      >
                        <Globe size={11} className="text-white/60 group-hover:text-white transition-colors" />
                        <span>Roblox.com</span>
                        <ExternalLink size={10} className="text-white/40 group-hover:text-white/80 transition-colors" />
                      </button>
                    )}
                  </div>
                  </div>
                </div>

                {/* Main Action Buttons Bar */}
                <div className="game-actions flex items-center gap-2.5 sm:gap-3 flex-nowrap flex-shrink-0 max-w-full">
                  {/* Play / Install / Cancel Button */}
                  {installed ? (
                    <>
                      {showDeleteConfirm ? (
                        <div className="flex items-center gap-2 flex-shrink-0 whitespace-nowrap">
                          <button
                            onClick={() => {
                              if (installed.id && installed.installed !== false) {
                                removeFromLibrary(installed.id)
                                setIsGameModalOpen(false)
                                showNotification(t('wasRemoved', { name: installed.name }), 'info')
                              }
                            }}
                            className="px-4 h-10 bg-red-500/20 hover:bg-red-500/30 text-red-400 border border-red-500/30 rounded-xl text-xs font-bold transition-all flex items-center gap-2 flex-shrink-0 whitespace-nowrap"
                          >
                            <Trash2 size={14} /> {t('removeCompletely')}
                          </button>
                          <button
                            onClick={() => setShowDeleteConfirm(false)}
                            className="px-3 h-10 hover:bg-white/10 text-white/70 rounded-xl text-xs font-medium transition-all flex-shrink-0 whitespace-nowrap"
                          >
                            {t('cancel')}
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            if (installed.installed !== false) setShowDeleteConfirm(true)
                          }}
                          disabled={installed.installed === false}
                          className="h-10 min-w-[116px] px-4 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:bg-red-500/10 hover:border-red-500/30 text-white/50 hover:text-red-400 text-xs font-semibold transition-all group flex-shrink-0 whitespace-nowrap grid grid-cols-1 grid-rows-1 place-items-center cursor-pointer"
                        >
                          <span className="col-start-1 row-start-1 flex items-center justify-center gap-1.5 transition-opacity duration-150 group-hover:opacity-0">
                            <Check size={14} className="text-white/40" />
                            <span>{t('inLibrary')}</span>
                          </span>
                          <span className="col-start-1 row-start-1 flex items-center justify-center gap-1.5 transition-opacity duration-150 opacity-0 group-hover:opacity-100 text-red-400">
                            <Trash2 size={13} />
                            <span>{language === 'de' ? 'Entfernen' : 'Remove'}</span>
                          </span>
                        </button>
                      )}

                      {!showDeleteConfirm && (
                        <button
                          onClick={() => setIsDownloadOptionsOpen(true)}
                          disabled={availableDownloads.length === 0}
                          className={`h-10 px-4 rounded-xl text-xs font-bold transition-all flex items-center gap-2 border flex-shrink-0 whitespace-nowrap cursor-pointer ${
                            availableDownloads.length === 0
                              ? 'bg-white/[0.02] border-white/[0.05] text-white/20 cursor-not-allowed'
                              : 'bg-white/[0.04] hover:bg-white/[0.08] text-white/90 hover:text-white border-white/10 hover:border-white/25 shadow-sm'
                          }`}
                          title={language === 'de' ? 'Download-Optionen & Repacks anzeigen' : 'View Download & Repack Options'}
                        >
                          <Download size={14} className={availableDownloads.length > 0 ? "text-amber-400" : "text-white/30"} />
                          <span>{t('viewDownloadOptions') || (language === 'de' ? 'Downloads' : 'Downloads')}</span>
                          {availableDownloads.length > 0 && (
                            <span className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-400/15 text-amber-400 text-[10px] font-bold border border-amber-400/20">
                              {availableDownloads.length}
                            </span>
                          )}
                        </button>
                      )}

                      {!showDeleteConfirm && (
                        <button
                          onClick={() => {
                            if (isCurrentlyPlaying) void stopGame(activeGame)
                            else void launchGame(installed.launchUrl, installed.name)
                          }}
                          disabled={isKilling}
                          className={`h-10 px-6 rounded-xl text-xs font-extrabold shadow-xl transition-all flex items-center justify-center gap-2.5 flex-shrink-0 whitespace-nowrap ${
                            isKilling
                              ? 'bg-white/10 text-white/40 cursor-not-allowed'
                              : isCurrentlyPlaying
                                ? 'bg-red-500 hover:bg-red-600 text-white shadow-red-500/20'
                                : installed.platform === 'steam'
                                  ? 'bg-[#1b2838] hover:bg-[#23354a] text-white border border-[#66c0f4]/40 shadow-[0_0_20px_rgba(102,192,244,0.25)]'
                                  : 'bg-white hover:bg-gray-100 text-black shadow-white/10'
                          }`}
                        >
                          {isKilling ? (
                            <>
                              <Loader2 size={14} className="animate-spin text-white/50" />
                              <span>{t('uiCancelling')}</span>
                            </>
                          ) : isCurrentlyPlaying ? (
                            <>
                              <X size={14} />
                              <span>{t('cancel')}</span>
                            </>
                          ) : (
                            <>
                              {installed.platform === 'steam' ? (
                                <img src={steamLogoImg} className="w-3.5 h-3.5 object-contain" alt="Steam" />
                              ) : (
                                <Play size={13} className="fill-current" />
                              )}
                              <span>{installed.installed === false ? t('uiInstall') : t('playNow')}</span>
                            </>
                          )}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        onClick={handleLibraryToggle}
                        className={`h-10 px-4 rounded-xl border text-xs font-semibold transition-all flex-shrink-0 whitespace-nowrap cursor-pointer group ${
                          isInLibrary
                            ? 'min-w-[116px] bg-white/[0.03] border-white/[0.07] text-white/50 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30 grid grid-cols-1 grid-rows-1 place-items-center'
                            : 'bg-white/[0.03] border-white/[0.12] text-white hover:bg-white/[0.08] flex items-center gap-2'
                        }`}
                      >
                        {isInLibrary ? (
                          <>
                            <span className="col-start-1 row-start-1 flex items-center justify-center gap-1.5 transition-opacity duration-150 group-hover:opacity-0">
                              <Check size={14} className="text-white/40" />
                              <span>{t('inLibrary')}</span>
                            </span>
                            <span className="col-start-1 row-start-1 flex items-center justify-center gap-1.5 transition-opacity duration-150 opacity-0 group-hover:opacity-100 text-red-400">
                              <Trash2 size={13} />
                              <span>{language === 'de' ? 'Entfernen' : 'Remove'}</span>
                            </span>
                          </>
                        ) : (
                          <>
                            <Plus size={14} />
                            <span>{t('addToLibrary')}</span>
                          </>
                        )}
                      </button>

                      {isRoblox ? (
                        <button
                          onClick={() => {
                            if (window.electronAPI?.openUrl) {
                              window.electronAPI.openUrl('https://www.roblox.com/download')
                            } else {
                              window.open('https://www.roblox.com/download', '_blank')
                            }
                            showNotification(language === 'de' ? 'Roblox Download-Seite wird geöffnet…' : 'Opening Roblox download page…', 'info')
                          }}
                          className="h-10 px-5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-lg flex-shrink-0 whitespace-nowrap bg-white hover:bg-gray-100 text-black shadow-white/10 cursor-pointer"
                        >
                          <Download size={13} />
                          <span>{language === 'de' ? 'Roblox Installieren' : 'Install Roblox'}</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => setIsDownloadOptionsOpen(true)}
                          disabled={availableDownloads.length === 0}
                          className={`h-10 px-5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-lg flex-shrink-0 whitespace-nowrap ${
                            availableDownloads.length === 0
                              ? 'bg-white/[0.02] border border-white/[0.05] text-white/20 cursor-not-allowed'
                              : 'bg-white hover:bg-gray-100 text-black shadow-white/10'
                          }`}
                        >
                          <Play size={13} className="fill-current" />
                          <span>{t('viewDownloadOptions')}</span>
                          {availableDownloads.length > 0 && (
                            <span className="ml-1 px-1.5 py-0.5 rounded-full bg-black/10 text-[10px] font-bold">
                              {availableDownloads.length}
                            </span>
                          )}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            {(installed || isInLibrary) && (installed?.name || game?.name) && <div className="w-full px-6 md:px-10 xl:px-14 pt-2">
              <GameProfileSettings name={installed?.name || game!.name} de={language === 'de'} />
            </div>}

            {/* Unified Sleek Stats Strip or Roblox Codes Hub & Minimalist Playtime Strip */}
            {isRoblox ? (
              <>
                <div className="w-full px-6 md:px-10 xl:px-14 pt-4 pb-1">
                  <RobloxCodesHub />
                </div>
                <RobloxPlaytimeStrip />
              </>
            ) : (
              <div className="w-full px-6 md:px-10 xl:px-14 py-4">
                <div className="launcher-card game-detail-panel rounded-2xl p-4 md:p-5 grid grid-cols-2 lg:grid-cols-4 gap-6 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
                  
                  {/* 1. Players Now */}
                  <div className="pt-3 lg:pt-0 lg:px-4 first:pt-0 first:px-0">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/40">{t('playerActivity')}</span>
                      {liveCount !== null && (
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-emerald-400">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          {t('live')}
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-black text-white tracking-tight">
                      {liveCount !== null ? liveCount.toLocaleString(language === 'de' ? 'de-DE' : 'en-US') : t('inGame')}
                    </div>
                    <div className="text-[11px] text-white/40 mt-0.5 truncate">
                      24h: <span className="text-white/70 font-semibold">{peak24h ? peak24h.toLocaleString(language === 'de' ? 'de-DE' : 'en-US') : (isStatsLoading ? '...' : 'N/A')}</span>  {t('uiPeak')} <span className="text-white/70 font-semibold">{allTimePeak ? allTimePeak.toLocaleString(language === 'de' ? 'de-DE' : 'en-US') : (isStatsLoading ? '...' : 'N/A')}</span>
                    </div>
                  </div>

                  {/* 2. Reviews */}
                  <div className="pt-3 lg:pt-0 lg:px-4">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/40">{t('steamReviews')}</span>
                      <span className="text-[10px] font-bold text-amber-300 bg-amber-500/10 px-1.5 py-0.5 rounded">
                        ★ {positivePercent}%
                      </span>
                    </div>
                    <div className="text-xl font-black text-white tracking-tight truncate">
                      {reviewScoreText}
                    </div>
                    <div className="text-[11px] text-white/40 mt-0.5 truncate">
                      {totalReviewsCount ? `${totalReviewsCount.toLocaleString(language === 'de' ? 'de-DE' : 'en-US')} ${t('userReviews')}` : t('communityVerified')}
                    </div>
                  </div>

                  {/* 3. Pricing & Real Deals */}
                  <div className="pt-3 lg:pt-0 lg:px-4">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/40">{t('priceAndDeals')}</span>
                      
                      {/* Active Discount Pill & Interactive Currency Switcher */}
                      <div className="flex items-center gap-1.5">
                        {(priceInfo?.hasDiscount || hasDiscount) && (
                          <span className="text-[10px] font-extrabold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                            -{priceInfo?.discountPercent || discountPercent}%
                          </span>
                        )}

                        {/* Currency Switcher */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleCurrency()
                          }}
                          className="px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[10px] font-bold text-white/80 hover:text-white transition-all cursor-pointer flex items-center gap-1 shadow-sm"
                          title={currency === 'EUR' ? 'Auf USD ($) umschalten' : 'Auf Euro (€) umschalten'}
                        >
                          <span className={currency === 'EUR' ? 'text-emerald-400 font-black' : 'text-white/40'}>€</span>
                          <span className="text-white/20">/</span>
                          <span className={currency === 'USD' ? 'text-emerald-400 font-black' : 'text-white/40'}>$</span>
                        </button>
                      </div>
                    </div>

                    {/* Current Price & Strikethrough if on sale */}
                    <div className="flex items-baseline gap-2">
                      <div className="text-xl font-black text-white tracking-tight truncate">
                        {publisherStore ? <button type="button" className="text-sm text-[var(--eclipse-accent)] hover:underline"
                          onClick={() => void window.electronAPI?.openUrl?.(publisherStore)}>
                          {language === 'de' ? 'Offizieller Store' : 'Official store'}
                        </button> : isFreeGame
                          ? t('freeToPlay')
                          : (priceInfo && priceInfo.finalPrice > 0 && priceInfo.finalFormatted
                              ? priceInfo.finalFormatted
                              : (currentPriceFormatted && currentPriceFormatted !== '0,00 €' && currentPriceFormatted !== '$0.00'
                                  ? currentPriceFormatted
                                  : (isLoading || isStatsLoading ? '...' : t('freeToPlay'))))}
                      </div>
                      {priceInfo?.hasDiscount && priceInfo?.initialFormatted && priceInfo.initialPrice > 0 && (
                        <span className="text-xs text-white/40 line-through font-semibold">
                          {priceInfo.initialFormatted}
                        </span>
                      )}
                    </div>

                    {/* Real All-Time Low */}
                    {!publisherStore && <div className="text-[11px] text-white/40 mt-0.5 truncate">
                      {isFreeGame ? (
                        <span className="text-emerald-400/80 font-medium">{t('freeToPlay')}</span>
                      ) : (
                        (priceInfo && priceInfo.allTimeLowPrice > 0 && priceInfo.allTimeLowFormatted) ? (
                          <>
                            {t('allTimeLow')}: <span className="text-white/80 font-bold">{priceInfo.allTimeLowFormatted}</span>{' '}
                            {priceInfo.allTimeLowDiscountPercent ? (
                              <span className="text-emerald-400/90 font-bold">(-{priceInfo.allTimeLowDiscountPercent}%)</span>
                            ) : null}
                          </>
                        ) : (historicalLowFormatted && !historicalLowFormatted.startsWith('0,00') && !historicalLowFormatted.startsWith('$0.00')) ? (
                          <>
                            {t('allTimeLow')}: <span className="text-white/80 font-bold">{historicalLowFormatted}</span>
                          </>
                        ) : (
                          <span className="text-white/30">{language === 'de' ? 'Niedrigster getrackter Preis' : 'Lowest tracked price'}</span>
                        )
                      )}
                    </div>}
                  </div>

                  {/* 4. Features */}
                  <div className="pt-3 lg:pt-0 lg:px-4">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/40">{t('compatibility')}</span>
                      <div className="flex items-center gap-1 text-[10px] font-bold text-white/40">
                        {game?.platforms?.windows && <span>WIN</span>}
                        {game?.platforms?.mac && <span>• MAC</span>}
                        {game?.platforms?.linux && <span>• LIN</span>}
                      </div>
                    </div>
                    <div className="text-sm font-bold text-white tracking-tight truncate flex items-center gap-1.5">
                      <ShieldCheck size={14} className="text-indigo-400 flex-shrink-0" />
                      <span>{hasFullController ? t('fullControllerSupport') : hasPartialController ? t('partialControllerSupport') : t('keyboardAndMouse')}</span>
                    </div>
                    <div className="text-[11px] text-white/40 mt-0.5 truncate">
                      {hasSteamCloud && <span>☁️ {t('cloudSaves')} • </span>}
                      {hasCoop ? 'Co-Op Support' : 'Single-Player'}
                    </div>
                  </div>

                </div>
              </div>
            )}

            {/* Popular Roblox Games Showcase (Replaces Media & Trailers for Roblox) */}
            {isRoblox ? (
              <RobloxPopularGames />
            ) : (
              (mediaItems.length > 0 || mediaPending) && (
                <div className="w-full px-6 md:px-10 xl:px-14 py-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white/40 flex items-center gap-2">
                      <Layers size={13} />
                      <span>{t('mediaAndTrailers')}{mediaItems.length ? ' (' + mediaItems.length + ')' : ''}</span>
                    </h3>
                    {activeMedia && <span className="text-xs text-white/30">{t('clickToExpand')}</span>}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                    
                    {/* Left (Col 8/9): 16:9 Cinema Viewport with Ambient Glow Blur */}
                    <div 
                      onClick={activeMedia ? () => setLightboxMediaId(activeMedia.id) : undefined}
                      className="lg:col-span-8 xl:col-span-9 aspect-video w-full rounded-2xl overflow-hidden border border-white/[0.08] bg-black relative group cursor-pointer shadow-2xl flex items-center justify-center"
                    >
                      {/* Ambient Glow Blur Backdrop of current media */}
                      {activeMedia?.thumbnails[0] && (
                        <div 
                          className="absolute inset-0 bg-cover bg-center filter blur-3xl opacity-35 scale-125 pointer-events-none transform-gpu"
                          style={{ backgroundImage: `url("${activeMedia.thumbnails[0]}")` }}
                        />
                      )}
                      <div className="absolute inset-0 bg-black/40 pointer-events-none" />

                      {/* Foreground Video or Image */}
                      <div className="relative z-10 w-full h-full flex items-center justify-center">
                        {!activeMedia ? (
                          <div className="absolute inset-0" role="status" aria-label={t('loading')}><CoverLoading /></div>
                        ) : activeMedia.type === 'video' ? (
                          <CustomVideoPlayer
                            key={activeMedia.id}
                            src={activeMedia.sources}
                            poster={activeMedia.thumbnails[0]}
                            suspended={!!lightboxMedia || updatesOpen || isDealsModalOpen || isMapOpen}
                            onUnavailable={() => markMediaUnavailable(activeMedia.id)}
                          />
                        ) : (
                          <PreviewImage key={activeMedia.id} sources={activeMedia.sources} alt={t('uiFeaturedScreenshot')}
                            onUnavailable={() => markMediaUnavailable(activeMedia.id)} />
                        )}
                      </div>

                      {activeMedia && <button data-media-expand onClick={event => { event.stopPropagation(); setLightboxMediaId(activeMedia.id) }} className="absolute top-4 right-4 px-3 py-1.5 rounded-lg bg-black/60 backdrop-blur-md border border-white/10 text-xs font-semibold text-white/80 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity z-20">
                        {t('clickToExpand')}
                      </button>}
                    </div>

                    {/* Right (Col 4/3): Thumbnails List (Bounded to exact height of left video, never overflows) */}
                    <div className="lg:col-span-4 xl:col-span-3 relative min-h-[160px]">
                      <div className="lg:absolute lg:inset-0 overflow-x-auto lg:overflow-y-auto flex lg:flex-col gap-2.5 pr-1 hide-scrollbar">
                        {mediaItems.map((item, idx) => (
                          <button
                            key={item.id}
                            data-media-index={idx}
                            aria-label={item.name || `${t('uiFeaturedScreenshot')} ${idx + 1}`}
                            onClick={() => setSelectedMediaId(item.id)}
                            className={`relative flex-shrink-0 w-36 lg:w-full aspect-video rounded-xl overflow-hidden border transition-all text-left bg-black group ${
                              safeMediaIdx === idx
                                ? 'border-white ring-2 ring-white/30 scale-[0.99]' 
                                : 'border-white/[0.06] opacity-50 hover:opacity-100'
                            }`}
                          >
                            <PreviewImage sources={item.thumbnails} alt="" thumbnail
                              onUnavailable={item.type === 'image' ? () => markMediaUnavailable(item.id) : undefined} />
                            {item.type === 'video' && (
                              <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                                <div className="w-7 h-7 rounded-full bg-black/60 border border-white/20 flex items-center justify-center text-white">
                                  <Play size={10} className="fill-white ml-0.5" />
                                </div>
                              </div>
                            )}
                            {item.name && (
                              <span className="absolute bottom-1 left-1.5 right-1.5 text-[9px] font-bold text-white truncate drop-shadow">
                                {item.name}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>

                  </div>
                </div>
              )
            )}

            {/* Symmetrical Two-Column Layout (Matching Top Line on Left & Right) */}
            <div className="w-full px-6 md:px-10 xl:px-14 py-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              
              {/* Left Column (Span 8): About The Game with integrated Genres */}
              <div className="lg:col-span-8 flex flex-col gap-6">
                
                {/* About this game Box */}
                {game?.aboutTheGame ? (
                  <div className="rounded-2xl launcher-card bg-[var(--launcher-card,#0b0c10cc)] border border-white/[0.06] p-6 backdrop-blur-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b border-white/[0.05]">
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <Sparkles size={16} className="text-white/50" />
                        <span>{t('aboutThisGame')}</span>
                      </h3>

                      {/* Genre Tags embedded on the top right of the About Card for clean plane alignment */}
                      {game?.genres && game.genres.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {game.genres.map(g => (
                            <span 
                              key={g.id}
                              className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.06] text-white/70 text-xs font-semibold hover:border-white/20 transition-colors"
                            >
                              {g.description}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div 
                      className="text-white/70 text-sm leading-relaxed prose prose-invert max-w-none prose-p:my-2 prose-headings:text-white prose-a:text-blue-400"
                      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(game.aboutTheGame, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'iframe', 'input', 'button'], FORBID_ATTR: ['style', 'srcset'] }) }}
                    />
                  </div>
                ) : isLoading ? (
                  <div className="rounded-2xl launcher-card bg-[var(--launcher-card,#0b0c10cc)] border border-white/[0.06] p-6 backdrop-blur-sm animate-pulse flex flex-col gap-4">
                    <div className="h-6 bg-white/10 rounded w-1/4" />
                    <div className="space-y-2">
                      <div className="h-4 bg-white/5 rounded w-full" />
                      <div className="h-4 bg-white/5 rounded w-5/6" />
                      <div className="h-4 bg-white/5 rounded w-3/4" />
                    </div>
                  </div>
                ) : null}

              </div>

              {/* Right Sidebar (Span 4): Achievements FIRST, then System Requirements, Game Info, Languages */}
              <div className="lg:col-span-4 flex flex-col gap-6">
                
                {/* 1. Achievements Card (Placed at the top of Right Column as requested) */}
                {game?.achievements && (
                  <div className="rounded-2xl launcher-card bg-[var(--launcher-card,#0b0c10cc)] border border-white/[0.06] p-5 backdrop-blur-sm">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="font-bold text-white text-xs flex items-center gap-1.5">
                        <Trophy size={14} className="text-amber-400" />
                        <span>{t('achievements')}</span>
                      </h4>
                      <span className="text-xs font-mono font-bold text-white/50">
                        0 / {game.achievements.total}
                      </span>
                    </div>

                    <div className="w-full h-1 bg-black/40 rounded-full overflow-hidden mb-3.5 border border-white/[0.05]">
                      <div className="h-full bg-amber-400/80 w-0" />
                    </div>

                    <div className="grid grid-cols-5 gap-2">
                      {game.achievements.list.slice(0, 10).map((ach, idx) => (
                        <div 
                          key={idx} 
                          title={ach.name}
                          className="aspect-square rounded-xl bg-black/40 border border-white/[0.06] overflow-hidden group hover:border-white/20 transition-all p-1"
                        >
                          <img src={ach.path} alt={ach.name} className="w-full h-full object-cover rounded-lg" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 2. System Requirements Card (Directly beneath Achievements) */}
                {game?.pcRequirements && (game.pcRequirements.minimum || game.pcRequirements.recommended) && (
                  <div className="rounded-2xl launcher-card bg-[var(--launcher-card,#0b0c10cc)] border border-white/[0.06] p-5 backdrop-blur-sm">
                    <div className="flex items-center justify-between mb-4">
                      <h4 className="font-bold text-white text-xs flex items-center gap-1.5">
                        <Cpu size={14} className="text-white/50" />
                        <span>{t('systemRequirements')}</span>
                      </h4>

                      {/* Minimum / Recommended Tab Switcher */}
                      {game.pcRequirements.recommended && (
                        <div className="flex items-center p-0.5 rounded-lg bg-black/40 border border-white/10 text-[11px] font-semibold">
                          <button
                            onClick={() => setReqTab('minimum')}
                            className={`px-2.5 py-1 rounded-md transition-all ${
                              reqTab === 'minimum' ? 'bg-white text-black font-bold shadow-sm' : 'text-white/50 hover:text-white'
                            }`}
                          >
                            {t('minimum')}
                          </button>
                          <button
                            onClick={() => setReqTab('recommended')}
                            className={`px-2.5 py-1 rounded-md transition-all ${
                              reqTab === 'recommended' ? 'bg-white text-black font-bold shadow-sm' : 'text-white/50 hover:text-white'
                            }`}
                          >
                            {t('recommended')}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="p-3.5 rounded-xl bg-black/30 border border-white/[0.04]">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-white/40 mb-2 flex items-center gap-1.5">
                        {reqTab === 'minimum' ? (
                          <>
                            <Monitor size={12} /> {t('minimum')}
                          </>
                        ) : (
                          <>
                            <Flame size={12} className="text-emerald-400" /> {t('recommended')}
                          </>
                        )}
                      </div>
                      <div className="text-xs text-white/70 whitespace-pre-line leading-relaxed font-mono text-[11px]">
                        {cleanReqString(activeReqHtml)}
                      </div>
                    </div>
                  </div>
                )}

                {/* 3. Game Information & Steam Details (With integrated SteamDB & Store Page buttons) */}
                <div className="rounded-2xl launcher-card bg-[var(--launcher-card,#0b0c10cc)] border border-white/[0.06] p-5 backdrop-blur-sm space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-white/80 uppercase tracking-wider text-[11px]">{t('gameInformation')}</h4>
                  </div>
                  
                  {steamId && (
                    <div className="flex items-center justify-between py-1 border-b border-white/[0.04] last:border-b-0">
                      <span className="text-white/40">{t('steamAppId')}</span>
                      <span className="font-mono text-white/80 font-bold">{steamId}</span>
                    </div>
                  )}

                  {game?.developers?.[0] && (
                    <div className="flex items-center justify-between py-1 border-b border-white/[0.04] last:border-b-0">
                      <span className="text-white/40">{t('developer')}</span>
                      <span className="text-white/90 font-medium truncate max-w-[180px]">{game.developers.join(', ')}</span>
                    </div>
                  )}

                  {game?.publishers?.[0] && (
                    <div className="flex items-center justify-between py-1 border-b border-white/[0.04] last:border-b-0">
                      <span className="text-white/40">{t('publisher')}</span>
                      <span className="text-white/90 font-medium truncate max-w-[180px]">{game.publishers.join(', ')}</span>
                    </div>
                  )}

                  {steamDBSummary?.owners && (
                    <div className="flex items-center justify-between py-1 border-b border-white/[0.04] last:border-b-0">
                      <span className="text-white/40">{t('estOwners')}</span>
                      <span className="text-white/90 font-medium">{steamDBSummary.owners}</span>
                    </div>
                  )}

                  {installed?.installPath && (
                    <div className="flex items-start justify-between py-1 border-b border-white/[0.04] last:border-b-0">
                      <span className="text-white/40 flex items-center gap-1"><Folder size={12} /> {t('installPath')}</span>
                      <span className="text-white/70 font-mono text-[10px] break-all max-w-[180px] text-right">{installed.installPath}</span>
                    </div>
                  )}
                </div>

                {/* 4. Supported Languages */}
                {game?.supportedLanguages && (
                  <div className="rounded-2xl launcher-card bg-[var(--launcher-card,#0b0c10cc)] border border-white/[0.06] p-5 backdrop-blur-sm text-xs">
                    <h4 className="font-bold text-white/80 uppercase tracking-wider text-[11px] mb-2 flex items-center gap-1.5">
                      <Globe size={13} /> {t('supportedLanguages')}
                    </h4>
                    <div 
                      className="text-white/50 leading-relaxed text-[11px] prose-strong:text-white/80"
                      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(game.supportedLanguages, { ALLOWED_TAGS: ['b', 'br', 'strong', 'i', 'em', 'span'], ALLOWED_ATTR: [] }) }}
                    />
                  </div>
                )}

              </div>

            </div>

          </div>

          {/* Download Options Modal */}
          {updatesOpen && steamId && <GameUpdates appId={steamId} name={game?.name || effectiveGameName || ''} artwork={detail?.header_image} onClose={closeUpdates} />}
          <DownloadOptionsModal 
            isOpen={isDownloadOptionsOpen}
            onClose={() => setIsDownloadOptionsOpen(false)}
            gameName={game?.name || t('unknown')}
            coverUrl={steamId ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamId}/header.jpg` : undefined}
            downloads={availableDownloads}
            onDownload={handleDownload}
          />

          {/* Fullscreen Lightbox Overlay with Ambient Glow Blur Background (Rendered in Portal at Highest Z-Index) */}
          {createPortal(
            <>
              {lightboxMedia && (
                <div
                  ref={lightboxPanel}
                  data-game-lightbox
                  role="dialog"
                  aria-modal="true"
                  aria-label={t('uiFullscreenView')}
                  className="fixed inset-0 z-[99999] bg-[#070709] flex flex-col items-center justify-center p-6 select-none overflow-hidden"
                  onClick={closeLightbox}
                >
                  {/* Dedicated Close Button in Top-Right */}
                  <div className="absolute top-5 right-6 z-30 flex items-center gap-3">
                    <span className="text-[11px] text-white/50 font-mono hidden sm:inline-block">{t('uiEscClose')}</span>
                    <button
                      data-lightbox-close data-dialog-close
                      onClick={(e) => {
                        e.stopPropagation()
                        closeLightbox()
                      }}
                      className="w-10 h-10 rounded-full bg-black/70 hover:bg-white/20 border border-white/20 text-white/80 hover:text-white flex items-center justify-center transition-all shadow-2xl"
                      title={t('uiCloseFullscreen')}
                    >
                      <X size={20} />
                    </button>
                  </div>

                  <div className="relative z-10 flex-1 w-full max-w-7xl flex items-center justify-center min-h-0 pb-20">
                    {lightboxMedia.type === 'video' ? (
                      <div className="w-full max-w-6xl aspect-video rounded-2xl overflow-hidden shadow-2xl bg-black border border-white/15" onClick={e => e.stopPropagation()}>
                        <CustomVideoPlayer
                          key={lightboxMedia.id}
                          src={lightboxMedia.sources}
                          poster={lightboxMedia.thumbnails[0]}
                          onUnavailable={() => markMediaUnavailable(lightboxMedia.id)}
                        />
                      </div>
                    ) : (
                      <DecodedMediaImage
                        sources={lightboxMedia.sources}
                        onUnavailable={() => markMediaUnavailable(lightboxMedia.id)}
                        alt={t('uiFullscreenView')}
                        className="max-w-full max-h-full rounded-2xl shadow-2xl object-contain bg-black/80 border border-white/15"
                      />
                    )}

                    {mediaItems.length > 1 && (
                      <>
                        <button 
                          data-lightbox-previous
                          onClick={(e) => { e.stopPropagation(); setLightboxMediaId(mediaItems[(lightboxIndex - 1 + mediaItems.length) % mediaItems.length].id) }}
                          className="absolute left-4 md:left-6 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-black/70 hover:bg-white/20 text-white flex items-center justify-center transition-all border border-white/20 shadow-2xl"
                        >
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 18-6-6 6-6"/></svg>
                        </button>
                        <button 
                          data-lightbox-next
                          onClick={(e) => { e.stopPropagation(); setLightboxMediaId(mediaItems[(lightboxIndex + 1) % mediaItems.length].id) }}
                          className="absolute right-4 md:right-6 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-black/70 hover:bg-white/20 text-white flex items-center justify-center transition-all border border-white/20 shadow-2xl"
                        >
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 18 6-6-6-6"/></svg>
                        </button>
                      </>
                    )}
                  </div>

                  {/* Thumbnail Strip in Lightbox */}
                  {mediaItems.length > 1 && (
                    <div className="absolute bottom-6 left-1/2 -translate-x-1/2 max-w-full px-6 z-20">
                      <div className="flex items-center gap-2 overflow-x-auto py-2 px-2 snap-x hide-scrollbar" onClick={(e) => e.stopPropagation()}>
                        {mediaItems.map((item, idx) => (
                          <button
                            key={item.id}
                            onClick={() => setLightboxMediaId(item.id)}
                            aria-label={item.name || `${t('uiFeaturedScreenshot')} ${idx + 1}`}
                            className={`relative flex-shrink-0 w-24 aspect-video rounded-lg overflow-hidden snap-center transition-all bg-black ${
                              idx === lightboxIndex 
                                ? 'border-2 border-white scale-105 shadow-xl' 
                                : 'border border-white/10 opacity-40 hover:opacity-100'
                            }`}
                          >
                            <PreviewImage sources={item.thumbnails} alt="" thumbnail
                              onUnavailable={item.type === 'image' ? () => markMediaUnavailable(item.id) : undefined} />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>,
            document.body
          )}

          {/* In-App Deals & Stores Modal */}
          <GameDealsModal
            isOpen={isDealsModalOpen && canShowKeyforsteam}
            onClose={() => setIsDealsModalOpen(false)}
            gameName={detail?.name || game?.name || selectedGameName || ''}
            steamId={steamId}
            currency={currency}
            region="de"
          />
          {activeWandMap && <div ref={mapContainer} tabIndex={-1} className="absolute inset-x-0 bottom-0 top-16 outline-none">
            <Suspense fallback={<p className="p-5 text-sm text-white/70" role="status">{language === 'de' ? 'Karten werden geladen …' : 'Loading maps…'}</p>}>
              <WandMapPreview game={activeWandMap} de={language === 'de'} onClose={() => setOpenMapSlug(undefined)} />
            </Suspense>
          </div>}

    </>
  )
}
