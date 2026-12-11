import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { useRequestedFriendChat } from '../../hooks/useRequestedFriendChat'
import { useGameStore } from '../../store/gameStore'
import { useUIStore } from '../../store/uiStore'
import { normalizeFriendsPresentation } from '../../types/appearance'

const FriendsDrawer = lazy(() => import('./FriendsDrawer').then(module => ({ default: module.FriendsDrawer })))
const FriendsWindow = lazy(() => import('./FriendsWindow').then(module => ({ default: module.FriendsWindow })))

export function DesktopFriends({ background }: { background: RefObject<HTMLElement> }) {
  const open = useUIStore(state => state.isFriendsOpen)
  const openProfile = useUIStore(state => state.openFriendProfile)
  const bigPicture = useUIStore(state => state.isBigPictureOpen)
  const drawer = useGameStore(state => normalizeFriendsPresentation(state.settings.friendsPresentation) === 'drawer')
  const de = useGameStore(state => state.settings.language === 'de')
  const [present, setPresent] = useState(false)
  const [profile, setProfile] = useState<string>()
  const [requestedChat, setRequestedChat] = useState<{ peer: string }>()
  const afterExit = useCallback(() => {
    setPresent(false)
    setProfile(undefined)
    setRequestedChat(undefined)
  }, [])
  const chat = (peer: string) => {
    setProfile(undefined)
    setRequestedChat({ peer })
  }

  useEffect(() => window.electronAPI?.onOpenFriendsDrawer?.(() => useUIStore.getState().setIsFriendsOpen(true)), [])
  useRequestedFriendChat(drawer && !bigPicture, peer => {
    chat(peer)
    useUIStore.getState().setIsFriendsOpen(true)
  })
  useLayoutEffect(() => {
    if (!drawer || bigPicture) afterExit()
    else if (open) setPresent(true)
  }, [drawer, bigPicture, open, afterExit])

  if (bigPicture) return null
  if (drawer) return (open || present) && <Suspense fallback={null}>
    <FriendsDrawer open={open} de={de} background={background} requestedChat={requestedChat} profile={profile}
      onVisit={setProfile} onBack={() => setProfile(undefined)} onChat={chat} onOpenProfile={openProfile} onExited={afterExit} />
  </Suspense>
  return open && <Suspense fallback={null}><FriendsWindow /></Suspense>
}
