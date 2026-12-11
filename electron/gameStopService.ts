import { execFile } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { parseProcessSnapshot } from './gameDetection'
import { isMinecraftJavaExecutable, readMinecraftJavaWindows } from './minecraft'

const readTaskList = () => new Promise<Map<string, number[]>>((resolve, reject) => {
  execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 2500, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
    if (error) { reject(error); return }
    const processes = parseProcessSnapshot(stdout)
    if (!processes.size) { reject(new Error('Process snapshot unavailable')); return }
    resolve(processes)
  })
})

const requestExit = (exe: string, pid: number, force: boolean) => new Promise<void>(resolve => {
  execFile('taskkill.exe', ['/FI', `IMAGENAME eq ${exe}`, '/PID', String(pid), '/T', ...(force ? ['/F'] : [])],
    { windowsHide: true, timeout: 2300 }, () => resolve())
})

export async function stopWindowsGame(executables: readonly string[], launching: boolean, io = {
  read: readTaskList, stop: requestExit, wait, now: Date.now,
}): Promise<void> {
  const names = [...new Set(executables)].filter(exe => /^[^/\\:*?"\x00-\x1f]+\.exe$/i.test(exe))
  if (!names.length) throw new Error('No verified game executable')
  const deadline = io.now() + 18_000
  const attempted = new Map<string, number>()
  let observed = !launching
  let quietSince: number | undefined
  while (io.now() < deadline) {
    const processes = await io.read().catch(() => undefined)
    if (processes?.size) {
      const verifiedJava = names.some(isMinecraftJavaExecutable) ? await readMinecraftJavaWindows(processes) : []
      const running = names.flatMap(exe => (processes.get(exe) || []).filter(pid => pid !== process.pid &&
        (!isMinecraftJavaExecutable(exe) || verifiedJava?.some(game => game.exe === exe && game.pid === pid))).map(pid => ({ exe, pid })))
      if (running.length) {
        observed = true
        quietSince = undefined
        const now = io.now()
        await Promise.all(running.slice(0, 16).map(({ exe, pid }) => {
          const key = `${exe}:${pid}`, last = attempted.get(key)
          if (last !== undefined && now - last < 1000) return
          attempted.set(key, now)
          return io.stop(exe, pid, last !== undefined)
        }))
      } else if (!verifiedJava) {
        quietSince = undefined
      } else if (observed) {
        quietSince ??= io.now()
        // Fresh, consecutive scans also catch a launcher handing off to a new PID.
        if (io.now() - quietSince >= 1000) return
      }
    } else quietSince = undefined
    await io.wait(390)
  }
  throw new Error(observed ? 'Windows could not confirm that the game exited' : 'The game has not started yet')
}
