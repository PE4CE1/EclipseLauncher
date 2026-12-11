import { app, BrowserWindow, dialog, screen, session, shell, type WebContents } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { ipcMain } from './ipcSecurity'
import { getSteamLibraryFolders, getSteamPath } from './scanner'
import { fetchWorkshopWallpapers } from './wallpaperWorkshop'
import { hasWallpaperEngineManifest, loadWallpaper, scanWorkshopWallpapers, serveWallpaperAsset, wallpaperIdFromUrl,
  wallpaperOrigin, wallpaperScheme, type WallpaperFiles } from './wallpaperLibrary'
import { wallpaperPlayerPage, wallpaperRuntimeScript } from './wallpaperPlayer'
import { createWorkshopWallpaperInstall } from './workshopWallpaperInstall'
import { openExternalApplication } from './externalLaunch'
import { createWallpaperCatalog, liveWallpaperPageUrl, liveWallpaperRecord, normalizeLiveWallpaperEntry, serveLiveWallpaperVideo,
  storedWallpaperPageUrl } from './wallpaperCatalog'
import { loadLiveWallpaperDownload, removeLiveWallpaperDownload, saveLiveWallpaperDownload } from './liveWallpaperDownloads'
import { defaultWallpaperPerformance, wallpaperFrameRates, type LiveWallpaperEntry, type WallpaperAssignment, type WallpaperPerformance, type WallpaperState } from '../src/types/wallpapers'

interface Selection { input: string; workshopId?: string; display: string; still: boolean; stream?: { video: string; title: string; picture?: string } }
interface WallpaperPreferences { imports: string[]; selections: Selection[]; liveFavorites: LiveWallpaperEntry[]; performance: WallpaperPerformance }
interface DesktopSlot {
  selection: Selection
  files: WallpaperFiles
  window?: BrowserWindow
  error?: boolean
}

const preferencesName = 'desktop-wallpaper.json'
const partition = 'eclipse-wallpaper-player'

class DesktopLayerError extends Error {}

const nativeWallpaperHost = () => path.join(app.getAppPath(), 'electron/native/EclipseWallpaperHost.exe')
  .replace(/([\\/])app\.asar([\\/])/i, '$1app.asar.unpacked$2')

function wallpaperPerformance(value: unknown, fallback = defaultWallpaperPerformance): WallpaperPerformance {
  const saved = value && typeof value === 'object' ? value as Partial<WallpaperPerformance> : {}
  return {
    maxFps: wallpaperFrameRates.find(fps => fps === saved.maxFps) ?? fallback.maxFps,
    pauseWhenUnfocused: typeof saved.pauseWhenUnfocused === 'boolean' ? saved.pauseWhenUnfocused : fallback.pauseWhenUnfocused,
    gameBehavior: saved.gameBehavior === 'pause' || saved.gameBehavior === 'hide' ? saved.gameBehavior : fallback.gameBehavior,
  }
}

function watchDesktopFocus(onChange: (focused: boolean | undefined) => void) {
  const child = spawn(nativeWallpaperHost(), ['--watch-focus'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: child.stdout })
  let stopped = false
  const end = (failed: boolean) => {
    if (stopped) return
    stopped = true
    clearTimeout(deadline)
    lines.close()
    child.stdin.end()
    if (failed) {
      child.kill()
      onChange(undefined)
    }
  }
  const deadline = setTimeout(() => end(true), 3000)
  child.stdin.on('error', () => end(true))
  child.stdout.on('error', () => end(true))
  child.once('error', () => end(true))
  child.once('exit', () => end(true))
  lines.on('line', line => {
    if (stopped || (line !== 'desktop' && line !== 'app')) return
    clearTimeout(deadline)
    onChange(line === 'desktop')
  })
  return () => end(false)
}

function attachWallpaper(window: BrowserWindow, bounds: Electron.Rectangle, signal?: AbortSignal) {
  const native = window.getNativeWindowHandle()
  const handle = native.length === 8 ? native.readBigUInt64LE().toString() : String(native.readUInt32LE())
  const args = [handle, process.pid, bounds.x, bounds.y, bounds.width, bounds.height].map(String)
  return new Promise<void>((resolve, reject) => {
    execFile(nativeWallpaperHost(), args, { windowsHide: true, timeout: 2500, maxBuffer: 1024, signal }, (error, output, detail) => {
      if (error || output.trim() !== 'wallpaper-ready') {
        const code = /^[a-z]+:\d+$/.test(detail.trim()) ? detail.trim() : error?.code ?? 'unconfirmed'
        reject(new DesktopLayerError(`Windows wallpaper layer is unavailable (${code})`))
      }
      else resolve()
    })
  })
}

const rendererFile = () => app.isPackaged
  ? path.join(app.getAppPath(), 'dist/wallpaper-scene-renderer.js')
  : path.join(app.getAppPath(), 'node_modules/webwallgl/webwallgl.global.min.js')
