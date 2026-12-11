import { useLocalSteamProfileDetection } from './hooks/useLocalSteamProfile'
import { lazy, Suspense, useEffect, useLayoutEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useGameStore } from './store/gameStore'
import { useUIStore } from './store/uiStore'
import { useThemeStore } from './store/themeStore'
import { initClipEngine } from './services/clipEngineLifecycle'
import { initVoiceEngine } from './services/voiceEngine'
import { watchNativeGameSession } from './services/nativeGameSession'
import { nativeGameRegistrations } from './services/nativeGameRegistry'
import { initSocialNetwork, updateSocialPresence } from './services/socialClient'
import { useWindowActivity } from './hooks/useWindowActivity'
import { TitleBar } from './components/layout/TitleBar'
import { LauncherAtmosphere } from './components/layout/LauncherAtmosphere'
import { QuickAccess } from './components/layout/QuickAccess'
import { FriendsToolbarButton } from './components/layout/FriendsToolbarButton'
import { ClipsModeSidebar } from './components/clips/ClipsModeSidebar'
import { ClipsModeSettings } from './components/clips/ClipsModeSettings'
import { Notification } from './components/shared/Notification'
import './components/layout/scene-motion.css'
import './components/settings/settings-surfaces.css'

const Clips = lazy(() => import('./components/clips/ClipsView').then(module => ({ default: module.ClipsView })))
const AddFriend = lazy(() => import('./components/friends/AddFriendModal').then(module => ({ default: module.AddFriendModal })))
const Profile = lazy(() => import('./components/profile/ProfileView').then(module => ({ default: module.ProfileView })))
const Notifications = lazy(() => import('./components/notifications/NotificationsView').then(module => ({ default: module.NotificationsView })))

export default function ClipsApp() {
  useLocalSteamProfileDetection()
  const { view, addFriend } = useUIStore(useShallow(state => ({ view: state.activeView, addFriend: state.isAddFriendOpen })))
  const de = useGameStore(state => state.settings.language === 'de'), focused = useWindowActivity()
  const backgroundLighting = useGameStore(state => state.settings.backgroundLighting !== false)
  const customTheme = useThemeStore(state => !!state.getActiveTheme())
  const active = ['settings', 'profile', 'notifications'].includes(view) ? view : 'clips'
  useLayoutEffect(() => { useUIStore.getState().setActiveView('clips') }, [])
  useEffect(() => {
    let disposed = false
    void window.electronAPI?.getSettings?.().then(saved => { if (!disposed && saved) useGameStore.getState().updateSettings(saved) }).catch(() => {})
    const disposeClips = initClipEngine()
    initVoiceEngine()
    // Keep custom executable recognition without hydrating or rendering the
    // full library in the clips-only store.
    try {
      const saved = JSON.parse(localStorage.getItem('gamehub-store') || '{}').state || {}
      const records = nativeGameRegistrations({ installedGames: Array.isArray(saved.installedGames) ? saved.installedGames : [], library: Array.isArray(saved.library) ? saved.library : [] })
      void window.electronAPI?.registerInstalledGames?.(records).catch(() => {})
    } catch {}
    const game = watchNativeGameSession(window.electronAPI, session => {
      const current = useGameStore.getState().activeGame
      if (current?.authoritative && current.name === session.name && current.startTime === session.startTime) return
      useGameStore.getState().startPlaySession(session.name, session.name, true, session.startTime)
      void updateSocialPresence('ingame', session.name).catch(() => {})
    }, () => { useGameStore.getState().stopPlaySession(); void updateSocialPresence('online', null).catch(() => {}) })
    const pushPresence = () => { const current = useGameStore.getState().activeGame; void updateSocialPresence(current ? 'ingame' : 'online', current?.name || null).catch(() => {}) }
    void initSocialNetwork().then(pushPresence).catch(() => {})
    const heartbeat = setInterval(pushPresence, 60000)
    const refresh = () => { void game.refresh() }
    const unload = () => { void updateSocialPresence('offline', null).catch(() => {}) }
    window.addEventListener('focus', refresh); window.addEventListener('pagehide', unload)
    const offAdd = window.electronAPI?.onShowAddFriendModal?.(() => {
      if (useUIStore.getState().isAddFriendOpen) requestAnimationFrame(() => { void window.electronAPI?.addFriendModalReady?.() })
      else useUIStore.getState().setIsAddFriendOpen(true)
    })
    const offProfile = window.electronAPI?.onShowFriendProfileModal?.((id: string) => useUIStore.getState().openFriendProfile(id))
    return () => { disposed = true; clearInterval(heartbeat); disposeClips(); game.dispose(); offAdd?.(); offProfile?.(); window.removeEventListener('focus', refresh); window.removeEventListener('pagehide', unload) }
  }, [])
  useEffect(() => {
    document.documentElement.classList.toggle('performance-mode', !focused)
    document.body.classList.toggle('performance-mode', !focused)
    return () => { document.documentElement.classList.remove('performance-mode'); document.body.classList.remove('performance-mode') }
  }, [focused])
  return <div className="launcher-shell h-screen bg-hub-base select-none overflow-hidden relative" data-app-mode="clips" data-atmosphere={(!customTheme && backgroundLighting) || undefined} data-unfocused={!focused || undefined}>
    <LauncherAtmosphere enabled={!customTheme && backgroundLighting} focused={focused} active={false}/>
    <div className="relative z-[1] flex h-full flex-col">
      <TitleBar minimal/>
      <div className="flex flex-1 min-h-0">
        <ClipsModeSidebar/>
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          <header className="h-14 shrink-0 border-b border-white/[0.06] flex items-center px-7 text-sm font-semibold">
            {active === 'settings' ? (de ? 'Einstellungen' : 'Settings') : active === 'profile' ? (de ? 'Profil' : 'Profile') : active === 'notifications' ? (de ? 'Benachrichtigungen' : 'Notifications') : 'Clips Studio'}
            <div className="ml-auto flex items-center gap-3"><QuickAccess location="topbar"/><FriendsToolbarButton/><span className="text-[10px] text-white/30 font-normal tracking-wide">ECLIPSE CLIPS</span></div>
          </header>
          <main className="flex-1 min-h-0 overflow-hidden" data-view-scene={active}>
            <Suspense fallback={<div aria-busy="true" className="h-full"/>}>{active === 'settings' ? <ClipsModeSettings/> : active === 'profile' ? <Profile/> : active === 'notifications' ? <Notifications/> : <Clips/>}</Suspense>
          </main>
        </div>
      </div>
      <Suspense fallback={null}>{addFriend && <AddFriend/>}</Suspense><Notification/>
    </div>
  </div>
}
