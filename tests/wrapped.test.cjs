const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const loadTs = require('./download-loader.cjs')

test('Wrapped separates local months, preserves the counts, and excludes sleep time', async t => {
  const parent = path.join(__dirname, '../.cache')
  await fs.mkdir(parent, { recursive: true })
  const directory = await fs.mkdtemp(path.join(parent, 'wrapped-test-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'wrapped-history.json')
  const { createWrappedTracker } = loadTs({ electron: {}, './ipcSecurity': {} })('electron/wrappedService.ts')
  let now = new Date(2026, 11, 31, 23, 59, 30).getTime()
  let ticks = 0
  const advance = ms => { now += ms; ticks += ms }
  const oldClip = now - 60_000
  const tracker = createWrappedTracker(file, () => now, () => ticks)

  tracker.setVisible(true)
  tracker.setGame('Rocket League')
  advance(15_000)
  const trackedClip = now
  tracker.recordClip(trackedClip)
  advance(45_000)
  tracker.setGame('Counter-Strike 2')
  advance(20_000)
  tracker.setSuspended(true)
  advance(2 * 60 * 60_000)
  tracker.setSuspended(false)
  advance(20_000)
  tracker.setVisible(false)
  tracker.setGame(undefined)

  const overview = tracker.overview([oldClip, trackedClip])
  assert.equal(overview.pending, true)
  assert.equal(overview.latest.month, '2026-12')
  assert.equal(overview.latest.openMs, 30_000)
  assert.equal(overview.latest.playMs, 30_000)
  assert.deepEqual(overview.latest.days, [{ day: 31, playMs: 30_000 }])
  assert.equal(overview.latest.streakDays, 1)
  assert.equal(overview.latest.clips, 2)
  assert.equal(overview.latest.sessions, 1)
  assert.equal(overview.latest.activeDays, 1)

  tracker.markSeen('2026-12')
  const reopened = createWrappedTracker(file, () => now, () => ticks)
  assert.deepEqual(reopened.overview([oldClip]), { ...overview, pending: false })

  const end = new Date(2027, 0, 6).getTime()
  advance(end - now - 1)
  assert.equal(tracker.overview([oldClip]).latest.month, '2026-12')
  advance(1)
  assert.deepEqual(tracker.overview([oldClip]), { latest: null, pending: false, availableUntil: null })

  advance(new Date(2027, 1, 1).getTime() - now)
  const january = tracker.overview([oldClip])
  assert.equal(january.pending, true)
  assert.equal(january.latest.month, '2027-01')
  assert.equal(january.latest.openMs, 70_000)
  assert.equal(january.latest.playMs, 70_000)
  assert.equal(january.latest.longestMs, 40_000)
  assert.equal(january.latest.sessions, 2)
  assert.deepEqual(january.latest.days, [{ day: 1, playMs: 70_000 }])
  assert.deepEqual(january.latest.games.map(game => game.name), ['Counter-Strike 2', 'Rocket League'])
  assert.equal(january.latest.clips, 0)

  const legacyFile = path.join(directory, 'legacy.json')
  await fs.writeFile(legacyFile, JSON.stringify({
    version: 1, startedAt: new Date(2027, 0, 1).getTime(), seen: '',
    months: { '2027-01': { days: [4, 2, 1], openMs: 20_000, clips: 0, games: [{ name: 'Rocket League', playMs: 30_000, sessions: 1, longestMs: 30_000 }] } },
  }))
  const legacy = createWrappedTracker(legacyFile, () => now, () => ticks).overview([]).latest
  assert.deepEqual(legacy.days, [{ day: 1 }, { day: 2 }, { day: 4 }])
  assert.equal(legacy.streakDays, 2)
  assert.equal(legacy.playMs, 30_000)
})

test('Wrapped preserves per-game, daily and monthly totals after pause and restart', async t => {
  const parent = path.join(__dirname, '../.cache')
  await fs.mkdir(parent, { recursive: true })
  const directory = await fs.mkdtemp(path.join(parent, 'wrapped-totals-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'wrapped-history.json')
  const { createWrappedTracker } = loadTs({ electron: {}, './ipcSecurity': {} })('electron/wrappedService.ts')
  const local = (month, day, hour = 12) => new Date(2027, month - 1, day, hour).getTime()
  let now = local(4, 28)
  let ticks = 0
  const advance = ms => { now += ms; ticks += ms }
  const clock = () => now
  const steady = () => ticks
  const tracker = createWrappedTracker(file, clock, steady)

  tracker.setVisible(true)
  advance(120_000)
  tracker.setGame('Rocket League')
  advance(30_000)
  tracker.setVisible(false)
  const firstClip = now
  tracker.recordClip(firstClip)
  advance(30_000)
  tracker.setGame(' ROCKET LEAGUE ')
  advance(35_000)
  tracker.setSuspended(true)
  advance(8 * 60 * 60_000)
  tracker.setSuspended(false)
  advance(25_000)
  tracker.setGame(undefined)

  advance(local(4, 29) - now)
  tracker.setGame('rocket league')
  advance(140_000)
  tracker.setGame(undefined)

  advance(local(4, 30) - now)
  tracker.setVisible(true)
  tracker.setGame('Counter-Strike 2')
  advance(180_000)
  const secondClip = now
  tracker.recordClip(secondClip)
  tracker.setGame(undefined)
  tracker.setVisible(false)
  tracker.save()

  advance(local(5, 1, 0) - now)
  const reopened = createWrappedTracker(file, clock, steady)
  const { latest, pending } = reopened.overview([firstClip, secondClip])
  assert.equal(pending, true)
  assert.equal(latest.month, '2027-04')
  assert.equal(latest.openMs, 330_000)
  assert.equal(latest.playMs, 440_000)
  assert.equal(latest.clips, 2)
  assert.equal(latest.gamesPlayed, 2)
  assert.equal(latest.activeDays, 3)
  assert.equal(latest.streakDays, 3)
  assert.equal(latest.sessions, 3)
  assert.equal(latest.longestMs, 180_000)
  assert.deepEqual(latest.days, [
    { day: 28, playMs: 120_000 },
    { day: 29, playMs: 140_000 },
    { day: 30, playMs: 180_000 },
  ])
  assert.deepEqual(latest.games, [
    { name: 'Rocket League', playMs: 260_000, sessions: 2, longestMs: 140_000 },
    { name: 'Counter-Strike 2', playMs: 180_000, sessions: 1, longestMs: 180_000 },
  ])
  reopened.markSeen(latest.month)
  assert.deepEqual(reopened.overview([]).latest, latest)
  assert.equal(reopened.overview([]).pending, false)
})

test('Wrapped is available for five local calendar days in every month', () => {
  const { wrappedAvailability } = loadTs()('src/services/wrappedStats.ts')
  for (let month = 0; month < 15; month++) {
    const opens = new Date(2027, month, 1).getTime()
    const closes = new Date(2027, month, 6).getTime()
    const next = new Date(2027, month + 1, 1).getTime()
    const previous = new Date(2027, month - 1, 1)
    const previousMonth = previous.getFullYear() + '-' + String(previous.getMonth() + 1).padStart(2, '0')
    assert.equal(wrappedAvailability(opens - 1).available, false)
    assert.deepEqual(wrappedAvailability(opens), {
      month: previousMonth, available: true, closesAt: closes, nextChange: closes,
    })
    assert.equal(wrappedAvailability(closes - 1).available, true)
    assert.deepEqual(wrappedAvailability(closes), {
      month: previousMonth, available: false, closesAt: closes, nextChange: next,
    })
  }
})
