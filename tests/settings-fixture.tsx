import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SettingsView } from '../src/components/settings/SettingsView'
import { ClipsModeSettings } from '../src/components/clips/ClipsModeSettings'
import { BigPictureHost } from '../src/components/big-picture/BigPictureHost'
import { TitleBar } from '../src/components/layout/TitleBar'
import { TopBar } from '../src/components/layout/TopBar'
import { AppTheme } from '../src/components/layout/AppTheme'
import { AppAppearance } from '../src/components/layout/AppAppearance'
import { Sidebar } from '../src/components/layout/Sidebar'
import { ClipsModeSidebar } from '../src/components/clips/ClipsModeSidebar'
import { LauncherAtmosphere } from '../src/components/layout/LauncherAtmosphere'
import { Notification } from '../src/components/shared/ToastNotification'
import { useGameStore } from '../src/store/gameStore'
import { useSourceStore } from '../src/store/sourceStore'
import { useClipStore } from '../src/store/clipStore'
import { initClipEngine, startReplayBuffer, stopReplayBuffer } from '../src/services/clipEngine'
import { fixtureCaptureStarts, liveFixtureTracks } from './clip-capture-fixture'
import { useUIStore } from '../src/store/uiStore'
import { useThemeStore } from '../src/store/themeStore'
import type { DownloadSource, FetchSourceResult } from '../src/types/source'
import type { SpicetifyResult } from '../src/types/spicetify'
import type { EquicordStatus } from '../src/types/equicord'
import type { AppSettings, EclipseClip } from '../src/types/game'
import { normalizeFriendsPresentation } from '../src/types/appearance'
import { DEFAULT_SCREENSHOT_HOTKEY, type EclipseScreenshot } from '../src/types/screenshot'
import { chatFixture } from './friends-social-fixture'
import webStoreThemes from '../themes/index.json'
import '../src/index.css'
import '../src/builtin-themes.css'

const bigPictureFixture = new URLSearchParams(location.search).has('bigPicture')
const clipsFixture = new URLSearchParams(location.search).has('clips')
const appearanceFixture = new URLSearchParams(location.search).has('appearance')
const sidebarFixture = new URLSearchParams(location.search).has('sidebar')
const webStoreFixture = new URLSearchParams(location.search).has('web-store-themes')
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const pictureCommands: { fullscreen: boolean[]; launched: string[]; links: string[] } = { fullscreen: [], launched: [], links: [] }
let pictures: EclipseScreenshot[] = []
let pictureClips: EclipseClip[] = []
let padAxes = [0, 0, 0, 0], padButtons: number[] = []
let chatOpen: ((peer: string) => void) | undefined
let openFriendsDrawer: (() => void) | undefined
let popupOpens = 0
let fullscreenChanged: ((success: boolean) => void) | undefined
if (bigPictureFixture) Object.defineProperty(navigator, 'getGamepads', { value: () => [{
  connected: true, mapping: 'standard', index: 0, axes: padAxes,
  buttons: Array.from({ length: 16 }, (_, index) => ({ pressed: padButtons.includes(index) })),
}] })

