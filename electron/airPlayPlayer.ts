import { app, BrowserWindow, screen, type Rectangle } from 'electron'
import path from 'node:path'
import { ipcMain, secureAppWindow } from './ipcSecurity'
import { createAirPlayReceiver } from './airPlayReceiver'
import { AIRPLAY_TOOLBAR_HEIGHT, DEFAULT_AIRPLAY_VOLUME, isAirPlayQuality, isAirPlayVolume, type AirPlayQuality, type AirPlayStatus } from '../src/types/airPlay'

export function fitAirPlayWindow(work: Rectangle, current: Rectangle, video: { width: number; height: number }, expanded = false): Rectangle {
  const margin = expanded ? 0 : 48
  const availableWidth = Math.max(1, work.width - margin)
  const availableHeight = Math.max(1, work.height - AIRPLAY_TOOLBAR_HEIGHT - margin)
  const longEdge = expanded ? Infinity : Math.min(1120, Math.max(640, current.width, current.height - AIRPLAY_TOOLBAR_HEIGHT))
  const scale = Math.min(availableWidth / video.width, availableHeight / video.height, longEdge / Math.max(video.width, video.height))
  const width = Math.round(video.width * scale)
  const height = Math.round(video.height * scale) + AIRPLAY_TOOLBAR_HEIGHT
  return {
    width, height,
    x: Math.min(work.x + work.width - width, Math.max(work.x, Math.round(current.x + (current.width - width) / 2))),
    y: Math.min(work.y + work.height - height, Math.max(work.y, Math.round(current.y + (current.height - height) / 2))),
  }
}

let initialized = false

