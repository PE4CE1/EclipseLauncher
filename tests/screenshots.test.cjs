const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const load = require('./download-loader.cjs')

test('screenshots use the selected source, persist independently of clips, and never reveal arbitrary files', async t => {
  const folder = fs.mkdtempSync(path.join(__dirname, '.screenshots-'))
  t.after(() => {
    assert.equal(path.dirname(folder), __dirname)
    fs.rmSync(folder, { recursive: true, force: true })
  })
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==', 'base64')
  const display = { id: 7, size: { width: 1920, height: 1080 }, scaleFactor: 1.25 }
  const requests = [], reveals = []
  let desired = 'screen:0:0', respond
  const { createScreenshotLibrary } = load({ 'node:child_process': {
    execFile: (_file, _args, _options, done) => done(null, '[{"width":800,"height":600}]'),
  }, electron: {
    app: { getAppPath: () => folder },
    desktopCapturer: { getSources: options => { requests.push(options); return new Promise(resolve => { respond = resolve }) } },
    screen: { getPrimaryDisplay: () => display, getAllDisplays: () => [display] },
    shell: { showItemInFolder: file => reveals.push(file) },
  } })('electron/screenshots.ts')
  const registry = createScreenshotLibrary(() => folder, () => desired)
  assert.deepEqual(await registry.list(), [])
  const job = registry.capture()
  assert.deepEqual(await registry.capture(), { success: false, error: 'busy' })
  assert.deepEqual(requests, [{ types: ['screen'], thumbnailSize: { width: 2400, height: 1350 } }])
  const thumbnail = { isEmpty: () => false, toPNG: () => png }
  respond([{ id: 'screen:5:0', display_id: '7', thumbnail }])
  const result = await job
  assert.ok(result.success)
  assert.deepEqual(await registry.list(), [result.screenshot])
  const file = path.join(folder, 'Screenshots', result.screenshot.id)
  assert.deepEqual(fs.readFileSync(file), png)
  assert.equal(await registry.reveal('../wrong.png'), false)
  assert.equal(await registry.reveal(result.screenshot.id), true)
  assert.deepEqual(reveals, [file])
  assert.deepEqual(fs.readdirSync(path.dirname(file)), [result.screenshot.id])

  desired = 'window:4321:0'
  const missing = registry.capture()
  await new Promise(setImmediate)
  assert.deepEqual(requests.at(-1).types, ['window'])
  if (process.platform === 'win32') assert.deepEqual(requests.at(-1).thumbnailSize, { width: 800, height: 600 })
  respond([{ id: 'window:1234:0', thumbnail }])
  assert.deepEqual(await missing, { success: false, error: 'source-unavailable' })
  assert.deepEqual(await registry.list(), [result.screenshot])
})

test('screenshot hotkey keeps its active binding when a new key conflicts', async () => {
  const { GlobalActionHotkey } = load()('electron/performanceHotkey.ts')
  const active = new Map()
  let saved = 0
  const hotkey = new GlobalActionHotkey({
    register: (key, callback) => { if (key === 'F8') return false; active.set(key, callback); return true },
    unregister: key => active.delete(key),
  }, async () => { saved++ }, 'Ctrl+Shift+F12', 'Screenshot', true)
  hotkey.apply(undefined)
  hotkey.apply('F11')
  assert.throws(() => hotkey.apply('F8'), /already in use/)
  assert.equal(hotkey.binding, 'F11')
  assert.deepEqual([...active.keys()], ['F11'])
  active.get('F11')()
  active.get('F11')()
  await new Promise(setImmediate)
  assert.equal(saved, 1)
  hotkey.apply('')
  assert.equal(active.size, 0)
})
