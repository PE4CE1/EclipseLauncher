const { app, BrowserWindow, session } = require('electron')
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const output = path.join(__dirname, '../.cache/update-design'), wait = ms => new Promise(resolve => setTimeout(resolve, ms))
app.setPath('userData', process.env.ECLIPSE_SMOKE_TEMP); app.setPath('sessionData', process.env.ECLIPSE_SMOKE_TEMP)

app.whenReady().then(async () => {
  fs.mkdirSync(output, { recursive: true })
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: /^https?:/.test(details.url) }))
  const window = new BrowserWindow({ show: false, width: 1180, height: 850, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } })
  const errors = []
  window.webContents.on('console-message', event => { if (event.level === 'error' && !/ERR_|Failed to load resource/.test(event.message)) errors.push(event.message) })
  const evaluate = code => window.webContents.executeJavaScript(code, true)
  const until = async code => {
    const end = Date.now() + 8500
    while (Date.now() < end) { if (await evaluate(code)) return; await wait(30) }
    throw new Error('Update UI timeout: ' + code)
  }
  const emit = state => evaluate(`window.__updateFixture.emit(${JSON.stringify(state)}); true`)
  async function capture(name, rectangle = { x: 0, y: 0, width: 540, height: 122 }) {
    let image
    for (let frame = 0; frame < 12; frame++) {
      window.webContents.invalidate()
      try {
        image = await window.webContents.capturePage(rectangle)
        if (frame >= 3) break
      } catch (error) {
        if (!/UnknownVizError/.test(String(error)) || frame === 11) throw error
      }
      await wait(45)
    }
    fs.writeFileSync(path.join(output, name + '.png'), image.toPNG())
  }

  await window.loadFile(path.join(output, 'fixture/tests/update-design-fixture.html'))
  await until('window.__updateFixture?.subscribed() && !!document.querySelector(".launch-screen")')
  const version = await evaluate('window.__updateFixture.version')
  const titlePosition = () => evaluate('document.querySelector(".app-update-slot").nextElementSibling.getBoundingClientRect().left')
  const brandingPosition = await titlePosition()
  assert.equal(await evaluate('!!document.querySelector("[data-eclipse-trigger]")'), true)
  assert.equal(await evaluate('document.querySelector(".launch-screen__update").textContent'), '')
  await emit({ status: 'downloading', version, percent: 0 })
  await until(`document.querySelector('.launch-screen__update')?.textContent.includes('Neuere Version verfügbar v${version}')`)
  await capture('startup-update-notice-de')
  await evaluate('window.__updateFixture.language("en"); true')
  await until(`document.querySelector('.launch-screen__update')?.textContent.includes('Newer version available v${version}')`)
  await evaluate('window.__updateFixture.language("de"); true')
  await until('!!document.querySelector("[data-launcher-ready]") && !document.querySelector(".launch-screen")')
  await evaluate('window.__updateFixture.downloads({ a: { status: "downloading", length: 100, progress: .8 }, b: { status: "downloading", length: 300, progress: .2 }, c: { status: "paused", length: 600, progress: 1 } }); true')
  await until('document.querySelector("#nav-downloads .sidebar-download-progress")?.textContent === "35%"')
  await until('document.querySelector("#sidebar-game-steam-730 img")?.src.startsWith("data:image/jpeg")')
  await evaluate('document.querySelector("#nav-downloads").click(); true')
  await capture('sidebar-progress-icons', { x: 0, y: 32, width: 270, height: 420 })
  await evaluate('window.__updateFixture.downloads({ a: { status: "extracting" } }); true')
  await until('document.querySelector("#nav-downloads .sidebar-download-progress")?.textContent === "Entpacken..."')
  await evaluate('window.__updateFixture.downloads({ a: { status: "error" }, b: { status: "paused" } }); true')
  await until('!document.querySelector("#nav-downloads .sidebar-download-progress")')
  assert.equal(await evaluate('document.querySelector(".app-update-indicator").getAttribute("aria-label")'), 'Download läuft · 0%')
  assert.equal(await titlePosition(), brandingPosition)
  assert.equal(await evaluate('document.querySelector(".app-update-indicator").getAttribute("aria-disabled")'), 'true')
  await evaluate('document.querySelector(".app-update-indicator").click(); true')
  assert.deepEqual(await evaluate('window.__updateFixture.calls'), { checks: 0, installs: 0 })

  await emit({ status: 'downloading', version, percent: 32 })
  await until('document.querySelector(".app-update-ring__arc")?.getAttribute("stroke-dasharray")==="32 100"')
  const tools = window.webContents.debugger
  tools.attach('1.3')
  await tools.sendCommand('DOM.enable')
  await tools.sendCommand('CSS.enable')
  const forceHover = async () => {
    const { root } = await tools.sendCommand('DOM.getDocument')
    const { nodeId } = await tools.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: '.app-update-indicator' })
    await tools.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] })
    await until('getComputedStyle(document.querySelector(".app-update-tooltip")).opacity === "1"')
  }
  await forceHover()
  await capture('update-simulation-start-de')
  await emit({ status: 'downloading', version, percent: 74 })
  await until('document.querySelector(".app-update-ring__arc")?.getAttribute("stroke-dasharray")==="74 100"')
  assert.equal(await evaluate('[...document.querySelector(".app-update-tooltip").children].map(node=>node.textContent).join(" ")'), 'Download läuft 74%')
  await capture('update-indicator-downloading-de')
  await evaluate('window.__updateFixture.language("en"); true')
  await until('document.querySelector(".app-update-indicator")?.getAttribute("aria-label")==="Download in progress · 74%"')
  await capture('update-indicator-downloading-en')
  await evaluate('window.__updateFixture.language("de"); true')

  await evaluate('window.__updateFixture.displayTitle(false); true')
  await until('!document.querySelector(".app-update-indicator") && window.__updateFixture.subscribed()')
  await emit({ status: 'ready', version })
  await evaluate('window.__updateFixture.clips(true); window.__updateFixture.displayTitle(true); true')
  await until('!!document.querySelector("[data-app-update-state=ready] .lucide-download")')
  assert.ok(await evaluate(`(() => {
    const button = document.querySelector('.app-update-indicator');
    const box = button.getBoundingClientRect(), icon = button.querySelector('svg').getBoundingClientRect();
    return Math.abs(box.left + box.width / 2 - icon.left - icon.width / 2) <= .5 &&
      Math.abs(box.top + box.height / 2 - icon.top - icon.height / 2) <= .5;
  })()`), 'Download glyph must be centered in the badge')
  await forceHover()
  assert.equal(await evaluate('document.querySelector(".app-update-tooltip").textContent'), 'Update verfügbar')
  await capture('update-indicator-ready-de')
  await evaluate('window.__updateFixture.language("en"); true')
  await until('document.querySelector(".app-update-tooltip")?.textContent === "Update available"')
  assert.ok((await evaluate('document.querySelector("[data-update-summary=ready]").textContent')).includes(`v${version}`))
  await capture('update-indicator-ready-en')
  await evaluate('document.querySelector(".app-update-indicator").click(); true')
  await until('!!document.querySelector("[data-app-update-state=installing]")')
  assert.equal(await evaluate('window.__updateFixture.calls.installs'), 1)
  assert.equal(await evaluate('document.querySelector("[data-update-summary]").textContent.includes("Installing update")'), true)
  await evaluate('window.__updateFixture.language("de"); true')
  await until('document.querySelector("[data-update-summary=installing]")?.textContent.includes("Update wird installiert")')
  await evaluate('window.__updateFixture.language("en"); true')

  await emit({ status: 'error', step: 'download' })
  await until('document.querySelector(".app-update-indicator")?.getAttribute("aria-label").includes("Update download failed")')
  await evaluate('document.querySelector(".app-update-indicator").click(); true')
  await until('document.querySelector(".app-update-indicator")?.getAttribute("aria-label")==="Download in progress · 0%"')
  assert.equal(await evaluate('window.__updateFixture.calls.checks'), 1)
  assert.deepEqual(errors, [])
  tools.detach()
  await window.loadFile(path.join(output, 'fixture/tests/update-design-fixture.html'))
  await until(`document.querySelector('.launch-screen__update')?.textContent.includes('Neuere Version verfügbar v${version}')`)
  await until('window.__updateFixture.subscribed()')
  await emit({ status: 'current' })
  await until('document.querySelector(".launch-screen__update")?.textContent === ""')
  console.log('Verified localized startup notice and cached update, sidebar progress and Steam icons, stable updater icon, install and retry')
  window.destroy(); app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
setTimeout(() => { console.error('Update UI smoke timeout'); app.exit(1) }, 40000).unref()