export function initAirPlayPlayer(getMainWindow: () => BrowserWindow | null, preferences: {
  readVolume(): unknown
  saveVolume(value: number): Promise<unknown>
  readReceiverQuality(): unknown
  saveReceiverQuality(value: AirPlayQuality | null): Promise<unknown>
}) {
  if (initialized) return
  initialized = true
  let player: BrowserWindow | undefined
  let playerReady = false
  let wasStreaming = false
  let videoSize = ''
  let fullScreen = false
  let windowedBounds: Rectangle | undefined
  let alwaysOnTop = false
  const savedVolume = preferences.readVolume()
  let volume = isAirPlayVolume(savedVolume) ? savedVolume : DEFAULT_AIRPLAY_VOLUME
  let lastAudibleVolume = volume || DEFAULT_AIRPLAY_VOLUME
  let muted = false
  let volumeSave: ReturnType<typeof setTimeout> | undefined

  const saveVolume = () => {
    if (!volumeSave) return
    clearTimeout(volumeSave)
    volumeSave = undefined
    void preferences.saveVolume(volume).catch(error => console.warn('[AirPlay] Failed to save volume', error))
  }

  const getStatus = (status: AirPlayStatus): AirPlayStatus => ({
    ...status,
    player: { fullScreen, alwaysOnTop, volume, muted: muted || volume === 0 },
  })

  const broadcast = (status: AirPlayStatus) => {
    const message = getStatus(status)
    for (const window of [getMainWindow(), player]) {
      if (window && !window.isDestroyed()) window.webContents.send('stream:airplay-update', message)
    }
  }

  const fitVideo = ({ incoming }: AirPlayStatus) => {
    if (!player || !playerReady || player.isMinimized()) return
    const nativeFullScreen = fullScreen && (!incoming || incoming.width >= incoming.height)
    if (player.isFullScreen() !== nativeFullScreen) {
      player.setFullScreen(nativeFullScreen)
      return
    }
    if (nativeFullScreen) return

    const current = windowedBounds ?? player.getContentBounds()
    const work = screen.getDisplayMatching(current).workArea
    // A portrait stream needs an aspect-fit window to fill the height on a wide screen.
    const target = incoming ? fitAirPlayWindow(work, fullScreen ? work : current, incoming, fullScreen) : windowedBounds
    if (!fullScreen) windowedBounds = undefined
    if (target) player.setContentBounds(target)
  }

  const refreshLayout = () => {
    receiver.layout(wasStreaming)
  }

  const showPlayer = () => {
    if (!player || !playerReady || receiver.read().phase !== 'streaming') return
    if (player.isMinimized()) player.restore()
    player.show()
    refreshLayout()
  }

  const receiver = createAirPlayReceiver(status => {
    const streaming = status.phase === 'streaming'
    const size = status.incoming ? status.incoming.width + 'x' + status.incoming.height : ''
    const changed = streaming !== wasStreaming
    wasStreaming = streaming
    if (streaming && (changed || videoSize !== size)) fitVideo(status)
    if (changed) {
      if (streaming) showPlayer()
      else receiver.layout(false)
    }
    videoSize = size
    if (player && (status.phase === 'idle' || status.phase === 'error')) {
      saveVolume()
      fullScreen = false
      windowedBounds = undefined
      const oldPlayer = player
      player = undefined
      oldPlayer.destroy()
    }
    broadcast(status)
  })

  const changeVolume = (value: number) => {
    const changed = value !== volume
    if (changed || muted) receiver.setVolume(value)
    muted = false
    volume = value
    if (value > 0) lastAudibleVolume = value
    if (changed) {
      clearTimeout(volumeSave)
      volumeSave = setTimeout(saveVolume, 250)
    }
  }

  const saveReceiverQuality = (quality: AirPlayQuality | null) => {
    void preferences.saveReceiverQuality(quality).catch(error => console.warn('[AirPlay] Failed to save receiver preference', error))
  }

  const stopReceiver = () => {
    saveReceiverQuality(null)
    return receiver.stop()
  }

  const openPlayer = () => {
    const window = new BrowserWindow({
      title: 'Eclipse AirPlay', width: 960, height: 592, minWidth: 244, minHeight: 152,
      show: false, frame: false, backgroundColor: '#0d0d0f', autoHideMenuBar: true, alwaysOnTop,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false,
      },
    })
    player = window
    playerReady = false
    secureAppWindow(window)

    const ready = () => {
      if (player !== window || playerReady) return
      playerReady = true
      fitVideo(receiver.read())
      showPlayer()
    }
    window.once('ready-to-show', ready)
    window.on('resize', refreshLayout)
    window.on('focus', refreshLayout)
    window.on('restore', () => { fitVideo(receiver.read()); refreshLayout() })
    window.on('enter-full-screen', () => { refreshLayout(); broadcast(receiver.read()) })
    window.on('leave-full-screen', () => { fitVideo(receiver.read()); refreshLayout(); broadcast(receiver.read()) })
    window.on('close', event => {
      if (player !== window) return
      if (receiver.read().phase === 'idle' || receiver.read().phase === 'error') return
      event.preventDefault()
      window.hide()
      stopReceiver()
    })
    window.on('closed', () => { if (player === window) { player = undefined; receiver.stop() } })
    window.webContents.on('render-process-gone', () => { if (player === window) receiver.stop() })

    const dev = process.env.VITE_DEV_SERVER_URL
    const load = dev
      ? window.loadURL(new URL('/stream.html#airplay-player', dev).href)
      : window.loadFile(path.join(__dirname, '../dist/stream.html'), { hash: 'airplay-player' })
    void load.then(ready).catch(() => { if (player === window) receiver.stop() })
    return window
  }

  const startReceiver = (quality: AirPlayQuality) => {
    const status = receiver.read()
    if (player || !receiver.canStart() || status.availability !== 'available') return status
    const window = openPlayer()
    return receiver.start(quality, window.getNativeWindowHandle().readBigUInt64LE().toString(), muted ? 0 : volume)
  }

  app.once('before-quit', () => {
    saveVolume()
    receiver.stop()
    const window = player
    player = undefined
    window?.destroy()
  })
  ipcMain.handle('stream:airplay-status', ({ sender }) => {
    if (sender !== getMainWindow()?.webContents && sender !== player?.webContents) throw new Error('AirPlay requires an Eclipse window')
    return getStatus(receiver.read())
  })
  ipcMain.handle('stream:airplay-start', ({ sender }, quality: unknown) => {
    if (sender !== getMainWindow()?.webContents) throw new Error('Start AirPlay in Eclipse settings')
    if (!isAirPlayQuality(quality)) return getStatus(receiver.read())
    const { resolution, maxFps, latency } = quality
    const profile = { resolution, maxFps, latency }
    const status = startReceiver(profile)
    if (status.phase === 'starting' || status.phase === 'waiting') saveReceiverQuality(status.quality)
    return getStatus(status)
  })
  ipcMain.handle('stream:airplay-stop', ({ sender }) => {
    if (sender !== getMainWindow()?.webContents && sender !== player?.webContents) throw new Error('AirPlay requires an Eclipse window')
    return getStatus(stopReceiver())
  })
  ipcMain.handle('stream:airplay-volume', ({ sender }, value: unknown) => {
    if (!player || sender !== player.webContents || !isAirPlayVolume(value)) throw new Error('Invalid AirPlay volume request')
    const wasMuted = muted
    changeVolume(value)
    if (wasMuted) broadcast(receiver.read())
    return volume
  })
  ipcMain.handle('stream:airplay-volume-panel', ({ sender }, open: unknown) => {
    if (!player || sender !== player.webContents || typeof open !== 'boolean') throw new Error('Invalid AirPlay volume panel request')
    receiver.showVolumePanel(open)
  })
  ipcMain.handle('stream:airplay-player', ({ sender }, action: unknown) => {
    if (action === 'show' && sender === getMainWindow()?.webContents) {
      showPlayer()
      return getStatus(receiver.read())
    }
    if (!player || sender !== player.webContents) throw new Error('AirPlay player controls require its own window')
    if (action === 'fullscreen') {
      if (!fullScreen) windowedBounds = player.getContentBounds()
      fullScreen = !fullScreen
      fitVideo(receiver.read())
    } else if (action === 'toggle-mute') {
      if (volume === 0) {
        changeVolume(lastAudibleVolume)
      } else {
        muted = !muted
        receiver.setVolume(muted ? 0 : volume)
      }
    } else if (action === 'pin') {
      alwaysOnTop = !alwaysOnTop
      player.setAlwaysOnTop(alwaysOnTop)
    } else if (action === 'minimize') {
      player.minimize()
    } else if (action === 'close') {
      player.close()
    }
    const status = receiver.read()
    broadcast(status)
    return getStatus(status)
  })

  const savedQuality = preferences.readReceiverQuality()
  if (isAirPlayQuality(savedQuality)) startReceiver(savedQuality)
}
