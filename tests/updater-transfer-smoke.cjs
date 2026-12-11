const { app } = require('electron')
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const yaml = require('js-yaml'), { NsisUpdater } = require('electron-updater')
const { ElectronHttpExecutor } = require('electron-updater/out/electronHttpExecutor')
const { verify, hash } = require('../scripts/verify-update-release.cjs')
const root = path.resolve(__dirname, '..'), directory = path.resolve(process.env.ECLIPSE_UPDATE_RELEASE_DIR || path.join(root, 'release/github-' + require('../package.json').version))
const temporary = process.env.ECLIPSE_SMOKE_TEMP
const fromVersion = process.env.ECLIPSE_UPDATE_FROM_VERSION || '2.0.0'
app.setPath('userData', temporary); app.setPath('sessionData', temporary)
app.on('window-all-closed', () => {})
let server
app.whenReady().then(async () => {
  const artifacts = await verify(directory)
  const manifest = yaml.load(fs.readFileSync(path.join(directory, 'latest.yml'), 'utf8'))
  const requests = [], events = [], installation = [], quits = []
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1'); requests.push(url.pathname)
    if (url.pathname.endsWith('/latest.yml')) {
      const data = structuredClone(manifest)
      if (url.pathname.startsWith('/bad/')) { data.sha512 = Buffer.alloc(64).toString('base64'); data.files[0].sha512 = data.sha512 }
      res.setHeader('content-type', 'text/yaml'); res.end(yaml.dump(data)); return
    }
    if (url.pathname.endsWith('/' + artifacts.installer)) {
      res.setHeader('content-type', 'application/octet-stream'); res.setHeader('content-length', artifacts.bytes)
      fs.createReadStream(path.join(directory, artifacts.installer)).pipe(res); return
    }
    res.writeHead(404); res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  function updater(name, version, feed) {
    const folder = path.join(temporary, name); fs.mkdirSync(folder, { recursive: true })
    const adapter = {
      version, name: 'eclipse-launcher-test', isPackaged: true,
      appUpdateConfigPath: path.join(directory, 'win-unpacked/resources/app-update.yml'),
      userDataPath: folder, baseCachePath: folder,
      whenReady: async () => {}, quit: () => quits.push(name), relaunch: () => assert.fail('Unexpected relaunch'), onQuit() {},
    }
    const instance = new NsisUpdater(null, adapter)
    instance.httpExecutor = new ElectronHttpExecutor(() => {})
    if (feed) instance.setFeedURL({ provider: 'generic', url: `http://127.0.0.1:${server.address().port}/${feed}/`, useMultipleRangeRequest: false })
    instance.autoDownload = false; instance.autoInstallOnAppQuit = false; instance.disableWebInstaller = true; instance.disableDifferentialDownload = true
    instance.logger = { info() {}, warn() {}, error() {}, debug() {} }
    for (const status of ['update-available', 'update-not-available', 'download-progress', 'update-downloaded', 'error']) instance.on(status, data => events.push({ name, status, version: data?.version, percent: data?.percent, message: data instanceof Error ? data.message : undefined }))
    return instance
  }
  const github = updater('github-feed-check', '1.3.1', null)
  const live = await github.checkForUpdates()
  assert.equal(live.isUpdateAvailable, true)
  assert.ok(live.updateInfo.files?.some(file => file.url.endsWith('.exe')))
  const good = updater('old-client', fromVersion, 'good')
  const handlers = new Map(), changes = []
  const sender = { isDestroyed: () => false, send: (_channel, state) => changes.push(state.status) }
  const application = Object.assign(new EventEmitter(), { isPackaged: true, quit: () => quits.push('old-client') })
  class InvalidUpdateInstallerError extends Error {}
  require('./download-loader.cjs')({
    electron: { app: application }, 'electron-updater': { autoUpdater: good },
    './ipcSecurity': { ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) } },
    './windowsUpdateInstaller': { InvalidUpdateInstallerError, launchWindowsUpdate: async (...args) => { installation.push(args) } },
  })('electron/updaterService.ts').initUpdater({
    getWindow: () => ({ webContents: sender, isDestroyed: () => false }),
    isAutoCheckEnabled: () => false, getLanguage: () => 'en', prepareToRestart: () => true, cancelRestart() {},
  })
  const invoke = name => handlers.get(`updater:${name}`)({ sender })
  assert.deepEqual(await invoke('check'), { success: true })
  assert.deepEqual(invoke('get-status'), { status: 'ready', version: artifacts.version })
  assert.deepEqual(quits, [])
  assert.deepEqual(await invoke('install'), { success: true })
  await new Promise(setImmediate)
  assert.deepEqual(installation.length, 1)
  const [verified, language] = installation[0]
  assert.equal(await hash(verified.file, 'sha512', 'base64'), artifacts.sha512)
  assert.equal(verified.sha512, artifacts.sha512)
  assert.equal(verified.version, artifacts.version)
  assert.equal(language, 'en')
  assert.ok(changes.includes('downloading') && changes.includes('installing'))
  assert.deepEqual(quits, ['old-client'])
  application.emit('will-quit')
  const current = updater('current-client', artifacts.version, 'good')
  assert.equal((await current.checkForUpdates()).isUpdateAvailable, false)
  const corrupt = updater('checksum-test', fromVersion, 'bad')
  assert.equal((await corrupt.checkForUpdates()).isUpdateAvailable, true)
  await assert.rejects(corrupt.downloadUpdate(), /checksum|sha512/i)
  assert.ok(events.some(event => event.name === 'old-client' && event.status === 'update-downloaded'))
  assert.ok(!events.some(event => event.name === 'checksum-test' && event.status === 'update-downloaded'))
  const report = { version: artifacts.version, testedFrom: fromVersion, liveGithubProviderVerified: true, liveGithubVersion: live.updateInfo.version, sameVersionRejected: true, realInstallerDownloaded: true, sha512Verified: true, invalidChecksumRejected: true, windowHandoffVerified: true, installerExecuted: false, requests, events, changes }
  fs.writeFileSync(path.join(directory, 'update-test-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await new Promise(resolve => server.close(resolve)); server = null; app.exit(0)
}).catch(error => { console.error(error); server?.closeAllConnections(); server?.close(); app.exit(1) })
setTimeout(() => { console.error('Real updater test timeout'); server?.closeAllConnections(); server?.close(); app.exit(1) }, 120000).unref()
