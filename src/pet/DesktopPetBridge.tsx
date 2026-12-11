import { useEffect } from 'react'
import { useGameStore } from '../store/gameStore'
import { useUIStore } from '../store/uiStore'
import { isLocallyInstalled } from '../services/gameInstallation'
import { runtimeMode } from '../services/runtimeMode'
import type { InstalledGame, LibraryGame } from '../types/game'
import type { PetGame } from '../types/desktopPet'

function libraryForPet(): PetGame[] {
  const state = useGameStore.getState()
  let library = state.library, installed = state.installedGames
  if (runtimeMode === 'clips') {
    try {
      const saved = JSON.parse(localStorage.getItem('gamehub-store') || '{}').state
      if (Array.isArray(saved?.library)) library = saved.library
      if (Array.isArray(saved?.installedGames)) installed = saved.installedGames
    } catch { /* The current in-memory library remains available. */ }
  }
  const records = new Map<string, PetGame>()
  for (const game of [...installed, ...library] as Array<InstalledGame | LibraryGame>) {
    if (!game || !isLocallyInstalled(game) || typeof game.name !== 'string') continue
    const target = game.launchUrl || ('executable' in game ? game.executable : undefined) || game.installPath
    if (!target || typeof target !== 'string') continue
    records.set(`${game.name.toLowerCase()}\n${target}`, { name: game.name, target })
    if (records.size >= 2048) break
  }
  return [...records.values()]
}

export function DesktopPetBridge() {
  useEffect(() => {
    const api = window.electronAPI?.desktopPet
    if (!api) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      clearTimeout(timer)
      if (!useGameStore.getState().settings.petEnabled) return
      void api.setLibrary(libraryForPet()).catch(() => {})
    }
    const request = api.onLibraryRequest(refresh)
    const navigate = api.onNavigate(view => {
      const ui = useUIStore.getState()
      if (view === 'friends') ui.setIsFriendsOpen(true)
      else ui.setActiveView(view)
    })
    const unsubscribe = useGameStore.subscribe((state, previous) => {
      if (state.settings.petEnabled !== previous.settings.petEnabled || state.library !== previous.library || state.installedGames !== previous.installedGames) {
        clearTimeout(timer)
        if (state.settings.petEnabled) timer = setTimeout(refresh, 200)
      }
    })
    refresh()
    return () => { clearTimeout(timer); unsubscribe(); request(); navigate() }
  }, [])
  return null
}
