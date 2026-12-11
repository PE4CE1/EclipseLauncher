import { useLayoutEffect, useRef } from 'react'
import { useReducedMotionPreference } from '../../hooks/useReducedMotionPreference'
import { useGameStore } from '../../store/gameStore'

export function SidebarSelectionIndicator({ selectedId, order }: { selectedId?: string; order?: number }) {
  const enabled = useGameStore(state => state.settings.sidebarSelection?.animated === true)
  const reducedMotion = useReducedMotionPreference()
  const indicator = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const surface = indicator.current
    const container = surface?.parentElement
    const item = selectedId ? document.getElementById(selectedId) : null
    if (!surface || !container || item?.parentElement !== container) {
      surface?.removeAttribute('data-positioned')
      return
    }

    // Layout offsets stay relative to the list when its viewport scrolls or zooms.
    const position = () => {
      const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = item
      surface.style.width = `${offsetWidth}px`
      surface.style.height = `${offsetHeight}px`
      surface.style.transform = `translate(${offsetLeft}px, ${offsetTop}px)`
      surface.setAttribute('data-positioned', '')
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(container)
    observer.observe(item)
    return () => observer.disconnect()
  }, [enabled, reducedMotion, selectedId, order])

  return enabled && !reducedMotion && selectedId
    ? <span ref={indicator} className="sidebar-selection-indicator" aria-hidden="true" />
    : null
}
