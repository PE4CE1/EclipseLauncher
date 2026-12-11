import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Monitor } from 'lucide-react'
import { useReducedMotionPreference } from '../../hooks/useReducedMotionPreference'
import { useScreenshotNotifications } from '../../services/screenshots'
import { useGameStore } from '../../store/gameStore'
import { useUIStore } from '../../store/uiStore'
import { DesktopFriends } from '../friends/DesktopFriends'
import './big-picture.css'

const BigPicture = lazy(() => import('./BigPicture'))
const ENTRY_COVER_MS = 220
const ENTRY_ASSEMBLY_MS = 4550
const ENTRY_REVEAL_MS = 450
const EXIT_COVER_MS = 245
const EXIT_REVEAL_MS = 345
const timing = {
  '--bp-intro-cover': `${ENTRY_COVER_MS}ms`, '--bp-intro-reveal': `${ENTRY_REVEAL_MS}ms`,
  '--bp-exit-cover': `${EXIT_COVER_MS}ms`, '--bp-exit-reveal': `${EXIT_REVEAL_MS}ms`,
} as CSSProperties

function waitForFade(layer: HTMLElement | null, name: string, signal: AbortSignal) {
  const animation = layer?.getAnimations().find(item => item instanceof CSSAnimation && item.animationName === name)
  if (!animation || signal.aborted) return Promise.resolve()
  return new Promise<void>(resolve => {
    const done = () => { signal.removeEventListener('abort', done); resolve() }
    signal.addEventListener('abort', done, { once: true })
    void animation.finished.then(done, done)
  })
}

