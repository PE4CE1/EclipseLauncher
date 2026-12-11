const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./download-loader.cjs')
const { pictureLibrary, shopPictureGame } = load({
  '../../services/libraryArtwork': { getLibrarySteamId: game => game.steamId || Number(game.appId) || undefined },
})('src/components/big-picture/bigPictureLibrary.ts')

test('Big Picture merges saved and scanned games while preserving favorites, covers and installed launch targets', () => {
  const installed = [
    { id: 'scan-gta', appId: '70', name: 'Grand Theft Auto™', platform: 'steam', installPath: 'D:/Games/GTA', launchUrl: 'steam://rungameid/70', lastPlayed: 11 },
    { id: 'scan-space', name: 'Space', platform: 'custom', installPath: 'D:/Games/Space', executable: 'D:/Games/Space/start.exe' },
  ]
  const saved = [
    { id: 'steam-70', steamId: 70, name: 'Grand Theft Auto', platform: 'steam', installed: false, coverImage: 'poster.png', playTimeMinutes: 45 },
    { id: 'space', name: 'Space®', platform: 'custom', installed: false },
    { id: 'other-edition', steamId: 71, name: 'Grand Theft Auto', platform: 'steam', installed: false, launchUrl: 'steam://rungameid/71' },
  ]
  const result = pictureLibrary(installed, saved, ['steam-70', 'other-edition'])
  assert.equal(result.length, 3)
  assert.deepEqual(result[0], { ...installed[0], steamId: 70, installed: true, isFavorite: true, coverImage: 'poster.png', playTimeMinutes: 45 })
  assert.deepEqual(result.filter(game => game.isFavorite).map(game => game.id), ['scan-gta', 'other-edition'])
  assert.equal(result.find(game => game.id === 'other-edition').launchUrl, undefined)
  assert.equal(result.find(game => game.id === 'scan-space').launchUrl, 'D:/Games/Space/start.exe')
})

test('store cards keep localized pricing and only inherit actual installed targets', () => {
  const offer = { steamId: 70, name: 'Game', priceFormatted: '9,99 €', initialPriceFormatted: '19,99 €', discountPercent: 50 }
  const card = shopPictureGame(offer, true, { id: 'local', installed: true, launchUrl: 'steam://rungameid/70' })
  assert.equal(card.launchUrl, 'steam://rungameid/70')
  assert.equal(card.store.initialPrice, '19,99 €')
  assert.equal(shopPictureGame({ ...offer, isFree: true }, true).store.price, 'Kostenlos')
  assert.equal(shopPictureGame(offer, false).launchUrl, undefined)
})
