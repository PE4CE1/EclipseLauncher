const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const loadTs = require('./download-loader.cjs')
const root = path.join(__dirname, '..')
const appPath = path.resolve(process.argv[2] || root)
const tests = path.join(root, '.cache', 'airplay-build')
fs.mkdirSync(tests, { recursive: true })
const profile = fs.mkdtempSync(path.join(tests, 'receiver-test-'))
const logs = []
let child

const { createAirPlayReceiver } = loadTs({
  electron: { app: { getAppPath: () => appPath, getPath: () => profile } },
  'node:child_process': { spawn(...args) {
    child = spawn(...args)
    const streamLog = data => { logs.push(String(data)); if (logs.length > 50) logs.shift() }
    child.stdout.on('data', streamLog)
    child.stderr.on('data', streamLog)
    return child
  } },
})('electron/airPlayReceiver.ts')

// Binary property list for { method: 'pin', user: '1020304050607080' }.
const pairingSetup = Buffer.from('YnBsaXN0MDDSAQIDBFZtZXRob2RUdXNlclNwaW5fEBAxMDIwMzA0MDUwNjA3MDgwCA0UGR0AAAAAAAABAQAAAAAAAAAFAAAAAAAAAAAAAAAAAAAAMA==', 'base64')
const states = []
const receiver = createAirPlayReceiver(status => states.push(status))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function untilPhase(phase) {
  const end = Date.now() + 20_000
  while (Date.now() < end) {
    const status = receiver.read()
    if (status.phase === phase) return status
    assert.notEqual(status.phase, 'error', 'Native receiver reported ' + status.error)
    await wait(50)
  }
  throw Error('Expected native AirPlay phase ' + phase)
}

function listeningPort(pid) {
  const output = execFileSync('netstat.exe', ['-ano', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true, timeout: 4000 })
  const record = output.split(/\r?\n/).map(line => line.trim().split(/\s+/))
    .find(columns => columns[0] === 'TCP' && columns.at(-1) === String(pid) && columns[2] === '0.0.0.0:0')
  return Number(record?.[1].split(':').at(-1))
}

function probe(port, request = 'OPTIONS *', body = Buffer.alloc(0)) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      const contentType = body.length ? 'Content-Type: application/x-apple-binary-plist\r\n' : ''
      socket.write(Buffer.concat([Buffer.from(`${request} RTSP/1.0\r\nCSeq: 1\r\nUser-Agent: Eclipse AirPlay Runtime Test\r\n${contentType}Content-Length: ${body.length}\r\n\r\n`), body]))
    })
    socket.setTimeout(2000, () => socket.destroy(Error('AirPlay probe timed out')))
    socket.once('error', reject)
    socket.once('end', () => reject(Error('AirPlay receiver closed without answering')))
    let reply = Buffer.alloc(0)
    socket.on('data', data => {
      reply = Buffer.concat([reply, data])
      const headerEnd = reply.indexOf('\r\n\r\n')
      if (headerEnd < 0) return
      const length = Number(/\r\nContent-Length: (\d+)/i.exec(reply.subarray(0, headerEnd).toString())?.[1] ?? 0)
      if (reply.length < headerEnd + 4 + length) return
      socket.destroy()
      resolve(reply.toString('utf8'))
    })
  })
}

async function verify() {
  assert.equal(receiver.read().availability, 'available')
  // The Windows GUI subsystem avoids starting a console that Eclipse would have to hide.
  const receiverBin = fs.readFileSync(path.join(appPath.replace(/app\.asar$/i, 'app.asar.unpacked'), 'electron', 'native', 'airplay', 'x64', 'uxplay.exe'))
  const optionalHeader = receiverBin.readUInt32LE(0x3c) + 24
  assert.equal(receiverBin.readUInt16LE(optionalHeader + 68), 2, 'The AirPlay receiver needs the Windows GUI subsystem')
  for (const resolution of ['1080p', '4K']) {
    logs.length = 0
    assert.equal(receiver.start({ resolution, maxFps: 60 }).phase, 'starting')
    const waiting = await untilPhase('waiting')
    assert.equal(waiting.quality.resolution, resolution)
    assert.ok(/^\d{4}$/.test(waiting.pairingCode), 'The PIN is available before choosing the receiver')
    assert.match(logs.join(''), /^ECLIPSE_AIRPLAY volume 25\r?$/m)
    receiver.setVolume(0)
    receiver.setVolume(67)
    for (let attempt = 0; attempt < 40 && !logs.join('').includes('ECLIPSE_AIRPLAY volume 67'); attempt++) await wait(25)
    assert.match(logs.join(''), /^ECLIPSE_AIRPLAY volume 0\r?$/m)
    assert.match(logs.join(''), /^ECLIPSE_AIRPLAY volume 67\r?$/m)
    const port = listeningPort(child.pid)
    assert.equal(port, 7000, 'Native AirPlay must listen on its standard RTSP port')
    assert.match(await probe(port), /^RTSP\/1\.0 200/m)
    await wait(200)
    const pairingStart = states.length
    assert.match(await probe(port, 'POST /pair-pin-start'), /^RTSP\/1\.0 200/m)
    await wait(350)
    const pairingUpdates = states.slice(pairingStart)
    assert.ok(pairingUpdates.some(status => status.phase === 'pairing' && status.pairingCode === waiting.pairingCode),
      'The native receiver must request the same code Eclipse already displays')
    assert.equal(receiver.read().phase, 'waiting')
    assert.ok(receiver.read().pairingCode === waiting.pairingCode, 'Closing the pairing request must leave the code visible')
    const challenge = await probe(port, 'POST /pair-setup-pin', pairingSetup)
    assert.match(challenge, /^RTSP\/1\.0 200/m)
    assert.ok(challenge.includes('bplist00'), 'Submitting the PIN setup must return a binary pairing challenge')
    assert.equal(receiver.stop().phase, 'stopping')
    assert.equal(receiver.read().pairingCode, undefined)
    await untilPhase('idle')
    assert.equal(child.exitCode, 0, 'The parent pipe closes the receiver without forced termination')
  }
  console.log('PASS Windows AirPlay pairs with a visible code and stops cleanly for 1080p60 and 4K60')
}

verify().catch(error => {
  console.error(error)
  console.error(logs.join('').split(/\r?\n/).filter(line => /^ECLIPSE_AIRPLAY (?:ready|waiting|closed|error)|^gst_parse_launch|^(?:Crypto|SRP) error/.test(line)).slice(-15).join('\n'))
  process.exitCode = 1
}).finally(() => {
  receiver.stop()
}).catch(() => {})
