import { useEffect, useId, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, ExternalLink, FolderOpen, Heart, Image as ImageIcon, Monitor, Plus, RefreshCw, Search, Settings, Square, Trash2, X } from 'lucide-react'
import { defaultWallpaperPerformance, liveWallpaperCategories, liveWallpaperProviderForPage, liveWallpaperProviders, wallpaperEngineSteamInstall, wallpaperEngineSteamStore, wallpaperFrameRates, wallpaperGenres, wallpaperWorkshopUrl,
  type LiveWallpaperEntry, type LiveWallpaperPage, type LiveWallpaperProvider, type LiveWallpaperQuery, type LocalWallpaper, type WallpaperApi, type WallpaperKind,
  type WallpaperPerformance, type WallpaperState, type WorkshopWallpaper, type WorkshopWallpaperInstall, type WorkshopWallpaperPage, type WorkshopWallpaperQuery } from '../../types/wallpapers'
import { CoverLoading } from '../shared/CoverLoading'
import { Select } from '../shared/Select'
import { SmoothCollapse } from '../shared/SmoothCollapse'

const categoryDe: Partial<Record<typeof wallpaperGenres[number], string>> = {
  Abstract: 'Abstrakt', Animal: 'Tiere', Fantasy: 'Fantasy', Game: 'Spiele', Landscape: 'Landschaft',
  Medieval: 'Mittelalter', Music: 'Musik', Nature: 'Natur', Relaxing: 'Entspannung', Sports: 'Sport',
  Technology: 'Technik', Television: 'Fernsehen', Vehicle: 'Fahrzeuge',
}
const labels: Record<WallpaperKind, [string, string]> = {
  video: ['Video', 'Video'], image: ['Bild', 'Image'], web: ['Web', 'Web'], scene: ['Szene', 'Scene'],
  application: ['Anwendung', 'Application'], unknown: ['Workshop', 'Workshop'],
}
const steamSetupMessage = (de: boolean) => de
  ? 'Steam findet keine Wallpaper-Engine-Installation. Installiere die App in Steam, damit deine Workshop-Abos heruntergeladen werden. Die Wiedergabe übernimmt Eclipse.'
  : 'Steam could not find a Wallpaper Engine installation. Install it in Steam to download your Workshop subscriptions. Eclipse handles playback.'
const openSteamSetup = () => void window.electronAPI?.openUrl(wallpaperEngineSteamInstall, wallpaperEngineSteamStore)
type GalleryWallpaper = LocalWallpaper | WorkshopWallpaper | LiveWallpaperEntry

function WallpaperImage({ src }: { src?: string }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  return <div className="wallpaper-cover">
    {src && status === 'loading' && <CoverLoading />}
    {src && status !== 'failed' ? <img src={src} alt="" decoding="async" loading="lazy"
      data-loaded={status === 'ready' || undefined} referrerPolicy="no-referrer"
      onLoad={() => setStatus('ready')} onError={() => setStatus('failed')} /> : <ImageIcon size={22} aria-hidden="true" />}
  </div>
}

function WorkshopInstallButton({ progress, de, disabled, install }: {
  progress?: WorkshopWallpaperInstall; de: boolean; disabled: boolean; install: () => void
}) {
  const phase = progress?.phase
  const label = phase === 'downloading' ? (de ? 'Steam lädt …' : 'Downloading in Steam…')
    : phase === 'steam-app-missing' ? (de ? 'Steam-Setup öffnen' : 'Open Steam setup')
    : phase === 'waiting' ? (de ? 'In Steam öffnen' : 'Open in Steam')
    : phase === 'timed-out' ? (de ? 'Erneut versuchen' : 'Try again')
    : (de ? 'Installieren' : 'Install')
  return <button className="appearance-action wallpaper-install" type="button" disabled={disabled || phase === 'downloading'} onClick={install}>
    <Download size={13} aria-hidden="true" />{label}
  </button>
}

