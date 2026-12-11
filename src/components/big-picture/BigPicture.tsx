import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Camera, Clapperboard, Download, Film, House, LibraryBig, Monitor, Settings, ShoppingBag, Users } from 'lucide-react'
import { useReducedMotionPreference } from '../../hooks/useReducedMotionPreference'
import { useRequestedFriendChat } from '../../hooks/useRequestedFriendChat'
import { useScanner } from '../../hooks/useScanner'
import { runtimeMode } from '../../services/runtimeMode'
import { useGameStore } from '../../store/gameStore'
import { useUIStore } from '../../store/uiStore'
import { DEFAULT_SCREENSHOT_HOTKEY } from '../../types/screenshot'
import type { PictureGame } from './BigPictureArtwork'
import { BigPictureHome, BigPictureLibrary } from './BigPictureBrowse'
import { CaptureGrid, MEDIA_CLOSE_MS, MediaViewer, type Media } from './BigPictureCaptures'
import { FriendsDrawer } from '../friends/FriendsDrawer'
import { BigPictureGamePreview } from './BigPictureGamePreview'
import { BigPictureShop } from './BigPictureShop'
import { pictureLibrary } from './bigPictureLibrary'
import { focusDirection, pictureControl, pictureControls, useControllerNavigation, type Navigation } from './controllerNavigation'

const Downloads = lazy(() => import('../downloads/DownloadsView').then(module => ({ default: module.DownloadsView })))
const LauncherSettings = lazy(() => import('../settings/SettingsView').then(module => ({ default: module.SettingsView })))
const ClipSettings = lazy(() => import('../clips/ClipsModeSettings').then(module => ({ default: module.ClipsModeSettings })))

const sections = [
  { id: 'home', icon: House, de: 'Startseite', en: 'Home' },
  { id: 'library', icon: LibraryBig, de: 'Bibliothek', en: 'Library' },
  { id: 'shop', icon: ShoppingBag, de: 'Shop', en: 'Shop' },
  { id: 'friends', icon: Users, de: 'Freunde & Chat', en: 'Friends & chat' },
  { id: 'captures', icon: Clapperboard, de: 'Clips', en: 'Clips' },
  { id: 'downloads', icon: Download, de: 'Downloads', en: 'Downloads' },
  { id: 'settings', icon: Settings, de: 'Einstellungen', en: 'Settings' },
] as const
type Section = Exclude<(typeof sections)[number]['id'], 'friends'>
const clipsOnly = runtimeMode === 'clips'
const menu = clipsOnly ? sections.filter(item => item.id === 'friends' || item.id === 'captures' || item.id === 'settings') : sections
const pages = menu.filter(item => item.id !== 'friends')
const keyActions: Readonly<Record<string, Navigation>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'confirm', Escape: 'back', PageUp: 'previous-tab', PageDown: 'next-tab' }

