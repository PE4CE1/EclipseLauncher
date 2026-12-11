import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useGameStore } from '../src/store/gameStore'
import { LaunchOverlayProvider } from '../src/components/splash/LaunchOverlay'
import { SplashView } from '../src/components/splash/SplashView'
import { NotificationsView } from '../src/components/notifications/NotificationsView'
import { TitleBar } from '../src/components/layout/TitleBar'
import { Sidebar } from '../src/components/layout/Sidebar'
import { AppUpdateStatusSync } from '../src/components/updates/AppUpdateStatus'
import { useDownloadStore, type TorrentPayload } from '../src/store/downloadStore'
import { APP_VERSION } from '../src/services/appVersion'
import cs2Icon from '../src/assets/game-icons/cs2.jpg?inline'
import type { AppUpdateResult, AppUpdateState } from '../src/types/appUpdate'
import '../src/index.css'

const listeners = new Set<(state: AppUpdateState) => void>()
const calls = { checks: 0, installs: 0 }
const version = APP_VERSION
let snapshot: AppUpdateState = { status: 'idle' }

function emit(state: AppUpdateState) {
  snapshot = state
  listeners.forEach(listener => listener(state))
}

Object.assign(window, { electronAPI: {
  getUpdaterStatus: async () => snapshot,
  onUpdaterStatus: (listener: (state: AppUpdateState) => void) => { listeners.add(listener); return () => listeners.delete(listener) },
  checkUpdate: async (): Promise<AppUpdateResult> => { calls.checks++; emit({ status: 'downloading', version, percent: 0 }); return { success: true } },
  installUpdate: async (): Promise<AppUpdateResult> => { calls.installs++; emit({ status: 'installing', version }); return { success: true } },
  minimizeWindow() {}, maximizeWindow() {}, closeWindow() {},
} })
useGameStore.getState().updateSettings({ language: 'de', autoScanSplash: true, autoScan: false, autoCheckUpdates: true })
useGameStore.getState().setInstalledGames([
  { id: 'steam-730', appId: '730', name: 'Counter-Strike 2', platform: 'steam', installed: true, installPath: 'C:/Steam/CS2', launchUrl: 'steam://rungameid/730',
    steamLibraryIcon: { hash: '8dbc71957312bbd3baea65848b545be9eae2a355', dataUrl: cs2Icon } },
])

function Fixture() {
  const [starting, setStarting] = useState(true)
  const [clips, setClips] = useState(false)
  const [titleVisible, setTitleVisible] = useState(true)
  Object.assign(window, { __updateFixture: {
    emit, version, calls, clips: setClips, displayTitle: setTitleVisible, subscribed: () => listeners.size === 1,
    language: (language: 'de' | 'en') => useGameStore.getState().updateSettings({ language }),
    downloads: (downloads: Record<string, Partial<TorrentPayload>>) => useDownloadStore.setState({ downloads: downloads as Record<string, TorrentPayload> }),
  } })
  return <div className="h-screen flex flex-col overflow-hidden bg-[#0b0a09]">
    <AppUpdateStatusSync />
    {titleVisible && <TitleBar minimal={clips} />}
    <div className="flex flex-1 min-h-0" data-launcher-ready={!starting || undefined}>
      {!starting && <Sidebar />}<div className="flex-1 min-w-0"><NotificationsView /></div>
    </div>
    <LaunchOverlayProvider>{starting && <SplashView onComplete={() => setStarting(false)} />}</LaunchOverlayProvider>
  </div>
}

createRoot(document.getElementById('root')!).render(<Fixture />)
