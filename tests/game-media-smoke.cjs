const { app, BrowserWindow, session, ipcMain, net } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const assert = require('node:assert/strict')
const loadTs = require('./download-loader.cjs')
const root = path.resolve(__dirname, '..')
const output = path.join(root, '.cache/game-media')
app.setPath('userData', process.env.ECLIPSE_SMOKE_TEMP)
app.setPath('sessionData', process.env.ECLIPSE_SMOKE_TEMP)
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const errors = [], requests = [], permissions = []
let server, window
const workingScreenshot = 'a'.repeat(40)
const missingScreenshot = 'b'.repeat(40)

app.whenReady().then(async () => {
  fs.mkdirSync(output, { recursive: true })
  ipcMain.on('account:get-identity-sync', event => { event.returnValue = null })
  const savedGameProfiles = []
  ipcMain.handle('settings:set', (_event, patch) => {
    if (patch.gameProfiles) savedGameProfiles.push(patch.gameProfiles)
    return { success: true }
  })
  ipcMain.handle('sources:get-all-cached', () => [])
  const stopRequests = []
  let resolveStop
  if (process.env.ECLIPSE_GAME_STOP_UI === '1') ipcMain.handle('games:stop', (_event, request) => {
    stopRequests.push(request)
    return new Promise(resolve => { resolveStop = resolve })
  })
  ipcMain.handle('storage:get-drives', () => [{ deviceId: 'C:', volumeName: 'Fixture', totalBytes: 100e9, freeBytes: 50e9, usedBytes: 50e9, usedPercentage: 50 }])
  ipcMain.handle('storage:get-game-sizes', (_event, games) => games.map(game => ({ ...game, drive: 'C:', sizeBytes: 100e6, sizeFormatted: '100 MB' })))
  server = http.createServer((req, res) => {
    const source = new URL(req.url, 'http://127.0.0.1').searchParams.get('url') || ''
    const restoredMedia = (source.startsWith('https://shared.akamai.') && source.includes(`/5100100/${workingScreenshot}/ss_${workingScreenshot}`)) ||
      source.includes('/5100101/fixture/hero.jpg')
    const valid = restoredMedia || /\/(3883570|4356780)\/fixture\/header\.jpg/.test(source) || /\/730\//.test(source) || source.includes('/images/news.jpg') || /\/images\/42\/[a-f\d]{40}\.png/.test(source)
    res.setHeader('Content-Type', valid ? 'image/svg+xml' : 'text/plain')
    res.setHeader('Access-Control-Allow-Origin', '*')
    if (!valid) { res.writeHead(404); res.end('Missing legacy artwork'); return }
    if (/picture-one-full\.jpg|picture-two-full\.jpg|\/730\/library_hero\.jpg/.test(source)) { setTimeout(() => res.end('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#242f39"/></svg>'), 300); return }
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#3d2518"/><circle cx="490" cy="150" r="80" fill="#a85624"/><text x="35" y="210" fill="#fff" font-size="28">ECLIPSE ARTWORK</text></svg>')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  session.defaultSession.protocol.handle('https', request => net.fetch(`http://127.0.0.1:${port}/image?url=${encodeURIComponent(request.url)}`).catch(() => new Response(null, { status: 503 })))
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^http:/.test(details.url) && !details.url.startsWith(`http://127.0.0.1:${port}`) }))
  ipcMain.handle('artwork:prefetch', async (_event, { url }) => { const response = await net.fetch(url); await response.arrayBuffer(); return response.ok && /^image\//.test(response.headers.get('content-type') || '') })
  ipcMain.handle('network:cancel', () => true)
  ipcMain.handle('network:request', (_event, payload) => {
    requests.push(payload.url)
    let body = {}
    if (payload.url.includes('ajaxgetpartnereventspageable')) body = { events: [{ appid:730,published:1,hidden:0,event_type:14,announcement_body:{gid:'1002',clanid:'42'},jsondata:JSON.stringify({localized_capsule_image:['a'.repeat(40)+'.png']}) }] }
    if (payload.url.includes('GetNewsForApp')) body = { appnews: { appid: 730, newsitems: [
      { gid: '1002', date: 1793300000, title: 'Update 2.0 · Patch notes', feedname: 'steam_community_announcements', contents: '[h2]Smoother playback[/h2]\n[list][*]Fixed playback\n[*]Fixed fullscreen[/list]\n[img]{STEAM_CLAN_IMAGE}/news.jpg[/img]<script>window.__newsUnsafe=true</script><a href="javascript:alert(1)">Unsafe link</a><img src="https://evil.test/tracker.png" onerror="window.__newsUnsafe=true">' },
      { gid: '1001', date: 1793200000, title: 'Previous update', feedname: 'steam_community_announcements', contents: '[b]Earlier patch[/b]\nThe previous full announcement.' },
      { gid: '1000', date: 1793100000, title: 'Crossplay has arrived', feedname: 'steam_community_announcements', contents: '[p][img src="{STEAM_CLAN_IMAGE}/images/news.jpg"][/img][/p][h2]Play together, wherever you are[/h2][p]Crossplay is now available for all players. Invite your friends and start a new adventure together.[/p][h3]What is new?[/h3][list][*][p]Join friends across platforms[/p][/*][*][p]Improved room codes and matchmaking[/p][/*][/list][previewyoutube="j8vL7SFJZUM;full"][/previewyoutube]' },
      { gid: '999', date: 1793000000, title: 'Hotfix 2.0.1', feedname: 'steam_community_announcements', contents: '[p][img src="{STEAM_CLAN_IMAGE}/missing.jpg"][/img][/p][p]Small fixes, smoother matches.[/p]' },
    ] } }
    if (payload.url.includes('IStoreBrowseService')) {
      const ids = JSON.parse(new URL(payload.url).searchParams.get('input_json')).ids
      const storeItems = new Map([
        [5100100, { appid: 5100100, success: 1, visible: true,
          screenshots: { all_ages_screenshots: [workingScreenshot, missingScreenshot].map(hash => ({ filename: `steam/apps/5100100/${hash}/ss_${hash}.jpg?t=1` })) },
          trailers: { highlights: [{ trailer_id: 1, adaptive_trailers: [
            { encoding: 'hls_h264', cdn_path: `5100100/1/${missingScreenshot}/1/hls_264_master.m3u8` },
          ] }] },
        }],
        [5100101, { appid: 5100101, success: 1, visible: true,
          assets: { asset_url_format: 'steam/apps/5100101/${FILENAME}?t=1', library_hero: 'fixture/hero.jpg' },
        }],
        ...[3883570, 4356780].map(appid => [appid, { appid, assets: { asset_url_format: `steam/apps/${appid}/\${FILENAME}`, header: 'fixture/header.jpg' } }]),
      ])
      body = { response: { store_items: ids.map(({ appid }) => storeItems.get(appid) ?? { appid: 0, success: 15 }) } }
    }
    if (payload.url.includes('/api/storesearch/')) {
      const name = new URL(payload.url).searchParams.get('term')
      const id = { Invokyr: 3883570, 'Screen Stocks': 4356780 }[name]
      body = { total: id ? 1 : 0, items: id ? [{ id, name }] : [] }
    }
    return { status: 200, statusText: 'OK', body: JSON.stringify(body), headers: [['content-type','application/json']], url: payload.url }
  })
  window = new BrowserWindow({ show: false, frame: false, width: 1150, height: 880, webPreferences: { preload: path.join(root, 'dist-electron/preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false } })
  const trusted = contents => contents === window.webContents && !contents.isDestroyed() && contents.getURL().startsWith('file:')
  const { initRendererPermissions } = loadTs({ './ipcSecurity': { isTrustedWebContents: trusted } })('electron/rendererPermissions.ts')
  initRendererPermissions({
    setPermissionCheckHandler: handler => session.defaultSession.setPermissionCheckHandler((...args) => { permissions.push({ type: args[1], kind: 'check' }); return handler(...args) }),
    setPermissionRequestHandler: handler => session.defaultSession.setPermissionRequestHandler((...args) => { permissions.push({ type: args[1], kind: 'request' }); return handler(...args) }),
  })
  window.webContents.on('console-message', event => { if (event.level === 'error' && !/ERR_|Failed to load resource|404/.test(event.message)) errors.push(event.message) })
  window.webContents.on('render-process-gone', (_event, details) => errors.push(details.reason))
  await window.loadFile(path.join(output, 'fixture/tests/game-media-fixture.html'))
  const evaluate = code => window.webContents.executeJavaScript(code)
  const until = async (code, timeout = 15000) => { const deadline = Date.now()+timeout; while (Date.now()<deadline) { if (await evaluate(code)) return; await wait(40) }; throw new Error('Timed out: '+code) }
  window.webContents.debugger.attach('1.3')
  const click = async (selector, fraction = { x: .5, y: .5 }) => {
    const point = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width*${fraction.x},y:r.y+r.height*${fraction.y}}})()`)
    await window.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
    await wait(50)
    for (const type of ['mousePressed','mouseReleased']) await window.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...point })
    await wait(80)
  }
  if (process.env.ECLIPSE_GAME_COVER_UI === '1') {
    await until('!!window.__gameMediaFixture')
    await evaluate('window.__gameMediaFixture.cover();true')
    await until('document.querySelector("#game-card-730 .poster-art img")?.naturalWidth > 0')
    await click('#game-card-730')
    await until('!!document.querySelector(".game-detail-hero")')
    assert.equal(await evaluate('!!document.querySelector(".game-preview-cover-transition")'), false)
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".game-detail-modal-overlay")).animationName'), 'none')
    assert.deepEqual(errors, [])
    console.log('PASS A loaded cover opens its game preview directly')
    window.destroy(); server.closeAllConnections(); server.close(); app.exit(0); return
  }
  if (process.env.ECLIPSE_GAME_SURFACES_UI === '1') {
    await until('!!window.__gameMediaFixture')
    for (const [animated, compact] of [[true,false],[true,true],[false,true]]) {
      await evaluate(`window.__gameMediaFixture.installedLayout(${animated},${compact});true`)
      const marker = animated ? '.sidebar-installed-games .sidebar-selection-indicator[data-positioned]' : '.sidebar-installed-games .active'
      await until(`(() => {
        const mark = document.querySelector('${marker}')?.getBoundingClientRect()
        const row = document.querySelector('.sidebar-installed-games .active')?.getBoundingClientRect()
        return !!mark && !!row && ['left', 'top', 'width', 'height'].every(key => Math.abs(mark[key] - row[key]) <= 1)
      })()`)
      const layout = await evaluate(`(() => {
        const scroll = document.querySelector('.sidebar-installed-scroll')
        const list = scroll.querySelector('.sidebar-installed-games')
        const active = list.querySelector('.active')
        const viewport = scroll.getBoundingClientRect()
        const mark = document.querySelector('${marker}').getBoundingClientRect()
        const row = active.getBoundingClientRect()
        scroll.scrollLeft = 100
        const wrapping = ['layout-1','layout-2'].map(id => {
          const name = document.querySelector('#sidebar-game-' + id + ' > span')
          const box = name.getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(name)
          const lines = [...range.getClientRects()]
          return lines.length > 1 && lines.every(line => line.left >= box.left - 1 && line.right <= box.right + 1)
        })
        return { width: scroll.clientWidth, contentWidth: scroll.scrollWidth, scrollLeft: scroll.scrollLeft,
          verticalScroll: scroll.scrollHeight > scroll.clientHeight, wrapping,
          visible: mark.left >= viewport.left && mark.right <= viewport.left + scroll.clientWidth + 1,
          aligned: Math.abs(mark.left - row.left) <= 1 && Math.abs(mark.width - row.width) <= 1 && Math.abs(mark.height - row.height) <= 1 }
      })()`)
      assert.equal(layout.contentWidth, layout.width)
      assert.equal(layout.scrollLeft, 0)
      assert.equal(layout.verticalScroll, true)
      assert.deepEqual(layout.wrapping, [true, true])
      assert.equal(layout.visible && layout.aligned, true, JSON.stringify(layout))
    }
    await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    })
    const styles = []
    for (const preset of ['framed', 'soft']) {
      await evaluate(`document.documentElement.dataset.sidebarSelection = '${preset}';document.querySelector('#nav-home').click();true`)
      await until(`getComputedStyle(document.querySelector('#nav-home'), '::after').opacity === '1'`)
      styles.push(await evaluate(`(async () => {
        const previous = document.querySelector('#nav-home')
        const next = document.querySelector('#nav-settings')
        const layer = button => getComputedStyle(button, '::after')
        if (layer(next).opacity !== '0') throw new Error('Sidebar was not idle')
        next.click()
        const transitions = () => [previous, next].map(button => button.getAnimations({ subtree: true }).find(animation =>
          animation.effect?.pseudoElement === '::after' && animation.transitionProperty === 'opacity'))
        for (let frame = 0; frame < 12; frame++) {
          await new Promise(resolve => requestAnimationFrame(resolve))
          layer(next).opacity
          const active = transitions()
          if (active.every(Boolean)) {
            for (const animation of active) {
              animation.pause()
              animation.currentTime = 110
            }
            const result = {
              fill: layer(next).backgroundImage,
              shadow: layer(next).boxShadow,
              opacity: [Number(layer(previous).opacity), Number(layer(next).opacity)],
            }
            for (const animation of active) animation.finish()
            return result
          }
        }
        throw new Error('Sidebar gradient did not transition on selection')
      })()`))
    }
    const [classic, standard] = styles
    assert.match(classic.fill, /^linear-gradient/)
    assert.equal(standard.fill, classic.fill)
    assert.deepEqual(standard.opacity, classic.opacity)
    assert.ok(standard.opacity.every(alpha => alpha > 0 && alpha < 1))
    assert.ok(standard.shadow.startsWith('rgba(0, 0, 0, 0)'), standard.shadow)
    assert.notEqual(classic.shadow, standard.shadow)
    const reducedDuration = await evaluate(`(() => {
      document.documentElement.dataset.eclipseMotion = 'off'
      const duration = getComputedStyle(document.querySelector('#nav-settings'), '::after').transitionDuration
      delete document.documentElement.dataset.eclipseMotion
      return Number.parseFloat(duration)
    })()`)
    assert.ok(reducedDuration <= 0.001)
    await evaluate(`document.querySelector('main').classList.add('launcher-shell');
      document.querySelector('main').dataset.atmosphere = '';
      window.__gameMediaFixture.openProfileFixture(730);true`)
    await until('document.querySelectorAll(".game-detail-panel").length===2')
    const panels = await evaluate(`[...document.querySelectorAll('.game-detail-panel')].map(element => {
      const style = getComputedStyle(element); return [style.backgroundColor, style.backdropFilter];
    })`)
    assert.deepEqual(panels[0], panels[1])
    assert.equal(panels[0][1], 'none')
    const alpha = Number(/, ([\d.]+)\)$/.exec(panels[0][0])?.[1])
    assert.ok(alpha > 0 && alpha < 0.05, panels[0][0])
    assert.deepEqual(errors, [])
    console.log('PASS Translucent preview cards, full installed names and unclipped selection in standard and compact sidebars')
    window.destroy(); server.closeAllConnections(); server.close(); app.exit(0); return
  }
  if (process.env.ECLIPSE_GAME_PROFILES_UI === '1') {
    const invoke = async selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click();true`)
    const root = '[data-game-profile]'
    const edit = async appid => {
      await evaluate(`window.__gameMediaFixture.openProfileFixture(${appid});true`)
      await until(`!!document.querySelector('${root} .game-profile-trigger')`)
      await invoke(`${root} .game-profile-trigger`)
    }
    const select = async (key, value) => {
      await invoke(`${root} [data-select-trigger="${key}"]`)
      await until(`!!document.querySelector('[data-app-select-menu][data-state=open] [data-select-value="${value}"]')`)
      await invoke(`[data-app-select-menu][data-state=open] [data-select-value="${value}"]`)
    }
    await until('!!window.__gameMediaFixture')
    await edit(730)
    await select('Fadenkreuz', 'dot')
    await select('Videoqualität', 'high')
    await select('Wallpaper beim Spielen', 'play')
    for (let attempt = 0; savedGameProfiles.length < 3 && attempt < 50; attempt++) await wait(20)
    assert.deepEqual(savedGameProfiles.at(-1), { cs2: { crosshair: 'dot', replayPreset: 'high', wallpaper: 'play' } })
    await evaluate(`document.querySelector('${root}').scrollIntoView({block:'center'});true`)
    for (let frame = 0; frame < 3; frame++) {
      window.webContents.invalidate()
      await window.webContents.capturePage()
      await wait(70)
    }
    fs.writeFileSync(path.join(output, 'game-profile.png'), (await window.webContents.capturePage()).toPNG())
    await edit(4704030)
    assert.equal(await evaluate(`document.querySelector('${root} small').textContent`), 'Globaler Standard')
    await edit(730)
    assert.equal(await evaluate(`document.querySelector('${root} small').textContent`), 'Eigenes Profil')
    await invoke(`${root} .game-profile-reset`)
    for (let attempt = 0; savedGameProfiles.length < 4 && attempt < 50; attempt++) await wait(20)
    assert.deepEqual(savedGameProfiles.at(-1), {})
    assert.deepEqual(errors, [])
    console.log('PASS Game profile controls persist overrides, stay isolated across games, and reset to defaults')
    window.destroy(); server.closeAllConnections(); server.close(); app.exit(0); return
  }
  await until('!!window.__gameMediaFixture && !!document.querySelector("video") && document.querySelector("video").readyState>=2', 20000)
  if (process.env.ECLIPSE_GAME_STOP_UI === '1') {
    const startedAt = Date.now() - 5000
    await evaluate(`window.__gameMediaFixture.language("en");window.__gameMediaFixture.runningGame(${startedAt});true`)
    const cancel = '[...document.querySelectorAll(".game-actions button")].find(button=>button.textContent.trim()==="Cancel")'
    const stopping = '[...document.querySelectorAll(".game-actions button")].find(button=>button.textContent.includes("Stopping"))'
    await until(`!!${cancel}`)
    await evaluate(`${cancel}.click();true`)
    await until(`!!${stopping}?.disabled`)
    while (!resolveStop) await wait(20)
    assert.deepEqual(stopRequests, [{name:'Counter-Strike 2',startedAt}])
    resolveStop({ success: false, error: 'Fixture process is still alive' })
    await until(`!!${cancel}`)
    resolveStop = undefined
    await evaluate(`${cancel}.click();true`)
    await until(`!!${stopping}?.disabled`)
    while (!resolveStop) await wait(20)
    assert.equal(stopRequests.length, 2)
    window.webContents.send('games:stopped')
    resolveStop({ success: true })
    await until(`!${stopping} && !${cancel}`)
    assert.deepEqual(errors, [])
    console.log('PASS Cancel stays pending until the native stop, and returns to Cancel if closing fails')
    window.destroy();await new Promise(resolve => server.close(resolve));app.exit(0);return
  }
  await evaluate('document.querySelector("video").loop=true;true')
  await until('!document.querySelector("video").paused')
  assert.equal(await evaluate('document.querySelector("video").muted'), true, 'Autoplay starts muted')
  await click('[data-video-mute]')
  await until('!document.querySelector("video").muted')
  await click('[data-video-player]', { x: .5, y: .2 })
  assert.equal(await evaluate('document.querySelector("video").paused'), true)
  await click('[data-video-player]', { x: .5, y: .76 })
  await until('!document.querySelector("video").paused')
  await click('[data-video-player]', { x: .5, y: .76 })
  assert.equal(await evaluate('document.querySelector("video").paused'), true, 'Blank gradient above controls must also pause')
  await click('[data-video-fullscreen]')
  await until('document.fullscreenElement?.matches("[data-video-player]")')
  assert.equal(await evaluate('document.querySelector("video").paused'), true, 'Fullscreen must preserve playback state')
  const fullscreenSize = await evaluate('({width:document.fullscreenElement.clientWidth,height:document.fullscreenElement.clientHeight})')
  await click('[data-video-fullscreen]')
  await until('!document.fullscreenElement')
  await click('[data-video-play]')
  await until('!document.querySelector("video").paused')
  await evaluate('localStorage.setItem("eclipse_video_muted", "false");localStorage.setItem("eclipse_video_volume", "0.42");window.__gameMediaFixture.detail();true')
  await until('!!document.querySelector(".game-detail-hero [aria-busy=true] .cover-loading")')
  await until('document.querySelector("video")?.readyState >= 2')
  assert.deepEqual(await evaluate('(({muted, volume}) => ({muted, volume}))(document.querySelector("video"))'), { muted: true, volume: 0.42 },
    'A newly opened preview starts muted even after a previous player was unmuted, and remembers the volume')
  await until('!!document.querySelector(".game-detail-hero [aria-busy=false] img[src*=\\"/730/\\"]")')
  await until('!!document.getElementById("game-updates-open")')
  assert.equal(requests.some(url => url.includes('GetNewsForApp')), false, 'News must load only on demand')
  await click('#game-updates-open')
  await until('document.querySelector("[data-updates-article]")?.textContent.includes("Smoother playback")')
  await until('document.querySelector("[data-updates-hero] img")?.src.includes("/42/") && document.querySelector("[data-updates-hero]")?.textContent.includes("Großes Update")')
  assert.equal(await evaluate('!!window.__newsUnsafe'), false)
  assert.equal(await evaluate('!!document.querySelector("[data-updates-article] script,[data-updates-article] [onerror],[data-updates-article] [href^=javascript],[data-updates-article] img[src*=evil]")'), false)
  assert.equal(await evaluate('document.querySelector(".steam-news-content img").getAttribute("loading")'), 'lazy')
  await wait(200)
  fs.writeFileSync(path.join(output, 'game-updates-de.png'), (await window.webContents.capturePage()).toPNG())
  await click('[data-game-updates] nav button:nth-child(2)')
  await until('document.querySelector("[data-updates-article]")?.textContent.includes("previous full announcement")')
  await window.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await until('!document.querySelector("[data-game-updates]")')
  assert.equal(await evaluate('!!document.querySelector(".game-detail-modal-overlay")'), true, 'Closing updates must retain game preview')
  await click('#game-updates-open')
  await until('!!document.querySelector("[data-updates-article]")')
  assert.equal(requests.filter(url => url.includes('GetNewsForApp')).length, 1, 'Reopening updates must reuse the cached request')
  await evaluate('window.__gameMediaFixture.language("en");true')
  await until('document.getElementById("game-updates-title")?.textContent.includes("News & Updates")')
  const newsReader = await require('./game-updates-reader-smoke.cjs')({ window, evaluate, until, click, output })
  await click('[data-updates-close]')
  await evaluate('document.querySelector("[data-video-player]").scrollIntoView({block:"center"});document.querySelector("video").loop=true;document.querySelector("video").play();true')
  await until('!document.querySelector("video").paused')
  await click('[data-media-expand]')
  await until('document.querySelectorAll("video").length===2 && [...document.querySelectorAll("video")].filter(video=>!video.paused).length===1')
  assert.equal(await evaluate('document.querySelector("video").paused'), true, 'Inline player must be suspended while the expanded player is active')
  assert.equal(await evaluate('document.querySelector("[data-game-lightbox] video").muted'), true, 'The expanded trailer also starts muted')
  await evaluate('document.querySelectorAll("video")[1].loop=true;window.__overlappingAudio=false;window.__sampling=true;const sample=()=>{if([...document.querySelectorAll("video")].filter(video=>!video.paused).length>1)window.__overlappingAudio=true;if(window.__sampling)requestAnimationFrame(sample)};requestAnimationFrame(sample);true')
  await click('[data-lightbox-close]')
  await until('document.querySelectorAll("video").length===1 && !document.querySelector("video").paused')
  await evaluate('window.__sampling=false;true')
  assert.equal(await evaluate('window.__overlappingAudio'), false, 'The fading lightbox and inline player must never play together')
  await click('[data-video-player]', { x: .5, y: .2 })
  await until('document.querySelector("video").paused')
  await click('[data-media-expand]')
  await until('document.querySelectorAll("video").length===2')
  await click('[data-lightbox-close]')
  await until('document.querySelectorAll("video").length===1')
  assert.equal(await evaluate('document.querySelector("video").paused'), true, 'A video paused by the user must stay paused after closing the lightbox')
  await click('[data-media-index="1"]')
  assert.equal(await evaluate('!!document.querySelector(".game-detail-scroll [aria-busy=true] .cover-loading") && !document.querySelector(".game-detail-scroll video")'), true, 'A delayed screenshot shows the loader and unmounts the previous trailer')
  await until('!!document.querySelector(".game-detail-scroll img[src*=picture-one].opacity-100")')
  await evaluate('window.__gameMediaFixture.lightboxStates.length=0;true')
  await click('[data-media-expand]')
  await until('document.querySelector("[data-lightbox-image]")?.complete&&document.querySelector("[data-lightbox-image]").naturalWidth>0')
  assert.deepEqual(await evaluate('window.__gameMediaFixture.lightboxStates'), [true], 'Opening a lightbox must not briefly clear its global state')
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".topbar")).opacity'), '1', 'The covered header must not animate out underneath the media')
  const previousPicture = await evaluate('document.querySelector("[data-lightbox-image]").src')
  await click('[data-lightbox-next]')
  assert.equal(await evaluate('document.querySelector("[data-lightbox-image]").src'), previousPicture, 'Retain the decoded picture while its replacement loads')
  await until('document.querySelector("[data-lightbox-image]")?.src.includes("picture-two-full")')
  await click('[data-lightbox-close]')
  await until('!document.querySelector("[data-game-lightbox]")')
  assert.deepEqual(await evaluate('window.__gameMediaFixture.lightboxStates'), [true, false])
  await evaluate('window.__gameMediaFixture.previewFallback(5100100);true')
  const restored = `img[src*="${workingScreenshot}"][src*="shared.akamai"]`
  await until(`document.querySelectorAll('[data-media-index]').length === 1 && document.querySelectorAll('.game-detail-scroll ${restored}.opacity-100').length === 2`)
  await click('[data-media-expand]')
  await until(`document.querySelector('[data-lightbox-image]')?.matches('${restored}')`)
  await click('[data-lightbox-close]')
  await evaluate('window.__gameMediaFixture.previewFallback(5100101);true')
  await until(`document.querySelectorAll('[data-media-index]').length === 1 && !!document.querySelector('.game-detail-scroll img[src*="fixture/hero.jpg"].opacity-100')`)
  await evaluate('window.__gameMediaFixture.previewFallback(5100102);true')
  await until('document.body.innerText.includes("Preview Fixture") && !document.querySelector(".game-detail-scroll > div [data-media-index]") && !document.querySelector(".game-detail-scroll .aspect-video .cover-loading")')
  await evaluate('window.__gameMediaFixture.storage();true')
  await until('document.querySelectorAll(".poster-art img").length===2 && [...document.querySelectorAll(".poster-art img")].every(img=>img.complete&&img.naturalWidth>0)')
  const artwork = await evaluate('[...document.querySelectorAll(".poster-art img")].map(img=>({name:img.alt,url:img.src,fit:getComputedStyle(img).objectFit,width:img.parentElement.parentElement.getBoundingClientRect().width,height:img.parentElement.parentElement.getBoundingClientRect().height}))')
  for (const image of artwork) { assert.match(image.url, /\/(3883570|4356780)\/fixture\/header\.jpg/); assert.equal(image.fit, 'cover'); assert.equal(image.width, 104); assert.equal(image.height, 58) }
  fs.writeFileSync(path.join(output, 'storage-artwork.png'), (await window.webContents.capturePage()).toPNG())
  for (const clips of [false, true]) {
    await evaluate('window.__gameMediaFixture.sidebar(' + clips + ');true')
    await until('!!document.querySelector("#sidebar-profile-menu p")')
    const anchor = await evaluate('document.querySelector("#sidebar-profile-menu p").getBoundingClientRect().toJSON()')
    await evaluate('document.querySelector("#sidebar-profile-menu").click();true')
    await until('!!document.querySelector("#sidebar-profile-dropdown[data-positioned]")')
    const heading = await evaluate('document.querySelector("#sidebar-profile-dropdown button p").getBoundingClientRect().toJSON()')
    for (const axis of ['x', 'y', 'width']) assert.ok(Math.abs(anchor[axis] - heading[axis]) <= 1, 'Profile heading is aligned from the first frame: ' + JSON.stringify({ clips, axis, anchor, heading }))
    assert.equal(await evaluate('getComputedStyle(document.querySelector("#sidebar-profile-dropdown")).transform'), 'none')
    assert.equal(await evaluate('getComputedStyle(document.querySelector("#sidebar-profile-dropdown .profile-menu-links")).animationName'), 'app-select-enter')
    assert.equal(await evaluate('document.querySelector("#sidebar-profile-dropdown").contains(document.activeElement)'), true)
    await evaluate('document.querySelector("#sidebar-profile-dropdown button").click();true')
    await until('!document.querySelector("#sidebar-profile-dropdown")')
  }
  assert.deepEqual(errors, [])
  const result = { profileAnchorsStable: true, imageClicks: 'top and gradient both toggle playback', fullscreen: true, fullscreenSize, officialUpdates: true, sanitization: true, onDemandCache: true, updateEscapeRetainsPreview: true, localized: true, newsReader, lightboxSingleAudio: true, lightboxRestoresPause: true, imageTransitionRetainsDecodedFrame: true, stableHeaderAndLightboxState: true, steamMediaFallback: true, artwork, permissions, rendererErrors: errors }
  fs.writeFileSync(path.join(output, 'verification.json'), JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result, null, 2))
  window.destroy(); server.closeAllConnections(); server.close(); app.exit(0)
}).catch(async error => {
  console.error(error)
  if (window && !window.isDestroyed()) {
    const state = await window.webContents.executeJavaScript('({text:document.body.innerText,images:[...document.images].map(img=>({url:img.src,loaded:img.complete,width:img.naturalWidth}))})').catch(() => null)
    fs.writeFileSync(path.join(output, 'failure.json'), JSON.stringify({ state, requests, errors }, null, 2))
    fs.writeFileSync(path.join(output, 'failure.png'), (await window.webContents.capturePage()).toPNG())
  }
  app.exit(1)
})
setTimeout(() => { console.error('Game media verification timed out'); app.exit(1) }, 75000).unref()
