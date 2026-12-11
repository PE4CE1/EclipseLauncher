const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const path = require('node:path')
const load = require('./download-loader.cjs')

const { version } = require('../package.json')
const filename = `Eclipse.Launcher.Setup.${version}.exe`
const sha512 = Buffer.alloc(64, 1).toString('base64')
const download = { version, downloadedFile: path.resolve('tests', filename), files: [{ url: filename, sha512 }] }
const available = { isUpdateAvailable: true, updateInfo: { version } }
const flush = () => new Promise(setImmediate)

function fixture(t, { packaged = true, auto = true, lang = 'en' } = {}) {
  const handlers = new Map(), events = [], calls = { checks: 0, downloads: 0, quits: 0, unlocks: 0, installs: [], deleted: [], notifications: [] }
  const app = Object.assign(new EventEmitter(), { isPackaged: packaged, quit: () => { calls.quits++; app.emit('will-quit') } })
  const sender = { isDestroyed: () => false, send: (_channel, state) => events.push(state) }
  const f = { calls, events, handlers, app, sender, attach: true, busy: false, auto, check: async () => available, launch: async () => {} }
  class InvalidUpdateInstallerError extends Error {}
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: async () => { calls.checks++; return f.check() },
    downloadUpdate: async () => { calls.downloads++; return f.download() },
  })
  f.download = async () => { updater.emit('update-downloaded', download); return [download.downloadedFile] }
  f.invoke = (name, source = sender) => handlers.get('updater:' + name)({ sender: source })
  Object.assign(f, { updater, InvalidUpdateInstallerError })

  load({
    'electron-updater': { autoUpdater: updater },
    electron: { app },
    './ipcSecurity': { ipcMain: { handle: (key, cb) => handlers.set(key, cb) } },
    './windowsUpdateInstaller': { InvalidUpdateInstallerError, launchWindowsUpdate: async (...args) => { calls.installs.push(args); return f.launch() } },
    'node:fs/promises': { unlink: async file => { calls.deleted.push(file) } },
  })('electron/updaterService.ts').initUpdater({
    getWindow: () => f.attach ? { isDestroyed: () => false, webContents: sender } : null,
    isAutoCheckEnabled: () => f.auto,
    getLanguage: () => lang,
    prepareToRestart: () => !f.busy,
    cancelRestart: () => { calls.unlocks++ },
    notifyAvailable: async version => { calls.notifications.push(version) },
  })
  t.after(() => app.emit('will-quit'))
  return f
}

const windows = { skip: process.platform !== 'win32' }

test('automatic startup check downloads in the main process without a renderer, then exposes the cached status', windows, async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const f = fixture(t)
  f.attach = false
  t.mock.timers.tick(0)
  await flush()
  assert.deepEqual(f.events, [])
  assert.equal(f.calls.checks, 1)
  assert.equal(f.calls.downloads, 1)
  f.attach = true
  assert.deepEqual(f.invoke('get-status'), { status: 'ready', version })
  assert.equal(f.calls.quits, 0)
  assert.equal(f.updater.autoInstallOnAppQuit, false)
  assert.equal(f.updater.allowPrerelease, false)
  assert.equal(f.updater.allowDowngrade, false)
  assert.equal(f.updater.disableWebInstaller, true)
  f.app.quit()
  assert.equal(f.calls.installs.length, 0, 'A normal quit must leave the update pending')
})

test('disabled automatic checks do not make network requests until requested manually', windows, async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const f = fixture(t, { auto: false })
  t.mock.timers.tick(1500)
  t.mock.timers.tick(60 * 60_000)
  assert.equal(f.calls.checks, 0)
  f.check = async () => ({ isUpdateAvailable: false })
  assert.deepEqual(await f.invoke('check'), { success: true })
  assert.equal(f.calls.checks, 1)
  assert.equal(f.calls.downloads, 0)
  assert.deepEqual(f.invoke('get-status'), { status: 'current' })
})

test('polls every ten minutes and announces each found version once across transfer retries', windows, async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  t.mock.method(console, 'warn', () => {})
  const f = fixture(t)
  f.check = async () => ({ isUpdateAvailable: false })
  t.mock.timers.tick(0)
  await flush()
  t.mock.timers.tick(599_999)
  assert.equal(f.calls.checks, 1)
  f.check = async () => available
  const download = f.download
  f.download = async () => { throw Error('VPN interrupted the transfer') }
  t.mock.timers.tick(1)
  await flush()
  assert.equal(f.calls.checks, 2)
  assert.deepEqual(f.calls.notifications, [version])
  f.download = download
  t.mock.timers.tick(600_000)
  await flush()
  assert.equal(f.calls.checks, 3)
  assert.equal(f.calls.downloads, 2)
  assert.deepEqual(f.calls.notifications, [version])
  t.mock.timers.tick(600_000)
  assert.equal(f.calls.checks, 3, 'A verified ready update does not trigger redundant downloads or checks')
})

