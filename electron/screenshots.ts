import { app, desktopCapturer, screen, shell } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { EclipseScreenshot, ScreenshotResult } from '../src/types/screenshot'

const screenshotName = /^(\d{13})_[a-f0-9-]{36}\.png$/
const MAX_EDGE = 4096

function windowThumbnailSize(source: string): Promise<{ width: number; height: number } | undefined> {
  const handle = /^window:(\d{1,20}):/.exec(source)?.[1]
  if (process.platform !== 'win32' || !handle) return Promise.resolve(undefined)
  const helper = path.join(app.getAppPath(), 'electron/native/NativeDisplayInfo.exe').replace(/([\\/])app\.asar([\\/])/i, '$1app.asar.unpacked$2')
  return new Promise(resolve => {
    execFile(helper, ['--window', handle], { windowsHide: true, timeout: 2000, maxBuffer: 16384 }, (error, output) => {
      if (!error) {
        try {
          const size = JSON.parse(output)?.[0]
          if (Number.isSafeInteger(size?.width) && size.width > 0 && Number.isSafeInteger(size?.height) && size.height > 0) {
            const scale = Math.min(1, MAX_EDGE / Math.max(size.width, size.height))
            resolve({ width: Math.round(size.width * scale), height: Math.round(size.height * scale) })
            return
          }
        } catch { /* Older installs can still use Chromium's capture dimensions. */ }
      }
      resolve(undefined)
    })
  })
}

export function createScreenshotLibrary(getClipsFolder: () => string, getSource: () => string | undefined) {
  let capturing = false

  async function directory(create = false) {
    const folder = path.resolve(getClipsFolder(), 'Screenshots')
    if (create) await fs.mkdir(folder, { recursive: true })
    const entry = await fs.lstat(folder)
    if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('Invalid screenshot folder')
    return folder
  }

  function item(folder: string, name: string): EclipseScreenshot {
    return { id: name, createdAt: Number(name.slice(0, 13)), imageUrl: `local-media://file/${encodeURIComponent(path.join(folder, name).replace(/\\/g, '/'))}` }
  }

  async function capture(): Promise<ScreenshotResult> {
    if (capturing) return { success: false, error: 'busy' }
    capturing = true
    try {
      const requested = getSource()
      const isWindow = requested?.startsWith('window:') === true
      const primary = screen.getPrimaryDisplay()
      const screens = screen.getAllDisplays()
      const size = (dimension: 'width' | 'height') => Math.min(MAX_EDGE, Math.max(isWindow ? 1920 : 1, ...screens.map(display => Math.ceil(display.size[dimension] * display.scaleFactor))))
      let png: Buffer
      try {
        const nativeSize = isWindow && requested ? await windowThumbnailSize(requested) : undefined
        const sources = await desktopCapturer.getSources({ types: [isWindow ? 'window' : 'screen'], thumbnailSize: nativeSize ?? { width: size('width'), height: size('height') } })
        const usePrimary = !requested || requested === 'screen:0:0'
        const source = sources.find(entry => entry.id === requested) ?? (usePrimary ? sources.find(entry => entry.display_id === String(primary.id)) : undefined)
        if (!source || source.thumbnail.isEmpty()) return { success: false, error: 'source-unavailable' }
        png = source.thumbnail.toPNG()
        if (!png.length) return { success: false, error: 'capture-failed' }
      } catch { return { success: false, error: 'capture-failed' } }

      const name = `${Date.now()}_${randomUUID()}.png`
      try {
        const folder = await directory(true)
        const temp = path.join(folder, name + '.tmp')
        try {
          await fs.writeFile(temp, png, { flag: 'wx' })
          await fs.rename(temp, path.join(folder, name))
        } finally { await fs.unlink(temp).catch(() => {}) }
        return { success: true, screenshot: item(folder, name) }
      } catch { return { success: false, error: 'storage-failed' } }
    } finally { capturing = false }
  }

  return {
    capture,
    async list(): Promise<EclipseScreenshot[]> {
      try {
        const folder = await directory()
        const names = (await fs.readdir(folder, { withFileTypes: true })).filter(entry => entry.isFile() && screenshotName.test(entry.name)).map(entry => entry.name)
        return names.sort().reverse().map(name => item(folder, name))
      } catch { return [] }
    },
    async reveal(id: unknown): Promise<boolean> {
      if (typeof id !== 'string' || !screenshotName.test(id)) return false
      try {
        const file = path.join(await directory(), id)
        if (!(await fs.lstat(file)).isFile()) return false
        shell.showItemInFolder(file)
        return true
      } catch { return false }
    },
  }
}
