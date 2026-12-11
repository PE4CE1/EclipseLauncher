import { app, type BrowserWindow } from 'electron'
import { autoUpdater, type UpdateDownloadedEvent } from 'electron-updater'
import { unlink } from 'node:fs/promises'
import path from 'node:path'
import { ipcMain } from './ipcSecurity'
import { InvalidUpdateInstallerError, launchWindowsUpdate, type VerifiedWindowsUpdate } from './windowsUpdateInstaller'
import { limitUpdateTransfers } from './updateBandwidth'
import { updatePercent } from '../src/services/updatePresentation'
import type { AppUpdateResult, AppUpdateState } from '../src/types/appUpdate'

interface UpdaterOptions {
  getWindow: () => BrowserWindow | null
  isAutoCheckEnabled: () => boolean
  getLanguage: () => 'en' | 'de'
  prepareToRestart: () => boolean
  cancelRestart: () => void
  isGaming?: () => boolean
  notifyAvailable?: (version: string) => Promise<void>
}

const UPDATE_CHECK_INTERVAL_MS = 10 * 60_000

function verifiedInstaller(info: UpdateDownloadedEvent): VerifiedWindowsUpdate | undefined {
  const file = info.downloadedFile
  if (!file || !path.isAbsolute(file) || path.extname(file).toLowerCase() !== '.exe') return
  const metadata = info.files?.find(item => {
    try {
      const pathname = decodeURIComponent(new URL(item.url, 'https://github.com/').pathname)
      return path.basename(pathname).replace(/ /g, '-') === path.basename(file)
    } catch { return false }
  })
  if (!metadata || !/^[A-Za-z0-9+/]{86}==$/.test(metadata.sha512)) return
  return { file, version: info.version, sha512: metadata.sha512, requiresElevation: metadata.isAdminRightsRequired === true }
}

export function initUpdater(options: UpdaterOptions) {
  const supported = app.isPackaged && process.platform === 'win32'
  let state: AppUpdateState = { status: 'idle' }
  let work: Promise<AppUpdateResult> | undefined
  let downloaded: VerifiedWindowsUpdate | undefined
  let announced: string | undefined

  function publish(next: AppUpdateState) {
    state = next
    const window = options.getWindow()
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('updater:status', next)
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false
  autoUpdater.disableWebInstaller = true
  // The NSIS executor also supplies blockmaps and differential HTTP range responses.
  const executor = (autoUpdater as typeof autoUpdater & { httpExecutor?: Parameters<typeof limitUpdateTransfers>[0] }).httpExecutor
  const stopThrottling = supported && executor && options.isGaming
    ? limitUpdateTransfers(executor, () => state.status === 'downloading', options.isGaming)
    : undefined

  // Promise rejections below handle these failures once, including errors for
  // which electron-updater both emits an event and rejects the operation.
  autoUpdater.on('error', () => {})
  autoUpdater.on('download-progress', info => {
    if (state.status !== 'downloading') return
    const percent = Math.floor(updatePercent(info.percent))
    if (state.percent !== percent) publish({ ...state, percent })
  })
  autoUpdater.on('update-downloaded', info => {
    if (state.status === 'downloading' && state.version === info.version) downloaded = verifiedInstaller(info)
  })

  async function checkAndDownload(): Promise<AppUpdateResult> {
    let step: 'check' | 'download' = 'check'
    publish({ status: 'checking' })
    try {
      const result = await autoUpdater.checkForUpdates()
      if (!result) {
        publish({ status: 'idle' })
        return { success: false, reason: 'unsupported' }
      }
      if (!result.isUpdateAvailable) {
        publish({ status: 'current' })
        return { success: true }
      }
      step = 'download'
      downloaded = undefined
      const version = result.updateInfo.version
      publish({ status: 'downloading', version, percent: 0 })
      if (announced !== version) {
        announced = version
        void options.notifyAvailable?.(version).catch(error => console.warn('[Updater] Could not announce the update:', error))
      }
      await autoUpdater.downloadUpdate()
      if (!downloaded) throw new Error('Missing verified Windows installer')
      publish({ status: 'ready', version })
      return { success: true }
    } catch (error) {
      downloaded = undefined
      console.warn(`[Updater] ${step} failed:`, error)
      publish({ status: 'error', step })
      return { success: false, reason: step }
    }
  }

  function check(): Promise<AppUpdateResult> {
    if (!supported) return Promise.resolve({ success: false, reason: 'unsupported' })
    if (work) return work
    if (state.status === 'ready' || state.status === 'installing') return Promise.resolve({ success: true })
    work = checkAndDownload().finally(() => { work = undefined })
    return work
  }

  async function install(): Promise<AppUpdateResult> {
    if (!supported) return { success: false, reason: 'unsupported' }
    if (state.status !== 'ready' || !downloaded || work) return { success: false, reason: 'unavailable' }
    const update = downloaded
    if (!options.prepareToRestart()) {
      publish({ status: 'ready', version: update.version, issue: 'busy' })
      return { success: false, reason: 'busy' }
    }
    publish({ status: 'installing', version: update.version })
    try {
      await launchWindowsUpdate(update, options.getLanguage())
      setImmediate(() => app.quit())
      return { success: true }
    } catch (error) {
      console.warn('[Updater] Install handoff failed:', error)
      options.cancelRestart()
      if (error instanceof InvalidUpdateInstallerError) {
        downloaded = undefined
        // Force electron-updater to fetch a clean copy on the next check.
        await unlink(update.file).catch(() => {})
        publish({ status: 'error', step: 'download' })
        return { success: false, reason: 'download' }
      }
      publish({ status: 'ready', version: update.version, issue: 'install' })
      return { success: false, reason: 'install' }
    }
  }

  const fromLauncher = (event: Electron.IpcMainInvokeEvent) => event.sender === options.getWindow()?.webContents
  ipcMain.handle('updater:get-status', event => fromLauncher(event) ? state : { status: 'idle' })
  ipcMain.handle('updater:check', event => fromLauncher(event) ? check() : { success: false, reason: 'unavailable' })
  ipcMain.handle('updater:install', event => fromLauncher(event) ? install() : { success: false, reason: 'unavailable' })

  if (supported) {
    const checkAutomatically = () => { if (options.isAutoCheckEnabled()) void check() }
    const startup = setTimeout(checkAutomatically, 0)
    const periodic = setInterval(checkAutomatically, UPDATE_CHECK_INTERVAL_MS)
    app.once('will-quit', () => { clearTimeout(startup); clearInterval(periodic); stopThrottling?.() })
  }
}