test('duplicate checks share one transfer and a download is ready only after the verified transfer completes', windows, async t => {
  const f = fixture(t)
  let finishDownload
  f.download = () => new Promise(resolve => { finishDownload = resolve })
  const first = f.invoke('check')
  assert.equal(first, f.invoke('check'))
  await flush()
  assert.equal(f.calls.downloads, 1)
  assert.deepEqual(f.invoke('get-status'), { status: 'downloading', version, percent: 0 })
  f.updater.emit('download-progress', { percent: 49.9 })
  f.updater.emit('download-progress', { percent: 49.99 })
  assert.equal(f.events.filter(state => state.percent === 49).length, 1)
  f.updater.emit('update-downloaded', download)
  assert.deepEqual(await f.invoke('install'), { success: false, reason: 'unavailable' })
  finishDownload([download.downloadedFile])
  assert.deepEqual(await first, { success: true })
  assert.deepEqual(f.invoke('get-status'), { status: 'ready', version }, 'Installer paths and hashes stay in the main process')
  assert.equal(f.calls.quits, 0)
})

test('an explicit install respects active work, is single-flight, and quits only after the native handoff succeeds', windows, async t => {
  const f = fixture(t, { lang: 'de' })
  await f.invoke('check')
  f.busy = true
  assert.deepEqual(await f.invoke('install'), { success: false, reason: 'busy' })
  assert.deepEqual(f.invoke('get-status'), { status: 'ready', version, issue: 'busy' })
  f.busy = false

  let confirmWindow
  f.launch = () => new Promise(resolve => { confirmWindow = resolve })
  const pending = f.invoke('install')
  assert.deepEqual(f.invoke('get-status'), { status: 'installing', version })
  assert.deepEqual(await f.invoke('install'), { success: false, reason: 'unavailable' })
  assert.equal(f.calls.installs.length, 1)
  assert.deepEqual(f.calls.installs[0], [{ file: download.downloadedFile, sha512, version, requiresElevation: false }, 'de'])
  assert.equal(f.calls.quits, 0)
  confirmWindow()
  assert.deepEqual(await pending, { success: true })
  await flush()
  assert.equal(f.calls.quits, 1)
})

test('failed transfers and a changed installer remain recoverable without quitting', windows, async t => {
  const f = fixture(t)
  const consoleWarn = t.mock.method(console, 'warn', () => {})
  f.download = async () => {
    const error = new Error('SHA-512 mismatch')
    f.updater.emit('error', error)
    throw error
  }
  assert.deepEqual(await f.invoke('check'), { success: false, reason: 'download' })
  assert.deepEqual(f.invoke('get-status'), { status: 'error', step: 'download' })
  assert.equal(consoleWarn.mock.callCount(), 1)
  assert.equal((await f.invoke('install')).success, false)

  f.download = async () => f.updater.emit('update-downloaded', download)
  await f.invoke('check')
  f.launch = async () => { throw new Error('No native window') }
  assert.deepEqual(await f.invoke('install'), { success: false, reason: 'install' })
  assert.deepEqual(f.invoke('get-status'), { status: 'ready', version, issue: 'install' })
  f.launch = async () => { throw new f.InvalidUpdateInstallerError() }
  assert.deepEqual(await f.invoke('install'), { success: false, reason: 'download' })
  assert.deepEqual(f.calls.deleted, [download.downloadedFile])
  assert.equal(f.calls.unlocks, 2)
  assert.equal(f.calls.quits, 0)
  assert.deepEqual(await f.invoke('check'), { success: true })
  assert.deepEqual(f.invoke('get-status'), { status: 'ready', version })
})

test('renderer callers cannot submit download URLs or install from an auxiliary window or dev session', async t => {
  const f = fixture(t)
  const dev = fixture(t, { packaged: false })
  assert.equal(f.handlers.has('updater:download'), false)
  assert.deepEqual(await f.invoke('check', {}), { success: false, reason: 'unavailable' })
  assert.deepEqual(await f.invoke('install', {}), { success: false, reason: 'unavailable' })
  assert.deepEqual(await dev.invoke('check'), { success: false, reason: 'unsupported' })
  assert.deepEqual(await dev.invoke('install'), { success: false, reason: 'unsupported' })
  assert.equal(f.calls.checks + dev.calls.checks, 0)
})