const scriptHeaders = { 'Content-Type': 'text/javascript; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }

async function untilAborted<T>(task: Promise<T>, signal: AbortSignal) {
  let onAbort: (() => void) | undefined
  const cancelled = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason)
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
  try { return await Promise.race([task, cancelled]) }
  finally { if (onAbort) signal.removeEventListener('abort', onAbort) }
}

function observeWallpaper(window: BrowserWindow, failureOnly = false) {
  return window.webContents.executeJavaScript(`new Promise(resolve => {
    const root = document.documentElement;
    const check = () => {
      const state = root.dataset.wallpaperState;
      if (!state || (${failureOnly} && state !== 'failed')) return;
      observer.disconnect();
      resolve(state);
    };
    const observer = new MutationObserver(check);
    observer.observe(root, { attributes: true, attributeFilter: ['data-wallpaper-state'] });
    check();
  })`) as Promise<'ready' | 'failed'>
}

async function waitForWallpaper(window: BrowserWindow, url: string, remote: boolean, signal?: AbortSignal) {
  let deadline: ReturnType<typeof setTimeout> | undefined
  const ready = window.loadURL(url).then(() => observeWallpaper(window))
  const timeout = new Promise<never>((_, reject) => {
    deadline = setTimeout(() => reject(new Error('Wallpaper first frame timed out')), remote ? 10_000 : 16_000)
  })
  try {
    const started = Promise.race([ready, timeout])
    if (await (signal ? untilAborted(started, signal) : started) !== 'ready') throw new Error('Wallpaper could not be decoded')
  } finally { if (deadline) clearTimeout(deadline) }
}