function WallpaperPreview({ item, local, progress, streamLoading, downloading, de, busy, error, onClose, apply, play, install, download, remove, reveal }: {
  item: GalleryWallpaper
  streamLoading: boolean
  downloading: boolean
  local?: LocalWallpaper
  progress?: WorkshopWallpaperInstall
  de: boolean
  busy: boolean
  error?: string
  onClose: () => void
  apply: (wallpaper: LocalWallpaper, still?: boolean) => void
  play: (wallpaper: LocalWallpaper) => void
  install: (id: string) => void
  download: (page: string) => void
  remove: (page: string) => void
  reveal: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [failedSource, setFailedSource] = useState<string>()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const video = local?.previewVideo
  const previewFailed = !!video && failedSource === video
  const live = 'provider' in item ? item : undefined
  const workshopId = 'tags' in item ? item.id : 'workshopId' in item ? item.workshopId : undefined
  const phase = progress?.phase
  const savedPage = local?.downloadedFrom
  const resolution = local?.resolution || live?.resolution
  useEffect(() => { dialog.current?.showModal() }, [])
  const openWorkshop = () => {
    if (workshopId) void window.electronAPI?.openUrl(`https://steamcommunity.com/sharedfiles/filedetails/?id=${workshopId}`)
  }
  return <dialog ref={dialog} className="wallpaper-preview-dialog" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === dialog.current) onClose() }}>
    <article className="wallpaper-preview-body">
      <header>
        <div><h3 id={heading}>{item.title}</h3><small>{labels[item.kind][de ? 0 : 1]}{savedPage
          ? local?.previewCopy ? (de ? ' · Vorschau offline gespeichert' : ' · Preview saved offline')
            : local?.originalFormat === 'mlw' ? ' · MLW' : (de ? ' · Offline verfügbar' : ' · Available offline')
          : live ? ' · ' + liveWallpaperProviders[live.provider].name : ''}{resolution && ' · ' + resolution}</small></div>
        <button type="button" className="appearance-action" onClick={onClose} autoFocus aria-label={de ? 'Schließen' : 'Close'}><X size={17} /></button>
      </header>
      <div className="wallpaper-preview-stage" aria-busy={streamLoading}>
        {video && !previewFailed
          ? <video key={video} className="wallpaper-preview-video" src={video} poster={local?.preview || item.preview}
            autoPlay controls muted loop playsInline onError={() => setFailedSource(video)} />
          : <WallpaperImage key={local?.preview || item.preview} src={local?.preview || item.preview} />}
      </div>
      {'description' in item && item.description && <p>{item.description}</p>}
      {live && !savedPage && (streamLoading || !video || previewFailed) && <p role="status">{streamLoading
        ? (de ? 'Vorschau wird geladen …' : 'Loading preview…')
        : (de ? 'Die Videovorschau ist gerade nicht verfügbar.' : 'The video preview is currently unavailable.')}</p>}
      {!live && !local && <p role="status">{phase === 'steam-app-missing' ? steamSetupMessage(de)
        : phase === 'downloading' ? (de ? 'Steam lädt dieses Wallpaper. Sobald es fertig ist, kannst du es hier anwenden.' : 'Steam is downloading this wallpaper. You can apply it here when it finishes.')
        : phase === 'waiting' || phase === 'timed-out'
          ? (de ? 'Eclipse wartet auf die Dateien von Steam. Wenn das Wallpaper schon abonniert ist, sieh in der Download-Warteschlange nach.' : 'Eclipse is waiting for the files from Steam. If you already subscribed, check the download queue.')
          : (de ? 'Bestätige das Abo in Steam. Eclipse erkennt das fertige Wallpaper automatisch.' : 'Confirm the subscription in Steam. Eclipse will detect the finished download automatically.')}</p>}
      {local?.kind === 'scene' && <p>{local.playable
        ? (de ? 'Die Szene läuft mit dem Eclipse-Player. Effekte, die spezielle Wallpaper-Engine-Funktionen brauchen, können abweichen.' : 'The scene runs in the Eclipse player. Effects that require special Wallpaper Engine features may differ.')
        : (de ? 'Für diese Szene ist ein Standbild aus ihrer Vorschau verfügbar.' : 'This scene can use its preview as a still image.')}</p>}
      {local?.kind === 'application' && <p>{de ? 'Dieses Wallpaper enthält ein Windows-Programm.' : 'This wallpaper contains a Windows application.'}</p>}
      {local?.originalFormat === 'mlw' && <p>{de
        ? 'Das gespeicherte MLW-Original lässt sich im Player des Anbieters öffnen.'
        : 'The saved MLW original can be opened in its provider’s player.'}</p>}
      {local?.filePath && <div className="wallpaper-file-location">
        <div>
          <strong>{de ? 'Speicherort' : 'File location'}</strong>
          <code>{local.filePath}</code>
        </div>
        <button className="appearance-action" type="button" disabled={busy} onClick={() => reveal(local.id)}>
          <FolderOpen size={15} aria-hidden="true" />{de ? 'Ordner öffnen' : 'Open folder'}
        </button>
      </div>}
      {error && <p className="wallpaper-notice" role="alert">{error}</p>}
      {confirmRemove && savedPage && <div className="wallpaper-delete-confirm">
        <span>{de ? 'Diese Offline-Kopie löschen?' : 'Delete this offline copy?'}</span>
        <button type="button" className="appearance-action" onClick={() => setConfirmRemove(false)}>{de ? 'Abbrechen' : 'Cancel'}</button>
        <button type="button" className="appearance-action appearance-remove" disabled={busy || downloading}
          onClick={() => { setConfirmRemove(false); remove(savedPage) }}>{de ? 'Löschen' : 'Delete'}</button>
      </div>}
      <footer>
        {live && !savedPage && <button className="appearance-action" type="button" disabled={busy || downloading} onClick={() => download(live.page)}>
          <Download size={14} aria-hidden="true" />{downloading ? (de ? 'Wird heruntergeladen …' : 'Downloading…') : (de ? 'Original herunterladen' : 'Download original')}
        </button>}
        {savedPage && <button className="appearance-action appearance-remove" type="button" disabled={busy || confirmRemove || downloading} onClick={() => setConfirmRemove(true)}>
          <Trash2 size={14} aria-hidden="true" />{de ? 'Download löschen' : 'Delete download'}
        </button>}
        {(phase === 'waiting' || phase === 'timed-out') && !local && <button className="appearance-action" type="button"
          onClick={() => void window.electronAPI?.openUrl('steam://open/downloads')}>{de ? 'Steam-Downloads' : 'Steam Downloads'}</button>}
        {!local && workshopId && <WorkshopInstallButton de={de} disabled={busy} progress={progress}
          install={phase === 'steam-app-missing' ? openSteamSetup : () => install(workshopId)} />}
        {local && workshopId && <button className="appearance-action" type="button" onClick={openWorkshop}><ExternalLink size={14} />{de ? 'In Steam öffnen' : 'Open in Steam'}</button>}
        {local?.playable && (local.kind === 'scene' || local.kind === 'web') && <button className="appearance-action" type="button" disabled={busy}
          onClick={() => play(local)}>{de ? 'Live-Vorschau' : 'Live preview'}</button>}
        {local?.still && local.kind !== 'image' && <button className={local.playable ? 'appearance-action' : 'appearance-action wallpaper-apply'} type="button" disabled={busy} onClick={() => apply(local, true)}>{de ? 'Standbild anwenden' : 'Apply still image'}</button>}
        {local?.playable && (!live || savedPage || !previewFailed) && <button className="appearance-action wallpaper-apply" type="button" disabled={busy} onClick={() => apply(local)}><Monitor size={16} aria-hidden="true" />
          {live && !savedPage ? (de ? 'Als Stream anwenden' : 'Apply as stream') : (de ? 'Auf Desktop anwenden' : 'Apply to desktop')}</button>}
      </footer>
    </article>
  </dialog>
}

