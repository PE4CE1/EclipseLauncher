import { app, type BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'

export function disableChromiumWindowAnimations(): void {
  // Chromium's Aura compositor animates window visibility separately from CSS
  // and DWM. This must be set before creating the first BrowserWindow.
  // https://source.chromium.org/chromium/chromium/src/+/main:ui/wm/core/window_animations.cc
  if (process.platform === 'win32') app.commandLine.appendSwitch('wm-window-animations-disabled')
}

function windowEffectsHelper() {
  return [
    path.join(app.getAppPath(), 'electron/native/OverlayWindowEffects.exe').replace(/([\\/])app\.asar([\\/])/i, '$1app.asar.unpacked$2'),
    path.join(__dirname, '../electron/native/OverlayWindowEffects.exe'),
  ].find(file => fs.existsSync(file))
}

export async function readForegroundProcessId(): Promise<number | undefined> {
  if (process.platform !== 'win32') return
  const helper = windowEffectsHelper()
  if (!helper) return
  return new Promise(resolve => {
    execFile(helper, ['--foreground-pid'], { windowsHide: true, timeout: 1000, maxBuffer: 1024 }, (error, output) => {
      resolve(!error && /^[1-9]\d{0,9}$/.test(output.trim()) ? Number(output) : undefined)
    })
  })
}

export function configureOverlayWindow(window: BrowserWindow): Promise<void> | undefined {
  if (process.platform !== 'win32' || typeof window.getNativeWindowHandle !== 'function') return
  const handle = window.getNativeWindowHandle()
  if (handle.length !== 4 && handle.length !== 8) return Promise.reject(new Error('Invalid overlay window handle'))
  const id = handle.length === 8 ? handle.readBigUInt64LE().toString() : String(handle.readUInt32LE())
  const helper = windowEffectsHelper()
  if (!helper) return Promise.reject(new Error('Overlay window effects helper is missing'))
  // Runs once before the first show, exits immediately, and never polls input.
  return new Promise<void>((resolve, reject) => {
    execFile(helper, [id, String(process.pid)], { windowsHide: true, timeout: 2000, maxBuffer: 1024 }, (error, output) => {
      if (error) reject(error)
      else if (output.trim() !== 'overlay-ready') reject(new Error('Overlay helper did not confirm its shell and animation settings'))
      else resolve()
    })
  })
}
