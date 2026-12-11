import { useEffect, useRef } from 'react'

export function useRequestedFriendChat(enabled: boolean, openChat: (peer: string) => void) {
  const callback = useRef(openChat)
  callback.current = openChat

  useEffect(() => {
    const api = window.electronAPI?.chatNotifications
    if (!enabled || !api) return
    let active = true
    let received = false
    const open = (peer: string) => {
      if (!active) return
      received = true
      callback.current(peer)
      void api.pending(peer).catch(() => {})
    }
    const unsubscribe = api.onOpen(open)
    void api.pending().then(peer => { if (!received && peer) open(peer) }).catch(() => {})
    return () => { active = false; unsubscribe() }
  }, [enabled])
}
