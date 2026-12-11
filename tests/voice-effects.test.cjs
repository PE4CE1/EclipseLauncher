const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { promisify } = require('node:util')
const loadTs = require('./download-loader.cjs')
const { captureEndpointGuid, decodeEqualizerConfig, readVoiceConfig, updateVoiceConfig, VoiceConfigConflict } = loadTs()('electron/equalizerVoiceConfig.ts')
const { parseClownfishSelection } = loadTs()('electron/clownfishVoice.ts')
const { clownfishPresets } = loadTs()('src/types/voiceEffects.ts')

const guid = '{12345678-1234-1234-1234-123456789abc}'
const input = `wasapi:{0.0.1.00000000}.${guid}`
const plugin = 'C:\\Program Files\\EqualizerAPO\\config\\EclipseVoiceEffects.dll'

test('voice effects are appended after the existing APOs and scoped to a single capture endpoint', () => {
  const original = '\uFEFF# Eigener Mikrofonfilter\r\nDevice: Mikrofon\r\nInclude: My Mic.txt\r\n'
  const walkie = updateVoiceConfig(original, 'walkie-talkie', input, plugin)
  assert.ok(walkie.startsWith(original))
  assert.ok(walkie.includes(`Device: ${guid}\r\nStage: capture\r\nChannel: ALL`))
  assert.ok(walkie.includes(`VSTPlugin: Library "${plugin}" Preset 0`))
  assert.deepEqual(readVoiceConfig(walkie), { deviceId: input, effect: 'walkie-talkie', library: plugin })
  const baby = updateVoiceConfig(walkie, 'baby', input, plugin)
  assert.equal(baby, walkie.replace('Preset 0', 'Preset 1'))
  const female = updateVoiceConfig(baby, 'female', input, plugin)
  assert.equal(female, baby.replace('Preset 1', 'Preset 0.25'))
  assert.equal(readVoiceConfig(female).effect, 'female')
  const male = updateVoiceConfig(female, 'male', input, plugin)
  assert.equal(male, female.replace('Preset 0.25', 'Preset 0.5'))
  assert.equal(readVoiceConfig(male).effect, 'male')
  assert.equal(updateVoiceConfig(baby, 'original', '', ''), original)
  assert.equal(updateVoiceConfig(male, 'original', '', ''), original)
  assert.equal(updateVoiceConfig('Include: Other.txt', 'original', '', ''), 'Include: Other.txt')
})

test('voice effects preserve file encodings and reject ambiguous blocks or render endpoints', () => {
  for (const bytes of [Buffer.from('\uFEFF# Test ü'), Buffer.from('\uFEFF# Test ü', 'utf16le'), Buffer.from('\uFEFF# Test ü', 'utf16le').swap16()]) {
    const { config, encode } = decodeEqualizerConfig(bytes)
    const changed = updateVoiceConfig(config, 'baby', input, plugin)
    assert.deepEqual(encode(updateVoiceConfig(changed, 'original', '', '')), bytes)
    assert.throws(() => updateVoiceConfig(`${changed}Preamp: -6 dB`, 'walkie-talkie', input, plugin), VoiceConfigConflict)
  }
  assert.equal(captureEndpointGuid(input), guid)
  assert.equal(captureEndpointGuid(input.replace('0.0.1', '0.0.0')), undefined)
  assert.throws(() => readVoiceConfig('# Begin Eclipse Voice Changer\nDevice: all'), VoiceConfigConflict)
  assert.throws(() => updateVoiceConfig('', 'baby', input, 'broken"path'), VoiceConfigConflict)
})

test('Clownfish factory preset IDs and custom pitch are passed without remapping', () => {
  assert.deepEqual(clownfishPresets.map(({ id, name }) => `${id}:${name}`), [
    '1:Alien', '2:Atari', '3:Clone', '4:Mutation', '5:Fast Mutation', '6:Slow Mutation', '7:Male pitch',
    '8:Female pitch', '9:Helium pitch', '10:Baby pitch', '11:Radio', '12:Robot', '13:Custom pitch', '14:Silence',
  ])
  assert.deepEqual(parseClownfishSelection({ id: 13, pitch: -4.254 }), { id: 13, pitch: -4.25 })
  for (const invalid of [{ id: 13 }, { id: 13, pitch: 15.1 }, { id: 13, pitch: Infinity }, { id: 14, pitch: 0 }, { id: 15 }, { id: '4|1' }]) {
    assert.equal(parseClownfishSelection(invalid), undefined)
  }
})