const driveFixture = [
  { deviceId:'C:',volumeName:'Windows',totalBytes:1024**4,freeBytes:36*1024**3,usedBytes:988*1024**3,usedPercentage:96.5 },
  { deviceId:'D:',volumeName:'Games',totalBytes:512*1024**3,freeBytes:92*1024**3,usedBytes:420*1024**3,usedPercentage:82 },
  { deviceId:'F:',volumeName:'Library',totalBytes:2*1024**4,freeBytes:1.3*1024**4,usedBytes:.7*1024**4,usedPercentage:35 },
]
const gameFixture = ['DCS World Steam Edition','War Thunder','Overwatch','Pavlov VR','Rocket League'].map((name,i) => ({ id:'fixture-'+i,name,platform:'steam' as const,drive:i===0?'F:':'D:',installPath:`D:\\SteamLibrary\\${name}`,sizeBytes:[241.8,86.8,77.3,71.5,28.6][i]*1024**3,sizeFormatted:[241.8,86.8,77.3,71.5,28.6][i]+' GB',iconUrl:'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="${['#3d4b55','#564738','#56504f','#354c4d','#40576b'][i]}"/><path d="M0 180L150 30L320 180" fill="#ffffff20"/><text x="20" y="130" fill="#fff" font-family="Arial" font-size="26">${name.split(' ').slice(0,2).join(' ')}</text></svg>`) }))
useGameStore.setState({ installedGames: gameFixture })
useSourceStore.setState({ sources:['SteamGG','No-Intro',"Shisui’s source",'Kazumi','RuTracker & Rutor','freetp by hydrasources.su'].map((name,i) => ({ name,url:`https://example.com/catalogs/${['steamgg','no-intro','shisui','kazumi','rutor','freetp'][i]}.json`,status:'up_to_date' as const,optionsCount:[6732,20051,25627,2060,67782,3146][i],data:[],lastUpdated:Date.now() })) })
const writes: unknown[] = []
const pluginCalls: string[] = []
const equicordCalls: string[] = []
let equicordStatus: EquicordStatus = { state: 'available', branch: 'stable' }
let pluginResult: SpicetifyResult = { success: false, errorCode: 'permissions', exitCode: 1, details: 'Access is denied' }
let finishPlugin: ((result: SpicetifyResult) => void) | undefined
const clipWrites: unknown[] = []
const sourceFetches: string[] = []
let sourceResult: FetchSourceResult = { success: false, error: 'HTTP 403' }
let failNext = false
let screenshotShortcut = DEFAULT_SCREENSHOT_HOTKEY
Object.assign(window, { electronAPI: {
  spicetify: {
    getStatus: async () => ({isSpotifyInstalled:true,isSpicetifyInstalled:true,version:'2.46.7',hasMarketplace:true,isInstalling:false}),
    upgrade: () => { pluginCalls.push('upgrade'); return new Promise<SpicetifyResult>(resolve => { finishPlugin=resolve }) },
    restore: async () => ({success:true}),install: async () => ({success:true}),openFolder: async () => ({success:true}),
    onLog: () => () => {},onStatus: () => () => {},
  },
  equicord: {
    getStatus: async () => equicordStatus,
    install: async () => { equicordCalls.push('install'); equicordStatus = { state: 'installed', branch: 'stable' }; return { success: true } },
    repair: async () => { equicordCalls.push('repair'); return { success: true } },
    uninstall: async () => { equicordCalls.push('uninstall'); equicordStatus = { state: 'available', branch: 'stable' }; return { success: true } },
  },
  getAutoLaunchStatus: async () => ({ supported: true, registered: useGameStore.getState().settings.startOnBoot !== false, enabled: useGameStore.getState().settings.startOnBoot !== false, blocked: false, minimized: useGameStore.getState().settings.startMinimized === true }),
  openStartupSettings: async () => {},
  fetchAndCacheSource: async (url: string) => { sourceFetches.push(url); return sourceResult },
  setSettings: async (patch: Partial<AppSettings>) => {
    writes.push(patch)
    if (failNext) { failNext = false; return { success: false } }
    if (patch.screenshotHotkey !== undefined) screenshotShortcut = patch.screenshotHotkey
    return { success: true }
  },
  setAutoLaunch: async () => true,
  getDefaultDownloadPath: async () => 'D:\\Eclipse\\Downloads',
  detectInstalledVpns: async () => [], getVpnStatus: async () => ({ isConnected: false }),
  getFpsAccess: async () => ({ supported: false, ready: false, status: 'idle' }),
  getOverlayState: async () => ({ visible: false, activeWidgets: [] }),
  desktopPet: { dock: async () => {} },
  setBigPictureFullscreen: async (enabled: boolean) => {
    pictureCommands.fullscreen.push(enabled)
    return bigPictureFixture ? new Promise<boolean>(resolve => { fullscreenChanged = resolve }) : true
  },
  launchGame: async (target: string) => { pictureCommands.launched.push(target); return { success: true } },
  openUrl: async (url: string) => { pictureCommands.links.push(url); return true },
  openFriendsWindow: async () => {
    if (normalizeFriendsPresentation(useGameStore.getState().settings.friendsPresentation) === 'drawer') openFriendsDrawer?.()
    else popupOpens++
  },
  onOpenFriendsDrawer: (listener: () => void) => {
    openFriendsDrawer = listener
    return () => { if (openFriendsDrawer === listener) openFriendsDrawer = undefined }
  },
  chatNotifications: {
    onOpen: (listener: (peer: string) => void) => { chatOpen = listener; return () => { if (chatOpen === listener) chatOpen = undefined } },
    open: async (peer: string) => { chatOpen?.(peer) }, pending: async () => null, setContext: () => {}, onMuted: () => () => {},
  },
  minimizeWindow: () => {},
  maximizeWindow: () => {},
  closeWindow: () => {},
  listScreenshots: async () => pictures,
  getScreenshotShortcut: async () => screenshotShortcut,
  nativeMicrophone: { list: async () => ({ supported: true, inputs: [{deviceId:'fixture-mic-a',label:'Microphone (Fixture USB)',default:true},{deviceId:'fixture-mic-b',label:'Stream Mix (Fixture Virtual Audio)',default:false}] }) },
  storage: { getDrives: async () => driveFixture, getGameSizes: async () => gameFixture },
  clips: { listClips: async () => pictureClips, saveSettings: async (patch: unknown) => { clipWrites.push(patch); return patch }, getActiveGame: async () => null },
} })
useGameStore.getState().updateSettings({ language: 'en', welcomeCompleted: true, downloadPath: 'D:\\Eclipse\\Downloads', steamProfileUrl: 'https://steamcommunity.com/id/player', friendCode: 'ECL-DEMO', accountRecoveryReady: false })
useUIStore.getState().setActiveSettingsTab('general')
if (appearanceFixture || clipsFixture || bigPictureFixture) {
  useGameStore.getState().updateSettings({ userUid: 'my-uid',
    eclipseFriends: [
      { id: 'bp-friend', username: 'Nova', status: 'ingame', currentGame: 'Rocket League', lastSeen: Date.now(), friendCode: 'ECL-BPNOVA' },
      { id: 'bp-private', username: 'Robin', status: 'offline', lastSeen: Date.now() - 7_200_000 },
    ],
  })
}
if (bigPictureFixture) {
  useGameStore.getState().setInstalledGames(['VALORANT', 'Fortnite', 'League of Legends', 'Roblox'].map((name, index) => ({
    ...gameFixture[index], name, iconUrl: undefined, platform: 'custom', launchUrl: `C:\\Fixture\\game-${index}.exe`, installed: true,
    lastPlayed: Date.now() - (index + 1) * 3600_000, playTimeMinutes: 155 - 20 * index,
  })))
  useGameStore.setState({
    favoriteIds: ['fixture-1'],
    library: [{ id: 'steam-3240220', steamId: 3240220, name: 'Grand Theft Auto V Enhanced', platform: 'steam', installed: false, addedAt: Date.now(),
      coverImage: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="600"><rect width="2400" height="600" fill="#544047"/></svg>') }],
  })
  const offer = { steamId: 29333, name: 'Fixture Store Game', priceFormatted: '15,99 €', initialPriceFormatted: '31,99 €', discountPercent: 50 }
  queryClient.setQueryData(['steam', 'home-discovery', 'v2', 'en'], { sellers: [offer], releases: [offer], upcoming: [], specials: [offer] })
  queryClient.setQueryData(['steam', 'detail', offer.steamId, 'english', 'DE'], {
    name: offer.name, short_description: 'A cached shop description for the test game.',
    genres: [{ id: '1', description: 'Action' }], developers: ['Fixture Studio'], categories: [{ id: 28 }],
    price_overview: { final_formatted: '15,99 €' },
  })
}
Object.assign(window, { __settingsFixture: {
  pictureCommands,
  popupOpens: () => popupOpens,
  completeFullscreen: () => { fullscreenChanged?.(true); fullscreenChanged = undefined },
  view: () => useUIStore.getState().activeView,
  friendProfile: () => useUIStore.getState().selectedFriendId,
  back: () => useUIStore.getState().goBack(),
  pad: (buttons: number[] = [], axes = [0, 0, 0, 0]) => { padButtons = buttons; padAxes = axes },
  pictures: (items: EclipseScreenshot[]) => { pictures = items },
  pictureClips: (items: EclipseClip[]) => { pictureClips = items },
  incomingChat: (peer: string, message: string) => {
    chatFixture.receive(peer, message)
    useUIStore.getState().showNotification(message, 'info', 'Nova', 6000, { kind: 'message', peerId: peer, ownerUid: 'my-uid', private: true })
  },
  chatFixture,
  pluginCalls, completePlugin: () => { finishPlugin?.(pluginResult); finishPlugin=undefined }, pluginResult: (result: SpicetifyResult) => {pluginResult=result},
  equicordCalls,
  tab: (tab: string) => useUIStore.getState().setActiveSettingsTab(tab),
  installTheme: () => useThemeStore.getState().installTheme({
    id: 'fixture', name: 'Fixture custom', accentColor: '#fde185', css: '.launcher-shell { --fixture-custom-css: active; }', installedAt: 0,
  }),
  installWebStoreTheme: (id: string) => {
    const theme = webStoreThemes.find(entry => entry.id === id)
    if (!theme) throw new Error('Unknown test theme')
    useThemeStore.getState().installTheme({
      ...theme,
      id: `theme_${theme.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_1`,
      css: 'body { --legacy-store-theme: active; }',
      installedAt: 0,
    })
  },
  language: (language: string) => useGameStore.getState().updateSettings({ language }),
  settings: () => useGameStore.getState().settings, writes,
  failNext: () => { failNext = true },
  sources: (sources: DownloadSource[]) => useSourceStore.setState({ sources }),
  sourceResult: (result: FetchSourceResult) => { sourceResult = result },
  sourceFetches,
  clipWrites,
  captureStarts: fixtureCaptureStarts, tracks: liveFixtureTracks,
  startCapture: async () => { initClipEngine(); useClipStore.getState().setSettings({ enabled:true,captureMic:false,separateApplications:false,fps:30,replayDurationSeconds:30 }); return startReplayBuffer() },
  stopCapture: stopReplayBuffer,
} })
function Fixture() {
  if (bigPictureFixture) return <StrictMode><BigPictureHost><div className="launcher-shell h-screen flex flex-col"><TitleBar/><SettingsView/><Notification/></div></BigPictureHost></StrictMode>
  const showTitleBar = appearanceFixture || webStoreFixture
  const settings = clipsFixture ? <ClipsModeSettings /> : <SettingsView />
  const content = <main className="launcher-shell relative" data-atmosphere={appearanceFixture || undefined} style={{
    height: 'var(--layout-viewport-height, 100vh)', background: webStoreFixture ? undefined : appearanceFixture ? '#08090b'
      : 'radial-gradient(ellipse at 6% 10%,#66331e24,transparent 57%),radial-gradient(ellipse at 100% 95%,#6d30151c,transparent 50%),#0b0b0e',
  }}>
    <AppTheme allowCustom />
    {appearanceFixture && <LauncherAtmosphere enabled focused active={false} />}
    <div className={showTitleBar ? 'relative z-[1] flex h-full flex-col' : 'h-full'}>
      {showTitleBar && <TitleBar minimal />}
      <div className={appearanceFixture && !sidebarFixture ? 'relative min-h-0 flex-1 pt-16' : showTitleBar ? 'min-h-0 flex-1' : 'h-full'}>
        {appearanceFixture && !sidebarFixture && <TopBar />}
        {sidebarFixture ? <div className="flex h-full overflow-hidden">
          {clipsFixture ? <ClipsModeSidebar /> : <Sidebar />}
          <div className="min-w-0 flex-1">{settings}</div>
        </div> : settings}
      </div>
    </div>
  </main>
  return appearanceFixture || clipsFixture ? <AppAppearance><BigPictureHost>{content}<Notification/></BigPictureHost></AppAppearance> : content
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><Fixture/></QueryClientProvider>)
