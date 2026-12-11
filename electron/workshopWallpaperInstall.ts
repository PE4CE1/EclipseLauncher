import type { WorkshopWallpaperInstall } from '../src/types/wallpapers'
import { inspectWorkshopWallpaper, type WallpaperFiles } from './wallpaperLibrary'

const pollMs = 1800
const timeoutMs = 20 * 60_000
const libraryCacheMs = 30_000

export function createWorkshopWallpaperInstall(options: {
  steamLibraries(): Promise<string[]>
  open(url: string): Promise<void>
  register(files: WallpaperFiles): Promise<void>
  changed(): void
}) {
  const jobs = new Map<string, { progress: WorkshopWallpaperInstall; expires: number }>()
  const starting = new Map<string, Promise<WorkshopWallpaperInstall>>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let check: Promise<void> | undefined
  let roots: { until: number; read: Promise<string[]> } | undefined
  let closed = false
  const isPending = (progress: WorkshopWallpaperInstall) => progress.phase === 'waiting'
    || progress.phase === 'downloading' || progress.phase === 'steam-app-missing'
  const phaseOf = (result: { downloading: boolean; steamAppMissing: boolean }) => {
    if (result.downloading) return 'downloading'
    return result.steamAppMissing ? 'steam-app-missing' : 'waiting'
  }

  function libraries() {
    if (!roots || roots.until <= Date.now()) {
      roots = { until: Date.now() + libraryCacheMs, read: options.steamLibraries() }
    }
    return roots.read
  }

  function update(progress: WorkshopWallpaperInstall, expires = Date.now() + timeoutMs) {
    jobs.set(progress.id, { progress, expires })
    options.changed()
    return progress
  }

  async function complete(id: string, files: WallpaperFiles) {
    await options.register(files)
    return update({ id, phase: 'installed', wallpaper: files.item })
  }

  function schedule() {
    if (closed || timer) return
    const now = Date.now()
    const active = [...jobs.values()].filter(job => isPending(job.progress) && (job.progress.phase !== 'steam-app-missing' || job.expires > now))
    if (!active.length) return
    const delay = active.every(job => job.progress.phase === 'steam-app-missing') ? 5000 : pollMs
    timer = setTimeout(() => {
      timer = undefined
      void refresh()
    }, delay)
    timer.unref?.()
  }

  function refresh() {
    if (check) return check
    check = (async () => {
      const current = [...jobs.values()].filter(job => isPending(job.progress))
      if (!current.length || closed) return
      const folders = await libraries()
      for (const job of current) {
        const { id } = job.progress
        if (closed || jobs.get(id) !== job) continue
        const result = await inspectWorkshopWallpaper(folders, id)
        if (closed || jobs.get(id) !== job) continue
        if (result.wallpaper) {
          await complete(id, result.wallpaper)
        } else {
          const phase = phaseOf(result)
          const expires = job.progress.phase === 'steam-app-missing' && phase !== job.progress.phase ? Date.now() + timeoutMs : job.expires
          if (phase !== 'steam-app-missing' && Date.now() >= expires) update({ id, phase: 'timed-out' })
          else if (job.progress.phase !== phase) update({ id, phase }, expires)
        }
      }
    })().catch(() => { roots = undefined }).finally(() => { check = undefined; schedule() })
    return check
  }

  function install(id: unknown): Promise<WorkshopWallpaperInstall> {
    if (closed || typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id)) return Promise.reject(new Error('Invalid Wallpaper Engine Workshop item'))
    const inFlight = starting.get(id)
    if (inFlight) return inFlight
    const pending = jobs.get(id)?.progress
    if (pending?.phase === 'downloading') return Promise.resolve(pending)
    const work = (async () => {
      const result = await inspectWorkshopWallpaper(await libraries(), id)
      if (closed) throw new Error('Wallpaper service is closing')
      if (result.wallpaper) return complete(id, result.wallpaper)
      if (!result.downloading && !result.steamAppMissing) {
        try { await options.open('steam://url/CommunityFilePage/' + id) }
        catch { await options.open('https://steamcommunity.com/sharedfiles/filedetails/?id=' + id) }
      }
      // Opening the page only hands off to Steam. A completed local download is the success condition.
      if (closed) throw new Error('Wallpaper service is closing')
      const current = jobs.get(id)?.progress
      if (current !== pending && current?.phase === 'installed') return current
      const progress = update({ id, phase: phaseOf(result) })
      schedule()
      return progress
    })().finally(() => starting.delete(id))
    starting.set(id, work)
    return work
  }

  return {
    install, refresh,
    snapshot: () => [...jobs.values()].map(job => job.progress),
    pruneInstalled: (localIds: Set<string>) => {
      let changed = false
      for (const [id, job] of jobs) {
        if (job.progress.phase === 'installed' && !localIds.has(id)) changed = jobs.delete(id) || changed
      }
      if (changed) options.changed()
    },
    dispose: () => {
      closed = true
      if (timer) clearTimeout(timer)
    },
  }
}
