import type { BrowserWindow } from 'electron'

const previousFullscreen = new WeakMap<BrowserWindow, boolean>()
const changes = new WeakMap<BrowserWindow, Promise<boolean>>()

export function isBigPictureFullscreen(window: BrowserWindow) {
  return previousFullscreen.has(window)
}

function changeFullscreen(window: BrowserWindow, enabled: boolean): Promise<boolean> {
  if (window.isDestroyed()) return Promise.resolve(false)
  const current = window.isFullScreen()
  const previous = previousFullscreen.get(window)
  if (!enabled && previous === undefined) return Promise.resolve(true)
  if (enabled && previous === undefined) previousFullscreen.set(window, current)
  const target = enabled || previous === true
  if (target === current) {
    if (!enabled) previousFullscreen.delete(window)
    return Promise.resolve(true)
  }
  return new Promise(resolve => {
    const finish = (success: boolean) => {
      clearTimeout(deadline)
      if (target) window.removeListener('enter-full-screen', reached)
      else window.removeListener('leave-full-screen', reached)
      window.removeListener('closed', closed)
      if (!enabled) previousFullscreen.delete(window)
      resolve(success)
    }
    const reached = () => finish(true)
    const closed = () => finish(false)
    const deadline = setTimeout(() => finish(!window.isDestroyed() && window.isFullScreen() === target), 900)
    if (target) window.once('enter-full-screen', reached)
    else window.once('leave-full-screen', reached)
    window.once('closed', closed)
    try { window.setFullScreen(target) } catch { finish(false) }
  })
}

export function setBigPictureFullscreen(window: BrowserWindow, enabled: boolean) {
  // A close during entry must restore the bounds saved before the native transition.
  const change = (changes.get(window) ?? Promise.resolve()).then(() => changeFullscreen(window, enabled))
  changes.set(window, change)
  void change.then(() => { if (changes.get(window) === change) changes.delete(window) })
  return change
}
