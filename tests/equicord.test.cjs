const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const createLoader = require('./download-loader.cjs')

function discordResources(root, branch, version) {
  const resources = path.join(root, branch, `app-${version}`, 'resources')
  fs.mkdirSync(resources, { recursive: true })
  fs.writeFileSync(path.join(resources, 'app.asar'), Buffer.alloc(256 * 1024))
  return resources
}

function patch(resources, file) {
  fs.renameSync(path.join(resources, 'app.asar'), path.join(resources, '_app.asar'))
  fs.writeFileSync(path.join(resources, 'app.asar'), `\0asar\0require(${JSON.stringify(file)})`)
}

test('detects the active Discord version and identifies the actual mod from its loader', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eclipse-discord-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const { findDiscordTargets, inspectDiscordResources } = createLoader({ 'original-fs': fs })('electron/discordModState.ts')
  const stale = discordResources(root, 'Discord', '1.0.9')
  const active = discordResources(root, 'Discord', '1.0.10')
  const canary = discordResources(root, 'DiscordCanary', '1.0.1')
  patch(stale, `C:\\Users\\O'Neil\\AppData\\Roaming\\Equicord\\equicord.asar`)
  patch(canary, 'C:\\Users\\Test\\AppData\\Roaming\\Vencord\\dist\\patcher.js')

  assert.deepEqual(findDiscordTargets(root), [
    { branch: 'stable', resources: active, mod: 'none' },
    { branch: 'canary', resources: canary, mod: 'vencord' },
  ])
  assert.equal(findDiscordTargets(root, 'vencord')[0].mod, 'equicord')
  fs.writeFileSync(path.join(active, 'app.asar.backup'), '')
  assert.equal(inspectDiscordResources(active), 'openasar')
  fs.renameSync(path.join(active, 'app.asar.backup'), path.join(active, '_app.asar'))
  assert.equal(inspectDiscordResources(active), 'other')
})

test('rejects unverified installer assets and runs verified Equilotl only for a compatible Discord installation', { skip: process.platform !== 'win32' || !['x64', 'arm64'].includes(process.arch) }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eclipse-equicord-test-'))
  const originalLocalAppData = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = root
  t.after(() => {
    if (originalLocalAppData === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = originalLocalAppData
    fs.rmSync(root, { recursive: true, force: true })
  })
  const resources = discordResources(root, 'Discord', '1.0.10')
  const appArchive = path.join(resources, 'app.asar')
  const originalArchive = path.join(resources, '_app.asar')
  const payload = 'isolated fake installer'
  const hash = createHash('sha256').update(payload).digest('hex')
  const name = `EquilotlCli-${process.arch}.exe`
  const url = `https://github.com/Equicord/Equilotl/releases/download/v2.3.1/${name}`
  const officialRelease = { tag_name: 'v2.3.1', assets: [{ name, browser_download_url: url, digest: `sha256:${hash}` }] }
  let downloadedFile = payload
  t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => officialRelease }))
  const handlers = new Map()
  const calls = []
  const loader = createLoader({
    'original-fs': fs,
    './ipcSecurity': { ipcMain: { handle: (name, handler) => handlers.set(name, handler) } },
    './serviceDownload': { downloadServiceFile: async (source, file) => { assert.equal(source, url); fs.writeFileSync(file, downloadedFile) } },
    child_process: { spawn: (file, args, options) => {
      assert.equal(fs.readFileSync(file, 'utf8'), payload)
      assert.equal(options.windowsHide, true)
      calls.push(args)
      if (args[0] === '-uninstall') {
        fs.unlinkSync(appArchive)
        fs.renameSync(originalArchive, appArchive)
      } else if (!fs.existsSync(originalArchive)) {
        patch(resources, 'C:\\Users\\Test\\AppData\\Roaming\\Equicord\\equicord.asar')
      }
      const child = new EventEmitter()
      queueMicrotask(() => child.emit('close', 0))
      return child
    } },
  })
  const { getEquilotlAsset, initEquicordIPC } = loader('electron/equicordService.ts')
  assert.equal(getEquilotlAsset(officialRelease, process.arch).digest, hash)
  assert.throws(() => getEquilotlAsset({ ...officialRelease, assets: [{ name, browser_download_url: 'https://example.com/installer.exe' }] }, process.arch))
  initEquicordIPC()
  const invoke = action => handlers.get(`equicord:${action}`)()

  patch(resources, 'C:\\Users\\Test\\AppData\\Roaming\\Vencord\\dist\\patcher.js')
  assert.deepEqual(invoke('get-status'), { state: 'conflict', branch: 'stable', conflict: 'vencord' })
  assert.deepEqual(await invoke('install'), { success: false, error: 'invalid-state' })
  assert.deepEqual(await invoke('uninstall'), { success: false, error: 'invalid-state' })
  fs.unlinkSync(appArchive)
  fs.renameSync(originalArchive, appArchive)

  downloadedFile = 'modified payload'
  assert.deepEqual(await invoke('install'), { success: false, error: 'installer-download' })
  assert.deepEqual(calls, [])
  downloadedFile = payload

  for (const action of ['install', 'repair', 'uninstall']) assert.deepEqual(await invoke(action), { success: true })
  assert.deepEqual(invoke('get-status'), { state: 'available', branch: 'stable' })
  assert.deepEqual(calls, [
    ['-install', '-branch', 'stable'], ['-install', '-branch', 'stable'], ['-uninstall', '-branch', 'stable'],
  ])
})

test('Discord mod operations are serialized and block app mode switches while changing Discord', async () => {
  const { runProtectedOperation, beginModeSwitch, cancelModeSwitch } = createLoader()('electron/operationBarrier.ts')
  let finish
  const first = runProtectedOperation('equicord:install', () => new Promise(resolve => { finish = resolve }))
  assert.deepEqual(runProtectedOperation('vencord:uninstall', () => assert.fail('concurrent Discord modification')), { success: false, error: 'busy' })
  assert.equal(beginModeSwitch(), false)
  finish()
  await first
  assert.equal(await runProtectedOperation('openasar:install', () => 'completed'), 'completed')
  assert.equal(beginModeSwitch(), true)
  cancelModeSwitch()
})
