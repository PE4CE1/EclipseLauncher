const { app, BrowserWindow, nativeImage, session } = require('electron')
const { NsisUpdater } = require('electron-updater')
const { ElectronHttpExecutor } = require('electron-updater/out/electronHttpExecutor')
const { once } = require('node:events')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const preview = path.join(root, '.cache', 'update-design')
const fixture = path.join(preview, 'fixture', 'tests', 'update-design-fixture.html')
const manifest = path.join(root, 'release', 'github-update-preview', 'preview.yml')
const language = process.argv.includes('--en') ? 'en' : 'de'
const verify = process.argv.includes('--verify')
const local = process.argv.includes('--local')
const tags = ['v2.0.4', 'v2.0.4-update-preview']
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'eclipse-github-preview-'))
app.setPath('userData', profile)
app.setPath('sessionData', profile)

let server
let window
let popup
let popupLoaded
let activeDownload
let state = { status: 'idle' }
app.on('window-all-closed', () => app.quit())
app.on('quit', () => {
  server?.closeAllConnections()
  server?.close()
  if (path.dirname(profile) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith('eclipse-github-preview-')) {
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) } catch {}
  }
})

async function feedUrls() {
  if (!local) return tags.map(tag => `https://github.com/PE4CE1/EclipseLauncher/releases/download/${tag}/`)
  const data = fs.readFileSync(manifest)
  server = http.createServer((request, response) => {
    if (request.url?.split('?')[0] !== '/preview.yml') { response.writeHead(404).end(); return }
    response.writeHead(200, { 'content-type': 'text/yaml' }).end(data)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return [`http://127.0.0.1:${server.address().port}/`]
}

function show(next) {
  state = next
  if (!window.isDestroyed()) {
    void window.webContents.executeJavaScript(`window.__updateFixture?.emit(${JSON.stringify(state)})`).catch(() => {})
  }
}

app.whenReady().then(async () => {
  if (!fs.existsSync(fixture)) throw new Error('Die vorhandene UI-Vorschau fehlt in .cache/update-design/fixture.')
  window = new BrowserWindow({ width: 980, height: 640, show: !verify, autoHideMenuBar: true,
    title: 'Eclipse Update Preview', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))

  const adapter = {
    version: '2.0.3', name: 'eclipse-github-preview', isPackaged: true,
    appUpdateConfigPath: path.join(profile, 'app-update.yml'), userDataPath: profile, baseCachePath: profile,
    whenReady: () => app.whenReady(), onQuit() {},
  }
  fs.writeFileSync(adapter.appUpdateConfigPath, 'updaterCacheDirName: eclipse-preview\n')
  const updater = new NsisUpdater(null, adapter)
  updater.httpExecutor = new ElectronHttpExecutor(() => {})
  const urls = await feedUrls()
  updater.logger = { info: console.info, warn: console.warn, error() {} }
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.disableWebInstaller = true
  updater.disableDifferentialDownload = true
  updater.on('error', () => {})
  updater.on('download-progress', info => {
    if (state.status === 'downloading' && Number.isFinite(info.percent)) {
      show({ ...state, percent: Math.max(0, Math.min(100, Math.floor(info.percent))) })
    }
  })

  async function findUpdate() {
    for (const url of urls) {
      updater.setFeedURL({ provider: 'generic', url, channel: 'preview', useMultipleRangeRequest: false })
      try { return await updater.checkForUpdates() }
      catch (error) { if (error.code !== 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND') throw error }
    }
    throw new Error(local ? 'Lokale preview.yml wurde nicht gefunden.'
      : `preview.yml wurde unter ${tags.join(' oder ')} nicht gefunden. Veröffentliche die Datei als Pre-release-Anhang oder starte die Vorschau mit --local.`)
  }

  async function check() {
    if (activeDownload || state.status === 'ready' || state.status === 'installing') return
    show({ status: 'checking' })
    let step = 'check'
    try {
      activeDownload = findUpdate()
      const result = await activeDownload
      if (!result?.isUpdateAvailable) { show({ status: 'current' }); return }
      const { version } = result.updateInfo
      if (version !== '2.0.4') throw new Error(`Expected preview version 2.0.4, received ${version}`)
      step = 'download'
      show({ status: 'downloading', version, percent: 0 })
      const [files] = await Promise.all([updater.downloadUpdate(), new Promise(resolve => setTimeout(resolve, 1800))])
      if (files.length !== 1) throw new Error('Expected one verified preview file')
      show({ status: 'ready', version })
    } catch (error) {
      show({ status: 'error', step })
      if (verify) throw error
      console.error('[Update-Vorschau]', error.message)
    } finally { activeDownload = undefined }
  }

  function simulateInstallation() {
    if (state.status !== 'ready') return
    const version = state.version
    const image = nativeImage.createFromPath(path.join(preview, `update-installing-${language}.png`))
    const { width, height } = image.getSize()
    if (!width || !height) { console.error('[Update-Vorschau] Installationsvorschau fehlt.'); return }
    show({ status: 'installing', version })
    popup = new BrowserWindow({ parent: window, width, height, useContentSize: true, frame: false, transparent: true,
      resizable: false, show: !verify, webPreferences: { sandbox: true, nodeIntegration: false } })
    popup.once('closed', () => { popup = undefined; show({ status: 'ready', version }) })
    const markup = '<!doctype html><style>html,body{margin:0;overflow:hidden}img{display:block;width:100%}</style><img src="' + image.toDataURL() + '">'
    popupLoaded = popup.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(markup))
    if (!verify) void popupLoaded.catch(console.error)
    setTimeout(() => { if (popup && !popup.isDestroyed()) popup.close() }, 3500).unref()
  }

  window.webContents.on('console-message', event => {
    if (event.message === 'ECLIPSE_PREVIEW_CHECK') void check()
    if (event.message === 'ECLIPSE_PREVIEW_INSTALL') simulateInstallation()
  })
  await window.loadFile(fixture)
  await window.webContents.executeJavaScript(`new Promise(resolve => {
    const connect = () => {
      if (!window.__updateFixture?.subscribed() || !document.querySelector('[data-launcher-ready]') || document.querySelector('.launch-screen')) {
        setTimeout(connect, 50); return
      }
      window.__updateFixture.language(${JSON.stringify(language)})
      if (${verify}) {
        new MutationObserver(() => {
          if (document.querySelector('[data-app-update-state=downloading] .app-update-ring')) window.__previewRingSeen = true
        }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-app-update-state'] })
      }
      window.electronAPI.checkUpdate = async () => { console.info('ECLIPSE_PREVIEW_CHECK'); return { success: true } }
      window.electronAPI.installUpdate = async () => { console.info('ECLIPSE_PREVIEW_INSTALL'); return { success: true } }
      resolve()
    }
    connect()
  })`)
  await check()
  if (verify) {
    if (state.status !== 'ready') throw new Error('Preview did not reach ready')
    if (!await window.webContents.executeJavaScript('window.__previewRingSeen === true')) throw new Error('Preview did not show the download ring')
    await window.webContents.executeJavaScript('document.querySelector(".app-update-indicator").click(); true')
    if (!popup || state.status !== 'installing') throw new Error('Preview did not open the installation window')
    await popupLoaded
    console.log('Preview manifest, GitHub installer checksum, ready indicator and simulated install verified.')
    app.quit()
  }
}).catch(error => { console.error(error); app.exit(1) })
