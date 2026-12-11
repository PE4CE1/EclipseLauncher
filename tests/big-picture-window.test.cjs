const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const load = require('./download-loader.cjs')
const { isBigPictureFullscreen, setBigPictureFullscreen } = load()('electron/bigPictureWindow.ts')

class NativeWindow extends EventEmitter {
  constructor(fullscreen) { super(); this.fullscreen = fullscreen; this.requests = [] }
  isDestroyed() { return false }
  isFullScreen() { return this.fullscreen }
  setFullScreen(value) { this.requests.push(value) }
  finish(value) {
    this.fullscreen = value
    this.emit(value ? 'enter-full-screen' : 'leave-full-screen')
  }
}

test('a quick exit waits for native entry and keeps the original window state', async () => {
  const window = new NativeWindow(false)
  const enter = setBigPictureFullscreen(window, true)
  const leave = setBigPictureFullscreen(window, false)
  await new Promise(setImmediate)
  assert.deepEqual(window.requests, [true])
  assert.equal(isBigPictureFullscreen(window), true)
  window.finish(true)
  assert.equal(await enter, true)
  await new Promise(setImmediate)
  assert.deepEqual(window.requests, [true, false])
  window.finish(false)
  assert.equal(await leave, true)
  assert.equal(isBigPictureFullscreen(window), false)
})

test('a window already in fullscreen keeps that state when it leaves Big Picture', async () => {
  const window = new NativeWindow(true)
  assert.equal(await setBigPictureFullscreen(window, true), true)
  assert.equal(await setBigPictureFullscreen(window, false), true)
  assert.equal(window.isFullScreen(), true)
  assert.deepEqual(window.requests, [])
})
