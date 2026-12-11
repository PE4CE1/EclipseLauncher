import { useEffect } from 'react'
import { useGameStore } from '../store/gameStore'

export function useLocalSteamProfileDetection() {
  useEffect(() => {
    const detect = window.electronAPI?.detectSteamProfile
    if (!detect) return
    let disposed = false
    let revision = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    const refresh = (retryOnStartup = false) => {
      clearTimeout(retry)
      const request = ++revision
      void detect().catch(() => null).then(url => {
        if (disposed || request !== revision) return
        if (useGameStore.getState().localSteamProfile !== url) useGameStore.setState({ localSteamProfile: url })
        // Steam may still be signing in when both applications launch with Windows.
        if (!url && retryOnStartup && !document.hidden) retry = setTimeout(() => refresh(), 6000)
      })
    }
    const focus = () => refresh()
    window.addEventListener('focus', focus)
    refresh(true)
    return () => {
      disposed = true
      clearTimeout(retry)
      window.removeEventListener('focus', focus)
    }
  }, [])
}
