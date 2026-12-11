import { lazy, Suspense, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import { useUIStore } from '../../store/uiStore'
import { BigPictureFriendProfile } from '../big-picture/BigPictureFriendProfile'

const FriendsWindow = lazy(() => import('./FriendsWindow').then(module => ({ default: module.FriendsWindow })))

export function FriendsDrawer({ open, de, requestedChat, profile, onVisit, onBack, onChat, onOpenProfile, background, onExited }: {
  open: boolean; de: boolean; requestedChat?: { peer: string }; profile?: string
  onVisit: (id: string) => void; onBack: () => void; onChat: (id: string) => void
  onOpenProfile?: (id: string) => void
  background?: RefObject<HTMLElement>
  onExited?: () => void
}) {
  const layer = useRef<HTMLElement | null>(null)
  const pane = useRef<HTMLDivElement>(null)
  const friends = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement>()
  const [popups, setPopups] = useState<HTMLDivElement | null>(null)
  const close = () => useUIStore.getState().setIsFriendsOpen(false)
  useDialogFocus(layer, profile ? onBack : close, !!background && open, background)
  useLayoutEffect(() => {
    if (!layer.current) return
    layer.current.inert = !open
    if (open) layer.current.focus({ preventScroll: true })
  }, [open])
  useLayoutEffect(() => {
    if (open || !onExited) return
    const animation = pane.current?.getAnimations().find(item => item instanceof CSSAnimation && item.animationName === 'bp-friends-out')
    if (!animation) { onExited(); return }
    let active = true
    const finish = () => { if (active) onExited() }
    void animation.finished.then(finish, finish)
    return () => { active = false }
  }, [open, onExited])
  useLayoutEffect(() => {
    if (friends.current) friends.current.inert = !!profile
    if (profile) layer.current?.querySelector<HTMLElement>('[data-bp-profile-back]')?.focus({ preventScroll: true })
    else if (open && returnFocus.current?.isConnected) {
      returnFocus.current.focus({ preventScroll: true })
      returnFocus.current = undefined
    }
  }, [open, profile])
  const Layer = background ? 'dialog' : 'div'
  return <Layer ref={(node: HTMLElement | null) => { layer.current = node }} open={background ? true : undefined}
    id={background ? 'desktop-friends-sidebar' : undefined}
    className="bp-friends-layer" data-bp-friends-layer data-closing={!open || undefined}
    data-desktop-friends={!!background || undefined}
    role="dialog" aria-modal="true" aria-label={de ? 'Freunde und Chat' : 'Friends and chat'} tabIndex={-1}>
    <div className="bp-friends-scrim" onClick={close}/>
    <div ref={pane} className="bp-friends-pane" data-bp-native-controls>
      <div ref={friends} className="bp-friends-list-surface" hidden={!!profile}>
        <Suspense fallback={<p role="status">{de ? 'Freunde werden geladen …' : 'Loading friends…'}</p>}>
          <FriendsWindow docked portalTarget={popups ?? undefined} requestedChat={requestedChat} onVisit={id => {
            const active = document.activeElement
            returnFocus.current = active instanceof HTMLElement && friends.current?.contains(active) ? active : undefined
            onVisit(id)
          }}/>
        </Suspense>
      </div>
      {profile && <BigPictureFriendProfile key={profile} id={profile} de={de} back={onBack} close={close} openProfile={onOpenProfile} chat={id => { returnFocus.current = undefined; onChat(id) }}/>}
    </div>
    <div data-bp-native-controls className="bp-friends-popups" ref={setPopups}/>
  </Layer>
}