export default function BigPicture({ ready, onReady, exiting, onClose }: { ready: boolean; onReady: () => void; exiting: boolean; onClose: () => void }) {
  const de = useGameStore(state => state.settings.language === 'de')
  const installed = useGameStore(state => state.installedGames)
  const library = useGameStore(state => state.library)
  const favorites = useGameStore(state => state.favoriteIds)
  const shortcut = useGameStore(state => state.settings.screenshotHotkey ?? DEFAULT_SCREENSHOT_HOTKEY)
  const pendingRequests = useGameStore(state => state.settings.incomingFriendRequests?.length ?? 0)
  const friendsOpen = useUIStore(state => state.isFriendsOpen)
  const reducedMotion = useReducedMotionPreference()
  const { launchGame } = useScanner()

  const [section, setSection] = useState<Section>(clipsOnly ? 'captures' : 'home')
  const [captureType, setCaptureType] = useState<'clip' | 'image'>('clip')
  const [preview, setPreview] = useState<PictureGame>()
  const [previewMapSlug, setPreviewMapSlug] = useState<string>()
  const [media, setMedia] = useState<Media>()
  const [mediaClosing, setMediaClosing] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [launching, setLaunching] = useState(false)
  const [friendsMounted, setFriendsMounted] = useState(friendsOpen)
  const [requestedChat, setRequestedChat] = useState<{ peer: string }>()
  const [friendProfile, setFriendProfile] = useState<string>()

  const root = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLElement>(null)
  const layout = useRef<HTMLDivElement>(null)
  const returnFromPreview = useRef<{ trigger: HTMLElement; scroll: number }>()
  const returnFromMedia = useRef<HTMLElement>()
  const mediaExitTimer = useRef<ReturnType<typeof setTimeout>>()
  const launchPending = useRef(false)
  const games = useMemo(() => clipsOnly ? [] : pictureLibrary(installed, library, favorites), [installed, library, favorites])

  useLayoutEffect(() => {
    if (layout.current) layout.current.inert = !!media || friendsOpen || !ready || exiting
    if (ready && !exiting && !media && !friendsOpen && !layout.current?.contains(document.activeElement)) {
      const target = friendsMounted ? '[data-bp-tab="friends"]' : '[aria-current="page"]'
      layout.current?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true })
    }
  }, [media, friendsOpen, friendsMounted, ready, exiting])
  useEffect(() => { if (clipsOnly) onReady() }, [onReady])
  useEffect(() => {
    if (friendsOpen) { setFriendsMounted(true); return }
    if (friendsMounted) {
      const timer = setTimeout(() => { setFriendsMounted(false); setRequestedChat(undefined); setFriendProfile(undefined) }, reducedMotion ? 0 : 225)
      return () => clearTimeout(timer)
    }
  }, [friendsOpen, friendsMounted, reducedMotion])
  useRequestedFriendChat(ready && !exiting, peer => {
    clearTimeout(mediaExitTimer.current)
    mediaExitTimer.current = undefined
    setMediaClosing(false)
    setMedia(undefined)
    setFriendProfile(undefined)
    setRequestedChat({ peer })
    useUIStore.getState().setIsFriendsOpen(true)
  })
  useEffect(() => () => clearTimeout(mediaExitTimer.current), [])
  useLayoutEffect(() => {
    if (preview && main.current) {
      main.current.scrollTop = 0
      const target = main.current.querySelector<HTMLElement>('[data-bp-preview-default]') ?? main.current.querySelector<HTMLElement>('.bp-back')
      target?.focus({ preventScroll: true })
    } else if (returnFromPreview.current && main.current) {
      const { trigger, scroll } = returnFromPreview.current
      returnFromPreview.current = undefined
      main.current.scrollTop = scroll
      if (trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [preview])
  useLayoutEffect(() => {
    if (media) root.current?.querySelector<HTMLElement>('[data-bp-viewer] [data-bp-default]')?.focus()
    else if (returnFromMedia.current) {
      returnFromMedia.current.focus({ preventScroll: true })
      returnFromMedia.current = undefined
    }
  }, [media])
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>
    const off = window.electronAPI?.onScreenshotResult?.(result => {
      if (!result.success && result.error === 'busy') return
      clearTimeout(timeout)
      setStatusMessage(result.success ? (de ? 'Screenshot gespeichert' : 'Screenshot saved') : (de ? 'Screenshot fehlgeschlagen' : 'Screenshot failed'))
      timeout = setTimeout(() => setStatusMessage(''), 4000)
    })
    return () => { off?.(); clearTimeout(timeout) }
  }, [de])

  function selectSection(next: Section) {
    returnFromPreview.current = undefined
    setPreviewMapSlug(undefined)
    setPreview(undefined)
    setSection(next)
    if (main.current) main.current.scrollTop = 0
    root.current?.querySelector<HTMLElement>(`[data-bp-tab="${next}"]`)?.focus({ preventScroll: true })
  }
  function openPreview(game: PictureGame, trigger: HTMLElement) {
    returnFromPreview.current = { trigger, scroll: main.current?.scrollTop || 0 }
    setPreview(game)
  }
  function openMedia(item: Media, trigger: HTMLElement) {
    returnFromMedia.current = trigger
    setMedia(item)
  }
  function closeMedia() {
    if (!media || mediaExitTimer.current !== undefined) return
    if (reducedMotion) { setMedia(undefined); return }
    setMediaClosing(true)
    mediaExitTimer.current = setTimeout(() => {
      mediaExitTimer.current = undefined
      setMedia(undefined)
      setMediaClosing(false)
    }, MEDIA_CLOSE_MS)
  }
  function activeScope(scene: HTMLElement) {
    return media ? scene.querySelector<HTMLElement>('[data-bp-viewer]') : friendsOpen ? scene.querySelector<HTMLElement>('[data-bp-friends-layer]') : scene
  }
  function navigate(action: Navigation) {
    const scene = root.current
    if (!ready || exiting || mediaClosing || !scene) return
    scene.dataset.bpInput = 'navigation'
    const scope = activeScope(scene)
    const focused = document.activeElement
    if (focused?.matches('[data-bp-seek]') && (action === 'left' || action === 'right')) {
      focused.dispatchEvent(new KeyboardEvent('keydown', { key: action === 'left' ? 'ArrowLeft' : 'ArrowRight', bubbles: true, cancelable: true }))
      return
    }
    const select = focused?.closest('[data-app-select-menu][data-state="open"]')
    const dropdownKey = action === 'up' ? 'ArrowUp' : action === 'down' ? 'ArrowDown' : action === 'back' ? 'Escape' : undefined
    if (dropdownKey && select && scope?.contains(select)) {
      focused?.dispatchEvent(new KeyboardEvent('keydown', { key: dropdownKey, bubbles: true, cancelable: true }))
      return
    }
    if (action === 'back') {
      if (media) closeMedia()
      else if (friendsOpen && friendProfile) setFriendProfile(undefined)
      else if (friendsOpen) useUIStore.getState().setIsFriendsOpen(false)
      else if (previewMapSlug) setPreviewMapSlug(undefined)
      else if (preview) setPreview(undefined)
      else onClose()
      return
    }
    if (action === 'confirm') {
      if (focused instanceof HTMLElement && !focused.matches(':disabled,[aria-disabled="true"]') && focused.matches(pictureControl) && scope?.contains(focused)) focused.click()
      return
    }
    if (action === 'previous-tab' || action === 'next-tab') {
      if (!media && !friendsOpen) {
        const index = pages.findIndex(item => item.id === section)
        selectSection(pages[(index + pages.length + (action === 'next-tab' ? 1 : -1)) % pages.length].id as Section)
      }
      return
    }
    if (scope) focusDirection(scope, action)
  }
  useControllerNavigation(ready && !exiting, navigate)
  function onKeyDown(event: KeyboardEvent) {
    const scene = root.current
    if (!ready || exiting || mediaClosing || !scene || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
    scene.dataset.bpInput = 'navigation'
    const target = event.target as HTMLElement
    if (event.key === 'Tab' && (media || friendsOpen)) {
      const scope = activeScope(scene)
      const controls = scope ? pictureControls(scope) : []
      const index = controls.indexOf(document.activeElement as HTMLElement)
      event.preventDefault()
      if (controls.length) controls[index < 0 ? (event.shiftKey ? controls.length - 1 : 0) : (index + controls.length + (event.shiftKey ? -1 : 1)) % controls.length].focus()
      return
    }
    if (event.key !== 'Escape' && (target.matches('input:not([type="checkbox"]):not([type="radio"]),textarea,select') || target.isContentEditable)) return
    const action = keyActions[event.key]
    if (action) {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat || (action !== 'confirm' && action !== 'back')) navigate(action)
    }
  }

  async function start(game: PictureGame) {
    if (!game.launchUrl || launchPending.current || exiting) return
    launchPending.current = true
    setLaunching(true)
    setStatusMessage(de ? `${game.name} wird gestartet…` : `Launching ${game.name}…`)
    try {
      if (await launchGame(game.launchUrl, game.name)) { setStatusMessage(''); return }
    } catch { /* Surface failures in the fullscreen view. */ }
    finally { launchPending.current = false; setLaunching(false) }
    setStatusMessage(de ? `${game.name} konnte nicht gestartet werden.` : `Could not launch ${game.name}.`)
  }

  return <div className="bp-scene" ref={root} data-bp-input="navigation" onKeyDown={onKeyDown}
    onPointerDown={() => { if (root.current) root.current.dataset.bpInput = 'pointer' }} aria-label="Eclipse Big Picture">
    <div className="bp-layout" ref={layout} data-bp-popup-host>
      <aside className="bp-rail">
        <div className="bp-brand"><span className="bp-brand-icon" aria-hidden="true"/><div><strong>Eclipse</strong><span>Big Picture</span></div></div>
        <nav className="bp-nav" aria-label={de ? 'Big-Picture-Navigation' : 'Big Picture navigation'}>
          {menu.map(({ id, icon: Icon, ...label }) => <button key={id} data-bp-focus data-bp-tab={id} type="button"
            aria-current={section === id ? 'page' : undefined} aria-label={de ? label.de : label.en} title={de ? label.de : label.en}
            aria-haspopup={id === 'friends' ? 'dialog' : undefined} aria-expanded={id === 'friends' ? friendsOpen : undefined}
            onClick={() => id === 'friends' ? useUIStore.getState().setIsFriendsOpen(true) : selectSection(id)}>
            <i className="bp-nav-trace" aria-hidden="true"/>
            <Icon size={20}/><span>{de ? label.de : label.en}</span>{id === 'friends' && pendingRequests > 0 && <b>{pendingRequests}</b>}
          </button>)}
        </nav>
      </aside>
      <header className="bp-topbar">
        <button data-bp-focus className="bp-exit" type="button" onClick={onClose} aria-label={de ? 'Big Picture verlassen' : 'Exit Big Picture'}>
          <Monitor size={18}/><span>{de ? 'Zum Desktop' : 'Back to desktop'}</span>
        </button>
      </header>
      <main className="bp-main" ref={main}>
        <div key={section} className="bp-page" hidden={!!preview}>
          {section === 'home' && <BigPictureHome games={games} de={de} onReady={onReady} onPreview={openPreview} onLibrary={() => selectSection('library')} onShop={() => selectSection('shop')}/>}
          {section === 'library' && <BigPictureLibrary games={games} de={de} onPreview={openPreview}/>}
          {section === 'shop' && <BigPictureShop de={de} installed={games} onPreview={openPreview}/>}
          {section === 'captures' && <>
            <div className="bp-page-head"><h1>Clips</h1></div>
            <div className="bp-capture-tabs"><button data-bp-focus type="button" aria-pressed={captureType === 'clip'} onClick={() => setCaptureType('clip')}><Film size={19}/>Clips</button>
              <button data-bp-focus type="button" aria-pressed={captureType === 'image'} onClick={() => setCaptureType('image')}><Camera size={19}/>Screenshots</button></div>
            {captureType === 'image' && shortcut && <p className="bp-capture-hint">{de ? 'Screenshot aufnehmen mit' : 'Capture a screenshot with'} <kbd>{shortcut}</kbd></p>}
            <CaptureGrid key={captureType} kind={captureType} de={de} open={openMedia}/>
          </>}
          {(section === 'downloads' || section === 'settings') && <div className="bp-embedded" data-bp-native-controls>
            <Suspense fallback={<p role="status">{de ? 'Wird geladen …' : 'Loading…'}</p>}>
              {section === 'downloads' ? <Downloads/> : clipsOnly ? <ClipSettings/> : <LauncherSettings/>}
            </Suspense>
          </div>}
        </div>
        {preview && <BigPictureGamePreview game={preview} de={de} launching={launching} onBack={() => setPreview(undefined)} onPlay={() => void start(preview)} onMedia={openMedia}
          openMapSlug={previewMapSlug} onMapChange={setPreviewMapSlug}/>}
      </main>
      <footer className="bp-footer">
        <span><kbd>A</kbd><kbd className="bp-keyboard-hint">{de ? 'Eingabe' : 'Enter'}</kbd>{de ? 'Auswählen' : 'Select'}</span>
        <span><kbd>B</kbd><kbd className="bp-keyboard-hint">Esc</kbd>{de ? 'Zurück' : 'Back'}</span>
        <span><kbd>LB</kbd><kbd>RB</kbd>{de ? 'Bereich wechseln' : 'Switch section'}</span>
        {statusMessage && <p role="status">{statusMessage}</p>}
      </footer>
    </div>
    {(friendsOpen || friendsMounted) && <FriendsDrawer open={friendsOpen && !exiting} de={de} requestedChat={requestedChat} profile={friendProfile}
      onVisit={setFriendProfile} onBack={() => setFriendProfile(undefined)}
      onChat={peer => { setFriendProfile(undefined); setRequestedChat({ peer }) }}/>}
    {media && <MediaViewer key={media.url} media={media} de={de} closing={mediaClosing} close={closeMedia}/>}
  </div>
}
