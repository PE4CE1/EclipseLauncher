import { useEffect } from 'react'
import { useGameStore } from '../store/gameStore'
import { persistAppSettings } from '../services/settingsPersistence'
import { syncMyProfile } from '../services/socialService'
import { steamAvatarImage } from '../services/steamProfileAppearance'
import { steamProfileUrl } from '../services/steamIdentity'

const REFRESH_INTERVAL = 60_000
const followsSteam = (avatar: string | undefined) => !avatar?.trim() || !!steamAvatarImage(avatar)

export function useSteamAvatarSync(ready: boolean) {
  const localProfile = useGameStore(state => state.localSteamProfile)
  const automatic = useGameStore(state => followsSteam(state.settings.avatarUrl))

  useEffect(() => {
    const read = window.electronAPI?.utilFetch
    const steamId = localProfile?.split('/').pop()
    if (!ready || !read || !automatic || !steamId || !localProfile || steamProfileUrl(steamId) !== localProfile) return

    let disposed = false
    let checking = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = async () => {
      clearTimeout(timer)
      if (disposed || checking || document.hidden) return
      checking = true
      const { userUid } = useGameStore.getState().settings
      try {
        const xml = await read(localProfile + '/?xml=1', { 'Cache-Control': 'no-cache' })
        if (disposed || !xml) return
        const profile = new DOMParser().parseFromString(xml, 'application/xml').documentElement
        if (profile.localName !== 'profile' || profile.querySelector('steamID64')?.textContent?.trim() !== steamId) return
        const avatar = steamAvatarImage(profile.querySelector('avatarFull')?.textContent)
        const current = useGameStore.getState()
        if (!avatar || current.localSteamProfile !== localProfile || current.settings.userUid !== userUid ||
          !followsSteam(current.settings.avatarUrl) || current.settings.avatarUrl === avatar) return
        if (await persistAppSettings({ avatarUrl: avatar })) void syncMyProfile().catch(() => {})
      } catch {
        // Keep the last working avatar while Steam is unavailable.
      } finally {
        checking = false
        if (!disposed && !document.hidden) timer = setTimeout(refresh, REFRESH_INTERVAL)
      }
    }
    const resume = () => { void refresh() }
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    resume()
    return () => {
      disposed = true
      clearTimeout(timer)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [ready, localProfile, automatic])
}
