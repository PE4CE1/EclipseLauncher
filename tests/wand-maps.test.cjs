const test = require('node:test')
const assert = require('node:assert/strict')
const loadTs = require('./download-loader.cjs')
const { findWandMapGame, filterWandMapGames, wandMapBrowserUrl, wandMapGames, wandMapUrl } = loadTs()('src/services/wandMaps.ts')

test('the Wand directory contains unique links to individual games', () => {
  assert.ok(wandMapGames.length > 200)
  assert.equal(new Set(wandMapGames.map(game => game.slug)).size, wandMapGames.length)
  for (const game of wandMapGames) {
    assert.match(game.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    assert.ok(game.title)
  }
  assert.equal(findWandMapGame('Phasmophobia').slug, 'phasmophobia')
  assert.equal(filterWandMapGames(wandMapGames, 'Resident Evil').length, 3)
})

test('a supported edition resolves to its public map while an older edition does not', () => {
  assert.equal(findWandMapGame('Resident Evil 4', 254700), undefined)
  const game = findWandMapGame('Resident Evil 4 Remake', 2050650)
  assert.equal(wandMapUrl(game, { slug: 'castle', title: 'Castle' }), 'https://wand.com/maps/resident-evil-4/castle')
  assert.equal(wandMapBrowserUrl(game, { slug: 'castle', title: 'Castle' }), 'https://wand.com/en/maps/resident-evil-4/castle')
  assert.equal(wandMapBrowserUrl(), 'https://wand.com/en/maps')
  assert.equal(findWandMapGame('Grand Theft Auto V', 271590).title, 'Grand Theft Auto V Legacy')
  assert.equal(findWandMapGame('Grand Theft Auto V Enhanced').slug, 'grand-theft-auto-v-enhanced')
  assert.equal(findWandMapGame('Grand Theft Auto V', 3240220).slug, 'grand-theft-auto-v-enhanced')
  assert.equal(findWandMapGame('The Witcher 3: Wild Hunt', 292030).slug, 'the-witcher-3')
  assert.equal(findWandMapGame('Resident Evil 4 Demo'), undefined)
})

test('the language override only applies to embedded Wand maps in registered windows', () => {
  const { installWandMapEmbed } = loadTs({ electron: {} })('electron/wandMapEmbed.ts')
  let listener
  const session = { webRequest: { onBeforeSendHeaders: (_filter, handle) => { listener = handle } } }
  const contents = { session, on() {} }
  installWandMapEmbed(contents)

  const intercept = changes => {
    let result
    listener({
      url: 'https://wand.com/maps/resident-evil-4/castle', resourceType: 'subFrame', webContents: contents,
      requestHeaders: { 'accept-language': 'de-DE,de', Cookie: 'OptanonConsent=test; locale=de; session=test' },
      ...changes,
    }, response => { result = response })
    return result
  }
  assert.deepEqual(intercept({}), {
    requestHeaders: { 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'OptanonConsent=test; locale=en; session=test' },
  })
  assert.deepEqual(intercept({ url: 'https://wand.com/account' }), {})
  assert.deepEqual(intercept({ url: 'https://wand.com.invalid/maps/resident-evil-4/castle' }), {})
  assert.deepEqual(intercept({ resourceType: 'mainFrame' }), {})
  assert.deepEqual(intercept({ webContents: { session } }), {})
})
