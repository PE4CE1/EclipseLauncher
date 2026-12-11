import React, { useEffect } from 'react'
import { FriendsWindow } from './components/friends/FriendsWindow'
import { initFriendsWindowSocial } from './services/socialService'
import { useGameStore } from './store/gameStore'

export const FriendsStandaloneApp: React.FC = () => {
  useEffect(() => {
    // Give the committed panel a frame before asking Electron to reveal the window.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => window.electronAPI?.friendsWindowReady?.())
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    const previous = useGameStore.persist.getOptions().storage
    // A secondary renderer must not overwrite newer launcher settings with its cached snapshot.
    useGameStore.persist.setOptions({ storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } })
    const stop = initFriendsWindowSocial()
    return () => { stop(); useGameStore.persist.setOptions({ storage: previous }) }
  }, [])

  return (
    <div className="w-screen h-screen overflow-hidden bg-transparent relative">
      <FriendsWindow isStandalone={true} />
    </div>
  )
}
