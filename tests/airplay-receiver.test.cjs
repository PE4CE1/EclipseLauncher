const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { PassThrough } = require('node:stream')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const loadTs = require('./download-loader.cjs')

const fixture = ({ available = true } = {}) => {
  const launched = [], states = []
  const codes = [198, 9401]
  const service = loadTs({
    electron: { app: { getAppPath: () => root, getPath: () => path.join(root, '.cache', 'airplay-test-profile') } },
    'node:fs': { existsSync: () => available, mkdirSync() {}, writeFileSync() {} },
    'node:os': { hostname: () => 'LivingRoom-PC' },
    'node:crypto': { randomInt: () => codes.shift() },
    'node:child_process': { spawn(file, args, options) {
      const child = new EventEmitter()
      child.stdin = new PassThrough()
      child.stdout = new PassThrough()
      child.stderr = new PassThrough()
      child.kill = () => { child.stdout.end(); child.emit('close', 0) }
      launched.push({ file, args, options, child })
      return child
    } },
  })('electron/airPlayReceiver.ts')
  return { ...service, launched, states, receiver: service.createAirPlayReceiver(status => states.push(status)) }
}

test('AirPlay only passes the selected profile, codec and local PIN options to UxPlay', () => {
  const { airPlayArguments, receiver } = fixture()
  const { quality, receiverName } = receiver.read()
  const hd = airPlayArguments(quality, '0198')
  const uhd = airPlayArguments({ resolution: '4K', maxFps: 30, latency: 'synchronized' }, '0198')
  assert.equal(hd[hd.indexOf('-s') + 1], '1920x1080@60')
  assert.equal(uhd[uhd.indexOf('-s') + 1], '3840x2160@30')
  assert.equal(uhd[uhd.indexOf('-fps') + 1], '30')
  assert.equal(hd.includes('-h265'), false)
  assert.equal(uhd.includes('-h265'), true)
  assert.equal(hd[hd.indexOf('-vsync') + 1], 'no')
  assert.equal(uhd.at(-1), '-vsync')
  for (const args of [hd, uhd]) {
    assert.equal(receiverName, 'Eclipse - LivingRoom-PC')
    assert.equal(args[args.indexOf('-n') + 1], receiverName)
    assert.equal(args[args.indexOf('-pin') + 1], '0198')
    assert.equal(args[args.indexOf('-p') + 1], '-rc')
    assert.equal(args[args.indexOf('-reg') + 1], 'trusted-devices')
    assert.equal(args[args.indexOf('-vs') + 1], 'd3d11videosink')
  }
})

test('only well-formed native AirPlay events become UI state', () => {
  const { parseAirPlayTelemetry } = fixture()
  assert.deepEqual(parseAirPlayTelemetry('ECLIPSE_AIRPLAY format 1920 1080 HEVC'), {
    type: 'format', width: 1920, height: 1080, codec: 'HEVC',
  })
  assert.deepEqual(parseAirPlayTelemetry('ECLIPSE_AIRPLAY pin 0023'), { type: 'pin', code: '0023' })
  assert.deepEqual(parseAirPlayTelemetry('ECLIPSE_AIRPLAY fps 58'), { type: 'fps', fps: 58 })
  assert.equal(parseAirPlayTelemetry('message: ECLIPSE_AIRPLAY pin 0023'), undefined)
  assert.equal(parseAirPlayTelemetry('ECLIPSE_AIRPLAY format 10000 720 HEVC'), undefined)
  assert.equal(parseAirPlayTelemetry('ECLIPSE_AIRPLAY fps 999'), undefined)
  assert.equal(parseAirPlayTelemetry('ECLIPSE_AIRPLAY pin 0023 extra'), undefined)
  assert.deepEqual(parseAirPlayTelemetry('*** ERROR: Error initialising socket 10048'), { type: 'error', error: 'network-port' })
})

