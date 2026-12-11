const { app, BrowserWindow, protocol, session } = require('electron')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const root = path.join(__dirname, '..'), output = path.join(root, '.cache/settings-ui'), errors = []
const testBigPicture = process.env.ECLIPSE_BIG_PICTURE_UI === '1'
const testFriendProfile = process.env.ECLIPSE_FRIEND_PROFILE_UI === '1'
const testAppearance = testFriendProfile || process.env.ECLIPSE_APPEARANCE_UI === '1'
if (testBigPicture) protocol.registerSchemesAsPrivileged([{ scheme: 'local-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])
app.setPath('userData', process.env.ECLIPSE_SMOKE_TEMP)
app.setPath('sessionData', process.env.ECLIPSE_SMOKE_TEMP)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
app.whenReady().then(async () => {
  fs.mkdirSync(output, { recursive: true })
  const scratch = process.env.ECLIPSE_SMOKE_TEMP
  const mediaResponses = []
  const load = testBigPicture ? require('./download-loader.cjs')() : undefined
  if (load) {
    const { serveLocalMedia } = load('electron/localMediaProtocol.ts')
    protocol.handle('local-media', async request => {
      if (request.url.includes('slow-cover.png')) await wait(620)
      const response = await serveLocalMedia(request, [scratch])
      mediaResponses.push(response.status)
      return response
    })
  }
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: /^https?:/.test(details.url) }))
  const window = new BrowserWindow({ show: false, width: 1360, height: 940, backgroundColor: '#040405', webPreferences: { nodeIntegration: false, sandbox: true, contextIsolation: true, backgroundThrottling: false, ...(testBigPicture && { autoplayPolicy: 'no-user-gesture-required' }) } })
  window.webContents.setAudioMuted(true)
  window.webContents.on('console-message', event => { if (event.level === 'error' && !/ERR_|Failed to load resource/.test(event.message)) errors.push(event.message) })
  const evaluate = code => window.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}\nRenderer expression: ${code}\nRenderer errors: ${errors.join('\n')}`) })
  const until = async (code, timeout = 5000) => { const end = Date.now() + timeout; while (Date.now() < end) { if (await evaluate(code)) return; await wait(30) } throw new Error('Settings UI timeout: ' + code) }
  const capture = async name => {
    let image
    for (let frame = 0; frame < 12; frame++) {
      try { window.webContents.invalidate(); image = await window.webContents.capturePage() }
      catch (error) { if (!/UnknownVizError/.test(String(error)) || frame === 11) throw error }
      await wait(45)
    }
    fs.writeFileSync(path.join(output, name + '.png'), image.toPNG())
  }
  await window.loadFile(path.join(output, 'fixture/tests/settings-fixture.html'), testBigPicture ? { query: { bigPicture: '1' } }
    : testAppearance ? { query: { appearance: '1' } }
      : process.env.ECLIPSE_WEB_STORE_THEMES_UI === '1' ? { query: { 'web-store-themes': '1' } } : {})
  await until('!!document.querySelector(".settings-option-row input")')
  await evaluate('document.fonts.ready.then(()=>true)')
  if (process.env.ECLIPSE_WEB_STORE_THEMES_UI === '1') {
    const catalog = require('../themes/index.json')
    const wallpapers = new Set()
    const previews = []
    const escape = value => value.replace(/[&<>"]/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[character])
    const luminance = hex => {
      const channels = hex.slice(1).match(/../g).map(channel => {
        const value = Number.parseInt(channel, 16) / 255
        return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4
      })
      return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
    }
    const contrast = (a,b) => {
      const [low,high] = [luminance(a), luminance(b)].sort((a,b) => a-b)
      return (high + .05) / (low + .05)
    }

    for (const theme of catalog) {
      await evaluate(`window.__settingsFixture.installWebStoreTheme(${JSON.stringify(theme.id)});true`)
      const marker = JSON.stringify(`/* Eclipse Web Store Theme v2: ${theme.id} */`)
      await until(`!!document.getElementById("eclipse-custom-theme-style")?.textContent.startsWith(${marker})`)
      const state = await evaluate(`(() => {
        const shell = document.querySelector('.launcher-shell');
        const root = getComputedStyle(document.documentElement);
        const token = name => root.getPropertyValue('--theme-' + name).trim();
        return {
          accent: token('accent'), text: token('text'), muted: token('muted'), surface: token('surface'),
          buttonText: token('on-accent'), wallpaper: getComputedStyle(shell).backgroundImage,
          animations: getComputedStyle(shell).animationName,
          legacy: getComputedStyle(document.body).getPropertyValue('--legacy-store-theme').trim()
        };
      })()`)
      assert.equal(state.accent, theme.accentColor, theme.id)
      assert.ok(contrast(state.muted, state.surface) >= 4.5, theme.name + ' muted text contrast')
      assert.ok(contrast(state.text, state.surface) >= 4.5, theme.name + ' text contrast')
      assert.ok(contrast(state.buttonText, state.accent) >= 4.5, theme.name + ' primary button contrast')
      assert.equal(state.animations, 'none')
      assert.equal(state.legacy, '')
      wallpapers.add(state.wallpaper)
      await evaluate('document.getElementById("settings-language").click();true')
      await until('!!document.querySelector("[data-app-select-menu][data-state=open]")')
      assert.ok(await evaluate('getComputedStyle(document.querySelector("[data-app-select-menu]")).backgroundColor !== "rgba(0, 0, 0, 0)"'))
      await evaluate('document.getElementById("settings-language").click();true')
      await until('!document.querySelector("[data-app-select-menu]")')
      let rendered
      // A hidden window can return the previous theme's compositor frame.
      for (let frame = 0; frame < 4; frame++) {
        window.webContents.invalidate()
        await wait(45)
        rendered = await window.webContents.capturePage()
      }
      const picture = rendered.resize({ width: 338 })
      assert.ok(!picture.isEmpty(), theme.name + ' preview was rendered')
      previews.push(`<figure><img alt="" src="${picture.toDataURL()}"><figcaption style="--accent:${theme.accentColor}">${escape(theme.name)}</figcaption></figure>`)
    }
    assert.equal(wallpapers.size, catalog.length)
    await evaluate('document.getElementById("settings-tab-appearance").click();true')
    await until(`document.querySelectorAll(".appearance-custom-row").length === ${catalog.length}`)
    await evaluate('document.querySelector(".appearance-swatch input[value=blue]").click();true')
    await until('!document.getElementById("eclipse-custom-theme-style") && document.documentElement.dataset.eclipsePalette === "blue"')
    assert.deepEqual(errors, [])

    const sheet = path.join(scratch, 'web-store-themes.html')
    fs.writeFileSync(sheet, `<!doctype html><meta charset="utf-8"><style>
      *{box-sizing:border-box}body{margin:0;background:#101014;color:#e9e7ec;font:14px "Segoe UI",sans-serif;padding:22px}
      h1{font-size:22px;margin:0 0 16px}main{display:grid;height:calc(100vh - 90px);grid-template:repeat(4,minmax(0,1fr)) / repeat(4,minmax(0,1fr));gap:11px}
      figure{margin:0;display:flex;flex-direction:column;border:1px solid #ffffff20;border-radius:8px;overflow:hidden;background:#17171c}
      img{display:block;width:100%;min-height:0;flex:1;object-fit:cover;object-position:top}
      figcaption{padding:9px 11px;border-top:1px solid #ffffff16;font-weight:600}
      figcaption::before{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--accent);margin-right:8px}
    </style><h1>Eclipse Web Store</h1><main>${previews.join('')}</main>`)
    window.setSize(1440, 1210)
    await window.loadFile(sheet)
    await evaluate('Promise.all([...document.images].map(image => image.decode())).then(() => true)')
    await capture('web-store-themes')
    console.log(`Verified all ${catalog.length} Web Store themes, offline upgrades, contrast, dropdowns and return to built-in themes.`)
    window.destroy(); app.exit(0); return
  }
  if (testAppearance) {
    const clickTheme = color => evaluate(`document.querySelector('.appearance-swatch input[value="${color}"]').click();true`)
    await evaluate(`(() => {
      window.wallpaperStateReads = 0
      const displays = [{ id: '1', primary: true, label: 'Display' }, { id: '2', primary: false, label: 'Test monitor' }]
      const assignments = [
        { display: '1', selected: { id: 'a', title: 'Mountain', kind: 'image' }, paused: false },
        { display: '2', selected: { id: 'b', title: 'Forest', kind: 'video' }, paused: true, pauseReason: 'focus' },
      ]
      const performance = { maxFps: 0, pauseWhenUnfocused: false, gameBehavior: 'pause' }
      const snapshot = () => ({ ...assignments[0], displays, assignments, performance: { ...performance }, liveDownloads: [], liveFavorites: [], installs: [] })
      window.electronAPI.wallpaper = {
        state: async () => { window.wallpaperStateReads++; return snapshot() }, subscribe: () => () => {}, local: async () => [],
        liveCatalog: async () => ({ items: [], page: 1, hasNext: false }),
        setPerformance: async changes => {
          Object.assign(performance, changes)
          window.wallpaperPerformance = { ...performance }
          return snapshot()
        },
        stop: async display => {
          window.wallpaperStoppedOn = display
          const current = assignments.find(item => item.display === display)
          Object.assign(current, { selected: undefined, paused: false, pauseReason: undefined })
          return snapshot()
        },
      }
      return true
    })()`)
    const firstAppearanceFrame = await evaluate(`(() => {
      document.getElementById('settings-tab-appearance').click()
      return new Promise(resolve => requestAnimationFrame(() => {
        const scene = document.querySelector('[data-settings-scene="appearance"]')
        resolve({
          visible: !!scene?.querySelector('.appearance-swatches'),
          animatingPanel: !!scene?.getAnimations().length,
          animatingOrbit: !!scene?.querySelector('.appearance-orbit-icon')?.getAnimations({ subtree: true }).length,
          wallpaperReads: window.wallpaperStateReads,
        })
      }))
    })()`)
    assert.deepEqual(firstAppearanceFrame, { visible: true, animatingPanel: false, animatingOrbit: false, wallpaperReads: 0 })
    await until('document.querySelectorAll(".appearance-swatch input").length === 4')
    assert.equal(await evaluate('document.querySelector(".appearance-swatch input:checked").value'), 'orange')
    assert.equal(await evaluate('new Set([...document.querySelectorAll(".appearance-preview")].map(el => getComputedStyle(el).backgroundImage)).size'), 4)
    const bounds = await evaluate('document.querySelector(".appearance-swatches").getBoundingClientRect().toJSON()')
    const atmosphere = () => evaluate('getComputedStyle(document.querySelector(".launcher-atmosphere__ember")).backgroundImage')
    const logoTint = () => evaluate('getComputedStyle(document.querySelector("[data-eclipse-trigger] > img")).filter')
    const originalGlow = await atmosphere()
    assert.equal(await logoTint(), 'none')
    for (const [color, hue] of [['green', 104], ['blue', 182], ['purple', 247]]) {
      await clickTheme(color)
      await until(`document.documentElement.dataset.eclipsePalette === "${color}"`)
      assert.deepEqual(await evaluate('document.querySelector(".appearance-swatches").getBoundingClientRect().toJSON()'), bounds)
      assert.notEqual(await atmosphere(), originalGlow)
      assert.equal(await logoTint(), `hue-rotate(${hue}deg)`)
      await evaluate('document.documentElement.classList.add("performance-mode");document.body.classList.add("performance-mode");true')
      assert.equal(await logoTint(), `hue-rotate(${hue}deg)`, `${color} title bar logo while Eclipse is in the background`)
      await evaluate('document.documentElement.classList.remove("performance-mode");document.body.classList.remove("performance-mode");true')
    }
    await evaluate('window.__settingsFixture.installTheme();true')
    await until('!!document.getElementById("eclipse-custom-theme-style")')
    assert.equal(await evaluate('document.documentElement.hasAttribute("data-eclipse-palette")'), false)
    await clickTheme('purple')
    await until('!document.getElementById("eclipse-custom-theme-style")')
    await evaluate('document.querySelector(".appearance-setting-toggle").click();true')
    await until('!!document.querySelector(".appearance-custom-row strong")')
    assert.equal(await evaluate('document.querySelector(".appearance-custom-row strong").textContent'), 'Fixture custom')
    await evaluate('document.querySelector(".appearance-remove").click();true')
    await until('!document.querySelector(".appearance-custom-row")')
    await capture('appearance-palettes')
    const selectAppearance = async (label, option) => {
      await evaluate(`[...document.querySelectorAll('button[role=combobox]')].find(button =>
        button.getAttribute('aria-label') === ${JSON.stringify(label)} ||
        document.getElementById(button.getAttribute('aria-labelledby'))?.textContent === ${JSON.stringify(label)}
      ).click();true`)
      const choice = `[...document.querySelectorAll('.app-select-menu[data-state=open] [role=option]')].find(item => item.textContent.trim() === ${JSON.stringify(option)})`
      await until(`!!(${choice})`)
      await evaluate(`(${choice}).click();true`)
    }
    const fontStyle = async selector => (await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).fontFamily`)).replace(/^["']/, '')
    assert.match(await fontStyle('.appearance-font-preview'), /^Inter\b/)
    await evaluate('document.querySelector(\'button[aria-label="Font"]\').click();true')
    await until('document.querySelectorAll(".appearance-font-menu[data-state=open] [role=option]").length === 5')
    assert.match(await fontStyle('.appearance-font-menu [data-select-value="bahnschrift"]'), /^Bahnschrift\b/)
    await evaluate('document.querySelector(\'.appearance-font-menu [data-select-value="verdana"]\').click();true')
    await until('document.documentElement.dataset.eclipseFont === "verdana" && window.__settingsFixture.writes.some(patch => patch.uiFont === "verdana")')
    assert.match(await fontStyle('.appearance-font-preview'), /^Verdana\b/)
    assert.match(await fontStyle('.appearance-palettes h2'), /^Verdana\b/)

    const debuggerSession = window.webContents.debugger
    debuggerSession.attach('1.3')
    try {
      for (const [value, effective] of [['no-preference', 'system'], ['reduce', 'reduced'], ['no-preference', 'system']]) {
        await debuggerSession.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] })
        await until(`document.documentElement.dataset.eclipseMotion === ${JSON.stringify(effective)}`)
      }
    } finally { debuggerSession.detach() }
    for (const scale of [125, 90]) {
      await selectAppearance('UI scale', `${scale}%`)
      await until(`Number(getComputedStyle(document.documentElement).zoom) === ${scale / 100}`)
      assert.ok(await evaluate('Math.abs(document.querySelector(".launcher-shell").getBoundingClientRect().bottom - innerHeight) < 2'))
      await evaluate('document.querySelector(\'button[aria-label="UI scale"]\').click();true')
      await until('!!document.querySelector(".app-select-menu[data-state=open]")')
      await until(`(() => {
        const anchor = document.querySelector('button[aria-label="UI scale"]').getBoundingClientRect()
        const menu = document.querySelector('.app-select-menu[data-state=open]')
        const rect = menu.getBoundingClientRect()
        const gap = menu.hasAttribute('data-above') ? anchor.top - rect.bottom : rect.top - anchor.bottom
        return gap > 2 && gap < 12 && rect.right <= innerWidth && rect.left >= 0
      })()`)
      await evaluate('document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));true')
      await until('!document.querySelector(".app-select-menu[data-state=open]")')
    }
    await selectAppearance('UI scale', '100%')
    const friendsPreference = 'button[aria-label="Friends and chat"]'
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(friendsPreference)}).textContent.trim()`), 'Right sidebar')
    await until('document.querySelector("#topbar-friends-btn")?.nextElementSibling?.firstElementChild?.id === "topbar-notifications-btn"')
    await evaluate('document.querySelector("#topbar-friends-btn").focus();document.querySelector("#topbar-friends-btn").click();true')
    await until('!!document.querySelector("[data-desktop-friends] [data-friend-row=bp-friend]")')
    assert.equal(await evaluate('!!document.querySelector("[data-friends-refresh]")'), false)
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-friends-pane")).animationName'), 'bp-friends-in')
    await until('Math.abs(document.querySelector(".bp-friends-pane").getBoundingClientRect().right - innerWidth) < 1')
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-friends-pane")).backgroundColor'), 'rgb(18, 18, 20)')
    assert.equal(await evaluate('document.querySelector("[data-desktop-shell] > div").inert'), true)
    await capture('appearance-friends-drawer')
    await evaluate('document.querySelector("[data-friend-row=bp-friend] .friend-open").click();true')
    await until('document.querySelector("[data-bp-friend-profile] h2")?.textContent === "Nova"')
    await until('document.querySelector(".bp-friend-profile-stats")?.textContent.includes("89.4 hrs")')
    const summary = await evaluate('document.querySelector("[data-bp-friend-profile]").textContent')
    assert.match(summary, /Open profile.*Message/)
    assert.match(summary, /Currently playingRocket League/)
    assert.match(summary, /Library48.*Steam level23/)
    assert.match(summary, /Pinned gamesRocket League12 hrs/)
    await capture('appearance-friend-profile')
    await evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",bubbles:true}));true')
    await until('!document.querySelector("[data-bp-friend-profile]") && !!document.querySelector("[data-desktop-friends]:not([data-closing])")')
    await evaluate('document.querySelector(".bp-friends-scrim").click();true')
    await until('!!document.querySelector("[data-desktop-friends][data-closing]")')
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-friends-pane")).animationName'), 'bp-friends-out')
    await until('!document.querySelector("[data-desktop-friends]")')
    assert.ok(await evaluate('document.activeElement.id === "topbar-friends-btn"'))
    await evaluate('document.querySelector("#topbar-friends-btn").click();true')
    await until('!!document.querySelector("[data-desktop-friends] [data-friend-row=bp-private]")')
    await evaluate('document.querySelector("[data-friend-row=bp-private] .friend-open").click();true')
    await until('document.querySelector("[data-bp-friend-profile]")?.textContent.includes("Here for co-op.")')
    const privateSummary = await evaluate('document.querySelector("[data-bp-friend-profile]").textContent')
    assert.match(privateSummary, /Last seen 2 hrs ago/)
    assert.match(privateSummary, /Pinned gamesPEAK/)
    assert.doesNotMatch(privateSummary, /Play time|Steam level|4 hrs|Private recent game/)
    await evaluate('window.__settingsFixture.language("de");true')
    await until('document.querySelector("[data-friend-open-profile]")?.textContent.trim() === "Profil öffnen"')
    await evaluate('document.querySelector("[data-friend-open-profile]").click();true')
    await until('!document.querySelector("[data-desktop-friends]")')
    assert.equal(await evaluate('window.__settingsFixture.view()'), 'profile')
    assert.equal(await evaluate('window.__settingsFixture.friendProfile()'), 'bp-private')
    await evaluate('window.__settingsFixture.back();window.__settingsFixture.language("en");true')
    await evaluate('window.__settingsFixture.incomingChat("bp-friend", "Reply opens the desktop drawer");true')
    await until('!!document.querySelector("[data-toast-reply]")')
    await evaluate('document.querySelector("[data-toast-reply]").click();true')
    await until('document.querySelector("[data-desktop-friends] .friends-chat-messages")?.textContent.includes("Reply opens the desktop drawer")')
    await evaluate('document.querySelector("[data-friends-close]").click();true')
    await until('!document.querySelector("[data-desktop-friends]")')
    if (testFriendProfile) {
      assert.deepEqual(errors, [])
      console.log('Verified right friends sidebar, public profile summary, privacy controls, and full profile navigation')
      window.destroy(); app.exit(0); return
    }
    await evaluate('document.querySelector(\'button[aria-label="Compact layout"]\').click();true')
    await until('document.documentElement.dataset.eclipseDensity === "compact"')
    await selectAppearance('Animations', 'Reduced')
    await until('document.documentElement.dataset.eclipseMotion === "reduced"')
    await selectAppearance('Animations', 'Off')
    await until('document.documentElement.dataset.eclipseMotion === "off"')
    assert.ok(await evaluate('window.__settingsFixture.writes.some(patch => patch.motionPreference === "off") && window.__settingsFixture.writes.some(patch => patch.compactLayout === true)'))
    await evaluate('document.querySelector(".wallpaper-settings-trigger").click();true')
    await until('document.querySelector(".wallpaper-player-row strong")?.textContent === "Mountain"')
    assert.ok(await evaluate('window.wallpaperStateReads > 0'))
    await selectAppearance('Target monitor', '2 · Test monitor — Forest')
    await until('document.querySelector(".wallpaper-player-row strong")?.textContent === "Forest"')
    assert.match(await evaluate('document.querySelector(".wallpaper-player-row [role=status]").textContent'), /Paused/)
    await evaluate('document.querySelector(".wallpaper-stop").click();true')
    await until('window.wallpaperStoppedOn === "2" && !document.querySelector(".wallpaper-stop")')
    await selectAppearance('Target monitor', 'Primary display — Mountain')
    await until('document.querySelector(".wallpaper-player-row strong")?.textContent === "Mountain"')
    await evaluate('document.querySelector(".wallpaper-performance-trigger").click();true')
    await until('[...document.querySelectorAll(".wallpaper-performance button[role=combobox]")].some(button => button.textContent.trim() === "Pause on last frame")')
    await selectAppearance('While gaming', 'Hide wallpaper')
    await until('window.wallpaperPerformance?.gameBehavior === "hide"')
    await selectAppearance('While gaming', 'Pause on last frame')
    await until('window.wallpaperPerformance?.gameBehavior === "pause"')
    await evaluate('document.querySelector(".wallpaper-performance-trigger").click();true')
    window.setSize(520, 920)
    await until('getComputedStyle(document.querySelector(".appearance-swatches")).gridTemplateColumns.split(" ").length === 2')
    assert.ok(await evaluate('document.querySelector(".settings-scroll").scrollWidth <= document.querySelector(".settings-scroll").clientWidth + 1'))
    window.setSize(1360, 940)
    const fixture = path.join(output, 'fixture/tests/settings-fixture.html')
    await window.loadFile(fixture, { query: { appearance: '1', sidebar: '1' } })
    await until('!!document.querySelector("#nav-home") && !!document.querySelector("#settings-tab-appearance")')
    await evaluate('document.querySelector("#nav-home").click();document.querySelector("#settings-tab-appearance").click();true')
    await until('document.querySelectorAll(".sidebar-selection-option").length === 5 && !!document.querySelector("#nav-home.active")')
    const borderSwitch = `[...document.querySelectorAll('button[role=switch][aria-labelledby]')].find(button =>
      document.getElementById(button.getAttribute('aria-labelledby'))?.textContent === 'Animated border')`
    assert.equal(await evaluate(`${borderSwitch}.getAttribute('aria-checked')`), 'false')
    assert.equal(await evaluate('document.documentElement.hasAttribute("data-sidebar-border-trace")'), false)
    await evaluate(`${borderSwitch}.click();true`)
    await until('document.documentElement.hasAttribute("data-sidebar-border-trace")')
    await until('window.__settingsFixture.writes.some(patch => patch.sidebarSelection?.animatedBorder === true)')
    await evaluate(`${borderSwitch}.click();true`)
    await until('!document.documentElement.hasAttribute("data-sidebar-border-trace")')
    await until('window.__settingsFixture.writes.some(patch => patch.sidebarSelection?.animatedBorder === false)')
    await evaluate(`${borderSwitch}.click();true`)
    await until('document.documentElement.hasAttribute("data-sidebar-border-trace")')
    const selectSidebar = async preset => {
      await evaluate(`document.querySelector('.sidebar-selection-option input[value="${preset}"]').click();true`)
      await until(`document.documentElement.dataset.sidebarSelection === ${JSON.stringify(preset)}`)
    }
    const sidebarSurface = selector => `(() => {
      const element = document.querySelector(${JSON.stringify(selector)})
      const surface = getComputedStyle(element)
      return { fill: surface.backgroundImage, color: surface.backgroundColor, edge: surface.boxShadow, marker: getComputedStyle(element, '::before').backgroundColor }
    })()`
    const readSidebarSurface = selector => evaluate(sidebarSurface(selector))
    const waitForSidebarSurface = async (selector, surface) => {
      try { await until(`JSON.stringify(${sidebarSurface(selector)}) === ${JSON.stringify(JSON.stringify(surface))}`) }
      catch { assert.deepEqual(await readSidebarSurface(selector), surface, selector) }
    }
    assert.equal(await evaluate('document.querySelector(".sidebar-selection-option input:checked").value'), 'soft')
    assert.equal(await evaluate('!!document.querySelector(".sidebar-selection-option input[value=custom]")'), false)
    const softSample = '.sidebar-selection-option[data-sidebar-selection=soft] .sidebar-selection-sample'
    const softSurface = await readSidebarSurface(softSample)
    await waitForSidebarSurface('#nav-home', softSurface)
    assert.equal(await evaluate('getComputedStyle(document.querySelector("#nav-home")).borderTopColor'), 'rgba(0, 0, 0, 0)')
    const themedSurfaces = []
    for (const preset of ['theme', 'outline', 'minimal']) {
      await selectSidebar(preset)
      const sample = await readSidebarSurface(`.sidebar-selection-option[data-sidebar-selection="${preset}"] .sidebar-selection-sample`)
      await waitForSidebarSurface('#nav-home', sample)
      themedSurfaces.push(JSON.stringify(sample))
    }
    assert.equal(new Set(themedSurfaces).size, 3)
    await selectSidebar('framed')
    await until('getComputedStyle(document.querySelector("#nav-home")).borderTopColor !== "rgba(0, 0, 0, 0)"')
    await selectSidebar('soft')
    await waitForSidebarSurface('#nav-home', softSurface)
    await evaluate('document.querySelector(".sidebar-selection-card").scrollIntoView({ block: "center" });true')
    await capture('appearance-sidebar-presets')

    const indicator = '.sidebar-navigation > .sidebar-selection-indicator'
    const animationSwitch = 'button[role=switch][aria-labelledby]'
    const clickSidebarAnimation = () => evaluate(`[...document.querySelectorAll(${JSON.stringify(animationSwitch)})].find(button =>
      document.getElementById(button.getAttribute('aria-labelledby'))?.textContent === 'Animate selection').click();true`)
    const activate = id => id.startsWith('sidebar-game-')
      ? `document.getElementById(${JSON.stringify(id)}).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))`
      : `document.getElementById(${JSON.stringify(id)}).click()`
    const alignedWith = (id, selector = indicator) => `(() => {
      const marker = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect()
      const button = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect()
      return !!marker && ['top', 'left', 'width', 'height'].every(key => Math.abs(marker[key] - button[key]) < 1.5)
    })()`
    const verifyGlide = async (from, to, selector = indicator) => {
      await evaluate(`(async () => {
        ${activate(from)}
        await new Promise(resolve => requestAnimationFrame(resolve))
        document.querySelector(${JSON.stringify(selector)})?.getAnimations()
          .find(animation => animation.transitionProperty === 'transform')?.finish()
        return true
      })()`)
      await until(alignedWith(from, selector))
      const motion = await evaluate(`(async () => {
        const marker = document.querySelector(${JSON.stringify(selector)})
        const start = marker.getBoundingClientRect().top
        const target = document.getElementById(${JSON.stringify(to)})
        ${activate(to)}
        await new Promise(resolve => requestAnimationFrame(resolve))
        const end = target.getBoundingClientRect().top
        const animation = marker.getAnimations().find(animation => animation.transitionProperty === 'transform')
        if (!animation) return null
        animation.pause()
        animation.currentTime = 45
        const middle = marker.getBoundingClientRect().top
        animation.finish()
        return {start, middle, end, unique: document.querySelectorAll(${JSON.stringify(selector)}).length}
      })()`)
      assert.ok(motion && motion.middle > Math.min(motion.start, motion.end) && motion.middle < Math.max(motion.start, motion.end), 'The indicator glides between the menu items')
      assert.equal(motion.unique, 1)
      await until(alignedWith(to, selector))
    }

    await selectAppearance('Animations', 'Follow Windows')
    await until('document.documentElement.dataset.eclipseMotion === "system"')
    const softFade = await evaluate(`(async () => {
      const target = document.querySelector('#nav-downloads')
      target.click()
      await new Promise(resolve => requestAnimationFrame(resolve))
      const fade = target.getAnimations().find(entry => entry.transitionProperty === 'background-color')
      if (!fade) return null
      fade.pause()
      fade.currentTime = 0
      const before = getComputedStyle(target).backgroundColor
      fade.currentTime = 100
      const middle = getComputedStyle(target).backgroundColor
      fade.finish()
      const after = getComputedStyle(target).backgroundColor
      document.querySelector('#nav-home').click()
      return { changed: before !== middle && middle !== after, duration: fade.effect.getTiming().duration }
    })()`)
    assert.deepEqual(softFade, { changed: true, duration: 210 })
    const border = await evaluate(`(async () => {
      document.querySelector('#nav-downloads').click()
      await new Promise(resolve => requestAnimationFrame(resolve))
      const trace = document.querySelector('#nav-downloads > .sidebar-border-trace')
      const animation = trace.getAnimations({ subtree: true }).find(entry => entry.animationName === 'sidebar-border-circuit')
      const fade = trace.getAnimations().find(entry => entry.animationName === 'sidebar-border-appear')
      if (!animation || !fade) return null
      fade.pause()
      fade.currentTime = 0
      const opacityAtStart = Number(getComputedStyle(trace).opacity)
      fade.currentTime = 150
      const opacityDuringFade = Number(getComputedStyle(trace).opacity)
      fade.finish()
      const fadesIn = opacityAtStart === 0 && opacityDuringFade > 0 && opacityDuringFade < 1 && Number(getComputedStyle(trace).opacity) === 1
      const { duration, iterations } = animation.effect.getTiming()
      animation.pause()
      animation.currentTime = duration * 2.5
      const currentIteration = animation.effect.getComputedTiming().currentIteration
      const shell = trace.closest('.launcher-shell')
      shell.toggleAttribute('data-unfocused', true)
      const inactiveDisplay = getComputedStyle(trace).display
      shell.removeAttribute('data-unfocused')
      document.querySelector('#nav-home').click()
      return { duration, loops: iterations === Infinity, currentIteration, inactiveDisplay, fadesIn }
    })()`)
    assert.deepEqual(border, { duration: 5200, loops: true, currentIteration: 2, inactiveDisplay: 'none', fadesIn: true })
    assert.equal(await evaluate(`!!document.querySelector(${JSON.stringify(indicator)})`), false)
    await clickSidebarAnimation()
    await until('window.__settingsFixture.writes.some(patch => patch.sidebarSelection?.animated === true)')
    await verifyGlide('nav-downloads', 'nav-home')
    await selectAppearance('UI scale', '125%')
    await until(alignedWith('nav-home'))
    await verifyGlide('nav-home', 'nav-downloads')
    await selectAppearance('UI scale', '100%')
    const gameIndicator = '.sidebar-installed-games > .sidebar-selection-indicator'
    const [firstGame, secondGame] = await evaluate('[...document.querySelectorAll(".sidebar-installed-games > .sidebar-game-item")].slice(0, 2).map(row => row.id)')
    await verifyGlide(firstGame, secondGame, gameIndicator)
    await evaluate(`(() => {
      const viewport = document.querySelector('.sidebar-installed-games').parentElement
      viewport.style.maxHeight = '116px'
      viewport.scrollTop = 34
      return true
    })()`)
    await until(`document.querySelector('.sidebar-installed-games').parentElement.scrollTop > 0`)
    await verifyGlide(secondGame, firstGame, gameIndicator)
    await selectAppearance('Animations', 'Off')
    await until(`!document.querySelector(${JSON.stringify(gameIndicator)})`)
    assert.ok(await evaluate(`document.getElementById(${JSON.stringify(firstGame)}).classList.contains('active')`))
    assert.equal(await evaluate(`getComputedStyle(document.getElementById(${JSON.stringify(firstGame)}).querySelector('.sidebar-border-trace')).display`), 'none')

    await window.loadFile(fixture, { query:{ clips:'1', sidebar:'1' } })
    await until('!!document.querySelector("[data-clips-mode-settings]")')
    await evaluate('[...document.querySelectorAll("[data-clips-mode-settings] nav button")].find(button=>button.textContent==="Appearance").click();true')
    await until('document.querySelector(".appearance-swatch input:checked")?.value === "purple"')
    await until('document.documentElement.dataset.eclipseFont === "verdana"')
    await evaluate('document.querySelector("#nav-settings").click();true')
    await until('document.documentElement.dataset.sidebarSelection === "soft" && !!document.querySelector("#nav-settings[aria-current=page]")')
    await waitForSidebarSurface('#nav-settings', softSurface)
    assert.match(await fontStyle('.appearance-palettes h2'), /^Verdana\b/)
    await until('document.documentElement.dataset.eclipseDensity === "compact" && document.documentElement.dataset.eclipseMotion === "off"')
    assert.equal(await evaluate('document.querySelector(\'button[aria-label="Friends and chat"]\').textContent.trim()'), 'Right sidebar')
    await evaluate('document.getElementById("sidebar-open-friends").click();true')
    await until('!!document.querySelector("[data-desktop-friends] [data-friends-window][data-docked]")')
    await evaluate('document.querySelector("[data-friends-close]").click();true')
    await until('!document.querySelector("[data-desktop-friends]")')
    await selectAppearance('Friends and chat', 'Separate window')
    await until('window.__settingsFixture.writes.some(patch => patch.friendsPresentation === "popup")')
    await evaluate('document.getElementById("sidebar-open-friends").click();true')
    assert.equal(await evaluate('window.__settingsFixture.popupOpens()'), 1)
    await clickTheme('orange')
    await until('!document.documentElement.hasAttribute("data-eclipse-palette")')
    assert.ok(await evaluate('!!document.getElementById("settings-background-lighting")'))
    await selectAppearance('Animations', 'Follow Windows')
    await verifyGlide('nav-settings', 'nav-clips')
    await clickSidebarAnimation()
    await until(`!document.querySelector(${JSON.stringify(indicator)})`)
    await until('window.__settingsFixture.writes.some(patch => patch.sidebarSelection?.animated === false)')
    assert.deepEqual(errors, [])
    console.log('Verified Appearance settings, borderless default and border fade in the launcher and Clips mode')
    window.destroy(); app.exit(0); return
  }
  if (testBigPicture) {
    const { setBigPictureFullscreen } = load('electron/bigPictureWindow.ts')
    const clipFile = path.join(scratch, 'sample.mp4')
    const ffmpeg = require('ffmpeg-static')
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=darkorange:size=160x90:rate=20', '-t', '24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clipFile], { windowsHide: true, timeout: 10000 })
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '24', path.join(scratch, 'sample.mic.wav')], { windowsHide: true, timeout: 10000 })
    const previousBounds = window.getBounds()
    window.show()
    await until('document.hasFocus()')
    const art = await evaluate(`(() => { const canvas = document.createElement('canvas'); canvas.width = 400; canvas.height = 225; const ctx = canvas.getContext('2d'); ctx.fillStyle = '#49293c'; ctx.fillRect(0,0,400,225); ctx.fillStyle = '#f7bb8e'; ctx.fillRect(80,60,240,100); return canvas.toDataURL('image/png') })()`)
    const slowCover = path.join(scratch, 'slow-cover.png')
    fs.writeFileSync(slowCover, Buffer.from(art.split(',')[1], 'base64'))
    await evaluate(`window.__settingsFixture.pictures([{ id: 'fixture', createdAt: ${Date.now()}, imageUrl: ${JSON.stringify(art)} }]); true`)
    const localMedia = file => 'local-media://file/' + encodeURIComponent(file.replace(/\\/g, '/'))
    const fixtureClip = { id: 'sample', title: 'Fixture clip', gameTitle: 'Eclipse', duration: 24, filePath: clipFile, videoUrl: localMedia(clipFile), thumbnailUrl: localMedia(slowCover), mediaVersion: 2, micFileName: 'sample.mic.wav', createdAt: Date.now() }
    const allClips = [fixtureClip, ...Array.from({ length: 20 }, (_, index) => ({ ...fixtureClip, id: `sample-${index}`, title: `More clip ${index + 1}` }))]
    await evaluate(`window.__settingsFixture.pictureClips(${JSON.stringify(allClips)}); true`)
    assert.equal(await evaluate('!!document.querySelector("#titlebar-big-picture svg.lucide-fullscreen")'), true)
    const introStarted = Date.now()
    await evaluate('document.querySelector("#titlebar-big-picture").focus(); document.querySelector("#titlebar-big-picture").click(); true')
    await until('!!document.querySelector(".bp-entrance")?.getAnimations()[0]')
    await evaluate('document.querySelector(".bp-entrance").getAnimations()[0].pause(); true')
    await wait(315)
    assert.deepEqual(await evaluate('window.__settingsFixture.pictureCommands.fullscreen'), [], 'A slow fade must hold the native resize')
    await evaluate('document.querySelector(".bp-entrance").getAnimations()[0].play(); true')
    await until('!!document.querySelector("[data-bp-entrance]:not([data-reveal])") && window.__settingsFixture.pictureCommands.fullscreen.at(-1) === true')
    assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-bp-entrance]")).animationName'), 'bp-enter-scrim')
    assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-bp-entrance]")).opacity'), '1')
    assert.equal(await evaluate('document.querySelector(".bp-intro-wordmark").textContent'), 'ECLIPSE')
    assert.deepEqual(await evaluate('window.__settingsFixture.pictureCommands.fullscreen'), [true], 'StrictMode must not bounce Windows fullscreen')
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-entrance-center")).visibility'), 'hidden')
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-emblem-disc")).animationPlayState'), 'paused')
    await setBigPictureFullscreen(window, true)
    await evaluate('window.__settingsFixture.completeFullscreen(); true')
    assert.ok(window.isFullScreen())
    assert.equal(await evaluate('document.querySelector("[data-desktop-shell]").inert'), true)
    await until('getComputedStyle(document.querySelector(".bp-emblem-disc")).animationPlayState === "running"')
    const introBounds = 'document.querySelector(".bp-entrance-center").getBoundingClientRect().toJSON()'
    const centeredIntro = await evaluate(introBounds)
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' })
    await until('document.activeElement.matches(".bp-entrance-exit:focus-visible")')
    assert.deepEqual(await evaluate(introBounds), centeredIntro, 'Focusing the exit must not shift the logo')
    await evaluate('document.querySelector("[data-big-picture]").focus({ preventScroll:true }); true')
    await wait(1640)
    await capture('big-picture-intro')
    await until('document.querySelectorAll(".bp-home-queue .bp-game-card").length === 4 && !!document.querySelector("[data-big-picture][data-ready]")', 7800)
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-brand-icon")).borderRadius'), '50%')
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-scene")).transform'), 'none')
    await until('document.querySelector(".bp-feature-art img")?.naturalWidth > 0 && !document.querySelector("[data-bp-entrance]")', 7800)
    assert.ok(Date.now() - introStarted >= 4750 && Date.now() - introStarted <= 7200, 'Entrance should last about five seconds')
    await capture('big-picture')
    await until('document.activeElement?.dataset.bpTab === "home"')
    const orbit = tab => `getComputedStyle(document.querySelector('[data-bp-tab="${tab}"] .bp-nav-trace'), '::before').animationName`
    assert.equal(await evaluate(orbit('home')), 'bp-nav-circuit')
    assert.equal(await evaluate(orbit('library')), 'none')
    const libraryTab = await evaluate('(() => { const box = document.querySelector(\'[data-bp-tab="library"]\').getBoundingClientRect(); return {x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2)} })()')
    window.webContents.sendInputEvent({ type: 'mouseMove', ...libraryTab })
    await until(`${orbit('library')} === 'bp-nav-circuit'`)
    window.webContents.sendInputEvent({ type: 'mouseMove', x: 10, y: 90 })
    await until(`${orbit('library')} === 'none'`)
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Down' })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Down' })
    await until('document.activeElement?.dataset.bpTab === "library"')
    assert.equal(await evaluate(orbit('library')), 'bp-nav-circuit')
    await evaluate('window.__settingsFixture.pad([], [0, -0.9, 0, 0]); true')
    await until('document.activeElement?.dataset.bpTab === "home"')
    await evaluate('window.__settingsFixture.pad(); true')
    assert.equal(await evaluate(orbit('home')), 'bp-nav-circuit')
    const fortnite = await evaluate('(() => { const box = document.querySelectorAll(".bp-home-queue .bp-game-card")[1].getBoundingClientRect(); return {x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 2)} })()')
    window.webContents.sendInputEvent({ type: 'mouseMove', ...fortnite })
    await until('document.querySelector(".bp-feature h2").textContent === "Fortnite"')
    await until('getComputedStyle(document.querySelectorAll(".bp-home-queue .bp-game-card")[1].querySelector("img")).transform !== "none"')
    assert.equal(await evaluate('getComputedStyle(document.querySelectorAll(".bp-home-queue .bp-game-card")[1]).transform'), 'none')
    window.webContents.sendInputEvent({ type: 'mouseMove', x: 10, y: 90 })

    const clickTab = id => evaluate(`document.querySelector('[data-bp-tab="${id}"]').click(); true`)
    await clickTab('library')
    await until('document.querySelectorAll(".bp-library .bp-game-card").length === 4')
    await evaluate('[...document.querySelectorAll(".bp-library .bp-capture-tabs button")].find(b=>b.textContent.includes("Favorites")).click(); true')
    await until('document.querySelectorAll(".bp-library .bp-game-card").length === 1 && document.querySelector(".bp-library .bp-game-name").textContent === "Fortnite"')
    await evaluate('[...document.querySelectorAll(".bp-library .bp-capture-tabs button")].find(b=>b.textContent.includes("All games")).click(); true')
    await until('document.querySelectorAll(".bp-library .bp-game-card").length === 5')
    const getGta = `[...document.querySelectorAll(".bp-library .bp-game-card")].find(b=>b.textContent.includes("Grand Theft Auto"))`
    await until(`${getGta}.querySelector("img").naturalWidth === 2400`)
    await until('document.querySelector(".bp-page").getAnimations().every(animation => animation.playState === "finished")')
    const getBounds = `(() => { const r = ${getGta}.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })()`
    const gta = await evaluate(getBounds)
    window.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(gta.x + gta.w / 2), y: Math.ceil(gta.y + 1) })
    await until(`${getGta}.matches(":hover") && getComputedStyle(${getGta}.querySelector("img")).transform !== "none"`)
    await wait(260)
    assert.deepEqual(await evaluate(getBounds), gta, 'A large cover must keep its exact hitbox on hover')
    window.webContents.sendInputEvent({ type: 'mouseMove', x: 10, y: 90 })
    await evaluate('[...document.querySelectorAll(".bp-library .bp-capture-tabs button")].find(b=>b.textContent.includes("Installed")).click(); true')
    await until('document.querySelectorAll(".bp-library .bp-game-card").length === 4')
    await capture('big-picture-library')
    await evaluate('document.querySelectorAll(".bp-game-card")[0].focus(); true')
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' })
    await until('document.activeElement === document.querySelectorAll(".bp-game-card")[1]')
    assert.equal(await evaluate('getComputedStyle(document.activeElement).outlineStyle'), 'solid')
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' })
    await until('document.querySelector("[data-bp-preview] h1")?.textContent === "Fortnite"')
    assert.equal(await evaluate('window.__settingsFixture.pictureCommands.launched.length'), 0)
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    await until('!document.querySelector("[data-bp-preview]") && document.activeElement === document.querySelectorAll(".bp-game-card")[1]')
    await evaluate('document.querySelectorAll(".bp-game-card")[0].focus(); true')
    await wait(160)
    await evaluate('window.__settingsFixture.pad([], [0.9, 0, 0, 0]); true')
    await until('document.activeElement === document.querySelectorAll(".bp-game-card")[1]')
    await evaluate('window.__settingsFixture.pad(); true')
    await wait(75)
    await evaluate('window.__settingsFixture.pad([0]); true')
    await until('document.querySelector("[data-bp-preview] h1")?.textContent === "Fortnite"')
    assert.equal(await evaluate('window.__settingsFixture.pictureCommands.launched.length'), 0)
    await evaluate('window.__settingsFixture.pad(); true')
    await wait(80)
    await capture('big-picture-game')
    await evaluate('window.__settingsFixture.pad([0]); true')
    await until('window.__settingsFixture.pictureCommands.launched.length === 1')
    await evaluate('window.__settingsFixture.pad(); true')
    await wait(80)
    await evaluate('window.__settingsFixture.pad([1]); true')
    await until('!document.querySelector("[data-bp-preview]") && document.activeElement.matches(".bp-game-card") && document.activeElement.textContent === "Fortnite"')
    await evaluate('window.__settingsFixture.pad(); true')
    await wait(80)
    await evaluate('window.__settingsFixture.pad([5]); true')
    await until('document.querySelector(\'[data-bp-tab="shop"]\').getAttribute("aria-current") === "page"')
    await until('document.querySelectorAll(".bp-store .bp-shelf").length === 3')
    await evaluate('window.__settingsFixture.pad(); [...document.querySelectorAll(".bp-store-tabs button")].find(button => button.textContent === "Specials").click(); true')
    await until('document.querySelector(".bp-store .bp-game-card")?.textContent.includes("−50%")')
    await evaluate('document.querySelector(".bp-store .bp-game-card").focus(); window.__settingsFixture.pad([0]); true')
    await until('document.querySelector("[data-bp-preview]")?.textContent.includes("A cached shop description")')
    assert.equal(await evaluate('window.__settingsFixture.pictureCommands.links.length'), 0)
    await evaluate('window.__settingsFixture.pad(); true')
    await wait(80)
    await evaluate('window.__settingsFixture.pad([0]); true')
    await until('window.__settingsFixture.pictureCommands.links[0] === "steam://store/29333"')
    await evaluate('window.__settingsFixture.pad(); true')
    await wait(80)
    await evaluate('window.__settingsFixture.pad([5]); true')
    await until('document.querySelector(\'[data-bp-tab="captures"]\').getAttribute("aria-current") === "page"')
    await until('document.querySelector(".bp-media-title")?.textContent === "Fixture clip"')
    await until('!!document.querySelector(".bp-media-card .cover-loading")')
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-media-card .bp-decoded-picture")).opacity'), '0')
    await until('!!document.querySelector(".bp-media-card .bp-decoded-picture[data-loaded]") && !document.querySelector(".bp-media-card .cover-loading")')
    assert.equal(await evaluate('document.querySelector(".bp-capture-count").textContent'), '21 Clips')
    assert.equal(await evaluate('document.querySelector(".bp-clip-duration").textContent'), '00:24')
    await evaluate('window.__settingsFixture.pad(); document.querySelector(".bp-main").scrollTop = document.querySelector(".bp-main").scrollHeight; true')
    await until('document.querySelectorAll(".bp-media-card").length === 21')
    await evaluate('document.querySelector(".bp-main").scrollTop = 0; document.querySelector(".bp-media-card").click(); true')
    await until('!!document.querySelector(".bp-viewer-panel")')
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-viewer-panel")).animationName'), 'bp-viewer-open')
    try {
      await until('document.querySelector(".bp-clip-preview audio")?.currentTime > 0.1')
    } catch (error) {
      const playback = await evaluate(`Array.from(document.querySelectorAll('.bp-clip-preview video, .bp-clip-preview audio'), media => ({ tag: media.tagName, error: media.error?.message, state: media.readyState, time: media.currentTime, paused: media.paused }))`)
      throw new Error(`${error.message}\nMedia responses: ${mediaResponses}\nPlayback: ${JSON.stringify(playback)}`)
    }
    await evaluate('document.querySelector(".bp-playback button:last-child").click(); true')
    await until('document.querySelector(".bp-clip-preview audio")?.currentTime > 9')
    assert.ok(await evaluate('document.querySelector(".bp-playback-timeline input").valueAsNumber >= 10'))
    assert.match(await evaluate('document.querySelector(".bp-playback-timeline span:last-child").textContent'), /^−00:1\d$/)
    const pointerAt = (x, y) => {
      window.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
      window.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
    }
    const stage = await evaluate('(() => { const r = document.querySelector(".bp-video-surface").getBoundingClientRect(); return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)] })()')
    const videoGutter = await evaluate('(() => { const v = document.querySelector(".bp-video-surface video"); const r = v.getBoundingClientRect(); return r.width - r.height * v.videoWidth / v.videoHeight > 12 ? [Math.ceil(r.left + 4), Math.round(r.y + r.height / 2)] : null })()')
    pointerAt(...stage)
    await until('document.querySelector(".bp-clip-preview audio").paused && document.querySelector(".bp-clip-preview video").paused')
    await capture('big-picture-clip-preview')
    pointerAt(...stage)
    await until('!document.querySelector(".bp-clip-preview audio").paused && !document.querySelector(".bp-clip-preview video").paused')
    pointerAt(15, 500)
    await until('!!document.querySelector("[data-bp-viewer][data-closing]") && document.querySelector(".bp-clip-preview video").paused')
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-viewer-panel")).animationName'), 'bp-viewer-shrink')
    await until('!document.querySelector("[data-bp-viewer]")')
    await evaluate('document.querySelector(".bp-media-card").click(); true')
    await until('!!document.querySelector(".bp-viewer-panel")')
    await wait(330)
    pointerAt(window.getContentSize()[0] - 15, 500)
    await until('!!document.querySelector("[data-bp-viewer][data-closing]")')
    await until('!document.querySelector("[data-bp-viewer]")')
    if (videoGutter) {
      await evaluate('document.querySelector(".bp-media-card").click(); true')
      await until('!!document.querySelector(".bp-video-surface video[data-loaded]")')
      await wait(310)
      pointerAt(...videoGutter)
      await until('!document.querySelector("[data-bp-viewer]")')
    }
    await evaluate('window.__settingsFixture.pad(); [...document.querySelectorAll(".bp-capture-tabs button")].find(button => button.textContent.includes("Screenshots")).click(); true')
    await until('document.querySelectorAll(".bp-media-card img").length === 1')
    await evaluate('document.querySelector(".bp-media-card").focus(); window.__settingsFixture.pad([0]); true')
    await until('!!document.querySelector("[data-bp-viewer] img[data-loaded]")')
    await evaluate('window.__settingsFixture.pad(); true')
    await wait(80)
    await evaluate('window.__settingsFixture.pad([1]); true')
    await until('!document.querySelector("[data-bp-viewer]")')
    await evaluate('window.__settingsFixture.pad(); true')
    await clickTab('friends')
    await until('!!document.querySelector(".bp-friends-pane [data-friend-row=bp-friend]")')
    assert.equal(await evaluate('document.querySelectorAll("[data-friends-window]").length'), 1)
    assert.equal(await evaluate('document.querySelector(".bp-layout").inert'), true)
    await wait(260)
    assert.equal(await evaluate('Math.round(document.querySelector(".bp-friends-pane").getBoundingClientRect().right) === innerWidth'), true)
    const beforeProfile = await evaluate('window.__settingsFixture.view()')
    await evaluate('document.querySelector(".friend-open").focus(); document.querySelector(".friend-open").click(); true')
    await until('document.querySelector("[data-bp-friend-profile]")?.textContent.includes("Playing for the good clips.")')
    assert.equal(await evaluate('window.__settingsFixture.view()'), beforeProfile)
    assert.ok(window.isFullScreen())
    assert.deepEqual(await evaluate('window.__settingsFixture.pictureCommands.fullscreen'), [true])
    await capture('big-picture-friend-profile')
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    await until('!document.querySelector("[data-bp-friend-profile]") && document.activeElement.matches(".friend-open")')
    await evaluate('document.querySelector(".friend-options").click(); true')
    await until('!!document.querySelector(".bp-friends-popups .friend-menu[data-state=open]")')
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    await until('!document.querySelector(".friend-menu[data-state=open]") && !!document.querySelector("[data-bp-friends-layer]:not([data-closing])")')
    await evaluate('document.querySelector("[data-friends-close]").click(); true')
    await until('!document.querySelector("[data-bp-friends-layer]")')
    await evaluate('window.__settingsFixture.incomingChat("bp-friend","Hello from the test chat"); true')
    await until('!!document.querySelector(".bp-scene [data-toast-reply]")')
    await evaluate('document.querySelector(".bp-scene [data-toast-reply]").click(); true')
    await until('document.querySelector(".friends-chat-messages")?.textContent.includes("Hello from the test chat")')
    await capture('big-picture-friends')
    window.webContents.sendInputEvent({ type: 'char', keyCode: 'H' })
    window.webContents.sendInputEvent({ type: 'char', keyCode: 'i' })
    await until('document.querySelector("[data-chat-input]").value === "Hi"')
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' })
    await until('window.__settingsFixture.chatFixture.sends[0] === "Hi"')
    await evaluate('window.__settingsFixture.pad([1]); true')
    await until('!document.querySelector("[data-bp-friends-layer]") && document.activeElement.dataset.bpTab === "friends"')
    await evaluate('window.__settingsFixture.pad(); true')
    await clickTab('downloads')
    await until('!!document.querySelector(".big-picture .download-workspace")')
    await clickTab('settings')
    await until('!!document.querySelector(".big-picture .settings-view [data-app-select-menu], .big-picture .settings-view .app-select-trigger")')
    await evaluate('document.querySelector(".big-picture .settings-view .app-select-trigger").click(); true')
    await until('!!document.querySelector(".big-picture [data-app-select-menu][data-state=open]")')
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    await until('!document.querySelector(".big-picture [data-app-select-menu][data-state=open]")')
    await evaluate('window.__settingsFixture.language("de"); true')
    await until('document.querySelector(".bp-topbar .bp-exit").getAttribute("aria-label") === "Big Picture verlassen"')
    await evaluate('document.querySelector(".bp-topbar .bp-exit").click(); true')
    await until('!!document.querySelector("[data-big-picture][data-exit-stage=cover] .bp-exit-shield")')
    await evaluate('document.querySelector(".bp-exit-shield").getAnimations()[0].pause(); true')
    await wait(350)
    assert.deepEqual(await evaluate('window.__settingsFixture.pictureCommands.fullscreen'), [true], 'The native exit must wait for the cover animation')
    await evaluate('document.querySelector(".bp-exit-shield").getAnimations()[0].play(); true')
    await until('window.__settingsFixture.pictureCommands.fullscreen.at(-1) === false')
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".bp-exit-shield")).opacity'), '1')
    assert.equal(await evaluate('document.querySelector("[data-desktop-shell]").dataset.bigPictureCovered'), 'true')
    assert.equal(await evaluate('document.querySelector("[data-big-picture]").dataset.exitStage'), 'cover')
    await setBigPictureFullscreen(window, false)
    assert.ok(!window.isFullScreen())
    assert.deepEqual(window.getBounds(), previousBounds)
    await evaluate('window.__settingsFixture.completeFullscreen(); true')
    await until('!!document.querySelector("[data-big-picture][data-exit-stage=reveal]") && !document.querySelector("[data-desktop-shell]").dataset.bigPictureCovered')
    await until('!document.querySelector("[data-big-picture]")')
    assert.deepEqual(await evaluate('window.__settingsFixture.pictureCommands.fullscreen'), [true, false])
    assert.equal(await evaluate('document.activeElement.id'), 'titlebar-big-picture')
    await evaluate('document.querySelector("#titlebar-big-picture").click(); true')
    await until('!!document.querySelector(".bp-entrance")')
    await evaluate('document.querySelector("[data-big-picture]").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); true')
    await until('!document.querySelector("[data-big-picture]")')
    assert.deepEqual(await evaluate('window.__settingsFixture.pictureCommands.fullscreen'), [true, false], 'Canceling before the curtain closes must leave the native window alone')
    assert.deepEqual(errors, [])
    console.log('PASS Big Picture smooth entrance and exit, opacity-gated native resize, early cancel, playback, docked profiles and chat')
    window.destroy(); app.exit(0); return
  }
  if (process.env.ECLIPSE_SCREENSHOT_SETTINGS_UI === '1') {
    await evaluate('window.__settingsFixture.tab("clips");true')
    await until('!!document.getElementById("clip-settings-tab-screenshots")')
    await evaluate('document.getElementById("clip-settings-tab-screenshots").click();true')
    const editor = 'document.getElementById("clip-setting-screenshot-hotkey")'
    const enterShortcut = async (key, modifiers = {}) => {
      await evaluate(`${editor}.click();true`)
      await until(`${editor}.getAttribute("aria-pressed")==="true"`)
      await evaluate(`window.dispatchEvent(new KeyboardEvent("keydown",${JSON.stringify({ key, ...modifiers })}));true`)
      await until(`${editor}.getAttribute("aria-pressed")==="false"`)
    }
    const shortcutIs = hotkey => until(`window.electronAPI.getScreenshotShortcut().then(value => value === ${JSON.stringify(hotkey)})`)
    await until(`!!${editor}`)
    await enterShortcut('F11')
    await shortcutIs('F11')
    await enterShortcut('Escape')
    assert.equal(await evaluate('window.__settingsFixture.settings().screenshotHotkey'), 'F11')
    await enterShortcut('s', { ctrlKey: true, altKey: true })
    await shortcutIs('Ctrl+Alt+S')
    await evaluate('document.querySelector("#clip-setting-screenshot-hotkey-presets button:last-child").click();true')
    await shortcutIs('')
    await evaluate('document.querySelector("#clip-setting-screenshot-hotkey-presets button:first-child").click();true')
    await shortcutIs('Ctrl+Shift+F12')
    await evaluate('window.__settingsFixture.language("de");true')
    await until(`${editor}.textContent.includes("Tastenkürzel ändern")`)
    await evaluate('document.getElementById("clip-settings-tab-hotkeys").click();true')
    await until(`!!${editor} && !!document.getElementById("clip-setting-custom-hotkey")`)
    assert.deepEqual(errors, [])
    console.log('Verified screenshot shortcut editing, cancellation, reset and off in Clip settings')
    window.destroy(); app.exit(0); return
  }
  if (process.env.ECLIPSE_ORBIT_SETTINGS_UI === '1') {
    await evaluate('window.__settingsFixture.tab("appearance"); true')
    const expand = '[aria-label="Orbit settings"]', option = '[aria-label="Hide while gaming"]'
    const query = selector => `document.querySelector(${JSON.stringify(selector)})`
    await until(`!!${query(expand)}`)
    assert.equal(await evaluate(`${query(expand)}.getAttribute('aria-expanded')`), 'false')
    assert.equal(await evaluate(`!!${query(option)}`), false)
    await evaluate(`${query(expand)}.click(); true`)
    await until(`!!${query(option)}`)
    assert.equal(await evaluate(`${query(option)}.getAttribute('aria-checked')`), 'false')
    await evaluate(`${query(option)}.click(); true`)
    await until('window.__settingsFixture.writes.some(patch => patch.petHideWhileGaming === true)')
    assert.equal(await evaluate(`${query(option)}.getAttribute('aria-checked')`), 'true')
    await evaluate(`${query(expand)}.click(); true`)
    await until(`!${query(option)}`)
    await evaluate('window.__settingsFixture.language("de"); true')
    await until('!!document.querySelector(\'[aria-label="Orbit-Einstellungen"]\')')
    await evaluate('document.querySelector(\'[aria-label="Orbit-Einstellungen"]\').click(); true')
    await until('document.querySelector(\'[aria-label="Beim Spielen ausblenden"]\')?.getAttribute("aria-checked") === "true"')
    assert.deepEqual(errors, [])
    console.log('PASS Orbit settings collapse, localized labels and hide-while-gaming persistence')
    window.destroy(); app.exit(0); return
  }
  if (process.env.ECLIPSE_BACKGROUND_LIGHTING_UI === '1') {
    await evaluate('window.__settingsFixture.tab("appearance"); true')
    await until('!!document.getElementById("settings-background-lighting")')
    assert.equal(await evaluate('document.querySelector("#settings-experimental-motion")'), null)
    assert.equal(await evaluate('document.getElementById("settings-background-lighting").getAttribute("aria-checked")'), 'true')
    await evaluate('document.getElementById("settings-background-lighting").click(); true')
    await until('window.__settingsFixture.writes.some(patch => patch.backgroundLighting === false)')
    assert.equal(await evaluate('document.getElementById("settings-background-lighting").getAttribute("aria-checked")'), 'false')
    await evaluate('window.__settingsFixture.language("de"); window.__settingsFixture.failNext(); document.getElementById("settings-background-lighting").click(); true')
    await until('window.__settingsFixture.writes.some(patch => patch.backgroundLighting === true) && window.__settingsFixture.settings().backgroundLighting === false')
    assert.equal(await evaluate('document.getElementById("settings-background-lighting").getAttribute("aria-label")'), 'Hintergrundbeleuchtung')
    await evaluate('document.getElementById("settings-background-lighting").click(); true')
    await until('window.__settingsFixture.writes.filter(patch => patch.backgroundLighting === true).length === 2')
    assert.equal(await evaluate('document.getElementById("settings-background-lighting").getAttribute("aria-checked")'), 'true')
    assert.deepEqual(errors, [])
    console.log('Verified launcher background toggle, persistence and rollback')
    window.destroy(); app.exit(0); return
  }
  if(process.env.ECLIPSE_DROPDOWN_UI){
    await evaluate('document.getElementById("settings-language").click();true')
    await until('document.querySelector("[data-app-select-menu][data-state=open]")?.querySelectorAll("[role=option]").length===2')
    assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-app-select-menu]")).animationName'),'app-select-enter')
    await window.webContents.sendInputEvent({type:'keyDown',keyCode:'Home'});await window.webContents.sendInputEvent({type:'keyUp',keyCode:'Home'});await wait(30)
    await window.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});await window.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});await wait(30)
    await until('window.__settingsFixture.settings().language==="de"')
    await until('!document.querySelector("[data-app-select-menu]")')
    await evaluate('document.getElementById("settings-language").click();true')
    await until('!!document.querySelector("[data-select-value=en]")')
    await evaluate('document.querySelector("[data-select-value=en]").click();true')
    await until('window.__settingsFixture.settings().language==="en"')
    await until('!document.querySelector("[data-app-select-menu]")')
    await evaluate('document.getElementById("settings-language").click();true')
    await until('!!document.querySelector("[data-app-select-menu]")')
    await window.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});await window.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'})
    await until('!document.querySelector("[data-app-select-menu]")')
    assert.equal(await evaluate('document.activeElement.id'),'settings-language')
    await evaluate('window.__settingsFixture.tab("integrations");true')
    await until(`!!document.querySelector('[aria-label="Show Eclipse version"]')`)
    await evaluate(`document.querySelector('[aria-label="Show Eclipse version"]').click();true`)
    await until('window.__settingsFixture.settings().discordRpcShowVersion===true')
    await evaluate('window.__settingsFixture.tab("clips");true')
    await until('!!document.getElementById("clip-settings-tab-audio")')
    await evaluate('document.getElementById("clip-settings-tab-audio").click();true')
    await until('document.querySelectorAll("#clip-setting-mic-device-native option").length>=3')
    await evaluate('document.getElementById("clip-setting-mic-device").scrollIntoView({block:"center"});document.getElementById("clip-setting-mic-device").click();true')
    await until('!!document.querySelector("[data-select-value=fixture-mic-b]")')
    assert.equal(await evaluate('Array.from(document.querySelectorAll("select")).every(node=>getComputedStyle(node).display==="none")'),true)
    assert.equal(await evaluate('(()=>{const r=document.querySelector("[data-app-select-menu]").getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()'),true)
    await capture('microphone-dropdown')
    await evaluate('document.querySelector("[data-select-value=fixture-mic-b]").click();true')
    await until('document.getElementById("clip-setting-mic-device").textContent.includes("Stream Mix")')
    await until('!document.querySelector("[data-app-select-menu]")')
    await evaluate('document.getElementById("clip-setting-mic-device").click();true')
    await until('!!document.querySelector("[data-app-select-menu]")')
    window.webContents.debugger.attach('1.3');await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
    assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-app-select-menu]")).animationName'),'none')
    assert.deepEqual(errors,[])
    console.log('PASS unified dropdowns: pointer, keyboard, Escape/focus, device selection, bounded portal, reduced motion, version toggle')
    app.exit(0);return
  }
  if (process.env.ECLIPSE_PLUGINS_UI) {
    await evaluate('window.__settingsFixture.tab("plugins");true')
    await until('document.querySelectorAll("[data-plugin]").length===5 && !!document.querySelector("[data-spicetify-update]")')
    assert.deepEqual(await evaluate('[...document.querySelectorAll("[data-plugin]")].map(card=>card.dataset.plugin)'),['spicetify','vencord','equicord','millennium','openasar'])
    await until('document.querySelector("[data-plugin=equicord] button")?.textContent.trim()==="Install Equicord"')
    await evaluate('document.querySelector("[data-plugin=equicord] button").click();true')
    await until('document.querySelector("[data-plugin=equicord] button")?.textContent.trim()==="Update / Repair"')
    await evaluate('document.querySelector("[data-plugin=equicord] button").click();true')
    await until('document.querySelector("[data-plugin=equicord]").textContent.includes("Equicord updated.")')
    await evaluate('document.querySelectorAll("[data-plugin=equicord] button")[1].click();true')
    await until('document.querySelector("[data-plugin=equicord]").textContent.includes("Equicord uninstalled.")')
    assert.deepEqual(await evaluate('window.__settingsFixture.equicordCalls'),['install','repair','uninstall'])
    assert.equal(await evaluate('document.querySelector("[data-spicetify-update]").textContent.trim()'),'Update')
    assert.equal(await evaluate('[...document.querySelectorAll("[data-plugin=spicetify] button")].some(button=>button.textContent.trim()==="Apply")'),false)
    assert.ok(await evaluate('document.querySelector("[data-plugin=spicetify]").textContent.includes("2.46.7")'))
    await evaluate('document.querySelector("[data-spicetify-update]").click();document.querySelector("[data-spicetify-update]").click();true')
    await until('document.querySelector("[data-spicetify-update]").disabled')
    assert.deepEqual(await evaluate('window.__settingsFixture.pluginCalls'),['upgrade'])
    await evaluate('window.__settingsFixture.completePlugin();true')
    await until('document.querySelector("[data-plugin-action-message]")?.textContent.includes("Close Spotify")')
    await evaluate('window.__settingsFixture.language("de");true')
    await until('document.querySelector("[data-plugin-action-message]")?.textContent.includes("Beende Spotify")')
    assert.equal(await evaluate('document.querySelector("[data-plugin=equicord] button").textContent.trim()'),'Equicord installieren')
    assert.equal(await evaluate('document.querySelector("[data-spicetify-update]").textContent.trim()'),'Aktualisieren')
    await capture('plugins-error-de')
    await evaluate('window.__settingsFixture.pluginResult({success:true});document.querySelector("[data-spicetify-update]").click();true')
    await until('document.querySelector("[data-spicetify-update]").disabled')
    await evaluate('window.__settingsFixture.completePlugin();true')
    await until('document.querySelector("[data-plugin-action-message]")?.textContent.includes("Spicetify aktualisiert")')
    assert.equal(await evaluate('document.querySelector("[data-spicetify-update]").disabled'),false)
    await capture('plugins-order-de')
    assert.deepEqual(errors,[])
    console.log('Plugin UI passed: plugin order, Equicord install/repair/uninstall, Spicetify busy protection, translated controls and successful retry')
    window.destroy();app.exit(0);return
  }
  if (process.env.ECLIPSE_SYSTEM_UI) {
    const libraryStartup = '[role="switch"][aria-label="Launch Eclipse in Library page"]'
    const clipsStartup = '[role="switch"][aria-label="Launch Eclipse in Clips"]'
    await evaluate(`document.querySelector(${JSON.stringify(libraryStartup)}).click();true`)
    await until('window.__settingsFixture.settings().launchInLibrary===true&&window.__settingsFixture.settings().launchInClips===false')
    await evaluate(`document.querySelector(${JSON.stringify(clipsStartup)}).click();true`)
    await until('window.__settingsFixture.settings().launchInClips===true&&window.__settingsFixture.settings().launchInLibrary===false')
    await evaluate(`document.querySelector(${JSON.stringify(libraryStartup)}).click();true`)
    await until('window.__settingsFixture.settings().launchInLibrary===true&&window.__settingsFixture.settings().launchInClips===false')
    await evaluate(`window.__settingsFixture.failNext();document.querySelector(${JSON.stringify(clipsStartup)}).click();true`)
    await until('window.__settingsFixture.settings().launchInLibrary===true&&window.__settingsFixture.settings().launchInClips===false')
    await evaluate(`document.querySelector(${JSON.stringify(clipsStartup)}).click();true`)
    await until('window.__settingsFixture.settings().launchInClips===true&&window.__settingsFixture.settings().launchInLibrary===false')
    await evaluate('window.__settingsFixture.language("de");true')
    assert.ok(await evaluate('!!document.querySelector(\'[aria-label="Eclipse direkt im Clips Studio starten"]\')'))
    await evaluate('window.__settingsFixture.language("en");true')
    await evaluate(`Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>true});window.dispatchEvent(new Event('focus'));true`)
    await until('!!document.querySelector(".settings-startup-status")')
    const startupSwitch = `[role="switch"][aria-label="Launch Eclipse on system startup"]`
    await evaluate(`document.querySelector(${JSON.stringify(startupSwitch)}).click();true`)
    await until('window.__settingsFixture.settings().startOnBoot===false&&document.querySelector(".settings-startup-status").textContent.includes("startup disabled")')
    await evaluate(`document.querySelector(${JSON.stringify(startupSwitch)}).click();true`)
    await until('window.__settingsFixture.settings().startOnBoot===true&&document.querySelector(".settings-startup-status").textContent.includes("startup enabled")')
    await evaluate(`document.querySelector('[role="switch"][aria-label="Launch Eclipse minimized"]').click();true`)
    await until('document.querySelector(".settings-startup-status").textContent.includes("system tray")')
    await evaluate(`window.__settingsFixture.failNext();document.querySelector(${JSON.stringify(startupSwitch)}).click();true`)
    await until(`window.__settingsFixture.settings().startOnBoot===true&&document.querySelector(${JSON.stringify(startupSwitch)}).checked`)
    await evaluate('window.__settingsFixture.tab("system");true')
    await until('document.querySelector(".settings-scroll").textContent.includes("Hardware Acceleration")')
    assert.equal(await evaluate('!!document.querySelector(".settings-memory-budget,.settings-physical-ram,#settings-memory-target")'),false)
    await capture('system-en')
    await evaluate('window.__settingsFixture.language("de");true')
    await until('document.querySelector(".settings-scroll").textContent.includes("GPU-Hardwarebeschleunigung")')
    assert.equal(await evaluate('!!document.querySelector(".settings-memory-budget,.settings-physical-ram")'),false)
    await capture('system-de')
    window.setSize(620, 940); await wait(150)
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    await capture('system-narrow')
    assert.deepEqual(errors, [])
    console.log('System settings UI passed: RAM controls removed, startup toggles and OS status, DE/EN and narrow layout')
    window.destroy(); app.exit(0); return
  }
  if (process.env.ECLIPSE_SOURCE_REPAIRS_UI) {
    await evaluate(`window.__settingsFixture.tab('downloads');window.__settingsFixture.sources(['dodi','atmos'].map(name=>({url:'https://hydralinks.cloud/sources/'+name+'.json',name,status:'error',lastError:'net::ERR_SSL_PROTOCOL_ERROR',data:[],optionsCount:0})));true`)
    await until('document.querySelectorAll(".settings-source-row").length===2')
    await evaluate('(()=>{const scroll=document.querySelector(".settings-scroll"),source=document.querySelector(".settings-sources");scroll.scrollTop+=source.getBoundingClientRect().top-scroll.getBoundingClientRect().top-22;return true})()')
    assert.equal(await evaluate('[...document.querySelectorAll("button")].filter(b=>b.textContent.includes("Use alternative source")).length'), 1)
    assert.equal(await evaluate(`document.querySelectorAll('[aria-label="Change address"]').length`), 2)
    await capture('source-repairs-before')
    await evaluate(`document.querySelectorAll('[aria-label="Change address"]')[1].click();true`)
    await until('document.activeElement?.tagName==="INPUT"&&!document.activeElement.readOnly')
    const setAddress = async value => evaluate(`(()=>{const input=document.querySelector('.settings-source-editing input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
    await setAddress('file:///C:/invalid.json')
    await evaluate(`document.querySelector('[aria-label="Check and save address"]').click();true`)
    await until('!!document.querySelector("[role=alert]")')
    assert.equal(await evaluate('window.__settingsFixture.sourceFetches.length'), 0)
    await setAddress('https://example.com/new.json')
    await evaluate(`document.querySelector('[aria-label="Check and save address"]').click();true`)
    await until('document.querySelector("[role=alert]")?.textContent.includes("previous source")')
    assert.equal(await evaluate('document.querySelectorAll(".settings-source-location input")[1].value'), 'https://example.com/new.json')
    await evaluate(`window.__settingsFixture.sourceResult({success:true,name:'Verified replacement',data:[{title:'Game',uris:['https://example.com/game.zip']}],lastSynced:100});document.querySelector('[aria-label="Check and save address"]').click();true`)
    await until(`!!document.querySelector('input[readonly][value="https://example.com/new.json"]')`)
    await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Use alternative source")).click();true')
    await until('document.querySelectorAll(".settings-source-row")[0]?.textContent.includes("Verified replacement")')
    assert.equal(await evaluate('window.__settingsFixture.sourceFetches.length'), 3)
    assert.equal(await evaluate('document.querySelectorAll("[role=alert]").length'), 0)
    await capture('source-repairs-after')
    window.setSize(620, 940); await wait(120)
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    await capture('source-repairs-narrow')
    assert.deepEqual(errors, [])
    console.log('Source repair UI passed: verified suggestion, URL validation, failed replacement preserved, manual replacement, alternative switch, keyboard focus, narrow layout')
    window.destroy(); app.exit(0); return
  }
  const tabs = ['appearance','downloads','storage','notifications','gameplay','clips','integrations','system','profile','plugins','addons']
  assert.equal(await evaluate('document.querySelectorAll(".settings-nav-group button").length'), tabs.length + 1)
  assert.equal(await evaluate('!!document.querySelector("#settings-home-classic,#settings-home-modern")'),false)
  const first = '.settings-option-row input'
  const before = await evaluate(`document.querySelector('${first}').checked`)
  await evaluate(`document.querySelector('${first}').focus();true`)
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' })
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' })
  await until(`document.querySelector('${first}').checked===${!before}`)
  assert.ok(await evaluate('window.__settingsFixture.writes.length>0'))
  await capture('general-en')
  const visited = []
  for (const tab of tabs) {
    await evaluate(`document.getElementById('settings-tab-${tab}').click();true`)
    await until(`!!document.querySelector('[data-settings-scene="${tab}"]')`)
    assert.equal(await evaluate('document.querySelectorAll(".settings-nav-group button[aria-current=page]").length'), 1)
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), tab + ' page overflow')
    assert.ok(await evaluate('document.querySelector(".settings-scroll").scrollWidth<=document.querySelector(".settings-scroll").clientWidth+1'), tab + ' content overflow')
    await capture(tab + '-en'); visited.push(tab)
    if (tab === 'notifications') {
      await evaluate(`(() => {
        const volume = document.getElementById('notification-volume')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(volume, '42')
        volume.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      })()`)
      await until('window.__settingsFixture.writes.some(patch => patch.notificationVolume === 42)')
      assert.equal(await evaluate('document.querySelector("output[for=notification-volume]").textContent'), '42%')
      assert.equal(await evaluate('document.getElementById("chat-notification-volume").value'), '100')
      if (process.env.ECLIPSE_NOTIFICATION_UI) {
        assert.deepEqual(errors, [])
        console.log('Verified independent notification volume controls in Eclipse Settings')
        window.destroy(); app.exit(0); return
      }
    }
    if (tab === 'downloads') {
      await evaluate('(()=>{const scroll=document.querySelector(".settings-scroll"),source=document.querySelector(".settings-sources");scroll.scrollTop+=source.getBoundingClientRect().top-scroll.getBoundingClientRect().top-22;return true})()')
      await capture('sources-en')
      assert.equal(await evaluate('document.querySelectorAll(".settings-source-row").length'), 6)
    }
  }
  await evaluate('window.__settingsFixture.tab("clips");true')
  await until('!!document.getElementById("clip-setting-duration")')
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".settings-clips-embedded .clip-settings")).borderTopWidth'), '0px')
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".settings-clips-embedded .clip-settings-content")).overflowY'), 'auto')
  const scrollbarClearance = await evaluate(`(()=>{const content=document.querySelector('.settings-clips-embedded .clip-settings-content');return content.getBoundingClientRect().right-Math.max(...[...content.querySelectorAll('.clip-settings-control')].map(element=>element.getBoundingClientRect().right))})()`)
  assert.ok(scrollbarClearance >= 18, 'Clip controls must leave space before the scrollbar')
  const scrollAudit = await evaluate(`(()=>{
    const content=document.querySelector('.settings-clips-embedded .clip-settings-content'),nav=document.querySelector('.settings-clips-embedded .clip-settings-nav'),heading=document.querySelector('.settings-page-heading'),outer=document.querySelector('.settings-scroll');
    const before={nav:nav.getBoundingClientRect().top,heading:heading.getBoundingClientRect().top};
    content.scrollTop=200;
    return{before,after:{nav:nav.getBoundingClientRect().top,heading:heading.getBoundingClientRect().top},inner:content.scrollTop,outer:outer.scrollTop,overflow:content.scrollHeight>content.clientHeight};
  })()`)
  assert.equal(scrollAudit.overflow, true)
  assert.ok(scrollAudit.inner > 0, 'Only clip content must scroll')
  assert.equal(scrollAudit.outer, 0)
  assert.deepEqual(scrollAudit.after, scrollAudit.before, 'Clip navigation and page heading remain fixed')
  await evaluate('document.querySelector(".settings-clips-embedded .clip-settings-content").scrollTop=0;true')
  assert.equal(await evaluate('window.__settingsFixture.startCapture()'), true)
  const captureStarts = await evaluate('window.__settingsFixture.captureStarts()')
  const captureTracks = await evaluate('window.__settingsFixture.tracks()')
  for (const length of ['45','60','90','120','30']) {
    await evaluate(`document.querySelector('#clip-setting-duration button:nth-child(${['15','30','45','60','90','120','180','300'].indexOf(length)+1})').click();true`)
  }
  await wait(600)
  assert.equal(await evaluate('window.__settingsFixture.captureStarts()'), captureStarts, 'Duration changes must not reopen desktop capture')
  assert.equal(await evaluate('window.__settingsFixture.tracks()'), captureTracks, 'Existing capture tracks remain live')
  await evaluate('document.getElementById("clip-settings-tab-audio").click();true')
  await until('!!document.querySelector(".clip-settings-range input:not(:disabled)")')
  const beforeSlider = await evaluate('window.__settingsFixture.clipWrites.length')
  await evaluate(`(()=>{const input=document.querySelector('.clip-settings-range input:not(:disabled)'),write=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;for(let i=0;i<80;i++){write.call(input,String(i));input.dispatchEvent(new Event('input',{bubbles:true}))}input.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));return true})()`)
  await wait(250)
  assert.equal(await evaluate('window.__settingsFixture.clipWrites.length'), beforeSlider + 1, 'Slider burst persists one final value')
  assert.equal(await evaluate('window.__settingsFixture.captureStarts()'), captureStarts, 'Live volume adjustment must not recapture')
  await evaluate('window.__settingsFixture.stopCapture();true')
  assert.equal(await evaluate('window.__settingsFixture.tracks()'), 0)
  await evaluate('window.__settingsFixture.tab("appearance");true')
  await until('!!document.getElementById("settings-background-lighting")')
  const original = await evaluate('document.getElementById("settings-background-lighting").getAttribute("aria-checked")')
  await evaluate('window.__settingsFixture.failNext();document.getElementById("settings-background-lighting").click();true')
  await until(`document.getElementById('settings-background-lighting').getAttribute('aria-checked')==='${original}'`)
  for (const width of [1000, 800, 620]) {
    window.setSize(width, 920)
    await evaluate('window.__settingsFixture.language("de");window.__settingsFixture.tab("general");true')
    await wait(80)
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    await capture('general-de-' + width)
  }
  for (const width of [800,620]) {
    window.setSize(width,920)
    for (const tab of tabs) {
      await evaluate(`window.__settingsFixture.tab('${tab}');true`)
      await until(`!!document.querySelector('[data-settings-scene="${tab}"]')`)
      if (!await evaluate('document.querySelector(".settings-scroll").scrollWidth<=document.querySelector(".settings-scroll").clientWidth+1')) {
        await capture('overflow-' + tab + '-' + width)
        throw new Error(tab + ' horizontal overflow at ' + width)
      }
    }
  }
  assert.deepEqual(errors, [])
  fs.writeFileSync(path.join(output, 'verification.json'), JSON.stringify({ tabs: ['general', ...visited], borderlessClips: true, fixedClipNavigation: true, scrollbarClearance, scrollAudit, durationChangesWithoutRecapture: true, sliderBurstOneSave: true, liveVolumeWithoutRecapture: true, captureStarts, captureTracks, keyboardSwitch: true, autosave: true, failedSaveRolledBack: true, responsive: [1360,1000,800,620], rendererErrors: errors }, null, 2))
  window.destroy(); app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
setTimeout(() => { console.error('Settings UI smoke timeout'); app.exit(1) }, 60000).unref()