export function WallpaperGallery({ api, de }: { api: WallpaperApi; de: boolean }) {
  const [tab, setTab] = useState<LiveWallpaperProvider | 'workshop' | 'local'>('motionbgs')
  const onlineProvider = tab === 'workshop' || tab === 'local' ? undefined : tab
  const [liveView, setLiveView] = useState<'catalog' | 'favorites' | 'installed'>('catalog')
  const [savedSearch, setSavedSearch] = useState({ favorites: '', installed: '' })
  const [liveFilters, setLiveFilters] = useState<LiveWallpaperQuery>({ provider: 'motionbgs', search: '', category: '', page: 1 })
  const [liveCatalog, setLiveCatalog] = useState<LiveWallpaperPage>()
  const [liveLoading, setLiveLoading] = useState(true)
  const [liveError, setLiveError] = useState(false)
  const [filters, setFilters] = useState<WorkshopWallpaperQuery>({ search: '', kind: 'all', genre: '', sort: 'trend', page: 1, language: de ? 'de' : 'en' })
  const [catalog, setCatalog] = useState<WorkshopWallpaperPage>()
  const [loading, setLoading] = useState(true)
  const [catalogError, setCatalogError] = useState(false)
  const [reload, setReload] = useState(0)
  const [local, setLocal] = useState<LocalWallpaper[]>([])
  const [localSearch, setLocalSearch] = useState('')
  const [localPage, setLocalPage] = useState(1)
  const [localLoading, setLocalLoading] = useState(true)
  const [localError, setLocalError] = useState(false)
  const [state, setState] = useState<WallpaperState>()
  const [performanceOpen, setPerformanceOpen] = useState(false)
  const performancePanel = useId()
  const fpsLabel = useId()
  const gameBehaviorLabel = useId()
  const focusLabel = useId()
  const focusDescription = useId()
  const [requestedDisplay, setDisplay] = useState<string>()
  const displays = state?.displays ?? []
  const display = requestedDisplay && displays.some(monitor => monitor.id === requestedDisplay) ? requestedDisplay
    : displays.find(monitor => monitor.primary)?.id ?? displays[0]?.id ?? 'primary'
  const assignment = state?.assignments?.find(item => item.display === display)
    ?? (!state?.assignments && state && (state.display === 'primary' || state.display === display) ? state : undefined)
  const [action, setAction] = useState<'apply' | 'stop' | 'import' | 'preview' | 'install' | 'favorite' | 'remove' | 'performance'>()
  const [actionError, setActionError] = useState<string>()
  const [preview, setPreview] = useState<GalleryWallpaper>()
  const [liveDetails, setLiveDetails] = useState<{ page: string; item: LocalWallpaper | null }>()
  const previewPage = preview && ('provider' in preview ? preview.page : 'playable' in preview ? preview.downloadedFrom : undefined)
  const storedPreview = previewPage && state?.liveDownloads?.find(item => item.downloadedFrom === previewPage)
  const streamPage = previewPage && liveWallpaperProviderForPage(previewPage) && !storedPreview ? previewPage : undefined
  const localTask = useRef(0)
  const actionRevision = useRef(0)
  const mounted = useRef(false)
  const changeFilters = (patch: Partial<WorkshopWallpaperQuery>) => {
    setLoading(true)
    setFilters(current => ({ ...current, page: 1, ...patch }))
  }
  const changeLiveFilters = (patch: Partial<LiveWallpaperQuery>) => {
    setLiveLoading(true)
    setLiveFilters(current => ({ ...current, page: 1, ...patch }))
  }
  const showSource = (provider: LiveWallpaperProvider) => {
    if (provider !== liveFilters.provider) {
      setLiveView('catalog')
      changeLiveFilters({ provider, category: '', search: '' })
    }
    setTab(provider)
  }
  const refreshLocal = async (force = false) => {
    const revision = ++localTask.current
    setLocalLoading(true)
    setLocalError(false)
    try {
      const entries = await api.local(force)
      if (mounted.current && localTask.current === revision) setLocal(entries)
    } catch { if (mounted.current && localTask.current === revision) setLocalError(true) }
    finally { if (mounted.current && localTask.current === revision) setLocalLoading(false) }
  }

  useEffect(() => {
    mounted.current = true
    let revision = 0
    const stop = api.subscribe(snapshot => { revision++; setState(snapshot) })
    const request = revision
    void api.state().then(initial => {
      if (!mounted.current || request !== revision) return
      setState(initial)
    }).catch(() => {})
    void refreshLocal()
    return () => { mounted.current = false; localTask.current++; actionRevision.current++; stop() }
  }, [api])

  useEffect(() => {
    if (!state?.steamAppMissing) return
    const check = () => { void refreshLocal(true) }
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [api, state?.steamAppMissing])

  useEffect(() => {
    if (tab !== 'workshop') return
    let disposed = false
    setLoading(true)
    setCatalogError(false)
    const timer = setTimeout(() => {
      void api.catalog({ ...filters, language: de ? 'de' : 'en' }).then(result => {
        if (!disposed) setCatalog(result)
      }).catch(() => { if (!disposed) setCatalogError(true) })
        .finally(() => { if (!disposed) setLoading(false) })
    }, filters.search ? 230 : 0)
    return () => { disposed = true; clearTimeout(timer) }
  }, [api, de, filters, reload, tab])

  useEffect(() => {
    if (!onlineProvider || liveView !== 'catalog') return
    let active = true
    setLiveLoading(true)
    setLiveError(false)
    const timer = setTimeout(() => {
      void api.liveCatalog(liveFilters).then(result => { if (active) setLiveCatalog(result) })
        .catch(() => { if (active) setLiveError(true) })
        .finally(() => { if (active) setLiveLoading(false) })
    }, liveFilters.search ? 280 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [api, liveView, liveFilters, reload, onlineProvider])

  useEffect(() => {
    if (!streamPage) return
    let active = true
    void api.liveDetails(streamPage).then(item => {
      if (active) setLiveDetails({ page: streamPage, item })
    }).catch(() => { if (active) setLiveDetails({ page: streamPage, item: null }) })
    return () => { active = false }
  }, [api, streamPage])

  const run = async (type: NonNullable<typeof action>, task: (current: () => boolean) => Promise<void>) => {
    const revision = ++actionRevision.current
    const current = () => mounted.current && actionRevision.current === revision
    setAction(type)
    setActionError(undefined)
    try { await task(current) }
    catch {
      if (!current()) return
      if (type === 'import') setActionError(de ? 'Die Datei konnte nicht als Wallpaper importiert werden.' : 'This file could not be imported as a wallpaper.')
      else if (type === 'preview') setActionError(de ? 'Die Live-Vorschau konnte nicht abgespielt werden.' : 'Could not play the live preview.')
      else if (type === 'install') setActionError(de ? 'Der Workshop-Eintrag konnte nicht geöffnet werden.' : 'Could not open the Workshop item.')
      else if (type === 'favorite') setActionError(de ? 'Die Favoriten konnten nicht gespeichert werden.' : 'Could not save your favorites.')
      else if (type === 'stop') setActionError(de ? 'Das Wallpaper konnte nicht gestoppt werden.' : 'Could not stop the wallpaper.')
      else if (type === 'remove') setActionError(de ? 'Der Download konnte nicht gelöscht werden.' : 'Could not delete the download.')
      else if (type === 'performance') setActionError(de ? 'Die Performance-Einstellungen konnten nicht gespeichert werden.' : 'Could not save the performance settings.')
      else setActionError(de ? 'Der Desktop-Hintergrund konnte nicht geändert werden.' : 'The desktop wallpaper could not be changed.')
    } finally { if (current()) setAction(undefined) }
  }
  const apply = (item: LocalWallpaper, still = false) => {
    setPreview(undefined)
    void run('apply', async current => { const result = await api.apply(item.id, display, still); if (current()) setState(result) })
  }
  const applyLive = (item: LiveWallpaperEntry) => void run('apply', async current => {
    const result = await api.applyLive(item.page, display)
    if (current()) setState(result)
  })
  const changeFavorite = (item: LiveWallpaperEntry, favorite: boolean) => void run('favorite', async current => {
    const result = await api.setLiveFavorite(item, favorite)
    if (current()) setState(result)
  })
  const importFile = () => void run('import', async () => {
    const item = await api.import()
    if (!item || !mounted.current) return
    setTab('local')
    setLocalPage(1)
    setLocalSearch('')
    await refreshLocal()
    if (mounted.current) setPreview(item)
  })
  const install = (id: string) => void run('install', async () => { await api.install(id) })
  const download = (page: string) => {
    setActionError(undefined)
    void api.downloadLive(page).catch(() => {
      if (mounted.current) setActionError(de ? 'Das Wallpaper konnte nicht heruntergeladen werden.' : 'Could not download the wallpaper.')
    })
  }
  const remove = (page: string) => void run('remove', async current => {
    const result = await api.deleteLiveDownload(page)
    if (!current()) return
    setState(result)
    setPreview(item => item && 'downloadedFrom' in item && item.downloadedFrom === page ? undefined : item)
  })
  const reveal = (id: string) => {
    setActionError(undefined)
    void api.reveal(id).catch(() => {
      if (mounted.current) setActionError(de ? 'Der Speicherort konnte nicht geöffnet werden.' : 'Could not open the file location.')
    })
  }
  const updatePerformance = (settings: Partial<WallpaperPerformance>) => void run('performance', async current => {
    const result = await api.setPerformance(settings)
    if (current()) setState(result)
  })

  const installProgress = new Map((state?.installs ?? []).map(job => [job.id, job]))
  const downloads = new Map((state?.liveDownloads ?? []).flatMap(item => item.downloadedFrom ? [[item.downloadedFrom, item] as const] : []))
  const files = new Map(local.filter(item => !item.downloadedFrom).map(item => [item.id, item]))
  for (const item of downloads.values()) files.set(item.id, item)
  for (const job of installProgress.values()) if (job.phase === 'installed') files.set(job.wallpaper.id, job.wallpaper)
  const installed = new Map([...files.values()].flatMap(item => item.workshopId ? [[item.workshopId, item] as const] : []))
  const query = localSearch.trim().toLocaleLowerCase(de ? 'de' : 'en')
  const localItems = [...files.values()].filter(item => !query || item.title.toLocaleLowerCase(de ? 'de' : 'en').includes(query))
  const lastLocalPage = Math.max(1, Math.ceil(localItems.length / 30))
  const currentLocalPage = Math.min(localPage, lastLocalPage)
  const favorites = (state?.liveFavorites ?? []).filter(item => item.provider === onlineProvider)
  const sourceDownloads = onlineProvider
    ? [...downloads].filter(([page]) => liveWallpaperProviderForPage(page) === onlineProvider).map(([, item]) => item) : []
  const favoritePages = new Set(favorites.map(item => item.page))
  const savedView = onlineProvider && liveView !== 'catalog' ? liveView : undefined
  const savedTerm = savedView ? savedSearch[savedView].trim().toLocaleLowerCase(de ? 'de' : 'en') : ''
  const items: GalleryWallpaper[] = savedView
    ? (savedView === 'favorites' ? favorites : sourceDownloads).filter(item => item.title.toLocaleLowerCase(de ? 'de' : 'en').includes(savedTerm))
    : onlineProvider ? liveCatalog?.items ?? []
    : tab === 'workshop' ? catalog?.items ?? [] : localItems.slice((currentLocalPage - 1) * 30, currentLocalPage * 30)
  const isLoading = savedView ? !state : onlineProvider ? liveLoading : tab === 'workshop' ? loading : localLoading
  const failure = !savedView && (onlineProvider ? liveError : tab === 'workshop' ? catalogError : localError)
  const page = onlineProvider ? liveFilters.page : tab === 'workshop' ? catalog?.page ?? filters.page : currentLocalPage
  const lastPage = onlineProvider ? page + Number(liveCatalog?.hasNext === true) : tab === 'workshop' ? catalog?.lastPage ?? 1 : lastLocalPage
  const goToPage = (next: number) => onlineProvider ? changeLiveFilters({ page: next }) : tab === 'workshop' ? changeFilters({ page: next }) : setLocalPage(next)
  const localFor = (item: GalleryWallpaper) => {
    if ('provider' in item) return downloads.get(item.page) ?? (liveDetails?.page === item.page ? liveDetails.item ?? undefined : undefined)
    if ('playable' in item && item.downloadedFrom) return downloads.get(item.downloadedFrom)
    return 'tags' in item ? installed.get(item.id) : item
  }
  const starting = action === 'apply' || !!assignment?.starting
  const performance = state?.performance ?? defaultWallpaperPerformance
  const gameStatus = performance.gameBehavior === 'hide'
    ? (de ? 'Während des Spiels ausgeblendet' : 'Hidden while gaming')
    : (de ? 'Während des Spiels pausiert' : 'Paused while gaming')
  const performanceLabel = de ? 'Wallpaper-Performance' : 'Wallpaper performance'
  const stopLabel = action === 'stop' ? (de ? 'Wird gestoppt …' : 'Stopping…')
    : starting && !assignment?.selected ? (de ? 'Abbrechen' : 'Cancel') : (de ? 'Wallpaper stoppen' : 'Stop wallpaper')

  return <div className="wallpaper-gallery">
    <div>
    <div className="wallpaper-player-row">
      <Monitor size={17} />
      <div>
        <strong>{assignment?.selected?.title || (de ? 'Desktop-Hintergrund' : 'Desktop wallpaper')}</strong>
        <small role="status">{starting ? (de ? 'Wallpaper wird geladen …' : 'Loading wallpaper…')
          : assignment?.desktopError ? (de ? 'Wiedergabe unterbrochen' : 'Playback interrupted')
          : assignment?.pauseReason === 'focus' ? (de ? 'Pausiert · App im Vordergrund' : 'Paused · app in foreground')
          : assignment?.pauseReason === 'game' ? gameStatus
          : assignment?.selected ? (de ? 'Aktiv' : 'Active')
          : (de ? 'Für diesen Monitor ist kein Wallpaper aktiv.' : 'No wallpaper is active on this display.')}</small>
      </div>
      <Select aria-label={de ? 'Zielmonitor' : 'Target monitor'} value={display} onChange={event => setDisplay(event.target.value)} disabled={!displays.length || !!action}>
        {!displays.length && <option value="primary">{de ? 'Hauptmonitor' : 'Primary display'}</option>}
        {displays.map((monitor, index) => {
          const name = monitor.primary ? (de ? 'Hauptmonitor' : 'Primary display') : `${index + 1} · ${monitor.label}`
          const title = state?.assignments?.find(item => item.display === monitor.id)?.selected?.title
          return <option key={monitor.id} value={monitor.id}>{title ? `${name} — ${title}` : name}</option>
        })}
      </Select>
      <button className="appearance-action wallpaper-performance-trigger" type="button" aria-expanded={performanceOpen}
        aria-controls={performancePanel} aria-label={performanceLabel} title={performanceLabel}
        onClick={() => setPerformanceOpen(value => !value)}><Settings size={16} aria-hidden="true" /></button>
      {(assignment?.selected || starting || action === 'stop') && <button className="appearance-action wallpaper-stop" type="button"
        disabled={action === 'stop' || (!!action && action !== 'apply')}
        onClick={() => void run('stop', async current => { const result = await api.stop(display); if (current()) setState(result) })}>
        <Square size={11} aria-hidden="true" />{stopLabel}
      </button>}
    </div>
    <SmoothCollapse open={performanceOpen} className="wallpaper-performance">
      <section id={performancePanel} aria-label={performanceLabel}>
        <div className="wallpaper-performance-row">
          <div>
            <strong id={fpsLabel}>{de ? 'Maximale FPS' : 'Maximum FPS'}</strong>
            <small>{de ? 'Begrenzt die sichtbare Bildrate bei Videos und Szenen.' : 'Limits the displayed frame rate of videos and scenes.'}</small>
          </div>
          <Select aria-labelledby={fpsLabel} value={String(performance.maxFps)} disabled={!state || !!action} onChange={event => {
            const fps = wallpaperFrameRates.find(value => String(value) === event.target.value)
            if (fps !== undefined) updatePerformance({ maxFps: fps })
          }}>
            {wallpaperFrameRates.map(fps => <option key={fps} value={fps}>{fps ? `${fps} FPS` : (de ? 'Standard' : 'Default')}</option>)}
          </Select>
        </div>
        <div className="wallpaper-performance-row">
          <div>
            <strong id={gameBehaviorLabel}>{de ? 'Während des Spiels' : 'While gaming'}</strong>
            <small>{de ? 'Nach dem Spiel läuft das Wallpaper automatisch weiter.' : 'The wallpaper resumes automatically after the game closes.'}</small>
          </div>
          <Select aria-labelledby={gameBehaviorLabel} value={performance.gameBehavior} disabled={!state || !!action} onChange={event => {
            const gameBehavior = event.target.value
            if (gameBehavior === 'pause' || gameBehavior === 'hide') updatePerformance({ gameBehavior })
          }}>
            <option value="pause">{de ? 'Pausieren (Standbild)' : 'Pause on last frame'}</option>
            <option value="hide">{de ? 'Wallpaper ausblenden' : 'Hide wallpaper'}</option>
          </Select>
        </div>
        <div className="wallpaper-performance-row">
          <div>
            <strong id={focusLabel}>{de ? 'Nur bei Desktop-Fokus abspielen' : 'Play only with desktop focus'}</strong>
            <small id={focusDescription}>{de ? 'Pausiert, sobald Eclipse oder eine andere App im Vordergrund ist.' : 'Pauses when Eclipse or another app is in the foreground.'}</small>
          </div>
          <button type="button" className="appearance-switch" role="switch" aria-labelledby={focusLabel} aria-describedby={focusDescription}
            aria-checked={performance.pauseWhenUnfocused} disabled={!state || !!action}
            onClick={() => updatePerformance({ pauseWhenUnfocused: !performance.pauseWhenUnfocused })}><span aria-hidden="true" /></button>
        </div>
        {state?.focusUnavailable && <p className="wallpaper-notice" role="status">{de ? 'Windows-Desktop-Fokus ist gerade nicht verfügbar.' : 'Windows desktop focus is currently unavailable.'}</p>}
      </section>
    </SmoothCollapse>
    </div>
    {actionError && <p className="wallpaper-notice" role="alert">{actionError}</p>}
    {state?.steamAppMissing && (tab === 'workshop' || (tab === 'local' && files.size === 0)) && <div className="wallpaper-empty" role="status">
      <span>{steamSetupMessage(de)}</span>
      <button className="appearance-action" type="button" onClick={openSteamSetup}><ExternalLink size={13} />{de ? 'Steam-Setup öffnen' : 'Open Steam setup'}</button>
    </div>}
    {action === 'preview' && <p className="wallpaper-notice" role="status">{de ? 'Vorschau wird geladen …' : 'Loading preview…'}</p>}
    <div className="wallpaper-toolbar">
      <div className="wallpaper-tabs" aria-label={de ? 'Quelle' : 'Source'}>
        {(Object.keys(liveWallpaperProviders) as LiveWallpaperProvider[]).map(provider => <button key={provider}
          type="button" aria-pressed={tab === provider} onClick={() => showSource(provider)}>{liveWallpaperProviders[provider].name}</button>)}
        <button type="button" aria-pressed={tab === 'workshop'} onClick={() => setTab('workshop')}>Workshop</button>
        <button type="button" aria-pressed={tab === 'local'} onClick={() => { setTab('local'); void refreshLocal(tab !== 'local') }}>{de ? 'Lokal' : 'Local'}</button>
      </div>
      {onlineProvider && <button className="appearance-action" type="button" title={de ? 'Wallsflow im Browser öffnen' : 'Open Wallsflow in browser'}
        onClick={() => void window.electronAPI?.openUrl('https://wallsflow.com/')}><ExternalLink size={13} aria-hidden="true" />Wallsflow</button>}
      <button className="appearance-action" type="button" disabled={!!action} onClick={importFile}><Plus size={14} />{de ? 'Importieren' : 'Import'}</button>
      {!savedView && <button className="appearance-action" type="button" disabled={isLoading}
        aria-label={de ? 'Aktualisieren' : 'Refresh'} title={de ? 'Aktualisieren' : 'Refresh'}
        onClick={() => tab === 'local' ? void refreshLocal(true) : setReload(value => value + 1)}><RefreshCw size={14} /></button>}
    </div>
    <div className="wallpaper-filters">
      {onlineProvider && <>
        <button className="appearance-action wallpaper-favorites-filter" type="button"
          aria-pressed={liveView === 'favorites'} onClick={() => setLiveView(view => view === 'favorites' ? 'catalog' : 'favorites')}>
          <Heart size={14} aria-hidden="true" />{de ? 'Favoriten' : 'Favorites'}{favorites.length > 0 && <span>{favorites.length}</span>}
        </button>
        <button className="appearance-action wallpaper-installed-filter" type="button"
          aria-pressed={liveView === 'installed'} onClick={() => setLiveView(view => view === 'installed' ? 'catalog' : 'installed')}>
          <Download size={14} aria-hidden="true" />{de ? 'Installiert' : 'Installed'}{sourceDownloads.length > 0 && <span>{sourceDownloads.length}</span>}
        </button>
      </>}
      <label className="wallpaper-search"><Search size={15} /><input type="search" maxLength={100}
        aria-label={de ? 'Wallpaper suchen' : 'Search wallpapers'} placeholder={de ? 'Wallpaper suchen' : 'Search wallpapers'}
        value={savedView ? savedSearch[savedView] : onlineProvider ? liveFilters.search : tab === 'workshop' ? filters.search : localSearch}
        onChange={event => {
          const search = event.target.value
          if (savedView) setSavedSearch(current => ({ ...current, [savedView]: search }))
          else if (onlineProvider) changeLiveFilters({ search, ...(search.trim() && { category: '' }) })
          else if (tab === 'workshop') changeFilters({ search: event.target.value })
          else { setLocalSearch(event.target.value); setLocalPage(1) }
        }} /></label>
      {onlineProvider && !savedView && <Select aria-label={de ? 'Kategorie' : 'Category'} value={liveFilters.category}
        onChange={event => changeLiveFilters({ category: event.target.value, search: '' })}>
        <option value="">{de ? 'Alle Kategorien' : 'All categories'}</option>
        {liveWallpaperCategories.map(([id, german, english]) => <option key={id} value={id}>{de ? german : english}</option>)}
      </Select>}
      {tab === 'workshop' && <>
        <Select aria-label={de ? 'Wallpaper-Typ' : 'Wallpaper type'} value={filters.kind} onChange={event => changeFilters({ kind: event.target.value as WorkshopWallpaperQuery['kind'] })}>
          <option value="all">{de ? 'Alle Typen' : 'All types'}</option><option value="video">Video</option><option value="web">Web</option><option value="scene">{de ? 'Szenen' : 'Scenes'}</option>
        </Select>
        <Select aria-label="Genre" value={filters.genre} onChange={event => changeFilters({ genre: event.target.value })}>
          <option value="">{de ? 'Alle Genres' : 'All genres'}</option>{wallpaperGenres.map(genre => <option key={genre} value={genre}>{de ? categoryDe[genre] || genre : genre}</option>)}
        </Select>
        <Select aria-label={de ? 'Sortierung' : 'Sort'} value={filters.sort} onChange={event => changeFilters({ sort: event.target.value as WorkshopWallpaperQuery['sort'] })}>
          <option value="trend">{de ? 'Beliebt' : 'Popular'}</option><option value="mostrecent">{de ? 'Neueste' : 'Newest'}</option>
        </Select>
      </>}
    </div>
    {failure ? <div className="wallpaper-empty" role="alert">
      <span>{de ? 'Die Wallpaper konnten nicht geladen werden.' : 'Could not load wallpapers.'}</span>
      {tab === 'workshop' && <button className="appearance-action" type="button" onClick={() => void window.electronAPI?.openUrl(wallpaperWorkshopUrl)}><ExternalLink size={13} />{de ? 'Steam-Workshop öffnen' : 'Open Steam Workshop'}</button>}
      {onlineProvider && <button className="appearance-action" type="button" onClick={() => void window.electronAPI?.openUrl(liveWallpaperProviders[onlineProvider].origin)}><ExternalLink size={13} />{de ? 'Website öffnen' : 'Open website'}</button>}
    </div> : isLoading ? <div className="wallpaper-grid" role="status" aria-label={de ? 'Wallpaper werden geladen' : 'Loading wallpapers'}>
      {Array.from({ length: 6 }, (_, index) => <div className="wallpaper-cover" key={index}><CoverLoading /></div>)}
    </div> : items.length ? <div className="wallpaper-grid">
      {items.map(item => {
        const liveEntry: LiveWallpaperEntry | undefined = 'provider' in item ? item
          : savedView === 'installed' && onlineProvider && 'playable' in item && item.downloadedFrom
            ? { provider: onlineProvider, kind: 'video', id: item.id, page: item.downloadedFrom, title: item.title, preview: item.preview, resolution: item.resolution } : undefined
        const available = liveEntry ? undefined : localFor(item)
        const downloaded = liveEntry ? downloads.get(liveEntry.page) : available?.downloadedFrom ? available : undefined
        const activeId = assignment?.selected?.id
        const equipped = !!activeId && (activeId === available?.id || activeId === downloaded?.id || activeId === liveEntry?.id)
        const favorite = !!liveEntry && favoritePages.has(liveEntry.page)
        const openPreview = () => { setActionError(undefined); setPreview(item) }
        return <article key={item.id} className="wallpaper-card">
          <button type="button" className="wallpaper-card-open" disabled={!!liveEntry && !!action}
            aria-label={liveEntry ? (de ? `${item.title} als Hintergrund anwenden` : `Apply ${item.title} as wallpaper`) : undefined}
            onClick={() => liveEntry ? applyLive(liveEntry) : openPreview()}>
            <WallpaperImage key={item.preview} src={item.preview} />
            <span className="wallpaper-card-title">{item.title}</span>
            <span className="wallpaper-card-meta">
              {'resolution' in item && item.resolution ? item.resolution : labels[item.kind][de ? 0 : 1]}
              {equipped ? <small>{de ? 'Aktiv' : 'Active'}</small> : downloaded ? <small>{downloaded.originalFormat === 'mlw' ? 'MLW' : 'Offline'}</small>
                : available && <small>{de ? 'Installiert' : 'Installed'}</small>}
            </span>
          </button>
          <div className="wallpaper-card-action">
            {liveEntry && <>
              <button className="appearance-action" type="button" disabled={!!action} onClick={openPreview}>{de ? 'Vorschau' : 'Preview'}</button>
              <button className="appearance-action wallpaper-favorite-button" type="button" aria-pressed={favorite} disabled={!!action}
                aria-label={de ? `${item.title} in Favoriten` : `${item.title} in favorites`}
                title={favorite ? (de ? 'Aus Favoriten entfernen' : 'Remove from favorites') : (de ? 'Zu Favoriten hinzufügen' : 'Add to favorites')}
                onClick={() => changeFavorite(liveEntry, !favorite)}><Heart size={14} aria-hidden="true" /></button>
            </>}
            {!liveEntry && !available && <WorkshopInstallButton de={de} disabled={!!action} progress={installProgress.get(item.id)}
              install={() => { setPreview(item); install(item.id) }} />}
            {available && !equipped && (available.playable || available.still) && <button className="appearance-action" type="button"
              disabled={!!action} onClick={() => apply(available, !available.playable)}>
              <Monitor size={13} aria-hidden="true" />{available.playable ? (de ? 'Anwenden' : 'Apply') : (de ? 'Standbild' : 'Still image')}
            </button>}
          </div>
        </article>
      })}
    </div> : <div className="wallpaper-empty">{savedView === 'favorites' && !savedTerm
      ? (de ? 'Mit dem Herz markierte Wallpaper erscheinen hier.' : 'Wallpapers you mark with the heart appear here.')
      : savedView === 'installed' && !savedTerm
      ? (de ? 'Hier erscheinen die Downloads aus diesem Katalog.' : 'Downloads from this catalog appear here.')
      : tab === 'local' && !query
      ? (de ? 'Hier erscheinen Downloads und importierte Dateien.' : 'Downloads and imported files appear here.')
      : (de ? 'Keine passenden Wallpaper gefunden.' : 'No matching wallpapers found.')}</div>}
    {!savedView && !isLoading && !failure && items.length > 0 && lastPage > 1 && <div className="wallpaper-pagination">
      <button className="appearance-action" type="button" disabled={page <= 1} onClick={() => goToPage(page - 1)} aria-label={de ? 'Vorherige Seite' : 'Previous page'}><ChevronLeft size={16} /></button>
      <span>{onlineProvider ? (de ? `Seite ${page}` : `Page ${page}`) : `${page.toLocaleString(de ? 'de' : 'en')} / ${lastPage.toLocaleString(de ? 'de' : 'en')}`}</span>
      <button className="appearance-action" type="button" disabled={page >= lastPage} onClick={() => goToPage(page + 1)} aria-label={de ? 'Nächste Seite' : 'Next page'}><ChevronRight size={16} /></button>
    </div>}
    {preview && <WallpaperPreview key={preview.id} item={preview} local={localFor(preview)} progress={installProgress.get(preview.id)}
      streamLoading={!!streamPage && liveDetails?.page !== streamPage}
      downloading={!!previewPage && !!state?.liveDownloading?.includes(previewPage)}
      de={de} busy={!!action} error={actionError} install={install} download={download} remove={remove} reveal={reveal}
      onClose={() => setPreview(undefined)} apply={apply} play={item => { setPreview(undefined); void run('preview', () => api.preview(item.id)) }} />}
  </div>
}