test('the receiver only runs while enabled, clears the PIN and waits for native shutdown', {
  skip: process.platform !== 'win32' || process.arch !== 'x64',
}, async () => {
  const { receiver, launched } = fixture()
  assert.equal(receiver.read().phase, 'idle')
  assert.equal(receiver.start({ resolution: '1080p', maxFps: 120 }).phase, 'idle')
  assert.equal(launched.length, 0)
  assert.equal(receiver.start({ resolution: '1080p', maxFps: 60 }, '18432').phase, 'starting')
  const { file, child, options } = launched[0]
  assert.equal(path.basename(file), 'uxplay.exe')
  assert.equal(options.shell, undefined)
  assert.notEqual(options.windowsHide, true)
  assert.equal(options.env.ECLIPSE_AIRPLAY_PIPE, '1')
  assert.equal(options.env.ECLIPSE_AIRPLAY_HOST, '18432')
  assert.equal(options.env.ECLIPSE_AIRPLAY_LOW_LATENCY, '1')
  assert.equal(options.env.ECLIPSE_AIRPLAY_VOLUME, '25')
  assert.equal(options.env.ECLIPSE_AIRPLAY_TOOLBAR, '40')
  assert.equal(options.env.ECLIPSE_AIRPLAY_VOLUME_PANEL, '48 128 118 8')
  const commands = []
  child.stdin.on('data', data => commands.push(String(data)))
  receiver.layout(true)
  receiver.layout(false)
  receiver.setVolume(0)
  receiver.setVolume(65)
  receiver.setVolume(101)
  receiver.showVolumePanel(true)
  receiver.showVolumePanel(false)
  assert.deepEqual(commands, ['layout\n', 'hide\n', 'volume 0\n', 'volume 65\n', 'volume-panel open\n', 'volume-panel close\n'])
  receiver.start({ resolution: '4K', maxFps: 60 })
  assert.equal(launched.length, 1)

  child.stdout.write('ECLIPSE_AIRPLAY ready\r\nECLIPSE_AIRPLAY pin 1598\n')
  assert.equal(receiver.read().phase, 'waiting')
  assert.equal(receiver.read().pairingCode, '0198')
  child.stdout.write('ECLIPSE_AIRPLAY pin 0198\n')
  assert.equal(receiver.read().phase, 'pairing')
  child.stdout.write('ECLIPSE_AIRPLAY waiting\n')
  assert.equal(receiver.read().phase, 'waiting')
  assert.equal(receiver.read().pairingCode, '0198')
  child.stdout.write('ECLIPSE_AIRPLAY format 1760 812 H.264\nECLIPSE_AIRPLAY streaming\nECLIPSE_AIRPLAY fps 58\n')
  assert.equal(receiver.read().phase, 'streaming')
  assert.equal(receiver.read().pairingCode, undefined)
  assert.deepEqual(receiver.read().incoming, { width: 1760, height: 812, codec: 'H.264', fps: 58 })
  child.stdout.write('ECLIPSE_AIRPLAY waiting\n')
  assert.equal(receiver.read().incoming, undefined)
  assert.equal(receiver.read().pairingCode, '0198')
  assert.equal(receiver.stop().phase, 'stopping')
  child.stdout.write('ECLIPSE_AIRPLAY pin 0000\n')
  assert.equal(receiver.read().pairingCode, undefined)
  const ended = once(child, 'close')
  child.emit('close', 0)
  await ended
  assert.equal(receiver.read().phase, 'idle')
  receiver.start({ resolution: '1080p', maxFps: 60 })
  launched[1].child.stdout.write('ECLIPSE_AIRPLAY ready\n')
  assert.equal(receiver.read().pairingCode, '9401')
  receiver.stop()
  launched[1].child.emit('close', 0)
})

test('an unavailable AirPlay runtime does not launch an executable', {
  skip: process.platform !== 'win32' || process.arch !== 'x64',
}, () => {
  const { receiver, launched } = fixture({ available: false })
  assert.equal(receiver.start({ resolution: '1080p', maxFps: 60 }).error, 'missing')
  assert.deepEqual(launched, [])
})

test('a listener failure is not overwritten by later readiness output', {
  skip: process.platform !== 'win32' || process.arch !== 'x64',
}, () => {
  const { receiver, launched } = fixture()
  receiver.start({ resolution: '1080p', maxFps: 60 })
  const { child } = launched[0]
  child.stdout.write('*** ERROR: Error initialising socket 10048\nECLIPSE_AIRPLAY ready\n')
  child.emit('close', 1)
  assert.equal(receiver.read().phase, 'error')
  assert.equal(receiver.read().error, 'network-port')
  assert.equal(receiver.read().pairingCode, undefined)
})
