const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { createHash } = require('node:crypto')
const os = require('node:os')
const path = require('node:path')
const load = require('./download-loader.cjs')()
const { loadWallpaper, scanWorkshopWallpapers, serveWallpaperAsset, wallpaperOrigin } = load('electron/wallpaperLibrary.ts')
const { makeWallpaperQuery, parseWallpaperPage } = load('electron/wallpaperWorkshop.ts')
const { wallpaperPlayerPage } = load('electron/wallpaperPlayer.ts')
const { createWorkshopWallpaperInstall } = load('electron/workshopWallpaperInstall.ts')
const live = load('electron/wallpaperCatalog.ts')

async function libraryFixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'eclipse-wallpaper-fixture-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const workshop = path.join(root, 'steamapps', 'workshop', 'content', '431960')
  const item = async (id, manifest, files) => {
    const directory = path.join(workshop, id)
    await fs.mkdir(directory, { recursive: true })
    for (const [name, content] of Object.entries(files)) await fs.writeFile(path.join(directory, name), content)
    const project = path.join(directory, 'project.json')
    await fs.writeFile(project, JSON.stringify(manifest))
    return project
  }
  return { root, workshop, item }
}

test('Workshop browsing uses Steam app 431960, filtered pagination, and Steam-only thumbnails', () => {
  const url = makeWallpaperQuery({ search: ' forest & ice ', kind: 'video', genre: 'Nature', page: 2, language: 'de', sort: 'mostrecent' })
  assert.equal(url.origin, 'https://steamcommunity.com')
  assert.equal(url.searchParams.get('appid'), '431960')
  assert.equal(url.searchParams.get('searchtext'), 'forest & ice')
  assert.deepEqual(url.searchParams.getAll('requiredtags[]'), ['Video', 'Nature'])
  assert.equal(url.searchParams.get('p'), '2')
  const query = { queryKey: ['workshop_browse', { appid: 431960 }], state: { data: {
    eresult: 1, total_count: 70, current_page: 2, total_pages: 3, results: [
      { publishedfileid: '12', consumer_appid: 431960, title: 'Forest', preview_url: 'https://images.steamusercontent.com/ugc/example', tags: [{ tag: 'Video' }] },
      { publishedfileid: '13', consumer_appid: 431960, title: 'Untrusted image', preview_url: 'https://images.steamusercontent.com.example/ugc/example' },
      { publishedfileid: '14', consumer_appid: 12, title: 'Different app' },
    ],
  } } }
  const renderContext = JSON.stringify({ queryData: { queries: [query] } })
  const result = parseWallpaperPage('<script type="application/json" id="valve-ssr-data">' + JSON.stringify({ renderContext }) + '</script>')
  assert.deepEqual(result.items.map(item => item.id), ['12', '13'])
  assert.equal(result.items[0].kind, 'video')
  assert.equal(result.items[1].preview, undefined)
  assert.equal(result.page, 2)
})

test('Steam libraries resolve playable media and scenes while native application wallpapers stay previews', async t => {
  const fixture = await libraryFixture(t)
  const video = await fixture.item('101', { type: 'video', title: 'Video', file: 'clip.mp4' }, { 'clip.mp4': 'abcde' })
  await fixture.item('102', { type: 'application', title: 'App', file: 'bundle.exe', preview: 'preview.jpg' }, { 'bundle.exe': 'MZ', 'preview.jpg': 'picture' })
  await fixture.item('103', { type: 'scene', title: 'Scene', file: 'scene.json' }, { 'scene.pkg': 'pkg', 'preview.jpg': 'picture' })
  await fixture.item('104', { type: 'video', title: 'Outside path', file: '../101/clip.mp4' }, {})
  const found = await scanWorkshopWallpapers([fixture.root, fixture.root])
  const byId = new Map(found.map(record => [record.item.workshopId, record]))
  assert.equal(found.length, 4)
  assert.equal(byId.get('102').item.playable, false)
  assert.equal(byId.get('102').item.still, true)
  assert.equal(byId.get('103').scene.packed, true)
  assert.equal(byId.get('104').item.playable, false)
  const files = await loadWallpaper(video)
  const range = await serveWallpaperAsset(new Request(wallpaperOrigin(files.item.id) + '/video', { headers: { Range: 'bytes=1-3' } }), files, false)
  assert.equal(range.status, 206)
  assert.equal(await range.text(), 'bcd')
  const scene = byId.get('103')
  const page = await wallpaperPlayerPage(scene, false).text()
  assert.match(page, /scene-renderer\.js/)
  const pkg = new Request(wallpaperOrigin(scene.item.id) + '/scene-package')
  assert.equal((await serveWallpaperAsset(pkg, scene, false)).status, 404)
  assert.equal(await (await serveWallpaperAsset(pkg, scene, true)).text(), 'pkg')
})

