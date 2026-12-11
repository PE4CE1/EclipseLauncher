import { execFile } from 'node:child_process'
import path from 'node:path'
import { samePetGame } from '../src/services/desktopPetIntent'

export type PetGameClose = { state: 'sent'; name: string } | { state: 'missing' | 'ambiguous' | 'unavailable' }

const closeGameWindow = `
$targets = ConvertFrom-Json $env:ECLIPSE_ORBIT_GAME_WINDOWS
$scanTime = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$env:ECLIPSE_ORBIT_GAME_SCAN).UtcDateTime
$session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
$windows = @(foreach ($target in $targets) {
  foreach ($process in (Get-Process -Id ([int[]]$target.pids) -ErrorAction SilentlyContinue)) {
    try {
      if ($process.SessionId -eq $session -and $process.ProcessName -ieq $target.processName -and
          $process.StartTime.ToUniversalTime() -le $scanTime -and $process.MainWindowHandle -ne 0) { $process }
    } catch { continue }
  }
})
if ($windows.Count -eq 0) { 'missing'; exit }
if ($windows.Count -gt 1) { 'ambiguous'; exit }
try {
  if ($windows[0].CloseMainWindow()) { 'sent' } else { 'unavailable' }
} catch { 'unavailable' }
`

export function closePetGameWindow(title: string, snapshot?: {
  scannedAt: number
  games: readonly { name: string; exe: string; pids: readonly number[] }[]
}): Promise<PetGameClose> {
  if (process.platform !== 'win32') return Promise.resolve({ state: 'unavailable' })
  const matches = snapshot?.games.filter(game => samePetGame(title, game.name)) ?? []
  const targets = matches.flatMap(({ exe, pids }) => {
    if (!/^[^/\\:\x00-\x1f]+\.exe$/i.test(exe)) return []
    const ids = pids.filter(pid => Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff)
    return ids.length ? [{ processName: exe.slice(0, -4), pids: ids }] : []
  })
  if (!snapshot || !targets.length) return Promise.resolve({ state: 'missing' })

  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise(resolve => {
    // Recheck the executable and creation time in case Windows reused a PID after the scan.
    execFile(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', closeGameWindow], {
      windowsHide: true, timeout: 3500, maxBuffer: 16 * 1024,
      env: { ...process.env, ECLIPSE_ORBIT_GAME_WINDOWS: JSON.stringify(targets), ECLIPSE_ORBIT_GAME_SCAN: String(snapshot.scannedAt) },
    }, (error, output) => {
      const state = error ? 'unavailable' : output.trim()
      if (state === 'sent') resolve({ state, name: matches[0].name })
      else resolve({ state: state === 'missing' || state === 'ambiguous' ? state : 'unavailable' })
    })
  })
}
