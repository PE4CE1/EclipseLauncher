const electron = require('electron')
const { app, BrowserWindow, ipcMain, screen } = electron
const assert = require('node:assert/strict')
const path = require('node:path')
const loadTs = require('./download-loader.cjs')

const root = path.join(__dirname, '..')
const temp = process.env.ECLIPSE_SMOKE_TEMP
if (!temp) throw Error('Run through the isolated Electron smoke test runner')
app.setPath('userData', temp)
app.setPath('sessionData', temp)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

app.whenReady().then(async () => {
  const actions = []
  const volumeChanges = []
  const volumePanelChanges = []
  const savedVolumes = []
  const savedReceivers = []
  const restoreReceiver = process.env.ECLIPSE_AIRPLAY_RESTORE === '1'
  const quality = { resolution: '4K', maxFps: 60, latency: 'low' }
  let hostHandle
  let startVolume
  let publish
  let status = { availability: 'available', phase: 'idle', receiverName: 'Eclipse - Studio',
    quality: { resolution: '1080p', maxFps: 60, latency: 'low' } }
  const set = patch => {
    status = { ...status, ...patch }
    publish(status)
    return status
  }
  const { initAirPlayPlayer } = loadTs({
    './ipcSecurity': { ipcMain, secureAppWindow() {} },
    './airPlayReceiver': { createAirPlayReceiver(callback) {
      publish = callback
      return {
        read: () => status,
        canStart: () => status.phase === 'idle',
        start: (quality, hwnd, volume) => {
          hostHandle = hwnd
          startVolume = volume
          return set({ phase: 'waiting', quality, pairingCode: '0198' })
        },
        stop: () => set({ phase: 'idle', incoming: undefined, pairingCode: undefined }),
        layout: visible => actions.push(visible),
        setVolume: volume => volumeChanges.push(volume),
        showVolumePanel: open => volumePanelChanges.push(open),
      }
    } },
  }, { dirname: path.join(root, 'dist-electron') })('electron/airPlayPlayer.ts')

  ipcMain.on('account:get-identity-sync', event => { event.returnValue = null })
  ipcMain.handle('settings:get', () => ({ language: 'de' }))
  const main = new BrowserWindow({ show: false, webPreferences: {
    preload: path.join(root, 'dist-electron', 'preload.js'), sandbox: true, contextIsolation: true,
  } })
  initAirPlayPlayer(() => main, {
    readVolume: () => undefined,
    saveVolume: async volume => { savedVolumes.push(volume) },
    readReceiverQuality: () => restoreReceiver ? quality : undefined,
    saveReceiverQuality: async value => { savedReceivers.push(value) },
  })
  await main.loadFile(path.join(root, 'dist', 'stream.html'), { hash: 'airplay-player' })
  const initially = await main.webContents.executeJavaScript('window.electronAPI.stream.airPlay.status()')
  assert.equal(initially.phase, restoreReceiver ? 'waiting' : 'idle')
  const started = restoreReceiver ? initially : await main.webContents.executeJavaScript(`window.electronAPI.stream.airPlay.start(${JSON.stringify(quality)})`)
  assert.equal(started.pairingCode, '0198')
  assert.equal(startVolume, 25)
  assert.equal(started.player.volume, 25)
  assert.deepEqual(started.quality, quality)
  assert.deepEqual(savedReceivers, restoreReceiver ? [] : [quality])
  const viewer = BrowserWindow.getAllWindows().find(window => window !== main)
  assert.equal(hostHandle, viewer.getNativeWindowHandle().readBigUInt64LE().toString())
  assert.equal(viewer.isVisible(), false, 'Only streaming should open the waiting player')
  const lifecycle = []
  viewer.on('ready-to-show', () => lifecycle.push('ready'))
  viewer.on('show', () => lifecycle.push('show'))
  viewer.on('closed', () => lifecycle.push('closed'))
  viewer.webContents.on('did-finish-load', () => lifecycle.push('loaded'))
  viewer.webContents.on('did-fail-load', (_event, code) => lifecycle.push('load error ' + code))
  const evaluate = script => viewer.webContents.executeJavaScript(script)
  const until = async predicate => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await predicate()) return
      await wait(40)
    }
    throw Error('AirPlay viewer did not reach its expected state: ' + JSON.stringify({ lifecycle, actions, phase: status.phase }))
  }
  const toolbarHeight = 40
  const ratio = () => {
    const { width, height } = viewer.getContentBounds()
    return width / (height - toolbarHeight)
  }
  set({ phase: 'streaming', pairingCode: undefined, incoming: { width: 540, height: 960, codec: 'H.264', fps: 59 } })
  await until(() => viewer.isVisible())
  await until(() => evaluate('document.querySelector(".airplay-player-heading")?.textContent.includes("540 × 960")'))
  assert.equal(await evaluate('document.querySelector(".airplay-player-toolbar").getBoundingClientRect().height'), toolbarHeight)
  assert.equal(await evaluate('document.querySelectorAll(".airplay-player-actions button").length'), 5)
  assert.ok(Math.abs(ratio() - 9 / 16) < .02)
  const queryVolumeButton = 'document.querySelector(".airplay-player-volume button")'
  await until(() => evaluate(`${queryVolumeButton} && !${queryVolumeButton}.disabled`))
  assert.equal(await evaluate(`${queryVolumeButton}.getAttribute('aria-expanded')`), 'false')
  assert.equal(await evaluate('!!document.querySelector(".airplay-volume-panel")'), false)
  await assert.rejects(main.webContents.executeJavaScript('window.electronAPI.stream.airPlay.showVolumePanel(true)'))
  viewer.webContents.debugger.attach('1.3')
  const pointAt = (query, yFraction = 0.5) => evaluate(`(() => { const rect = (${query}).getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height * ${yFraction} } })()`)
  const moveTo = async query => {
    const point = await pointAt(query)
    await viewer.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  }
  const clickAt = async (query, yFraction) => {
    const point = await pointAt(query, yFraction)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await viewer.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 })
    }
  }
  const querySlider = 'document.querySelector(".airplay-volume-panel input")'
  await moveTo(queryVolumeButton)
  await until(() => volumePanelChanges.at(-1) === true)
  const panel = await evaluate('(() => { const r = document.querySelector(".airplay-volume-panel").getBoundingClientRect(); return { top: r.top, center: r.x + r.width / 2 } })()')
  assert.equal(panel.top, toolbarHeight)
  assert.equal(panel.center, (await pointAt(queryVolumeButton)).x)
  await moveTo('document.querySelector(".airplay-player-surface")')
  await wait(80)
  await moveTo('document.querySelector(".airplay-volume-panel")')
  await wait(250)
  assert.equal(await evaluate(`${queryVolumeButton}.getAttribute('aria-expanded')`), 'true')
  assert.equal(await evaluate(`${querySlider}.valueAsNumber`), 25)
  await clickAt(querySlider, .8)
  await until(() => volumeChanges.length > 0)
  const lowVolume = volumeChanges.at(-1)
  assert.ok(lowVolume > 0 && lowVolume < 25)
  await clickAt(querySlider, .2)
  await until(() => volumeChanges.at(-1) > 75)
  const highVolume = volumeChanges.at(-1)
  await until(() => savedVolumes.length === 1)
  assert.deepEqual(savedVolumes, [highVolume])
  await moveTo(queryVolumeButton)
  await clickAt(queryVolumeButton)
  await until(() => volumeChanges.at(-1) === 0)
  await until(() => evaluate(`${querySlider}.valueAsNumber === 0`))
  await clickAt(queryVolumeButton)
  await until(() => volumeChanges.at(-1) === highVolume)
  await until(() => evaluate(`${querySlider}.valueAsNumber === ${highVolume}`))
  await evaluate('document.querySelector(".airplay-volume-panel input").focus(); true')
  await moveTo('document.querySelector(".airplay-player-surface")')
  await until(() => volumePanelChanges.at(-1) === false)
  assert.equal(await evaluate('!!document.querySelector(".airplay-volume-panel")'), false)
  await evaluate(`${queryVolumeButton}.focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); true`)
  await until(() => volumePanelChanges.at(-1) === true)
  await evaluate('document.querySelector(".airplay-volume-panel input").focus(); document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true')
  await until(() => volumePanelChanges.at(-1) === false)
  assert.equal(await evaluate(`document.activeElement === ${queryVolumeButton}`), true)
  viewer.webContents.debugger.detach()

  const work = screen.getDisplayMatching(viewer.getContentBounds()).workArea
  await evaluate('document.querySelector(\'[aria-label="Vollbild"]\').click(); true')
  await until(() => viewer.getContentBounds().height === work.height)
  assert.ok(Math.abs(ratio() - 9 / 16) < .02)
  assert.equal(viewer.isFullScreen(), false)
  set({ incoming: { width: 960, height: 540, codec: 'H.264', fps: 56 } })
  await until(() => viewer.isFullScreen())
  set({ incoming: { width: 540, height: 960, codec: 'H.264', fps: 59 } })
  await until(() => !viewer.isFullScreen() && viewer.getContentBounds().height === work.height)
  assert.ok(Math.abs(ratio() - 9 / 16) < .02)
  await evaluate('document.querySelector(\'[aria-label="Vollbild verlassen"]\').click(); true')
  await until(() => viewer.getContentBounds().height < work.height)
  set({ incoming: { width: 960, height: 540, codec: 'H.264', fps: 56 } })
  await until(() => Math.abs(ratio() - 16 / 9) < .02)
  const fitted = viewer.getContentBounds()
  assert.ok(fitted.width <= work.width && fitted.height <= work.height)
  assert.ok(actions.includes(true))

  await until(() => evaluate("!!document.querySelector('[aria-label=\"Immer im Vordergrund\"]')"))
  await evaluate("document.querySelector('[aria-label=\"Immer im Vordergrund\"]').click(); true")
  await until(() => evaluate("document.querySelector('[aria-label=\"Immer im Vordergrund\"]').getAttribute('aria-pressed') === 'true'"))
  await evaluate("document.querySelector('[aria-label=\"Vollbild\"]').click(); true")
  await until(() => viewer.isFullScreen())
  await evaluate("document.querySelector('[aria-label=\"Vollbild verlassen\"]').click(); true")
  await until(() => !viewer.isFullScreen() && Math.abs(ratio() - 16 / 9) < .02)
  set({ phase: 'waiting', incoming: undefined, pairingCode: '0198' })
  assert.equal(actions.at(-1), false)
  assert.equal(viewer.isVisible(), true)
  await main.webContents.executeJavaScript('window.electronAPI.stream.airPlay.stop()')
  assert.equal(savedReceivers.at(-1), null)
  await until(() => viewer.isDestroyed())
  main.destroy()
  console.log('PASS compact AirPlay controls, aligned volume panel, mute and fullscreen rotation')
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
