const test = require('node:test')
const assert = require('node:assert/strict')
const loadTs = require('./download-loader.cjs')()
const { gameProfileKey, normalizeGameProfiles, resolveGameProfile, resolveGameClipSettings } = loadTs('src/services/gameProfiles.ts')
const { buildOverlayData } = loadTs('electron/overlayState.ts')

test('game profiles resolve detector aliases and leave other games and the desktop on their defaults', () => {
  const gameProfiles = normalizeGameProfiles({
    'rocket league': { replayPreset: 'high', replaySeconds: 45, microphone: false, wallpaper: 'pause' },
    cs2: { crosshair: 'dot', performance: true, cps: false, media: false, overlayLayout: 'horizontal' },
  })
  const clipSettings = { quality: '720p', fps: 30, bitrate: '6M', captureMic: true, replayDurationSeconds: 30, rocketLeagueClipDurationSeconds: 90 }
  const rocket = { name: 'Rocket League™' }
  const rocketProfile = resolveGameProfile(gameProfiles, rocket)
  assert.equal(rocketProfile.wallpaper, 'pause')
  assert.deepEqual(resolveGameClipSettings(clipSettings, rocket, rocketProfile),
    { ...clipSettings, quality: '1080p', fps: 60, bitrate: '10M', captureMic: false, replayDurationSeconds: 45 })
  assert.deepEqual(resolveGameClipSettings(clipSettings, { name: 'Hades' }), clipSettings)
  assert.equal(resolveGameClipSettings(clipSettings, { name: 'Rocket League®' }).replayDurationSeconds, 90)
  assert.equal(resolveGameProfile(gameProfiles, null), undefined)
  assert.equal(gameProfileKey({ name: 'Overwatch' }), gameProfileKey({ name: 'Overwatch 2' }))

  const settings = { gameProfiles, overlayPerformance: false, overlayCps: true, overlayMedia: true, overlayMetrics: { layout: 'vertical' } }
  const cs2 = buildOverlayData(settings, { name: 'Counter-Strike 2', exeName: 'cs2.exe' }).settings
  assert.equal(cs2.crosshairConfig.preset, 'dot')
  assert.equal(cs2.performance, true)
  assert.equal(cs2.cps, false)
  assert.equal(cs2.overlayMedia, false)
  assert.equal(cs2.metrics.layout, 'horizontal')
  assert.equal(buildOverlayData(settings, null).settings.performance, false)
  assert.equal(buildOverlayData(settings, { name: 'Hades' }).settings.metrics.layout, 'vertical')
})

test('saved profiles only retain supported settings and preserve explicit off values', () => {
  const profiles = normalizeGameProfiles({
    valorant: { wallPaper: 'play', replaySeconds: -2, replayPreset: 'constructor', crosshair: 'unknown', microphone: false },
    fortnite: { crosshair: 'off', performance: false, wallpaper: 'play' },
    'invalid game': ['quality'],
  })
  assert.deepEqual({ ...profiles }, {
    valorant: { microphone: false },
    fortnite: { crosshair: 'off', performance: false, wallpaper: 'play' },
  })
  assert.equal(buildOverlayData({ gameProfiles: profiles, overlayCrosshair: true }, { name: 'Fortnite' }).settings.crosshair, false)
  assert.equal(buildOverlayData({ gameProfiles: profiles, overlayCrosshair: true }, { name: 'Hades' }).settings.crosshair, true)
})
