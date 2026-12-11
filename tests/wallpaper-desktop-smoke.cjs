const electron = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { EventEmitter } = require('node:events')
const { PassThrough } = require('node:stream')

const profile = process.env.ECLIPSE_SMOKE_TEMP
electron.app.setPath('userData', profile)
electron.app.setPath('sessionData', profile)
electron.app.setAppPath(process.cwd())
electron.protocol.registerSchemesAsPrivileged([{
  scheme: 'wallpaper-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true },
}])

// Keep fixture wallpaper windows hidden even after the native parent and player are ready.
const players = new Set()
class TestWindow extends electron.BrowserWindow {
  constructor(options) {
    super(options)
    players.add(this)
    this.once('closed', () => players.delete(this))
    if (process.env.ECLIPSE_WALLPAPER_DEBUG) this.webContents.on('console-message', event => console.log('[Wallpaper fixture]', event.message))
  }
  showInactive() {}
  show() {}
}
const handlers = new Map()
const fakeLayer = process.env.ECLIPSE_WALLPAPER_FAKE_LAYER === '1'
const simulatedScreen = new EventEmitter()
const secondaryId = 987654321
let secondaryConnected = true
const secondary = () => {
  const primary = electron.screen.getPrimaryDisplay()
  return { ...primary, id: secondaryId, label: 'Test monitor',
    bounds: { ...primary.bounds, x: primary.bounds.x + primary.bounds.width } }
}
simulatedScreen.getPrimaryDisplay = () => electron.screen.getPrimaryDisplay()
simulatedScreen.getAllDisplays = () => secondaryConnected ? [simulatedScreen.getPrimaryDisplay(), secondary()] : [simulatedScreen.getPrimaryDisplay()]
simulatedScreen.dipToScreenRect = (window, rect) => electron.screen.dipToScreenRect(window, rect)
let attachments = 0
let releaseDetails
let focusWatcher
const wallpaperCatalog = require('./download-loader.cjs')()('electron/wallpaperCatalog.ts')
const load = require('./download-loader.cjs')({
  electron: { ...electron, BrowserWindow: TestWindow, ...(fakeLayer && { screen: simulatedScreen }) },
  './ipcSecurity': { ipcMain: { handle: (name, handler) => handlers.set(name, handler) } },
  './scanner': { getSteamPath: async () => null },
  ...(fakeLayer && {
    'node:child_process': {
      execFile(_file, _args, _options, callback) {
        const firstAttempt = ++attachments === 1
        setImmediate(() => firstAttempt ? callback(Error('Explorer not ready'), '', 'parent:5') : callback(null, 'wallpaper-ready', ''))
      },
      spawn(_file, args) {
        assert.deepEqual(args, ['--watch-focus'])
        const child = new EventEmitter()
        child.stdin = new PassThrough()
        child.stdout = new PassThrough()
        child.kill = () => child.emit('exit')
        focusWatcher = child
        setImmediate(() => child.stdout.write('app\n'))
        return child
      },
    },
    './wallpaperCatalog': {
      ...wallpaperCatalog,
      async serveLiveWallpaperVideo(request) {
        const { loadWallpaper, serveWallpaperAsset } = load('electron/wallpaperLibrary.ts')
        return serveWallpaperAsset(request, await loadWallpaper(path.join(profile, 'test.mp4')), true)
      },
      createWallpaperCatalog: () => ({
        details: () => new Promise(resolve => { releaseDetails = resolve }),
        dispose() {},
      }),
    },
  }),
})
const { initDesktopWallpaper } = load('electron/desktopWallpaper.ts')

function packedScene() {
  const scene = Buffer.from(JSON.stringify({
    camera: { center: '0 0 0', eye: '0 0 -1', up: '0 1 0' },
    general: { clearcolor: '0.2 0.1 0.4', orthogonalprojection: { width: 320, height: 180 } },
    objects: [],
  }))
  const name = Buffer.from('scene.json')
  const uint = value => { const buffer = Buffer.alloc(4); buffer.writeUInt32LE(value); return buffer }
  return Buffer.concat([uint(8), Buffer.from('PKGV0012'), uint(1), uint(name.length), name, uint(0), uint(scene.length), scene])
}