test('voice effect IPC installs the bundled effect for an APO microphone and restores the profile on Original', async t => {
  const directory = fs.mkdtempSync(path.join(__dirname, '.voice-effects-'))
  t.after(() => {
    assert.equal(path.dirname(path.resolve(directory)), __dirname)
    fs.rmSync(directory, { recursive: true, force: true })
  })
  const config = path.join(directory, 'config.txt')
  const original = Buffer.from('# Benutzerprofil\r\nInclude: microphone.txt\r\n')
  fs.writeFileSync(config, original)
  const calls = new Map()
  const registry = () => {}
  registry[promisify.custom] = async (_exe, [_, key]) => ({ stdout: key.endsWith('Child APOs')
    ? `HKEY_LOCAL_MACHINE\\SOFTWARE\\EqualizerAPO\\Child APOs\\${guid}\r\n`
    : `    ConfigPath    REG_SZ    ${directory}\r\n` })
  const unconfigured = input.replace('12345678', '11111111')
  const commands = []
  let failClownfish = false
  const load = loadTs({
    electron: { app: { getAppPath: () => path.join(__dirname, '..') } },
    'node:child_process': { execFile: registry },
    './microphoneCapture': { listNativeMicrophoneDevices: async () => ({ supported: true, inputs: [
      { deviceId: input, default: true, label: 'SC3' }, { deviceId: unconfigured, default: false, label: 'Other mic' },
    ] }) },
    './ipcSecurity': { ipcMain: { handle: (name, handler) => calls.set(name, handler) } },
    './clownfishVoice': { parseClownfishSelection, controlClownfish: async selection => {
      if (selection) {
        commands.push(selection)
        assert.deepEqual(fs.readFileSync(config), original, 'The managed APO effect must be off before changing Clownfish')
        if (failClownfish) return { availability: 'unreachable' }
      }
      return { availability: 'running', pid: 8001 }
    } },
  })
  load('electron/voiceEffectsIPC.ts').initVoiceEffectsIPC()
  const get = calls.get('voice-effects:get')
  const set = calls.get('voice-effects:set')
  const ready = await get()
  if (ready.error === 'unsupported') return t.skip('Requires the Windows integration')
  assert.equal(ready.inputs[0].equalizerReady, true)
  assert.equal((await set({}, unconfigured, 'baby')).error, 'device-unconfigured')
  assert.deepEqual(fs.readFileSync(config), original)
  assert.equal((await set({}, input, 'walkie-talkie')).effect, 'walkie-talkie')
  assert.equal((await set({}, input, 'baby')).effect, 'baby')
  fs.writeFileSync(config, updateVoiceConfig(original.toString('utf8'), 'baby', input, path.join(directory, 'EclipseVoiceEffects-old.dll')))
  assert.equal((await get()).updateAvailable, true)
  assert.equal((await set({}, input, 'baby')).updateAvailable, false)
  assert.equal((await set({}, input, 'female')).effect, 'female')
  assert.equal((await set({}, input, 'male')).effect, 'male')
  assert.equal((await get()).deviceId, input)
  assert.equal(fs.readdirSync(directory).filter(name => name.endsWith('.dll')).length, 1)
  assert.equal((await set({}, '', 'original')).deviceId, undefined)
  assert.deepEqual(fs.readFileSync(config), original)

  const setClownfish = calls.get('voice-effects:clownfish-set')
  await set({}, input, 'baby')
  const previous = fs.readFileSync(config)
  failClownfish = true
  assert.equal((await setClownfish({}, { id: 8 })).availability, 'unreachable')
  assert.deepEqual(fs.readFileSync(config), previous, 'A failed send must restore the exact previous profile')
  failClownfish = false
  assert.deepEqual((await setClownfish({}, { id: 13, pitch: -4.25 })).lastSelection, { id: 13, pitch: -4.25 })
  assert.deepEqual(fs.readFileSync(config), original)
  assert.equal((await set({}, unconfigured, 'male')).error, 'device-unconfigured')
  assert.deepEqual((await calls.get('voice-effects:clownfish-status')()).lastSelection, { id: 13, pitch: -4.25 })
  assert.equal((await set({}, input, 'female')).effect, 'female')
  assert.deepEqual(commands, [{ id: 8 }, { id: 13, pitch: -4.25 }, { id: 0 }, { id: 13, pitch: -4.25 }, { id: 0 }])
})