export function initDesktopWallpaper(owner: () => WebContents | undefined, initialGame: boolean) {
  const liveCatalog = createWallpaperCatalog()
  const configPath = path.join(app.getPath('userData'), preferencesName)
  const downloadRoot = path.join(app.getPath('userData'), 'Wallpaper Downloads')
  const assets = new Map<string, WallpaperFiles>()
  const onlineAssets = new Map<string, WallpaperFiles>()
  const downloads = new Map<string, WallpaperFiles>()
  const downloadTasks = new Map<string, Promise<WallpaperState>>()
  const downloadLifetime = new AbortController()
  const desktopAssets = new Map<string, { files: WallpaperFiles; still: boolean; fps: WallpaperPerformance['maxFps'] }>()
  const slots = new Map<string, DesktopSlot>()
  const desktopStarts = new Map<AbortController, string>()
  const scheduledRestores = new Map<string, ReturnType<typeof setTimeout>>()
  const playerFrameRates = new WeakMap<BrowserWindow, number>()
  const playerFocus = new WeakMap<BrowserWindow, { paused: boolean }>()
  const pendingPlayers = new Set<AbortController>()
  let localList: WallpaperFiles[] = [], localExpires = 0, scanning: Promise<void> | undefined
  let preferences: WallpaperPreferences = { imports: [], selections: [], liveFavorites: [], performance: defaultWallpaperPerformance }
  let preview: BrowserWindow | undefined
  let playerSession: Electron.Session | undefined
  let gameRunning = initialGame, disposed = false
  let gameWallpaper: 'play' | 'pause' | 'hide' | undefined
  let desktopFocused: boolean | undefined, focusUnavailable = false
  let stopFocusWatch: (() => void) | undefined
  let steamAppMissing: boolean | undefined
  let scheduledDisplayUpdate: ReturnType<typeof setTimeout> | undefined
  let queue: Promise<unknown> = Promise.resolve()
  const transact = <T>(job: () => Promise<T>) => {
    const result = queue.then(() => {
      if (disposed) throw new Error('Wallpaper service is closing')
      return job()
    })
    queue = result.catch(() => {})
    return result
  }
  const state = (): WallpaperState => {
    const primary = String(screen.getPrimaryDisplay().id)
    const displays = screen.getAllDisplays().map((display, index) => ({
      id: String(display.id), label: display.label || `Display ${index + 1}`, primary: String(display.id) === primary,
    }))
    const assignments = displays.map(({ id }): WallpaperAssignment => {
      const slot = slots.get(id)
      const reason = slot && pauseReason(slot.files, slot.selection.still)
      return { display: id, selected: slot?.files.item, paused: !!reason, pauseReason: reason,
        starting: isStarting(id), desktopError: slot?.error === true }
    })
    const current = assignments.find(item => item.display === primary && (item.selected || item.starting))
      ?? assignments.find(item => item.selected || item.starting)
      ?? assignments.find(item => item.display === primary)
      ?? { display: primary, paused: false, starting: false, desktopError: false }
    return { ...current, assignments, displays, performance: preferences.performance, focusUnavailable, steamAppMissing,
      installs: workshopInstall.snapshot(), liveFavorites: preferences.liveFavorites,
      liveDownloads: [...downloads.values()].map(files => files.item),
      liveDownloading: [...downloadTasks.keys()] }
  }
  const publish = () => {
    const target = owner()
    if (target && !target.isDestroyed() && !disposed) target.send('wallpaper:state', state())
  }
  const animated = (files: WallpaperFiles | undefined, still: boolean) => !!files && !still && files.item.kind !== 'image'
  const shouldHideForGame = () => gameRunning && (gameWallpaper ?? preferences.performance.gameBehavior) === 'hide'
  function pauseReason(files: WallpaperFiles, still: boolean): WallpaperState['pauseReason'] {
    if (shouldHideForGame()) return 'game'
    if (!animated(files, still)) return
    if (gameRunning) return gameWallpaper === 'play' ? undefined : 'game'
    if (process.platform === 'win32' && preferences.performance.pauseWhenUnfocused && desktopFocused !== true) return 'focus'
  }
  function isStarting(display: string) {
    return scheduledRestores.has(display) || [...desktopStarts.values()].includes(display)
  }
  async function startDesktop(display: string, job: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController()
    let completed = false
    desktopStarts.set(controller, display)
    publish()
    try {
      await ready
      if (!controller.signal.aborted && !disposed) await job(controller.signal)
      completed = !controller.signal.aborted
    } catch (error) {
      if (!controller.signal.aborted) throw error
    } finally {
      desktopStarts.delete(controller)
      const slot = slots.get(display)
      // The game can stop while an interrupted player is still shutting down.
      if (completed && slot && !slot.window && !slot.error) recover(display, 3)
      publish()
    }
    return state()
  }
  function cancelRestore(display: string) {
    clearTimeout(scheduledRestores.get(display))
    scheduledRestores.delete(display)
  }
  function cancelDesktopStarts(display?: string) {
    if (display === undefined) {
      for (const id of scheduledRestores.keys()) cancelRestore(id)
    } else cancelRestore(display)
    for (const [controller, id] of desktopStarts) {
      if (display === undefined || id === display) controller.abort()
    }
  }
  const save = async (value: WallpaperPreferences) => {
    const temporary = configPath + '.' + randomUUID() + '.tmp'
    try {
      await fs.writeFile(temporary, JSON.stringify(value), { flag: 'wx' })
      await fs.rename(temporary, configPath)
      preferences = value
    } finally { await fs.unlink(temporary).catch(() => {}) }
  }

  const displayId = (value: string) => value === 'primary' ? String(screen.getPrimaryDisplay().id) : value
  const findDisplay = (id: string) => screen.getAllDisplays().find(display => String(display.id) === id)
  function targetDisplay(value: unknown) {
    if (value === undefined || value === 'primary') return displayId('primary')
    if (typeof value !== 'string' || !/^-?\d{1,16}$/.test(value)) throw new Error('Invalid display')
    return value
  }

  const getPlayerSession = () => {
    if (playerSession) return playerSession
    const isolated = session.fromPartition(partition, { cache: false })
    isolated.setPermissionCheckHandler(() => false)
    isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    isolated.on('will-download', event => event.preventDefault())
    isolated.webRequest.onBeforeRequest((request, callback) => {
      const id = wallpaperIdFromUrl(request.url.startsWith('blob:') ? request.url.slice(5) : request.url)
      callback({ cancel: !id || !desktopAssets.has(id) })
    })
    isolated.protocol.handle(wallpaperScheme, async request => {
      const id = wallpaperIdFromUrl(request.url)
      const entry = id && desktopAssets.get(id)
      if (!entry || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 })
      const pathname = new URL(request.url).pathname
      if (pathname === '/video' && entry.files.remoteVideo && !entry.still) return serveLiveWallpaperVideo(request, entry.files.remoteVideo)
      if (pathname === '/player') return wallpaperPlayerPage(entry.files, entry.still, entry.fps)
      if (pathname === '/player.js') return new Response(wallpaperRuntimeScript, { headers: scriptHeaders })
      if (pathname === '/scene-renderer.js' && entry.files.scene && !entry.still) {
        const code = await fs.readFile(rendererFile(), 'utf8').catch(() => undefined)
        return new Response(code, { status: code ? 200 : 404, headers: scriptHeaders })
      }
      return serveWallpaperAsset(request, entry.files, true)
    })
    playerSession = isolated
    return isolated
  }

  async function createPlayer(files: WallpaperFiles, selection: Selection, parent?: BrowserWindow, signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (!parent && process.platform !== 'win32') throw new Error('Desktop wallpapers require Windows')
    const display = parent ? screen.getPrimaryDisplay() : findDisplay(selection.display)
    if (!display) throw new Error('The selected monitor is disconnected')
    const playerId = randomUUID().replace(/-/g, '')
    const entry = { files: { ...files, item: { ...files.item, id: playerId } }, still: selection.still,
      fps: parent ? defaultWallpaperPerformance.maxFps : preferences.performance.maxFps }
    const position: Electron.BrowserWindowConstructorOptions = parent ? {
      parent, width: Math.min(1100, display.workArea.width), height: Math.min(680, display.workArea.height),
      title: files.item.title, autoHideMenuBar: true,
    } : {
      ...display.bounds, frame: false, thickFrame: false, focusable: false, resizable: false,
      minimizable: false, maximizable: false, fullscreenable: false, hasShadow: false,
    }
    const window = new BrowserWindow({
      ...position, show: false, skipTaskbar: true,
      backgroundColor: '#0a0a0c', paintWhenInitiallyHidden: true,
      webPreferences: { session: getPlayerSession(), sandbox: true, contextIsolation: true, nodeIntegration: false,
        backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    })
    playerFrameRates.set(window, entry.fps)
    if (!parent) window.setIgnoreMouseEvents(true)
    window.webContents.setAudioMuted(true)
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', event => event.preventDefault())
    window.webContents.on('will-redirect', event => event.preventDefault())
    window.webContents.on('will-attach-webview', event => event.preventDefault())
    window.on('closed', () => {
      desktopAssets.delete(playerId)
      if (preview === window) preview = undefined
      const slot = slots.get(selection.display)
      if (slot?.window === window) { slot.window = undefined; slot.error = true; publish() }
    })
    window.webContents.on('render-process-gone', () => { if (!window.isDestroyed()) window.destroy() })
    window.on('unresponsive', () => { if (!window.isDestroyed()) window.destroy() })
    desktopAssets.set(playerId, entry)
    try {
      await waitForWallpaper(window, wallpaperOrigin(playerId) + '/player', !!files.remoteVideo, signal)
      signal?.throwIfAborted()
      if (disposed || window.isDestroyed()) throw new Error('Wallpaper player closed')
      if (!parent) await attachWallpaper(window, screen.dipToScreenRect(window, display.bounds), signal)
      signal?.throwIfAborted()
      if (disposed || window.isDestroyed()) throw new Error('Wallpaper player closed')
      return window
    } catch (error) {
      if (!window.isDestroyed()) window.destroy()
      throw error
    }
  }

  async function prepareDesktopPlayer(files: WallpaperFiles, selection: Selection, signal: AbortSignal) {
    if (shouldHideForGame()) return
    const suspension = new AbortController()
    pendingPlayers.add(suspension)
    try { return await createPlayer(files, selection, undefined, AbortSignal.any([signal, suspension.signal])) }
    catch (error) {
      if (!suspension.signal.aborted || signal.aborted) throw error
    } finally { pendingPlayers.delete(suspension) }
  }

  async function setPlayerPaused(window: BrowserWindow, files: WallpaperFiles, paused: boolean) {
    if ((playerFocus.get(window)?.paused ?? false) === paused || window.isDestroyed()) return
    const request = { paused }
    playerFocus.set(window, request)
    let snapshot: string | undefined
    if (paused && files.webEntry) {
      try {
        const image = await untilAborted(window.webContents.capturePage(), AbortSignal.timeout(1000))
        if (!image.isEmpty()) snapshot = 'data:image/jpeg;base64,' + image.toJPEG(92).toString('base64')
      } catch { /* A Workshop project may supply a poster if its surface was unavailable. */ }
      if (!snapshot && files.picture) snapshot = '/preview'
    }
    if (window.isDestroyed() || playerFocus.get(window) !== request) return
    try {
      await window.webContents.executeJavaScript(`window.setWallpaperFocusPaused(${paused}, ${JSON.stringify(snapshot)})`)
    } catch (error) {
      if (!window.isDestroyed() && playerFocus.get(window) === request) {
        console.warn('[Wallpaper] Could not change playback state:', error)
      }
    }
  }

  async function presentDesktopPlayer(slot: DesktopSlot, next: BrowserWindow, signal: AbortSignal) {
    const { files, selection } = slot
    if (!shouldHideForGame() && pauseReason(files, selection.still)) await setPlayerPaused(next, files, true)
    if (disposed || shouldHideForGame() || signal.aborted || slots.get(selection.display) !== slot || !findDisplay(selection.display)) {
      if (!next.isDestroyed()) next.destroy()
      return
    }
    if (next.isDestroyed()) {
      if (!slot.window) slot.error = true
      return
    }
    showPlayer(slot, next)
    if (animated(files, selection.still)) void setPlayerPaused(next, files, !!pauseReason(files, selection.still))
  }

  function showPlayer(slot: DesktopSlot, next?: BrowserWindow) {
    const old = slot.window
    slot.window = next
    if (next && !next.isDestroyed()) {
      slot.error = false
      next.showInactive()
      if (slot.files.remoteVideo) void observeWallpaper(next, true).then(() => {
        if (slot.window === next && !next.isDestroyed()) next.destroy()
      }).catch(() => {})
    }
    if (old && !old.isDestroyed()) old.destroy()
  }

  function recover(display: string, remaining = 0) {
    const slot = slots.get(display)
    if (!slot || disposed || !findDisplay(display) || shouldHideForGame() || isStarting(display)) return
    void startDesktop(display, async signal => {
      if (slots.get(display) !== slot || shouldHideForGame() || !findDisplay(display)) return
      const next = await prepareDesktopPlayer(slot.files, slot.selection, signal)
      if (next) await presentDesktopPlayer(slot, next, signal)
    }).catch(error => {
      if (disposed || slots.get(display) !== slot || shouldHideForGame() || !findDisplay(display) || isStarting(display)) return
      if (remaining > 0 && error instanceof DesktopLayerError) {
        // Explorer can start after Eclipse on logon.
        scheduledRestores.set(display, setTimeout(() => {
          scheduledRestores.delete(display)
          recover(display, remaining - 1)
        }, 2000))
        publish()
        return
      }
      slot.error = true
      console.warn('[Wallpaper] Could not restore the desktop player:', error.message)
      publish()
    })
  }

  function updatePlaybackForPause() {
    const hideWallpaper = shouldHideForGame()
    if (hideWallpaper) {
      for (const id of scheduledRestores.keys()) cancelRestore(id)
      for (const controller of pendingPlayers) controller.abort()
    }
    for (const [display, slot] of slots) {
      if (hideWallpaper || !findDisplay(display)) {
        showPlayer(slot)
        slot.error = false
      } else if (!slot.window) {
        recover(display, 3)
      } else {
        const { files, selection, window } = slot
        const paused = !!pauseReason(files, selection.still)
        const shouldChangeFps = !selection.still && (files.item.kind === 'video' || files.item.kind === 'scene')
          && playerFrameRates.get(window) !== preferences.performance.maxFps
        if (!paused && shouldChangeFps) recover(display)
        else if (animated(files, selection.still)) void setPlayerPaused(window, files, paused)
      }
    }
    publish()
  }

  function syncFocusWatch() {
    const needed = !disposed && process.platform === 'win32' && preferences.performance.pauseWhenUnfocused
      && [...slots.values()].some(slot => findDisplay(slot.selection.display) && animated(slot.files, slot.selection.still))
    if (!needed) {
      stopFocusWatch?.()
      stopFocusWatch = undefined
      desktopFocused = undefined
      focusUnavailable = false
    } else if (!stopFocusWatch) {
      stopFocusWatch = watchDesktopFocus(focused => {
        focusUnavailable = focused === undefined
        desktopFocused = focused ?? true
        updatePlaybackForPause()
      })
    }
  }

  const ready = transact(async () => {
    const folders = await fs.readdir(downloadRoot, { withFileTypes: true }).catch(() => [])
    for (const folder of folders) {
      if (!folder.isDirectory()) continue
      const files = await loadLiveWallpaperDownload(downloadRoot, folder.name)
      if (files?.item.downloadedFrom) {
        downloads.set(files.item.downloadedFrom, files)
        assets.set(files.item.id, files)
      }
    }
    try {
      const saved = JSON.parse(await fs.readFile(configPath, 'utf8'))
      const liveFavorites = new Map<string, LiveWallpaperEntry>()
      if (Array.isArray(saved.liveFavorites)) {
        for (const entry of saved.liveFavorites) {
          const item = normalizeLiveWallpaperEntry(entry)
          if (item && !liveFavorites.has(item.page)) liveFavorites.set(item.page, item)
        }
      }
      preferences = { imports: Array.isArray(saved.imports) ? saved.imports.filter((file: unknown) => typeof file === 'string').slice(0, 100) : [],
        selections: [], liveFavorites: [...liveFavorites.values()], performance: wallpaperPerformance(saved.performance) }
      const selections = Array.isArray(saved.selections) ? saved.selections.slice(0, 32) : [saved.active]
      for (const entry of selections) {
        if (!entry || typeof entry.input !== 'string' || typeof entry.display !== 'string') continue
        if (entry.display !== 'primary' && !/^-?\d{1,16}$/.test(entry.display)) continue
        const display = displayId(entry.display)
        if (slots.has(display)) continue
        const files = entry.stream && typeof entry.stream === 'object'
          ? downloads.get(storedWallpaperPageUrl(entry.input) || '') ?? liveWallpaperRecord(entry.input, entry.stream)
          : [...downloads.values()].find(record => record.input === entry.input)
            || await loadWallpaper(entry.input, /^\d{1,20}$/.test(entry.workshopId) ? entry.workshopId : undefined)
        const still = entry.still === true
        if (files && (still ? files.item.still : files.item.playable)) {
          const selection = selectionFor(files, display, still)
          preferences.selections.push(selection)
          slots.set(display, { selection, files })
          if (files.remoteVideo) onlineAssets.set(files.item.id, files)
          else assets.set(files.item.id, files)
        }
      }
    } catch { /* Optional configuration may not exist yet. */ }
  })
  session.defaultSession.protocol.handle(wallpaperScheme, request => {
    const id = wallpaperIdFromUrl(request.url)
    const online = id && onlineAssets.get(id)
    if (online && online.remoteVideo && new URL(request.url).pathname === '/video') return serveLiveWallpaperVideo(request, online.remoteVideo)
    const files = id && assets.get(id)
    return files ? serveWallpaperAsset(request, files, false) : new Response(null, { status: 404 })
  })

  const steamLibraries = async () => {
    const steam = await getSteamPath()
    return steam ? getSteamLibraryFolders(steam) : []
  }
  const workshopInstall = createWorkshopWallpaperInstall({
    steamLibraries, open: openExternalApplication, changed: publish,
    async register(files) {
      if (scanning) await scanning
      if (disposed) return
      localList = [files, ...localList.filter(record => record.item.workshopId !== files.item.workshopId)]
      assets.set(files.item.id, files)
    },
  })

  const scan = (force: boolean) => {
    if (scanning) return scanning
    if (!force && Date.now() < localExpires) return Promise.resolve()
    scanning = (async () => {
      const libraries = await steamLibraries()
      const [records, manifestFound] = await Promise.all([scanWorkshopWallpapers(libraries), hasWallpaperEngineManifest(libraries)])
      const missing = libraries.length > 0 ? !manifestFound : undefined
      for (const input of preferences.imports) {
        const file = await loadWallpaper(input)
        if (file) records.push(file)
      }
      for (const { files } of slots.values()) {
        if (!files.remoteVideo && !files.item.downloadedFrom) records.push(files)
      }
      localList = [...new Map(records.map(record => [record.item.id, record])).values()]
      assets.clear()
      for (const record of localList) assets.set(record.item.id, record)
      for (const record of downloads.values()) assets.set(record.item.id, record)
      workshopInstall.pruneInstalled(new Set(localList.flatMap(record => record.item.workshopId ? [record.item.workshopId] : [])))
      localExpires = Date.now() + 30_000
      if (steamAppMissing !== missing) {
        steamAppMissing = missing
        publish()
      }
    })().finally(() => { scanning = undefined })
    return scanning
  }

  const checkOwner = (sender: WebContents) => {
    if (sender !== owner()) throw new Error('Wallpapers are available in the main window')
  }
  const resolveSelection = async (id: unknown, still: boolean) => {
    const record = typeof id === 'string' ? assets.get(id) || onlineAssets.get(id) : undefined
    if (!record) throw new Error('Wallpaper is unavailable')
    const files = record.remoteVideo ? record : await loadWallpaper(record.input, record.item.workshopId)
    if (!files || !(still ? files.item.still : files.item.playable)) throw new Error('Wallpaper is no longer available')
    return record.item.downloadedFrom ? { ...files, item: record.item } : files
  }
  function selectionFor(files: WallpaperFiles, display: string, still: boolean): Selection {
    const stream = files.remoteVideo ? { video: files.remoteVideo, title: files.item.title, picture: files.item.preview } : undefined
    return { input: files.input, workshopId: files.item.workshopId, display, still, stream }
  }
  function rememberOnline(files: WallpaperFiles) {
    if (!onlineAssets.has(files.item.id) && onlineAssets.size >= 24) onlineAssets.delete(onlineAssets.keys().next().value!)
    onlineAssets.set(files.item.id, files)
  }

  async function activate(files: WallpaperFiles, display: string, still: boolean, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!findDisplay(display)) throw new Error('The selected monitor is disconnected')
    const selection = selectionFor(files, display, still)
    const next = await prepareDesktopPlayer(files, selection, signal)
    let slot: DesktopSlot
    try {
      slot = await transact(async () => {
        signal.throwIfAborted()
        if (!findDisplay(display)) throw new Error('The selected monitor is disconnected')
        const page = files.item.downloadedFrom
        if (page && downloads.get(page)?.item.id !== files.item.id) throw new Error('The wallpaper download was removed')
        await save({ ...preferences, selections: [...preferences.selections.filter(item => item.display !== display), selection] })
        const updated = { selection, files, window: slots.get(display)?.window }
        slots.set(display, updated)
        syncFocusWatch()
        return updated
      })
    } catch (error) {
      if (next && !next.isDestroyed()) next.destroy()
      throw error
    }
    if (next) await presentDesktopPlayer(slot, next, signal)
    updatePlaybackForPause()
  }

  ipcMain.handle('wallpaper:catalog', (event, query) => { checkOwner(event.sender); return fetchWorkshopWallpapers(query) })
  ipcMain.handle('wallpaper:live-catalog', (event, query) => { checkOwner(event.sender); return liveCatalog.catalog(query) })
  ipcMain.handle('wallpaper:live-details', async (event, page) => {
    checkOwner(event.sender)
    const files = await liveCatalog.details(page)
    if (!files) return null
    rememberOnline(files)
    return files.item
  })
  ipcMain.handle('wallpaper:apply-live', (event, page: unknown, display: unknown) => {
    checkOwner(event.sender)
    const target = targetDisplay(display)
    cancelDesktopStarts(target)
    return startDesktop(target, async signal => {
      const saved = downloads.get(liveWallpaperPageUrl(page) || '')
      if (saved?.item.playable) return activate(saved, target, false, signal)
      const files = await untilAborted(liveCatalog.details(page), signal)
      if (!files?.item.playable) throw new Error('This wallpaper does not provide a playable stream')
      rememberOnline(files)
      await activate(files, target, false, signal)
    })
  })
  ipcMain.handle('wallpaper:live-download', async (event, address: unknown) => {
    checkOwner(event.sender)
    const page = liveWallpaperPageUrl(address)
    if (!page) throw new Error('Invalid wallpaper page')
    await ready
    if (downloads.has(page)) return state()
    const pending = downloadTasks.get(page)
    if (pending) return pending
    const task = (async () => {
      const signal = AbortSignal.any([downloadLifetime.signal, AbortSignal.timeout(180_000)])
      const original = await liveCatalog.download(page, signal)
      await saveLiveWallpaperDownload(downloadRoot, original, signal)
      await transact(async () => {
        const files = await loadLiveWallpaperDownload(downloadRoot, original.entry.id)
        if (!files) throw new Error('The saved wallpaper is unavailable')
        if (scanning) await scanning.catch(() => {})
        downloads.set(page, files)
        assets.set(files.item.id, files)
      })
    })().finally(() => { downloadTasks.delete(page); publish() }).then(state)
    downloadTasks.set(page, task)
    publish()
    return task
  })
  ipcMain.handle('wallpaper:delete-live-download', (event, address: unknown) => {
    checkOwner(event.sender)
    const page = storedWallpaperPageUrl(address)
    if (!page) throw new Error('Invalid wallpaper page')
    return transact(async () => {
      if (downloadTasks.has(page)) throw new Error('Wait for the wallpaper download to finish')
      const files = downloads.get(page)
      if (!files) return state()
      const active = [...slots].filter(([, slot]) => slot.files.item.id === files.item.id)
      const previous = preferences
      if (active.length) {
        const displays = new Set(active.map(([display]) => display))
        await save({ ...preferences, selections: preferences.selections.filter(item => !displays.has(item.display)) })
        for (const [display, slot] of active) {
          cancelRestore(display)
          slots.delete(display)
          showPlayer(slot)
        }
      }
      try { await removeLiveWallpaperDownload(downloadRoot, path.basename(path.dirname(files.input))) }
      catch (error) {
        if (active.length) {
          await save(previous)
          for (const [display, slot] of active) {
            slots.set(display, slot)
            recover(display)
          }
          syncFocusWatch()
        }
        throw error
      }
      if (scanning) await scanning.catch(() => {})
      downloads.delete(page)
      assets.delete(files.item.id)
      syncFocusWatch()
      publish()
      return state()
    })
  })
  ipcMain.handle('wallpaper:live-favorite', (event, entry: LiveWallpaperEntry, favorite: unknown) => {
    checkOwner(event.sender)
    return transact(async () => {
      const item = normalizeLiveWallpaperEntry(entry)
      if (!item || typeof favorite !== 'boolean') throw new Error('Invalid wallpaper favorite')
      if (preferences.liveFavorites.some(existing => existing.page === item.page) !== favorite) {
        const liveFavorites = favorite ? [item, ...preferences.liveFavorites] : preferences.liveFavorites.filter(existing => existing.page !== item.page)
        await save({ ...preferences, liveFavorites })
        publish()
      }
      return state()
    })
  })
  ipcMain.handle('wallpaper:install', async (event, id) => { checkOwner(event.sender); await ready; return workshopInstall.install(id) })
  ipcMain.handle('wallpaper:state', async event => { checkOwner(event.sender); await ready; return state() })
  ipcMain.handle('wallpaper:performance', (event, settings: unknown) => {
    checkOwner(event.sender)
    return transact(async () => {
      const previous = preferences.performance
      const performance = wallpaperPerformance(settings, previous)
      if (previous.maxFps === performance.maxFps && previous.pauseWhenUnfocused === performance.pauseWhenUnfocused
        && previous.gameBehavior === performance.gameBehavior) return state()
      await save({ ...preferences, performance })
      syncFocusWatch()
      updatePlaybackForPause()
      return state()
    })
  })
  ipcMain.handle('wallpaper:local', async (event, force) => {
    checkOwner(event.sender)
    await ready
    await scan(force === true)
    if (force === true) await workshopInstall.refresh()
    return [...downloads.values(), ...localList].map(files => files.item)
  })
  ipcMain.handle('wallpaper:import', async event => {
    checkOwner(event.sender)
    const launcher = BrowserWindow.fromWebContents(event.sender)
    if (!launcher) return null
    const result = await dialog.showOpenDialog(launcher, {
      properties: ['openFile'],
      filters: [{ name: 'Images, videos and project.json', extensions: ['png', 'jpg', 'jpeg', 'avif', 'webp', 'mp4', 'm4v', 'webm', 'json'] }],
    })
    if (result.canceled || !result.filePaths[0]) return null
    return transact(async () => {
      const files = await loadWallpaper(result.filePaths[0])
      if (!files || (!files.item.playable && !files.item.still)) throw new Error('Unsupported wallpaper')
      await save({ ...preferences, imports: [files.input, ...preferences.imports.filter(input => input !== files.input)].slice(0, 100) })
      if (scanning) await scanning
      localExpires = 0
      assets.set(files.item.id, files)
      localList = [files, ...localList.filter(record => record.item.id !== files.item.id)]
      return files.item
    })
  })
  ipcMain.handle('wallpaper:reveal', async (event, id: unknown) => {
    checkOwner(event.sender)
    await ready
    const file = typeof id === 'string' ? assets.get(id)?.item.filePath : undefined
    if (!file || !(await fs.stat(file)).isFile()) throw new Error('Wallpaper file is unavailable')
    shell.showItemInFolder(file)
  })
  ipcMain.handle('wallpaper:preview', (event, id: unknown) => {
    checkOwner(event.sender)
    return transact(async () => {
      const ownerWindow = BrowserWindow.fromWebContents(event.sender)
      if (!ownerWindow) throw new Error('Preview window unavailable')
      const files = await resolveSelection(id, false)
      const next = await createPlayer(files, { input: files.input, display: 'primary', still: false }, ownerWindow)
      if (preview && !preview.isDestroyed()) preview.destroy()
      preview = next
      next.show()
    })
  })
  ipcMain.handle('wallpaper:apply', (event, id: unknown, display: unknown, asStill: unknown) => {
    checkOwner(event.sender)
    const target = targetDisplay(display)
    cancelDesktopStarts(target)
    return startDesktop(target, async signal => {
      const still = asStill === true
      const files = await resolveSelection(id, still)
      await activate(files, target, still, signal)
    })
  })
  ipcMain.handle('wallpaper:stop', (event, display: unknown) => {
    checkOwner(event.sender)
    const target = display === undefined ? undefined : targetDisplay(display)
    cancelDesktopStarts(target)
    return transact(async () => {
      const selections = target === undefined ? [] : preferences.selections.filter(item => item.display !== target)
      if (selections.length !== preferences.selections.length) await save({ ...preferences, selections })
      for (const [id, slot] of slots) {
        if (target !== undefined && id !== target) continue
        slots.delete(id)
        showPlayer(slot)
      }
      syncFocusWatch()
      publish()
      return state()
    })
  })

  const updatedDisplays = new Set<string>()
  const updateDisplays = (_event: Electron.Event, display: Electron.Display) => {
    const id = String(display.id)
    if (!findDisplay(id)) {
      cancelDesktopStarts(id)
      const slot = slots.get(id)
      if (slot) showPlayer(slot)
    }
    updatedDisplays.add(id)
    clearTimeout(scheduledDisplayUpdate)
    scheduledDisplayUpdate = setTimeout(() => {
      syncFocusWatch()
      for (const changed of updatedDisplays) recover(changed, 3)
      updatedDisplays.clear()
      publish()
    }, 300)
  }
  const updateDisplayMetrics = (event: Electron.Event, display: Electron.Display, metrics: string[]) => {
    if (metrics.some(metric => metric === 'bounds' || metric === 'scaleFactor' || metric === 'rotation')) updateDisplays(event, display)
  }
  screen.on('display-added', updateDisplays)
  screen.on('display-removed', updateDisplays)
  screen.on('display-metrics-changed', updateDisplayMetrics)
  return {
    restore() {
      void ready.then(() => {
        if (disposed) return
        syncFocusWatch()
        updatePlaybackForPause()
      }).catch(() => {})
    },
    setGameRunning(running: boolean, behavior?: 'play' | 'pause' | 'hide') {
      if (gameRunning === running && gameWallpaper === behavior) return
      gameRunning = running
      gameWallpaper = behavior
      updatePlaybackForPause()
    },
    dispose() {
      disposed = true
      cancelDesktopStarts()
      syncFocusWatch()
      downloadLifetime.abort()
      liveCatalog.dispose()
      workshopInstall.dispose()
      if (scheduledDisplayUpdate) clearTimeout(scheduledDisplayUpdate)
      screen.off('display-added', updateDisplays)
      screen.off('display-removed', updateDisplays)
      screen.off('display-metrics-changed', updateDisplayMetrics)
      for (const slot of slots.values()) showPlayer(slot)
      if (preview && !preview.isDestroyed()) preview.destroy()
    },
  }
}