test('web wallpaper content stays inside its own folder and the unprivileged desktop session', async t => {
  const fixture = await libraryFixture(t)
  await fixture.item('301', { type: 'web', file: 'index.html' }, { 'index.html': '<p>External project</p>' })
  const project = await fixture.item('302', { type: 'web', file: 'index.html' }, { 'index.html': '<p>Wallpaper</p>', 'wallpaper.js': 'void 0' })
  const files = await loadWallpaper(project)
  const origin = wallpaperOrigin(files.item.id)
  const request = new Request(origin + '/web/index.html')
  assert.equal((await serveWallpaperAsset(request, files, false)).status, 404)
  const page = await serveWallpaperAsset(request, files, true)
  assert.match(page.headers.get('Content-Security-Policy'), /^sandbox allow-scripts;/)
  assert.match(page.headers.get('Content-Security-Policy'), /default-src 'none'/)
  assert.equal(await page.text(), '<p>Wallpaper</p>')
  const escaped = await serveWallpaperAsset(new Request(origin + '/web/%2E%2E%2F301%2Findex.html'), files, true)
  assert.equal(escaped.status, 404)
  const wrapper = await wallpaperPlayerPage(files, false).text()
  assert.match(wrapper, /sandbox="allow-scripts"/)
  assert.doesNotMatch(wrapper, /allow-same-origin/)
})

test('install hands off to Steam once and only enables use after Steam finishes placing the files', async t => {
  const fixture = await libraryFixture(t)
  const opened = [], registered = [], phases = []
  const tracker = createWorkshopWallpaperInstall({
    steamLibraries: async () => [fixture.root],
    open: async url => { opened.push(url) },
    register: async files => { registered.push(files.item) },
    changed: () => { phases.push(tracker.snapshot()[0]?.phase) },
  })
  t.after(tracker.dispose)
  await fs.mkdir(path.join(fixture.root, 'steamapps'), { recursive: true })
  await fs.writeFile(path.join(fixture.root, 'steamapps', 'appmanifest_431960.acf'), '"AppState" {}')
  await assert.rejects(tracker.install('steam://open/console'), /Invalid/)
  const request = tracker.install('610')
  assert.equal(tracker.install('610'), request)
  assert.equal((await request).phase, 'waiting')
  assert.deepEqual(opened, ['steam://url/CommunityFilePage/610'])

  const stage = path.join(fixture.workshop, '..', '..', 'downloads', '431960', '610')
  await fs.mkdir(stage, { recursive: true })
  await fixture.item('610', { title: 'Video', type: 'video', file: 'clip.mp4' }, { 'clip.mp4': 'pending content' })
  await tracker.refresh()
  assert.equal(tracker.snapshot()[0].phase, 'downloading')
  assert.equal((await scanWorkshopWallpapers([fixture.root])).length, 0)
  assert.equal(registered.length, 0)

  await fs.rmdir(stage)
  await tracker.refresh()
  assert.equal(tracker.snapshot()[0].phase, 'installed')
  assert.equal(registered[0].playable, true)
  assert.deepEqual(phases, ['waiting', 'downloading', 'installed'])
  assert.equal((await tracker.install('610')).phase, 'installed')
  assert.equal(opened.length, 1)
})

test('install falls back to the public Steam page if the client protocol cannot open', async t => {
  const opened = []
  const tracker = createWorkshopWallpaperInstall({
    steamLibraries: async () => [],
    open: async url => {
      opened.push(url)
      if (url.startsWith('steam:')) throw new Error('No Steam protocol handler')
    },
    register: async () => assert.fail('No local file to register'),
    changed() {},
  })
  t.after(tracker.dispose)
  assert.equal((await tracker.install('100')).phase, 'waiting')
  assert.deepEqual(opened, ['steam://url/CommunityFilePage/100', 'https://steamcommunity.com/sharedfiles/filedetails/?id=100'])
})

test('a missing Steam app is reported before asking for a subscription; local files remain usable independently', async t => {
  const fixture = await libraryFixture(t)
  const opened = [], registered = []
  const tracker = createWorkshopWallpaperInstall({
    steamLibraries: async () => [fixture.root],
    open: async url => { opened.push(url) },
    register: async files => { registered.push(files.item) },
    changed() {},
  })
  t.after(tracker.dispose)
  assert.equal((await tracker.install('612')).phase, 'steam-app-missing')
  assert.deepEqual(opened, [])

  await fixture.item('613', { title: 'Saved wallpaper', type: 'video', file: 'clip.mp4' }, { 'clip.mp4': 'saved content' })
  assert.equal((await tracker.install('613')).phase, 'installed')
  assert.equal(registered[0].playable, true)

  await fs.writeFile(path.join(fixture.root, 'steamapps', 'appmanifest_431960.acf'), '"AppState" {}')
  await tracker.refresh()
  assert.equal(tracker.snapshot().find(job => job.id === '612').phase, 'waiting')
  assert.deepEqual(opened, [])
})

