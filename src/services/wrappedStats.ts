export type WrappedGame = {
  name: string
  playMs: number
  sessions: number
  longestMs: number
  steamId?: number
}

export type WrappedDay = { day: number; playMs?: number }

export type WrappedReport = {
  month: string
  trackedFrom: number
  openMs: number
  playMs: number
  clips: number
  activeDays: number
  days: WrappedDay[]
  streakDays: number
  sessions: number
  longestMs: number
  gamesPlayed: number
  games: WrappedGame[]
}

export interface WrappedOverview {
  latest: WrappedReport | null
  availableUntil: number | null
  pending: boolean
}

export function wrappedAvailability(when: number) {
  const now = new Date(when)
  const closesAt = new Date(now.getFullYear(), now.getMonth(), 6).getTime()
  const available = when < closesAt
  return {
    month: previousWrappedMonth(when),
    available,
    closesAt,
    nextChange: available ? closesAt : new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime(),
  }
}

export function wrappedMonth(when: number): string {
  const local = new Date(when)
  return local.getFullYear() + '-' + String(local.getMonth() + 1).padStart(2, '0')
}

export function wrappedMonthStart(month: string): number {
  const [year, value] = month.split('-').map(Number)
  return new Date(year, value - 1, 1).getTime()
}

export function longestWrappedStreak(days: readonly WrappedDay[]): number {
  let best = 0, current = 0, last = -1
  for (const { day } of days) {
    current = day === last + 1 ? current + 1 : 1
    best = Math.max(best, current)
    last = day
  }
  return best
}

export function previousWrappedMonth(when: number): string {
  const date = new Date(when)
  return wrappedMonth(new Date(date.getFullYear(), date.getMonth() - 1, 1).getTime())
}
