const { app, BrowserWindow, screen, session } = require('electron')
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { promisify } = require('node:util')
const loadTs = require('./download-loader.cjs')

app.setPath('userData', process.env.ECLIPSE_SMOKE_TEMP)
app.setPath('sessionData', process.env.ECLIPSE_SMOKE_TEMP)
app.commandLine.appendSwitch('wm-window-animations-disabled')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(predicate, message, timeout = 5000) {
  const end = Date.now() + timeout
  do {
    if (await predicate()) return
    await wait(40)
  } while (Date.now() < end)
  assert.fail(message)
}

async function isWindowAbove(first, second) {
  const handle = window => window.getNativeWindowHandle().readBigUInt64LE().toString()
  const command = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WindowOrder {
    [DllImport("user32.dll")]
    public static extern IntPtr GetWindow(IntPtr window, uint direction);
}
'@
$window = [IntPtr]${handle(first)}
$other = [IntPtr]${handle(second)}
for ($i = 0; $i -lt 512; $i++) {
    $window = [WindowOrder]::GetWindow($window, 2)
    if ($window -eq $other) { 'above'; exit }
    if ($window -eq [IntPtr]::Zero) { break }
}
'below'
`
  const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 4000 })
  return stdout.trim() === 'above'
}

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest((request, done) => done({ cancel: /^https?:/.test(request.url) }))
  const root = path.resolve(__dirname, '..')
  const host = new BrowserWindow({ show: false, webPreferences: { sandbox: false, nodeIntegration: true, contextIsolation: false } })
  await host.loadURL('about:blank')
  const commands = []
  let testPointer
  const screenWithTestPointer = new Proxy(screen, {
    get(target, key) {
      if (key === 'getCursorScreenPoint') return () => testPointer ?? target.getCursorScreenPoint()
      const value = target[key]
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const { initDesktopPet } = loadTs({
    electron: { app, BrowserWindow, ipcMain: require('electron').ipcMain, screen: screenWithTestPointer },
    './ipcSecurity': { isTrustedIpcSender: event => event.sender === host.webContents },
  }, { dirname: path.join(root, 'dist-electron') })('electron/desktopPet.ts')
  const controller = initDesktopPet({
    mainWindow: () => host,
    launchGame: async target => { commands.push(target); return { success: true } },
    closeGame: async title => {
      commands.push(`close ${title}`)
      return title === 'rocket league' ? { state: 'sent', name: 'Rocket League' } : { state: 'missing' }
    },
    openBrowser: async url => { commands.push(url) },
    closeBrowser: async browser => {
      commands.push(browser ? `close ${browser}` : 'choose browser')
      return browser ? { state: 'sent', browser } : { state: 'choose', browsers: ['chrome', 'firefox'] }
    },
    openFolder: async folder => { commands.push(`${folder} folder`); return true },
    openUtility: async utility => { commands.push(utility); return true },
    getActiveGameName: () => 'Rocket League',
    openView: view => { commands.push(view); return true },
  })
  controller.apply({ petEnabled: false, petRoam: true })
  assert.equal(BrowserWindow.getAllWindows().length, 1)
  controller.apply({ petEnabled: true, language: 'de' })
  const pet = BrowserWindow.getAllWindows().find(window => window !== host)
  assert.ok(pet)
  const errors = []
  pet.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message) })
  const evaluate = source => pet.webContents.executeJavaScript(source, true).catch(error => { throw new Error(`${error.message}\n${source}\n${errors.join('\n')}`) })
  await until(() => pet.isVisible(), 'Orbit never became visible')
  await until(() => evaluate(`!!document.querySelector('[aria-label="Mit Orbit sprechen"]')`), 'German companion did not render')
  assert.ok(pet.isAlwaysOnTop(), 'Orbit should start on top for existing settings')
  controller.apply({ petEnabled: true, petAlwaysOnTop: false, language: 'de' })
  assert.equal(pet.isAlwaysOnTop(), false, 'The foreground toggle did not switch Orbit to a regular window')
  controller.apply({ petEnabled: true, petAlwaysOnTop: true, language: 'de' })
  assert.ok(pet.isAlwaysOnTop(), 'Reenabling the foreground toggle did not apply live')
  const output = path.join(root, '.cache', 'desktop-pet')
  fs.mkdirSync(output, { recursive: true })
  async function capture(name) {
    for (let attempt = 0; attempt < 8; attempt++) {
      pet.webContents.invalidate()
      try {
        const image = await pet.webContents.capturePage()
        if (!image.isEmpty()) {
          fs.writeFileSync(path.join(output, `${name}.png`), image.toPNG())
          return
        }
      } catch (error) { if (!String(error).includes('UnknownVizError')) throw error }
      await wait(80)
    }
  }
  await capture('orbit')
  const noAccess = await host.webContents.executeJavaScript('require("electron").ipcRenderer.invoke("pet:preferences").then(value => value === undefined)')
  assert.equal(noAccess, true)
  await host.webContents.executeJavaScript(`require('electron').ipcRenderer.invoke('pet:library', ${JSON.stringify([
    { name: 'Rocket League®', target: 'steam://rungameid/252950' },
    { name: 'Illegal target', target: 'https://example.com/tool.exe' },
  ])})`)

  const petPosition = async () => {
    const position = await evaluate(`(() => { const r = document.querySelector('.orbit-pet-button').getBoundingClientRect(); return [r.left, r.top - 13] })()`)
    const bounds = pet.getBounds()
    return { x: bounds.x + position[0], y: bounds.y + position[1] }
  }
  const start = await petPosition(), initialBounds = pet.getBounds()
  testPointer = { x: start.x - 320, y: start.y + 58 }
  await until(() => evaluate(`Number.parseFloat(document.querySelector('.orbit-desktop').style.getPropertyValue('--orbit-look-x')) < -4`), 'Orbit did not look left')
  testPointer = { x: start.x + 300, y: start.y + 58 }
  await until(() => evaluate(`Number.parseFloat(document.querySelector('.orbit-desktop').style.getPropertyValue('--orbit-look-x')) > 4`), 'Orbit did not look right')
  testPointer = { x: start.x + 60, y: start.y + 58 }
  await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'true'`), 'Hover did not open the inline composer')
  assert.equal(await evaluate(`document.activeElement === document.querySelector('.orbit-compose input')`), false)
  await until(() => evaluate(`getComputedStyle(document.querySelector('.orbit-compose')).opacity === '1'`), 'The opening transition did not finish')
  const composerY = await evaluate(`document.querySelector('.orbit-compose').getBoundingClientRect().top`)
  assert.ok(initialBounds.y + composerY > start.y + 130)
  assert.deepEqual(await petPosition(), start)
  assert.deepEqual(pet.getBounds(), initialBounds)
  testPointer = { x: start.x + 60, y: start.y + 134 }
  await wait(330)
  assert.equal(await evaluate(`document.querySelector('.orbit-compose').dataset.open`), 'true', 'The gap between pet and composer must not close the input')
  testPointer = { x: start.x + 60, y: initialBounds.y + composerY + 8 }
  await wait(100)
  assert.deepEqual(pet.getBounds(), initialBounds, 'Hovering the input must not move or resize Orbit')
  await until(() => evaluate(`(() => { const hint = document.querySelector('.orbit-command-hint'); return hint?.textContent.length > 0 && hint.textContent.length < 'Öffne meinen Browser'.length })()`), 'The hint did not type character by character')
  await until(() => evaluate(`document.querySelector('.orbit-command-hint')?.textContent === 'Öffne meinen Browser'`), 'The typewriter hint did not finish')
  assert.equal(await evaluate(`document.querySelector('.orbit-compose input').value`), '', 'The hint must not enter a command into the input')
  await capture('orbit-chat-hint')
  testPointer = { x: start.x - 360, y: initialBounds.y }
  await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'false'`), 'Hover did not exit')
  const reactions = ['curious', 'wink', 'salute', 'peek', 'heart']
  const reaction = () => evaluate(`document.querySelector('.orbit-character').dataset.pose`)
  const enter = async () => {
    testPointer = { x: start.x + 60, y: start.y + 58 }
    await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'true'`), 'The composer did not reopen')
    await until(async () => reactions.includes(await reaction()), 'A hover reaction did not play')
    return reaction()
  }
  const first = await enter()
  testPointer = { x: start.x - 360, y: initialBounds.y }
  await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'false'`), 'The second hover did not exit')
  testPointer = { x: start.x + 60, y: start.y + 58 }
  await until(async () => { const pose = await reaction(); return reactions.includes(pose) && pose !== first }, 'The hover gesture repeated immediately')
  await evaluate('document.querySelector(".orbit-pet-button").click(); true')
  await until(() => evaluate('document.activeElement === document.querySelector(".orbit-compose input")'), 'Chat input did not focus')
  assert.equal(await evaluate('typeof window.electronAPI'), 'undefined')
  async function prompt(text, result) {
    await evaluate(`(() => {
      const input = document.querySelector('.orbit-compose input')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)})
      input.dispatchEvent(new Event('input', { bubbles: true }))
      setTimeout(() => document.querySelector('.orbit-compose button').click(), 20)
      return true
    })()`)
    if (result) await until(() => evaluate(`document.querySelector('.orbit-reply-list')?.textContent.includes(${JSON.stringify(result)})`), `Missing answer for ${text}`)
    await wait(540)
  }
  await prompt('Öffne mein Browser', 'Browser geöffnet.')
  await prompt('Starte rocketed league', 'Rocket League® wird gestartet.')
  await prompt('Zeig mir die Bibliothek', 'Hier, bitte.')
  await prompt('Starte illegal target', 'kein eindeutiges installiertes Spiel')
  assert.deepEqual(commands, ['https://www.google.com/', 'steam://rungameid/252950', 'library'])
  await prompt('close my browser', 'Welchen Browser soll ich schließen?')
  await prompt('Firefox', 'Ich schließe ein Fenster in Firefox.')
  await prompt('Open my downloads folder', 'Download-Ordner geöffnet.')
  await prompt('Welches Spiel läuft gerade?', 'Eclipse erkennt Rocket League als laufendes Spiel.')
  assert.deepEqual(commands.slice(3), ['choose browser', 'close firefox', 'downloads folder'])
  await prompt('Open Notepad', 'Geöffnet.')
  await prompt('Starte ein Spiel', 'Welches installierte Spiel soll ich starten?')
  await prompt('Rocket League', 'Rocket League® wird gestartet.')
  assert.deepEqual(commands.slice(6), ['notepad', 'steam://rungameid/252950'])
  await prompt('Berechne 15 % von 80', '12')
  const pose = value => evaluate(`document.querySelector('.orbit-character')?.dataset.pose === ${JSON.stringify(value)}`)
  await prompt('Zeig mir einen Trick', 'Ein Sternbild, handgezeichnet.')
  await until(() => pose('star-trick'), 'The constellation trick did not play')
  await wait(900)
  await capture('orbit-constellation')
  await prompt('Noch einen', 'Schau, wie sich der kleine Ring teilt.')
  await until(() => pose('ring-trick'), 'The next trick did not play')
  await prompt('Show me a trick', 'Ich hab einen Kometen gefangen.')
  await until(() => pose('comet-trick'), 'The comet trick did not play')
  await prompt('Show me a trick', 'Eine Sonnenfinsternis, direkt hier.')
  await until(() => pose('eclipse'), 'The eclipse trick did not play')
  await prompt('Dance', 'Ein kleiner Two-Step.')
  await until(() => pose('dance'), 'The two-step did not play')
  await prompt('Another one', 'Achte auf meine Füße.')
  await until(() => pose('shuffle-dance'), 'The shuffle did not play')
  await prompt('Tanz', 'Von links nach rechts')
  await until(() => pose('wave-dance'), 'The wave dance did not play')
  await prompt('Hollow Purple', 'Hollow Purple.')
  await until(() => pose('hollow-purple'), 'The Hollow Purple pose did not play')
  await wait(650)
  await capture('orbit-hollow-purple-charge')
  await wait(940)
  await capture('orbit-hollow-purple')
  await prompt('Close Rocket League', 'Ich schließe das Fenster von Rocket League.')
  assert.equal(commands.at(-1), 'close rocket league')
  const beforeSchedule = commands.length
  await prompt('start Rocket League in 2 sec', 'Rocket League® startet in 0:02.')
  assert.equal(commands.length, beforeSchedule, 'The delayed game started immediately')
  await prompt('Cancel scheduled game launch', 'Geplanter Spielstart abgebrochen.')
  await prompt('Timer für 2 Sekunden', 'Timer auf 0:02 gestellt.')
  await prompt('Start Rocket League in 4 seconds', 'Rocket League® startet in 0:04.')
  assert.equal(commands.length, beforeSchedule, 'The cancelled game launch fired')
  await evaluate(`document.querySelector('.orbit-compose input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`)
  await until(() => evaluate(`document.querySelector('.orbit-pet-notice')?.textContent === 'Dein Timer ist abgelaufen.'`), 'The timer did not notify with chat closed')
  await capture('orbit-timer')
  await until(() => evaluate(`document.querySelector('.orbit-pet-notice')?.textContent === 'Rocket League® wird gestartet.'`), 'The delayed launch did not notify with chat closed')
  assert.deepEqual(commands.slice(beforeSchedule), ['steam://rungameid/252950'])
  await evaluate('document.querySelector(".orbit-pet-button").click(); true')
  await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'true'`), 'Composer did not reopen after timer')
  await prompt('Wie speichere ich einen Clip?', 'Replay-Buffer')
  await capture('orbit-chat')
  await prompt('Gute Nacht')
  await until(() => evaluate('document.querySelector(".orbit-character")?.dataset.pose === "sleep"'), 'Orbit did not sleep')
  await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'false'`), 'Sleep did not close the composer')
  assert.deepEqual(pet.getBounds(), initialBounds)
  await capture('orbit-sleep')
  controller.apply({ petEnabled: true, petRoam: false, language: 'en' })
  await until(() => evaluate('document.documentElement.lang === "en"'), 'Live language change was not applied')
  await evaluate('document.querySelector(".orbit-pet-button").click(); true')
  await until(() => evaluate('document.querySelector(".orbit-character")?.dataset.pose === "stretch"'), 'Orbit did not wake')
  await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'true'`), 'Chat did not reopen')
  await evaluate(`document.querySelector('.orbit-compose input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`)
  await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'false'`), 'Escape did not close the composer')
  const beforeGrab = await petPosition()
  testPointer = { x: beforeGrab.x + 59, y: beforeGrab.y + 53 }
  if (process.platform === 'win32') {
    host.setBounds(pet.getBounds())
    host.setAlwaysOnTop(true, 'screen-saver')
    host.showInactive()
  }
  pet.focus()
  if (process.platform === 'win32') {
    host.moveTop()
    assert.ok(await isWindowAbove(host, pet), 'The competing Chromium window did not move in front of Orbit')
  }
  const button = await evaluate(`(() => { const r = document.querySelector('.orbit-pet-button').getBoundingClientRect(); return [r.left + 58, r.top + 52] })()`)
  const [x, y] = button.map(Math.round)
  pet.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  await wait(70)
  testPointer = { x: testPointer.x - 86, y: testPointer.y - 44 }
  // The native cursor tracker can move the pet even if Chromium does not deliver mousemove.
  await until(() => evaluate('document.querySelector(".orbit-character")?.dataset.pose === "held"'), 'Dragging did not pick Orbit up')
  await until(async () => (await petPosition()).x === beforeGrab.x - 86, 'Native pet did not follow the drag')
  if (process.platform === 'win32') assert.ok(await isWindowAbove(pet, host), 'Orbit fell behind the Chromium window while being dragged')
  pet.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
  await until(() => evaluate('document.querySelector(".orbit-character")?.dataset.pose === "land"'), 'Orbit did not land when released')
  if (process.platform === 'win32') {
    assert.ok(await isWindowAbove(pet, host), 'Orbit fell behind the Chromium window after the drop')
    host.hide()
  }
  testPointer = undefined

  controller.apply({ petEnabled: true, petRoam: true, language: 'en' })
  await evaluate('document.querySelector(".orbit-pet-button").click(); true')
  await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'true'`), 'Composer was not ready for the portal command')
  const beforePortal = await petPosition()
  const random = Math.random
  Math.random = () => .3
  await prompt('Open a portal')
  await until(() => evaluate('document.querySelector(".orbit-character")?.dataset.pose === "portal-out" || document.querySelector(".orbit-character")?.dataset.pose === "portal-in"'), 'Orbit did not open a portal')
  await capture('orbit-portal')
  await until(async () => (await petPosition()).y !== beforePortal.y, 'Orbit did not reappear at another position')
  await until(() => evaluate('document.querySelector(".orbit-character")?.dataset.pose === "idle"'), 'Portal did not finish')
  Math.random = () => .44
  // Move the test window away from the real pointer before measuring a walk.
  const display = screen.getDisplayMatching(pet.getBounds()).workArea
  const pointer = screen.getCursorScreenPoint()
  const geometry = pet.getBounds()
  const corner = pointer.x - display.x < display.width / 2 ? display.x + display.width - geometry.width - 24 : display.x + 24
  pet.setPosition(corner, display.y + display.height - geometry.height - 16)
  await evaluate('window.orbit.dismissHover(); true')
  const positioned = pet.getBounds()
  const initialDisplay = screen.getDisplayMatching(positioned)
  const nativeTimeout = global.setTimeout
  // Keep real screen coordinates and walking speed. Only skip the idle time between walks.
  global.setTimeout = (fn, delay, ...args) => nativeTimeout(fn, delay >= 5500 && delay <= 13000 ? 220 : delay, ...args)
  controller.apply({ petEnabled: true, petRoam: false, language: 'en' })
  controller.apply({ petEnabled: true, petRoam: true, language: 'en' })
  await until(() => {
    const current = pet.getBounds()
    return current.x !== positioned.x || current.y !== positioned.y
  }, 'Orbit did not roam', 20_000)
  if (screen.getAllDisplays().length > 1) {
    await until(() => screen.getDisplayMatching(pet.getBounds()).id !== initialDisplay.id, 'Orbit did not cross to another Windows monitor', 20_000)
    console.log('PASS Orbit crossed to another physical display')
  }
  global.setTimeout = nativeTimeout
  Math.random = random
  await host.webContents.executeJavaScript('require("electron").ipcRenderer.invoke("pet:dock-from-settings")')
  const docked = pet.getBounds(), area = screen.getPrimaryDisplay().workArea
  assert.ok(docked.x >= area.x && docked.x + docked.width <= area.x + area.width)
  controller.setGameRunning(true)
  assert.ok(pet.isVisible(), 'Orbit should stay visible by default when a game starts')
  await evaluate('document.querySelector(".orbit-pet-button").click(); true')
  await until(() => evaluate(`document.querySelector('.orbit-compose').dataset.open === 'true'`), 'Orbit chat did not open before hiding')
  const gameSettings = { petEnabled: true, petHideWhileGaming: true, language: 'en' }
  controller.apply(gameSettings)
  await until(() => pose('portal-out'), 'Orbit skipped its portal while chat was open')
  await until(() => !pet.isVisible(), 'The portal finished without hiding Orbit')
  controller.setGameRunning(true)
  assert.equal(pet.isVisible(), false, 'Changing games should leave Orbit hidden')
  controller.setGameRunning(false)
  await until(() => pet.isVisible() && pose('portal-in'), 'Orbit did not return through its portal')
  await until(() => pose('idle'), 'Orbit did not finish its return animation')
  assert.deepEqual(pet.getBounds(), docked, 'Orbit returned in a different position')
  assert.equal(await evaluate(`document.querySelector('.orbit-compose').dataset.open`), 'false')

  controller.setGameRunning(true)
  await until(() => pose('portal-out'), 'Orbit did not start leaving on game detection')
  controller.apply({ ...gameSettings, petHideWhileGaming: false })
  await until(() => pose('idle'), 'Turning off hide-while-gaming did not finish the return')
  assert.ok(pet.isVisible(), 'A stale portal timer hid Orbit after the preference was turned off')
  assert.deepEqual(errors, [])
  controller.apply({ petEnabled: false })
  await until(() => pet.isDestroyed(), 'Turning off Orbit leaked a window')
  controller.apply(gameSettings)
  const hiddenPet = BrowserWindow.getAllWindows().find(window => window !== host)
  await until(() => hiddenPet.webContents.executeJavaScript('document.querySelector(".orbit-character")?.dataset.pose === "portal-out"'), 'Orbit never initialized while a game was already running')
  assert.equal(hiddenPet.isVisible(), false, 'Orbit flashed on screen on startup during a game')
  await hiddenPet.webContents.executeJavaScript('window.orbit.reduceMotion(true); true')
  controller.setGameRunning(false)
  await until(() => hiddenPet.isVisible(), 'Orbit did not reappear after an already running game exited')
  await until(() => hiddenPet.webContents.executeJavaScript('document.querySelector(".orbit-character").dataset.pose === "idle"'), 'Orbit did not return with reduced motion')
  controller.apply({ petEnabled: false })
  assert.ok(hiddenPet.isDestroyed())
  console.log('PASS Orbit hover chat, cursor gaze, foreground toggle, dragging, portals, game visibility, cross-monitor roaming, commands and teardown')
  host.destroy()
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
setTimeout(() => app.exit(1), 50_000).unref()
