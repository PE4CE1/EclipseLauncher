export type WallpaperKind = 'video' | 'image' | 'web' | 'scene' | 'application' | 'unknown'

export interface WorkshopWallpaper {
  id: string
  title: string
  kind: WallpaperKind
  preview?: string
  description?: string
  tags: string[]
}

export interface WorkshopWallpaperQuery {
  search: string
  kind: 'all' | 'video' | 'web' | 'scene'
  genre: string
  sort: 'trend' | 'mostrecent'
  page: number
  language: 'de' | 'en'
}

export interface WorkshopWallpaperPage {
  items: WorkshopWallpaper[]
  page: number
  lastPage: number
  total: number
}

export interface LocalWallpaper {
  id: string
  workshopId?: string
  title: string
  kind: WallpaperKind
  preview?: string
  previewVideo?: string
  filePath?: string
  downloadedFrom?: string
  previewCopy?: boolean
  originalFormat?: 'mlw'
  resolution?: string
  playable: boolean
  still: boolean
}

export interface WallpaperAssignment {
  selected?: LocalWallpaper
  display: string
  paused: boolean
  pauseReason?: 'game' | 'focus'
  starting: boolean
  desktopError: boolean
}

export interface WallpaperState extends WallpaperAssignment {
  assignments: WallpaperAssignment[]
  displays: { id: string; label: string; primary: boolean }[]
  focusUnavailable?: boolean
  performance: WallpaperPerformance
  steamAppMissing?: boolean
  installs: WorkshopWallpaperInstall[]
  liveFavorites: LiveWallpaperEntry[]
  liveDownloads: LocalWallpaper[]
  liveDownloading: string[]
}

export type WorkshopWallpaperInstall =
  | { id: string; phase: 'waiting' | 'downloading' | 'steam-app-missing' | 'timed-out' }
  | { id: string; phase: 'installed'; wallpaper: LocalWallpaper }

export interface WallpaperApi {
  liveCatalog(query: LiveWallpaperQuery): Promise<LiveWallpaperPage>
  liveDetails(page: string): Promise<LocalWallpaper | null>
  applyLive(page: string, display: string): Promise<WallpaperState>
  setLiveFavorite(item: LiveWallpaperEntry, favorite: boolean): Promise<WallpaperState>
  downloadLive(page: string): Promise<WallpaperState>
  deleteLiveDownload(page: string): Promise<WallpaperState>
  catalog(query: WorkshopWallpaperQuery): Promise<WorkshopWallpaperPage>
  install(id: string): Promise<WorkshopWallpaperInstall>
  local(refresh?: boolean): Promise<LocalWallpaper[]>
  import(): Promise<LocalWallpaper | null>
  state(): Promise<WallpaperState>
  preview(id: string): Promise<void>
  reveal(id: string): Promise<void>
  apply(id: string, display: string, still: boolean): Promise<WallpaperState>
  stop(display?: string): Promise<WallpaperState>
  setPerformance(settings: Partial<WallpaperPerformance>): Promise<WallpaperState>
  subscribe(listener: (state: WallpaperState) => void): () => void
}

export const wallpaperFrameRates = [0, 15, 24, 30, 45, 60] as const
export interface WallpaperPerformance {
  maxFps: typeof wallpaperFrameRates[number]
  pauseWhenUnfocused: boolean
  gameBehavior: 'pause' | 'hide'
}
export const defaultWallpaperPerformance: WallpaperPerformance = { maxFps: 0, pauseWhenUnfocused: false, gameBehavior: 'pause' }

export const liveWallpaperProviders = {
  motionbgs: { name: 'MotionBGS', origin: 'https://motionbgs.com' },
  desktophut: { name: 'DesktopHut', origin: 'https://www.desktophut.com' },
} as const
export type LiveWallpaperProvider = keyof typeof liveWallpaperProviders
export function liveWallpaperProviderForPage(page: string) {
  return (Object.keys(liveWallpaperProviders) as LiveWallpaperProvider[]).find(provider =>
    page.startsWith(liveWallpaperProviders[provider].origin + '/'))
}
export interface LiveWallpaperQuery { provider: LiveWallpaperProvider; search: string; category: string; page: number }
export interface LiveWallpaperEntry { provider: LiveWallpaperProvider; id: string; page: string; title: string; kind: 'video'; preview?: string; resolution?: string }
export interface LiveWallpaperPage { items: LiveWallpaperEntry[]; page: number; hasNext: boolean }
export const liveWallpaperCategories = [
  ['4k', '4K', '4K'],
  ['anime', 'Anime', 'Anime'], ['games', 'Spiele', 'Games'], ['nature', 'Natur', 'Nature'],
  ['cars', 'Autos', 'Cars'], ['space', 'Weltraum', 'Space'], ['fantasy', 'Fantasy', 'Fantasy'],
  ['animals', 'Tiere', 'Animals'], ['movies', 'Film & TV', 'Movies & TV'], ['horror', 'Horror', 'Horror'],
] as const

export const wallpaperGenres = ['Abstract', 'Animal', 'Anime', 'Cartoon', 'CGI', 'Cyberpunk', 'Fantasy', 'Game',
  'Landscape', 'Medieval', 'Memes', 'Music', 'Nature', 'Pixel art', 'Relaxing', 'Retro', 'Sci-Fi', 'Sports', 'Technology', 'Television', 'Vehicle'] as const
export const wallpaperWorkshopUrl = 'https://steamcommunity.com/workshop/browse/?appid=431960'
export const wallpaperEngineSteamInstall = 'steam://install/431960'
export const wallpaperEngineSteamStore = 'https://store.steampowered.com/app/431960/Wallpaper_Engine/'
