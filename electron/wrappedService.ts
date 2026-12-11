import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { ipcMain } from './ipcSecurity'
import { writeJsonAtomicSync } from './jsonStorage'
import { longestWrappedStreak, wrappedAvailability, wrappedMonth, wrappedMonthStart, type WrappedDay, type WrappedGame, type WrappedOverview, type WrappedReport } from '../src/services/wrappedStats'

type Month = { openMs: number; clips: number; days: number[]; dailyPlayMs: number[]; games: WrappedGame[] }
type History = { version: 1; startedAt: number; seen: string; months: Record<string, Month> }
type ActiveGame = { name: string; key: string; month?: string; monthMs: number }
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/
const MAX_MONTHS = 13
const MAX_GAMES = 500
const CHECKPOINT_MS = 60_000
const blankMonth = (): Month => ({ openMs: 0, clips: 0, days: [], dailyPlayMs: [], games: [] })
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
const gameName = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 160) : ''

function readHistory(file: string, now: number): History {
  const history: History = { version: 1, startedAt: now, seen: '', months: {} }
  try {
    if (fs.statSync(file).size > 2 * 1024 * 1024) return history
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (saved?.version !== 1) return history
    history.startedAt = count(saved.startedAt) || now
    if (typeof saved.seen === 'string' && MONTH_PATTERN.test(saved.seen)) history.seen = saved.seen
    for (const month of Object.keys(saved.months || {}).filter(key => MONTH_PATTERN.test(key)).sort().slice(-MAX_MONTHS)) {
      const row = saved.months[month]
      if (!row || typeof row !== 'object') continue
      history.months[month] = {
        openMs: count(row.openMs),
        clips: count(row.clips),
        days: Array.isArray(row.days) ? [...new Set<number>(row.days.filter((day: unknown) => Number.isInteger(day) && Number(day) >= 1 && Number(day) <= 31))] : [],
        dailyPlayMs: Array.isArray(row.dailyPlayMs) ? row.dailyPlayMs.slice(0, 31).map(count) : [],
        games: Array.isArray(row.games) ? row.games.slice(0, MAX_GAMES).flatMap((game: Partial<WrappedGame> | null) => {
          const name = gameName(game?.name)
          return game && name ? [{ name, playMs: count(game.playMs), sessions: count(game.sessions), longestMs: count(game.longestMs) }] : []
        }) : [],
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[Wrapped] Could not read the monthly index', error)
  }
  return history
}

export function createWrappedTracker(file: string, clock = Date.now, steady = () => performance.now()) {
  const history = readHistory(file, clock())
  let visible = false
  let suspended = false
  let needsSave = true
  let active: ActiveGame | undefined
  let lastTime = clock()
  let lastTick = steady()

  function monthData(key: string) {
    return history.months[key] ??= blankMonth()
  }

  function flush() {
    if (!needsSave) return
    const old = Object.keys(history.months).sort().slice(0, -MAX_MONTHS)
    for (const month of old) delete history.months[month]
    try {
      writeJsonAtomicSync(file, history)
      needsSave = false
    } catch (error) { console.warn('[Wrapped] Could not save the monthly index', error) }
  }

  function checkpoint(now = clock()) {
    const monotonic = steady()
    const elapsed = Math.floor(Math.max(0, Math.min(now - lastTime, monotonic - lastTick, 3 * CHECKPOINT_MS)))
    lastTime = now
    lastTick = monotonic
    if (suspended || elapsed === 0 || (!visible && !active)) return

    // Split sessions at local midnight so a game can contribute to two months.
    let cursor = now - elapsed
    while (cursor < now) {
      const day = new Date(cursor)
      const month = wrappedMonth(cursor)
      const end = Math.min(now, new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime())
      const duration = end - cursor
      if (duration <= 0) break
      const record = monthData(month)
      if (visible) record.openMs += duration
      if (active) {
        const dayOfMonth = day.getDate()
        if (!record.days.includes(dayOfMonth)) record.days.push(dayOfMonth)
        const index = dayOfMonth - 1
        record.dailyPlayMs[index] = (record.dailyPlayMs[index] || 0) + duration
        const { key } = active
        let game = record.games.find(row => row.name.toLowerCase() === key)
        if (!game && record.games.length < MAX_GAMES) {
          game = { name: active.name, playMs: 0, sessions: 0, longestMs: 0 }
          record.games.push(game)
        }
        if (game) {
          if (active.month !== month) {
            active.month = month
            active.monthMs = 0
            game.sessions++
          }
          active.monthMs += duration
          game.playMs += duration
          game.longestMs = Math.max(game.longestMs, active.monthMs)
        }
      }
      needsSave = true
      cursor = end
    }
  }

  function makeReport(month: string, originalClips: readonly number[]): WrappedReport {
    const row = history.months[month] || blankMonth()
    const days: WrappedDay[] = [...row.days].sort((a, b) => a - b).map(day => {
      const playMs = row.dailyPlayMs[day - 1]
      return playMs ? { day, playMs } : { day }
    })
    const recordedPlayMs = row.dailyPlayMs.reduce((sum, duration) => sum + (duration || 0), 0)
    const games = [...row.games].sort((a, b) => b.playMs - a.playMs || a.name.localeCompare(b.name))
    return {
      month,
      trackedFrom: Math.max(history.startedAt, wrappedMonthStart(month)),
      openMs: row.openMs,
      playMs: Math.max(recordedPlayMs, games.reduce((sum, game) => sum + game.playMs, 0)),
      clips: row.clips + originalClips.filter(time => time < history.startedAt && wrappedMonth(time) === month).length,
      activeDays: days.length,
      days,
      streakDays: longestWrappedStreak(days),
      sessions: games.reduce((sum, game) => sum + game.sessions, 0),
      longestMs: games.reduce((longest, game) => Math.max(longest, game.longestMs), 0),
      gamesPlayed: games.length,
      games: games.slice(0, 5),
    }
  }

  return {
    setVisible(value: boolean) {
      if (visible === value) return
      checkpoint()
      visible = value
    },
    setGame(value?: string) {
      const name = gameName(value)
      const key = name.toLowerCase()
      if (key === (active?.key || '')) return
      checkpoint()
      active = name ? { name, key, monthMs: 0 } : undefined
      flush()
    },
    setSuspended(value: boolean) {
      if (suspended === value) return
      checkpoint()
      suspended = value
      flush()
    },
    recordClip(when: number) {
      if (!Number.isFinite(when) || when < history.startedAt) return
      monthData(wrappedMonth(when)).clips++
      needsSave = true
      flush()
    },
    save() { checkpoint(); flush() },
    overview(originalClips: readonly number[]): WrappedOverview {
      const now = clock()
      checkpoint(now)
      const release = wrappedAvailability(now)
      if (!release.available) return { latest: null, pending: false, availableUntil: null }
      const previous = makeReport(release.month, originalClips)
      const latest = previous.openMs || previous.playMs || previous.clips ? previous : null
      return { latest, availableUntil: release.closesAt, pending: !!latest && history.seen !== latest.month }
    },
    markSeen(month: unknown) {
      const release = wrappedAvailability(clock())
      if (!release.available || month !== release.month || month === history.seen) return
      history.seen = release.month
      needsSave = true
      flush()
    },
  }
}

let tracker: ReturnType<typeof createWrappedTracker> | undefined

export function initWrappedTracking(readOriginalClips: () => readonly number[]) {
  tracker = createWrappedTracker(path.join(app.getPath('userData'), 'wrapped-history.json'))
  const timer = setInterval(() => tracker?.save(), CHECKPOINT_MS)
  timer.unref()
  app.once('will-quit', () => { clearInterval(timer); tracker?.save() })
  ipcMain.handle('wrapped:get', () => tracker?.overview(wrappedAvailability(Date.now()).available ? readOriginalClips() : []))
  ipcMain.handle('wrapped:seen', (_, month: unknown) => tracker?.markSeen(month))
  return tracker
}

export function recordWrappedClip(when: number) {
  tracker?.recordClip(when)
}
