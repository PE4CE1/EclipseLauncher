const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { Readable } = require('node:stream')
const loadTs = require('./download-loader.cjs')

test('updater paces the HTTP ranges, preserves a complete response and reuses the release asset URL', async () => {
  const { limitUpdateTransfers, UPDATE_GAME_LIMIT } = loadTs()('electron/updateBandwidth.ts')
  const calls = []
  const file = Buffer.alloc(1_200_000, 42)
  let gaming = true
  const createRequest = (options, receive) => Object.assign(new EventEmitter(), {
    abort() {},
    end() {
      calls.push({ options, sentAt: performance.now() })
      if (options.hostname === 'github.com') {
        this.emit('redirect', 302, 'GET', 'https://release-assets.githubusercontent.com/update')
        return
      }
      const [, startText, endText] = /^bytes=(\d+)-(\d+)$/.exec(options.headers.range)
      const start = Number(startText), end = Math.min(file.length - 1, Number(endText))
      const data = file.subarray(start, end + 1)
      receive(Object.assign(Readable.from([data]), { statusCode: 206, headers: {
        'content-range': `bytes ${start}-${end}/${file.length}`,
        'content-length': String(data.length),
        etag: '"release"',
      } }))
    },
  })
  const executor = { createRequest }
  const restore = limitUpdateTransfers(executor, () => true, () => gaming)
  function download(range) {
    return new Promise((resolve, reject) => {
      const request = executor.createRequest({ protocol: 'https:', hostname: 'github.com', headers: {
        Authorization: 'fixture-only',
        ...(range && { Range: range }),
      } }, async response => {
        try {
          const parts = []
          for await (const chunk of response) parts.push(chunk)
          resolve({ status: response.statusCode, headers: response.headers, file: Buffer.concat(parts) })
        } catch (error) { reject(error) }
      })
      request.on('error', reject)
      request.end()
    })
  }
  try {
    const full = await download()
    assert.equal(full.status, 200)
    assert.equal(Number(full.headers['content-length']), file.length)
    assert.deepEqual(full.file, file)
    const asset = calls.filter(call => call.options.hostname !== 'github.com')
    assert.equal(calls.length, 4)
    assert.equal(asset.length, 3)
    assert.equal(asset[0].options.headers.Authorization, undefined)
    assert.ok(asset.at(-1).sentAt - asset[0].sentAt >= 1_048_576 * 1000 / UPDATE_GAME_LIMIT - 10)

    calls.length = 0
    gaming = false
    const partial = await download('bytes=10-1509')
    assert.equal(partial.status, 206)
    assert.equal(partial.headers['content-range'], `bytes 10-1509/${file.length}`)
    assert.deepEqual(partial.file, file.subarray(10, 1510))
    assert.equal(calls.length, 2)
  } finally { restore() }
  assert.equal(executor.createRequest, createRequest)
})
