import { useEffect, useRef } from 'react'

export type Direction = 'up' | 'down' | 'left' | 'right'
export type Navigation = Direction | 'confirm' | 'back' | 'previous-tab' | 'next-tab'

export const pictureControl = '[data-bp-focus], [data-bp-native-controls] :is(button, input, textarea, select, summary, a[href])'

export function pictureControls(scope: HTMLElement) {
  return [...scope.querySelectorAll<HTMLElement>(pictureControl)].filter(item =>
    !item.matches(':disabled, [tabindex="-1"]') && !item.closest('[inert], [hidden], [aria-hidden="true"]') && item.getClientRects().length > 0)
}

export function focusDirection(scope: HTMLElement, direction: Direction) {
  const controls = pictureControls(scope)
  const current = document.activeElement
  if (!(current instanceof HTMLElement) || !controls.includes(current)) { controls[0]?.focus(); return }
  const origin = current.getBoundingClientRect()
  const horizontal = direction === 'right' || direction === 'left'
  const sign = direction === 'right' || direction === 'down' ? 1 : -1
  let best: HTMLElement | undefined, distance = Infinity
  for (const candidate of controls) {
    if (candidate === current) continue
    const rect = candidate.getBoundingClientRect()
    const dx = (rect.left + rect.right - origin.left - origin.right) / 2
    const dy = (rect.top + rect.bottom - origin.top - origin.bottom) / 2
    const ahead = (horizontal ? dx : dy) * sign
    if (ahead < 2) continue
    const across = Math.abs(horizontal ? dy : dx)
    const sameLane = horizontal ? rect.top < origin.bottom && rect.bottom > origin.top : rect.left < origin.right && rect.right > origin.left
    const score = ahead + across * (sameLane ? .7 : 3.4) + (sameLane ? 0 : 24)
    if (score < distance) { best = candidate; distance = score }
  }
  best?.focus({ preventScroll: true })
  best?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

const digitalBindings = [[12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']] as const
const actionBindings = [[0, 'confirm'], [1, 'back'], [4, 'previous-tab'], [5, 'next-tab']] as const

export function useControllerNavigation(enabled: boolean, navigate: (action: Navigation) => void) {
  const handler = useRef(navigate)
  handler.current = navigate
  useEffect(() => {
    if (!enabled || !navigator.getGamepads) return
    let frame = 0, previous = 0, direction: Direction | undefined, repeatAt = 0, slot: number | undefined
    let idlePoll: ReturnType<typeof setTimeout>
    const poll = (now: number) => {
      const pad = !document.hidden && document.hasFocus() && navigator.getGamepads().find(entry => entry?.connected && entry.mapping === 'standard')
      if (!pad) {
        slot = direction = undefined
        idlePoll = setTimeout(() => { frame = requestAnimationFrame(poll) }, 200)
        return
      }
      frame = requestAnimationFrame(poll)
      let pressed = 0
      for (const [id] of actionBindings) if (pad.buttons[id]?.pressed) pressed |= 1 << id
      const x = pad.axes[0] || 0, y = pad.axes[1] || 0
      const stick = Math.max(Math.abs(x), Math.abs(y)) > .54
        ? Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up') : undefined
      const next = digitalBindings.find(([id]) => pad.buttons[id]?.pressed)?.[1] ?? stick
      if (slot !== pad.index) {
        slot = pad.index
        previous = pressed
        direction = next
        repeatAt = next ? Infinity : 0
        return
      }
      if (next !== direction || (next && now >= repeatAt)) {
        repeatAt = now + (next === direction ? 110 : 290)
        direction = next
        if (next) handler.current(next)
      }
      const newlyPressed = pressed & ~previous
      if (newlyPressed) for (const [id, action] of actionBindings) if (newlyPressed & (1 << id)) handler.current(action)
      previous = pressed
    }
    frame = requestAnimationFrame(poll)
    return () => { cancelAnimationFrame(frame); clearTimeout(idlePoll) }
  }, [enabled])
}