test('online wallpaper sources parse their own catalogs, pages and public MP4 downloads', async () => {
  const search = live.makeLiveWallpaperQuery({ provider: 'desktophut', search: 'forest & lake', page: 2 })
  assert.equal(decodeURIComponent(search.url.pathname), '/search/forest & lake')
  assert.equal(search.url.searchParams.get('page'), '2')
  const motionPage = live.makeLiveWallpaperQuery({ provider: 'motionbgs', category: 'cars', page: 2 })
  assert.equal(motionPage.url.pathname, '/tag:car/2/')
  const result = live.parseLiveWallpaperPage(`<link rel=next href=/tag:car/3/><main><div class=tmb>
    <a href=/forest><img src=/i/c/364x205/media/123/forest.jpg><span class=ttl>Forest</span><span class=frm>4K</span></a>
    <a href=https://outside.example/other><span class=ttl>Outside</span></a></div></main>`, motionPage.url, 'motionbgs', 2)
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].page, 'https://motionbgs.com/forest')
  assert.equal(result.items[0].resolution, '4K')
  assert.equal(result.hasNext, true)
  const motionDetail = live.parseLiveWallpaperDetails(`<h1>Forest Live Wallpaper</h1><main><video poster=/media/123/forest.jpg>
    <source src=/media/123/forest.960x540.mp4></video><div class=download>
    <a href=/dl/hd/123><div class=text-xs>1920x1080 mp4 file</div></a>
    <a href=/dl/4k/123><div class=text-xs>3840x2160 mp4 file</div></a>
    <a href=https://elsewhere.test/8k.mp4><div class=text-xs>7680x4320 mp4 file</div></a></div></main>`, result.items[0].page)
  assert.equal(motionDetail.download.url, 'https://motionbgs.com/dl/4k/123/')
  assert.equal(motionDetail.previewVideo, 'https://motionbgs.com/media/123/forest.960x540.mp4')
  const desktop = live.parseLiveWallpaperPage(`<a class=wallpaper-card href=/forest aria-label=Forest><span class=badge-res>3840x2160</span></a>
    <a class=wallpaper-card href=/scene aria-label=Scene><span class=badge-res>Scene</span></a>`, search.url, 'desktophut', 2)
  assert.equal(desktop.items.length, 1)
  const desktopDetail = live.parseLiveWallpaperDetails(`<h1>Forest</h1><video id=nativePlayer src=https://media.desktophut.com/previews/forest.mp4></video>
    <a id=primaryDownloadBtn href=https://media.desktophut.com/files/forest.mp4>Original 4K</a>`, desktop.items[0].page)
  assert.equal(desktopDetail.download.url, 'https://media.desktophut.com/files/forest.mp4')
  assert.equal((await live.serveLiveWallpaperVideo(new Request('https://localhost/'), 'https://outside.example/clip.mp4')).status, 404)
  assert.equal((await live.serveLiveWallpaperVideo(new Request('https://localhost/', { headers: { Range: 'bytes=0-8,20-30' } }),
    motionDetail.previewVideo)).status, 416)
})

test('new native MP4 downloads preserve original bytes and old downloads stay readable and removable locally', async t => {
  const { root } = await libraryFixture(t)
  const { saveLiveWallpaperDownload, loadLiveWallpaperDownload, removeLiveWallpaperDownload } = load('electron/liveWallpaperDownloads.ts')
  const entry = live.normalizeLiveWallpaperEntry({ page: 'https://motionbgs.com/forest', title: 'Forest', resolution: '3840×2160' })
  const signal = new AbortController().signal
  const bytes = Buffer.from('0000ftypisom original')
  await saveLiveWallpaperDownload(root, { entry, response: new Response(bytes) }, signal)
  const saved = await loadLiveWallpaperDownload(root, entry.id)
  assert.equal(saved.item.resolution, '3840 × 2160')
  assert.equal(saved.item.playable, true)
  assert.deepEqual(await fs.readFile(saved.item.filePath), bytes)
  await removeLiveWallpaperDownload(root, entry.id)

  const page = 'https://mylivewallpapers.com/nature/forest/'
  const legacyId = createHash('sha256').update(page).digest('hex').slice(0, 32)
  const legacyDirectory = path.join(root, legacyId)
  await fs.mkdir(legacyDirectory)
  await fs.writeFile(path.join(legacyDirectory, 'wallpaper.mlw'), Buffer.from('MLW.VIDEO original'))
  await fs.writeFile(path.join(legacyDirectory, 'project.json'), JSON.stringify({
    type: 'video', file: 'wallpaper.mlw', title: 'Forest', myLiveWallpaper: { page, title: 'Forest' },
  }))
  assert.equal(live.normalizeLiveWallpaperEntry({ page, title: 'Forest' }), undefined)
  const legacy = await loadLiveWallpaperDownload(root, legacyId)
  assert.equal(legacy.item.originalFormat, 'mlw')
  await removeLiveWallpaperDownload(root, legacyId)
  assert.deepEqual(await fs.readdir(root), [])
})
