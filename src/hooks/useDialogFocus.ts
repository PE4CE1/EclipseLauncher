import { useLayoutEffect, useRef, type RefObject } from 'react'

export function useDialogFocus(root:RefObject<HTMLElement>, close:()=>void, enabled = true, background?:RefObject<HTMLElement>) {
  const callback = useRef(close)
  callback.current = close
  useLayoutEffect(() => {
    if (!enabled) return
    const previous = document.activeElement as HTMLElement|null
    const surface = background?.current
    const wasInert = surface?.inert
    if (surface) surface.inert = true
    root.current?.querySelector<HTMLElement>('[data-dialog-close]')?.focus({preventScroll:true})
    const keydown = (event:KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (document.querySelector('[data-app-select-menu][data-state="open"]')) return
      if (document.fullscreenElement) return
      if (event.key === 'Escape') { event.preventDefault();event.stopPropagation();callback.current() }
      if (event.key !== 'Tab') return
      const nodes = [...(root.current?.querySelectorAll<HTMLElement>('button,a[href],input,select,textarea,[tabindex]') || [])]
        .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && !node.closest('[inert]') && node.getClientRects().length > 0)
      const first = nodes[0], last = nodes[nodes.length-1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root.current)) { event.preventDefault();last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault();first?.focus() }
    }
    // Let controls inside the drawer handle Escape before the surrounding dialog.
    const capture = !background
    window.addEventListener('keydown',keydown,capture)
    return () => {
      window.removeEventListener('keydown',keydown,capture)
      if (surface) surface.inert = wasInert ?? false
      if (previous?.isConnected) previous.focus({preventScroll:true})
    }
  },[enabled,root,background])
}
