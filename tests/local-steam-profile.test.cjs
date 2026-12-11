const test = require('node:test')
const assert = require('node:assert/strict')
const load = require('./download-loader.cjs')

test('active Steam account is read as an unsigned DWORD and converted to a SteamID64', () => {
  const { readActiveSteamId } = load()('electron/localSteamProfile.ts')
  assert.equal(readActiveSteamId('\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\\ActiveProcess\r\n    ActiveUser    REG_DWORD    0x25e4c0\r\n'), String(76561197960265728n + 0x25e4c0n))
  assert.equal(readActiveSteamId('    ActiveUser    REG_DWORD    0xFFFFFFFF'), '76561202255233023')
  for (const output of ['', '    ActiveUser    REG_DWORD    0x0', '    OtherActiveUser    REG_DWORD    0x123', '    ActiveUser    REG_SZ    0x123', '    ActiveUser    REG_DWORD    0x100000000', '    ActiveUser\nREG_DWORD 0x123']) {
    assert.equal(readActiveSteamId(output), null)
  }
})

test('registry detection deduplicates concurrent reads and clears the cached link when Steam signs out', { skip: process.platform !== 'win32' }, async () => {
  let complete
  const reads = []
  const { detectSteamProfile, cachedSteamProfile } = load({
    'node:child_process': { execFile(file, args, options, callback) { reads.push({ file, args, options }); complete = callback } },
  })('electron/localSteamProfile.ts')
  const first = detectSteamProfile()
  assert.equal(detectSteamProfile(), first)
  assert.equal(reads.length, 1)
  assert.deepEqual(reads[0].args, ['query', 'HKCU\\Software\\Valve\\Steam\\ActiveProcess', '/v', 'ActiveUser'])
  assert.equal(reads[0].options.windowsHide, true)
  complete(null, '    ActiveUser    REG_DWORD    0x1234')
  const url = 'https://steamcommunity.com/profiles/' + String(76561197960265728n + 0x1234n)
  assert.equal(await first, url)
  assert.equal(cachedSteamProfile(), url)
  const afterLogout = detectSteamProfile()
  complete(new Error('Registry key unavailable'), '')
  assert.equal(await afterLogout, null)
  assert.equal(cachedSteamProfile(), null)
})