function waitForViewport(signal: AbortSignal) {
  if (signal.aborted || document.hidden) return Promise.resolve()
  return new Promise<void>(resolve => {
    let frame = 0, stable = 0, width = -1, height = -1, scale = -1
    const done = () => {
      cancelAnimationFrame(frame)
      clearTimeout(deadline)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const measure = () => {
      stable = innerWidth === width && innerHeight === height && devicePixelRatio === scale ? stable + 1 : 0
      width = innerWidth
      height = innerHeight
      scale = devicePixelRatio
      if (stable >= 2) done()
      else frame = requestAnimationFrame(measure)
    }
    const deadline = setTimeout(done, 550)
    signal.addEventListener('abort', done, { once: true })
    frame = requestAnimationFrame(measure)
  })
}

function EclipseEmblem() {
  return <div className="bp-transition-emblem" aria-hidden="true">
    <span className="bp-emblem-orbit"/>
    <span className="bp-emblem-corona"><i className="bp-emblem-disc"/></span>
  </div>
}

function BigPictureSession({ desktop }: { desktop: RefObject<HTMLDivElement> }) {
  const de = useGameStore(state => state.settings.language === 'de')
  const reduced = useReducedMotionPreference()
  const startTime = useRef(0)
  const readyAt = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  const entrance = useRef<HTMLDivElement>(null)
  const exitShield = useRef<HTMLDivElement>(null)
  const entering = useRef<AbortController>()
  const nativeStarted = useRef(false)
  const nativeRestoring = useRef(false)
  const leaving = useRef(false)
  const [contentReady, setContentReady] = useState(false)
  const [fullscreenReady, setFullscreenReady] = useState(false)
  const [introDuration, setIntroDuration] = useState(ENTRY_ASSEMBLY_MS)
  const [ready, setReady] = useState(false)
  const [showEntrance, setShowEntrance] = useState(true)
  const [exit, setExit] = useState<'cover' | 'reveal'>()
  const onReady = useCallback(() => setContentReady(true), [])

  useLayoutEffect(() => {
    const base = desktop.current
    const active = document.activeElement
    const previous = active instanceof HTMLElement && base?.contains(active) ? active : base?.querySelector<HTMLElement>('#titlebar-big-picture')
    const controller = new AbortController()
    entering.current = controller
    const { signal } = controller
    startTime.current = performance.now()
    if (base) base.inert = true
    root.current?.focus({ preventScroll: true })
    void (async () => {
      await waitForFade(entrance.current, 'bp-enter-scrim', signal)
      await waitForViewport(signal)
      if (signal.aborted) return
      // Do not resize until the fully opaque layer has reached the compositor.
      if (base) base.dataset.bigPictureCovered = 'true'
      nativeStarted.current = true
      await window.electronAPI?.setBigPictureFullscreen?.(true).catch(() => {})
      await waitForViewport(signal)
      if (signal.aborted) return
      const now = performance.now()
      const duration = Math.max(3000, ENTRY_ASSEMBLY_MS - (now - startTime.current))
      readyAt.current = now + duration
      setIntroDuration(duration)
      setFullscreenReady(true)
    })()
    return () => {
      controller.abort()
      if (base) { base.inert = false; delete base.dataset.bigPictureCovered }
      if (nativeStarted.current && !nativeRestoring.current) void window.electronAPI?.setBigPictureFullscreen?.(false).catch(() => {})
      previous?.focus({ preventScroll: true })
    }
  }, [desktop])

  useEffect(() => {
    if (!contentReady || !fullscreenReady || exit) return
    const delay = reduced ? 0 : Math.max(0, readyAt.current - performance.now())
    const timer = setTimeout(() => setReady(true), delay)
    return () => clearTimeout(timer)
  }, [contentReady, fullscreenReady, exit, reduced])
  useLayoutEffect(() => {
    if (!ready || exit) return
    const controller = new AbortController()
    void waitForFade(entrance.current, 'bp-enter-clear', controller.signal).then(() => {
      if (!controller.signal.aborted) setShowEntrance(false)
    })
    return () => controller.abort()
  }, [ready, exit])

  function close() {
    if (leaving.current) return
    leaving.current = true
    entering.current?.abort()
    root.current?.focus({ preventScroll: true })
    setExit('cover')
  }

  useLayoutEffect(() => {
    if (!exit) return
    const controller = new AbortController()
    const { signal } = controller
    void (async () => {
      await waitForFade(exitShield.current, exit === 'cover' ? 'bp-enter-scrim' : 'bp-enter-clear', signal)
      if (signal.aborted) return
      if (exit === 'reveal') {
        useUIStore.getState().setBigPictureOpen(false)
        return
      }
      await waitForViewport(signal)
      if (signal.aborted) return
      nativeRestoring.current = true
      if (nativeStarted.current) {
        await window.electronAPI?.setBigPictureFullscreen?.(false).catch(() => {})
      }
      await waitForViewport(signal)
      if (signal.aborted) return
      if (desktop.current) delete desktop.current.dataset.bigPictureCovered
      await waitForViewport(signal)
      if (!signal.aborted) setExit('reveal')
    })()
    return () => controller.abort()
  }, [desktop, exit])

  return <div ref={root} tabIndex={-1} className="big-picture" style={timing} data-big-picture data-ready={ready || undefined}
    data-exiting={!!exit || undefined} data-exit-stage={exit}
    onKeyDown={event => { if (!ready && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() } }}>
    <Suspense fallback={null}>
      <BigPicture ready={ready} onReady={onReady} exiting={!!exit} onClose={close}/>
    </Suspense>
    {showEntrance && <div ref={entrance} className="bp-entrance" data-bp-entrance data-native-ready={fullscreenReady || undefined} data-reveal={ready || undefined}
      style={{ '--bp-intro-assembly': `${introDuration}ms` } as CSSProperties}>
      {fullscreenReady && !ready && !exit && <button className="bp-exit bp-entrance-exit" type="button" aria-label={de ? 'Big Picture verlassen' : 'Exit Big Picture'} onClick={close}><Monitor size={18}/><span>{de ? 'Zum Desktop' : 'Back to desktop'}</span></button>}
      <div className="bp-entrance-center" role={ready || exit ? undefined : 'status'}>
        <EclipseEmblem/>
        <div className="bp-intro-wordmark">ECLIPSE</div>
        <div className="bp-intro-caption">{de ? 'Big Picture wird geladen …' : 'Loading Big Picture…'}</div>
        <span className="bp-intro-trace" aria-hidden="true"><i/></span>
      </div>
    </div>}
    {exit && <div ref={exitShield} className="bp-exit-shield" aria-hidden="true"/>}
  </div>
}

export function BigPictureHost({ children }: { children: ReactNode }) {
  useScreenshotNotifications()
  const open = useUIStore(state => state.isBigPictureOpen)
  const desktop = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  return <>
    <div ref={desktop} className="h-screen" data-desktop-shell>
      <div ref={content} className="h-full">{children}</div>
      <DesktopFriends background={content}/>
    </div>
    {open && <BigPictureSession desktop={desktop}/>}
  </>
}
