import { lazy, useEffect, useState } from 'react'
import { SceneTransition } from '../shared/SceneTransition'
import { registerMemoryResource } from '../../services/memoryResources'

const Home = lazy(() => import('./HomeView').then(module => ({ default: module.HomeView })))
const KEEP_HOME_MS = 15_000

export function HomeViewScene({ active, covered }: { active: boolean; covered: boolean }) {
  const [retained, setRetained] = useState(active)

  useEffect(() => {
    if (active) {
      setRetained(true)
      return
    }
    if (!retained) return

    // Quick navigation can reuse the same image elements. Free the hidden page
    // after a short absence, or immediately when the launcher becomes hidden.
    const release = () => setRetained(false)
    if (document.hidden) {
      release()
      return
    }
    const unregister = registerMemoryResource('retained-home', release)
    const timer = setTimeout(release, KEEP_HOME_MS)
    const visibility = () => { if (document.hidden) release() }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      unregister()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active, retained])

  if (!active && !retained) return null
  return (
    <SceneTransition
      sceneKey={`${active}:${covered}`}
      enabled={active && !covered}
      animateOnMount
      hidden={!active}
      data-view-scene="home"
      className="h-full w-full relative"
    >
      <Home active={active} />
    </SceneTransition>
  )
}
