import { useInsertionEffect, useLayoutEffect, type ReactNode } from 'react'
import { MotionConfig, MotionGlobalConfig } from 'framer-motion'
import { useReducedMotionPreference } from '../../hooks/useReducedMotionPreference'
import { useGameStore } from '../../store/gameStore'
import { normalizeMotionPreference, normalizeSidebarSelection, normalizeUIFont, normalizeUIScale } from '../../types/appearance'
import './app-appearance.css'
import './sidebar-selection.css'

export function AppAppearance({ children }: { children: ReactNode }) {
  const scale = useGameStore(state => normalizeUIScale(state.settings.uiScale))
  const font = useGameStore(state => normalizeUIFont(state.settings.uiFont))
  const compact = useGameStore(state => state.settings.compactLayout === true)
  const motion = useGameStore(state => normalizeMotionPreference(state.settings.motionPreference))
  const reduced = useReducedMotionPreference()
  const { preset, animatedBorder } = normalizeSidebarSelection(useGameStore(state => state.settings.sidebarSelection))

  useInsertionEffect(() => {
    MotionGlobalConfig.skipAnimations = motion === 'off'
    return () => { MotionGlobalConfig.skipAnimations = false }
  }, [motion])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.eclipseFont = font
    return () => { delete root.dataset.eclipseFont }
  }, [font])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.sidebarSelection = preset
    return () => { delete root.dataset.sidebarSelection }
  }, [preset])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.toggleAttribute('data-sidebar-border-trace', animatedBorder)
    return () => { root.removeAttribute('data-sidebar-border-trace') }
  }, [animatedBorder])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--eclipse-ui-scale', String(scale / 100))
    root.dataset.eclipseDensity = compact ? 'compact' : 'comfortable'
    root.dataset.eclipseMotion = motion === 'system' && reduced ? 'reduced' : motion
    return () => {
      root.style.removeProperty('--eclipse-ui-scale')
      delete root.dataset.eclipseDensity
      delete root.dataset.eclipseMotion
    }
  }, [compact, motion, reduced, scale])

  return <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>{children}</MotionConfig>
}
