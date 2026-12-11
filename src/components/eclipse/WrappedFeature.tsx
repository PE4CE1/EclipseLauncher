import { lazy, Suspense, useEffect, useRef } from 'react'
import { useUIStore } from '../../store/uiStore'
import { useGameStore } from '../../store/gameStore'
import { useWrappedStore, openWrapped } from '../../store/wrappedStore'
import { wrappedAvailability } from '../../services/wrappedStats'

const WrappedDialog = lazy(() => import('./WrappedDialog').then(module => ({ default: module.WrappedDialog })))

export function WrappedFeature({ ready }: { ready: boolean }) {
  const overview = useWrappedStore(state => state.overview)
  const presentation = useWrappedStore(state => state.presentation)
  const blocked = useUIStore(state => state.isGameModalOpen || state.isChangelogOpen || state.isEclipseCinemaActive || state.isAddFriendOpen || state.isBigPictureOpen)
  const playing = useGameStore(state => !!state.activeGame)
  const lastChecked = useRef('')
  const autoOpened = useRef('')

  useEffect(() => {
    const read = window.electronAPI?.getWrappedOverview
    if (!ready || !read) return
    let disposed = false
    let loadingMonth = ''
    let timer: ReturnType<typeof setTimeout>

    const refresh = () => {
      clearTimeout(timer)
      const now = Date.now()
      const release = wrappedAvailability(now)
      timer = setTimeout(refresh, Math.min(release.nextChange - now, 24 * 60 * 60_000))
      if (!release.available) {
        lastChecked.current = ''
        const { overview, presentation } = useWrappedStore.getState()
        if (overview) useWrappedStore.setState({ overview: undefined, presentation: presentation === 'demo' ? 'demo' : undefined })
        return
      }
      if (lastChecked.current === release.month || loadingMonth === release.month) return
      loadingMonth = release.month
      void read().then(result => {
        if (!result || disposed || !result.availableUntil || Date.now() >= result.availableUntil) return
        const current = wrappedAvailability(Date.now())
        if (!current.available || current.month !== release.month || result.availableUntil !== current.closesAt ||
          (result.latest && result.latest.month !== current.month)) return
        lastChecked.current = release.month
        useWrappedStore.setState({ overview: result })
      }).catch(() => {}).finally(() => { if (loadingMonth === release.month) loadingMonth = '' })
    }

    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      disposed = true
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [ready])

  useEffect(() => {
    const month = overview?.latest?.month
    if (!ready || blocked || playing || presentation || !overview?.pending || !month || autoOpened.current === month) return
    const reveal = () => {
      if (document.hidden || !document.hasFocus() || useWrappedStore.getState().presentation ||
        !overview.availableUntil || Date.now() >= overview.availableUntil) return
      autoOpened.current = month
      openWrapped('automatic')
    }
    window.addEventListener('focus', reveal)
    document.addEventListener('visibilitychange', reveal)
    const timer = setTimeout(reveal, 950)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', reveal)
      document.removeEventListener('visibilitychange', reveal)
    }
  }, [ready, blocked, playing, overview, presentation])

  if (!ready || !presentation || (presentation !== 'demo' && (!overview?.latest || !overview.availableUntil || Date.now() >= overview.availableUntil))) return null
  return <Suspense fallback={null}><WrappedDialog key={presentation} presentation={presentation} overview={overview} /></Suspense>
}