electron.app.whenReady().then(async () => {
  const owner = new electron.BrowserWindow({ show: false })
  const scene = path.join(profile, 'scene')
  const web = path.join(profile, 'web')
  const video = path.join(profile, 'test.mp4')
  const image = path.join(profile, 'image.png')
  fs.mkdirSync(scene)
  fs.mkdirSync(web)
  fs.writeFileSync(path.join(scene, 'project.json'), JSON.stringify({ type: 'scene', title: 'Scene fixture', file: 'scene.json' }))
  fs.writeFileSync(path.join(scene, 'scene.pkg'), packedScene())
  fs.writeFileSync(path.join(web, 'project.json'), JSON.stringify({ type: 'web', title: 'Web fixture', file: 'index.html' }))
  fs.writeFileSync(path.join(web, 'index.html'), '<style>body{background:#a65}</style><script>window.wallpaperTest = true</script>')
  fs.copyFileSync(path.resolve('public/eclipselauncher.png'), image)
  execFileSync(require('ffmpeg-static'), ['-v', 'error', '-f', 'lavfi', '-i', 'color=blue:size=160x90:rate=60', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video], { windowsHide: true })
  const native = process.env.ECLIPSE_WALLPAPER_NATIVE === '1' || fakeLayer
  const config = path.join(profile, 'desktop-wallpaper.json')
  fs.writeFileSync(config, JSON.stringify({
    imports: [image, video, path.join(web, 'project.json'), path.join(scene, 'project.json')],
    active: native ? { input: video, display: 'primary', still: false } : undefined,
  }))

  const service = initDesktopWallpaper(() => owner.webContents, false)
  const invoke = (name, ...args) => handlers.get('wallpaper:' + name)({ sender: owner.webContents }, ...args)
  const waitFor = async (condition, message) => {
    const deadline = Date.now() + 18000
    do {
      if (await condition()) return
      await delay(50)
    } while (Date.now() < deadline)
    assert.fail(message)
  }
  try {
    const records = await invoke('local')
    assert.equal((await invoke('state')).performance.gameBehavior, 'pause')
    assert.deepEqual(records.map(record => record.kind), ['image', 'video', 'web', 'scene'])
    if (native) {
      service.restore()
      await waitFor(async () => players.size === 1 && !(await invoke('state')).starting,
        'The saved wallpaper did not resume automatically')
      assert.equal((await invoke('state')).selected.id, records[1].id)
      if (fakeLayer) assert.equal(attachments, 2)
      console.log('PASS saved desktop wallpaper restores without opening Settings')
    }
    for (const record of records) {
      if (native) {
        const state = await invoke('apply', record.id, 'primary', false)
        assert.equal(state.selected.id, record.id)
      } else {
        await invoke('preview', record.id)
      }
      const [window] = players
      assert.ok(window)
      if (native && !fakeLayer) {
        const display = electron.screen.getPrimaryDisplay().bounds
        const content = window.getContentBounds()
        const viewport = await window.webContents.executeJavaScript('({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio })')
        const coordinates = JSON.stringify({ display, content, viewport, window: window.getBounds() })
        assert.equal(viewport.width, display.width, coordinates)
        assert.equal(viewport.height, display.height, coordinates)
      }
      const data = await window.webContents.executeJavaScript(`({
        ready: document.documentElement.dataset.wallpaperState,
        canvas: !!document.querySelector('canvas'),
        imageSize: document.querySelector('img')?.naturalWidth,
        videoSize: document.querySelector('video')?.videoWidth,
        iframe: document.querySelector('iframe')?.getAttribute('sandbox'),
        mediaFill: (() => {
          const element = document.querySelector('img, video');
          if (!element) return null;
          const bounds = element.getBoundingClientRect();
          return getComputedStyle(element).objectFit === 'cover'
            && bounds.left <= 0 && bounds.right >= innerWidth && bounds.top <= 0 && bounds.bottom >= innerHeight;
        })()
      })`)
      assert.equal(data.ready, 'ready')
      if (record.kind === 'image') assert.ok(data.imageSize > 0)
      if (record.kind === 'video') assert.equal(data.videoSize, 160)
      if (record.kind === 'video' || record.kind === 'image') assert.equal(data.mediaFill, true)
      if (record.kind === 'web') {
        assert.equal(data.iframe, 'allow-scripts')
        const frame = window.webContents.mainFrame.frames[0]
        assert.equal(await frame.executeJavaScript('window.wallpaperTest === true && typeof require === "undefined"'), true)
      }
      if (record.kind === 'scene') assert.equal(data.canvas, true)
      console.log(`PASS wallpaper ${native ? 'desktop' : 'preview'}: ${record.kind}`)
    }
    if (fakeLayer) {
      const applying = invoke('apply-live', 'https://motionbgs.com/forest', 'primary')
      await waitFor(() => releaseDetails, 'The fixture stream did not begin loading')
      const oldPlayer = [...players][0]
      assert.equal(oldPlayer.isDestroyed(), false)
      assert.equal((await invoke('state')).starting, true)
      const stopping = invoke('stop')
      await waitFor(async () => !(await invoke('state')).selected, 'Stop waited for the pending network request')
      assert.equal((await stopping).selected, undefined)
      assert.equal(oldPlayer.isDestroyed(), true)
      const online = wallpaperCatalog.liveWallpaperRecord('https://motionbgs.com/forest',
        { title: 'Forest', video: 'https://motionbgs.com/media/123/forest.mp4' })
      releaseDetails(online)
      await applying
      assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')).selections, [])
      assert.equal(players.size, 0)
      console.log('PASS Stop cancels a pending stream, leaves no window, and clears the startup selection')

      releaseDetails = undefined
      const streaming = invoke('apply-live', online.input, 'primary')
      await waitFor(() => releaseDetails, 'The fixture stream did not begin loading')
      releaseDetails(online)
      assert.equal((await streaming).selected.id, online.item.id)
      const [remotePlayer] = players
      await remotePlayer.webContents.executeJavaScript(`(() => {
        const video = document.querySelector('video');
        video.pause();
        let retries = 0;
        video.load = () => { retries++; };
        video.play = () => new Promise(() => {});
        video.dispatchEvent(new Event('error'));
        if (retries !== 1) throw Error('Expected one stream retry');
      })()`)
      await waitFor(async () => players.size === 0 && (await invoke('state')).desktopError,
        'The player kept a frozen stream after the retry')
      assert.equal((await invoke('state')).selected.id, online.item.id)
      console.log('PASS a frozen stream retries once and releases its player if it still cannot play')

      const performance = { maxFps: 15, pauseWhenUnfocused: true, gameBehavior: 'pause' }
      assert.deepEqual((await invoke('performance', performance)).performance, performance)
      assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')).performance, performance)
      const hidden = await invoke('apply', records[1].id, 'primary', false)
      assert.equal(hidden.pauseReason, 'focus')
      assert.equal(hidden.selected.id, records[1].id)
      assert.equal(players.size, 1)
      const [capped] = players
      const evaluate = script => capped.webContents.executeJavaScript(script)
      assert.equal(await evaluate('document.querySelector("video").paused'), true)
      const initialTime = await evaluate('document.querySelector("video").currentTime')
      await delay(180)
      assert.equal(await evaluate('document.querySelector("video").currentTime'), initialTime)
      focusWatcher.stdout.write('desktop\n')
      await waitFor(async () => !(await invoke('state')).pauseReason && !await evaluate('document.querySelector("video").paused'),
        'The player did not resume when desktop focus returned')
      const measured = await evaluate(`new Promise(resolve => {
        const canvas = document.querySelector('[data-wallpaper-video]');
        const context = canvas.getContext('2d');
        const draw = context.drawImage.bind(context);
        let frames = 0;
        context.drawImage = (...args) => { frames++; draw(...args); };
        const pixel = () => Array.from(context.getImageData(0, 0, 1, 1).data);
        setTimeout(() => resolve({ frames, pixel: pixel(), maxFps: document.documentElement.dataset.maxFps }), 1200);
      })`)
      assert.equal(measured.maxFps, '15')
      assert.ok(measured.frames >= 10 && measured.frames <= 19, 'Expected a capped 15 FPS render rate: ' + measured.frames)
      assert.ok(measured.pixel[2] > 170, 'The capped player should present the video, not a black canvas')
      focusWatcher.stdout.write('app\n')
      await waitFor(async () => (await invoke('state')).pauseReason === 'focus' && await evaluate('document.querySelector("video").paused'),
        'The visible player did not pause when an app took focus')
      assert.deepEqual([...players], [capped])
      const pausedTime = await evaluate('document.querySelector("video").currentTime')
      const paint = await evaluate(`(() => {
        const canvas = document.querySelector('[data-wallpaper-video]');
        return Array.from(canvas.getContext('2d').getImageData(0, 0, 1, 1).data);
      })()`)
      await delay(120)
      assert.equal(await evaluate('document.querySelector("video").currentTime'), pausedTime)
      assert.ok(paint[2] > 170, 'Paused video should retain the blue frame')
      console.log('PASS focus pauses the 15 FPS video in the same window and preserves the painted frame')

      await invoke('apply', records[2].id, 'primary', false)
      const [webPlayer] = players
      const webEvaluate = script => webPlayer.webContents.executeJavaScript(script)
      assert.deepEqual(await webEvaluate('({ frozen: !!document.querySelector(".wallpaper-frozen-frame"), playing: !!document.querySelector("iframe") })'),
        { frozen: true, playing: false })
      const webPixel = await webEvaluate(`(() => {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        context.drawImage(document.querySelector('.wallpaper-frozen-frame'), 0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data);
      })()`)
      assert.ok(webPixel[0] > 140 && webPixel[1] > 70, 'The paused web wallpaper should retain its original background color')
      focusWatcher.stdout.write('desktop\n')
      await waitFor(() => webEvaluate('!!document.querySelector("iframe") && !document.querySelector(".wallpaper-frozen-frame")'),
        'The web wallpaper did not resume from its still frame')
      assert.deepEqual([...players], [webPlayer])
      await invoke('apply', records[3].id, 'primary', false)
      const [scenePlayer] = players
      focusWatcher.stdout.write('app\n')
      await waitFor(async () => (await invoke('state')).pauseReason === 'focus',
        'The scene did not enter focus pause')
      assert.equal(await scenePlayer.webContents.executeJavaScript('!!document.querySelector("#scene canvas")'), true)
      assert.deepEqual([...players], [scenePlayer])
      await invoke('stop')
      assert.equal(focusWatcher.stdin.writableEnded, true)
      console.log('PASS web wallpaper keeps a screenshot during focus pause and resumes in the same window')
      console.log('PASS a paused Workshop scene retains its canvas and desktop window')
    }
    if (native) {
      await invoke('performance', { maxFps: 0, pauseWhenUnfocused: false })
      await invoke('apply', records[1].id, 'primary', false)
      const [beforeGame] = players
      const evaluate = script => beforeGame.webContents.executeJavaScript(script)
      await waitFor(() => evaluate('!document.querySelector("video").paused'), 'The game test video did not start')
      service.setGameRunning(true)
      assert.equal((await invoke('state')).pauseReason, 'game')
      await waitFor(() => evaluate('document.querySelector("video").paused'), 'The game did not pause the video')
      assert.deepEqual([...players], [beforeGame])
      const pausedTime = await evaluate('document.querySelector("video").currentTime')
      await delay(120)
      assert.equal(await evaluate('document.querySelector("video").currentTime'), pausedTime)

      service.setGameRunning(false)
      await waitFor(() => evaluate('!document.querySelector("video").paused'), 'The video did not resume after the game closed')
      assert.deepEqual([...players], [beforeGame])
      console.log('PASS gaming pauses on the same frame and resumes in the same window')

      service.setGameRunning(true)
      const hidden = await invoke('performance', { gameBehavior: 'hide' })
      assert.equal(hidden.selected.id, records[1].id)
      assert.equal(hidden.pauseReason, 'game')
      assert.equal(players.size, 0)
      assert.equal(JSON.parse(fs.readFileSync(config, 'utf8')).performance.gameBehavior, 'hide')

      service.setGameRunning(false)
      await waitFor(async () => players.size === 1 && !(await invoke('state')).starting,
        'The hidden wallpaper did not restore after the game')
      assert.equal((await invoke('state')).selected.id, records[1].id)
      assert.equal(await [...players][0].webContents.executeJavaScript('document.querySelector("video").paused'), false)
      await invoke('performance', { gameBehavior: 'pause' })
      console.log('PASS optional game hiding releases the player, persists the setting and restores playback')
    } else {
      for (const window of players) window.destroy()
    }
    assert.equal((await invoke('stop')).selected, undefined)
    if (native && fakeLayer) {
      const primary = String(simulatedScreen.getPrimaryDisplay().id)
      const second = String(secondaryId)
      const config = path.join(profile, 'desktop-wallpaper.json')
      await invoke('apply', records[0].id, primary, false)
      const [primaryPlayer] = players
      let state = await invoke('apply', records[1].id, second, false)
      assert.deepEqual(state.assignments.map(item => [item.display, item.selected?.id]), [[primary, records[0].id], [second, records[1].id]])
      assert.equal(players.size, 2)
      assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')).selections.map(item => item.display), [primary, second])

      secondaryConnected = false
      simulatedScreen.emit('display-removed', {}, secondary())
      await waitFor(() => players.size === 1, 'Disconnected player did not close')
      assert.deepEqual([...players], [primaryPlayer])
      assert.equal(JSON.parse(fs.readFileSync(config, 'utf8')).selections.length, 2)
      secondaryConnected = true
      simulatedScreen.emit('display-added', {}, secondary())
      await waitFor(async () => players.size === 2 && !(await invoke('state')).assignments.some(item => item.starting), 'Reconnected player did not resume')
      assert.ok(players.has(primaryPlayer))
      state = await invoke('stop', second)
      assert.deepEqual(state.assignments.map(item => item.selected?.id), [records[0].id, undefined])
      assert.deepEqual([...players], [primaryPlayer])
      assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')).selections.map(item => item.display), [primary])
      console.log('PASS independent monitor assignments, hotplug, persistence and per-monitor stop')

      releaseDetails = undefined
      const online = wallpaperCatalog.liveWallpaperRecord('https://motionbgs.com/forest',
        { title: 'Forest', video: 'https://motionbgs.com/media/123/forest.mp4' })
      const loading = invoke('apply-live', online.input, second)
      await waitFor(() => releaseDetails, 'The secondary monitor did not begin loading')
      const stopping = invoke('stop', primary)
      await waitFor(async () => !(await invoke('state')).assignments[0].selected, 'Stopping one monitor waited for the other monitor to load')
      assert.equal((await stopping).assignments[1].starting, true)
      releaseDetails(online)
      assert.deepEqual((await loading).assignments.map(item => item.selected?.id), [undefined, online.item.id])
      console.log('PASS stopping one monitor leaves a different monitor loading')
    }
  } finally { service.dispose() }
  electron.app.exit(0)
}).catch(error => { console.error(error); electron.app.exit(1) })
