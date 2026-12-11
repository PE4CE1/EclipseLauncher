import { execFile } from 'node:child_process'
import path from 'node:path'
import { PET_BROWSER_NAMES, type PetBrowser } from '../src/types/desktopPet'

export type PetBrowserClose =
  | { state: 'sent'; browser: PetBrowser }
  | { state: 'choose'; browsers: PetBrowser[] }
  | { state: 'missing' | 'unavailable' }

const script = `
$names = $env:ECLIPSE_ORBIT_BROWSERS.Split(',')
$target = $env:ECLIPSE_ORBIT_BROWSER
if ($target) {
  if ($names -notcontains $target) { 'unavailable'; exit }
  $names = @($target)
}
$session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
$windows = @(Get-Process -Name $names -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $session -and $_.MainWindowHandle -ne 0 })
$browsers = @($windows | ForEach-Object { $_.ProcessName.ToLowerInvariant() } | Sort-Object -Unique)
if ($browsers.Count -gt 1) { 'choose:' + ($browsers -join ','); exit }
if ($windows.Count -eq 0) { 'missing'; exit }
$window = $windows[0]
try {
  if ($window.CloseMainWindow()) { 'sent:' + $browsers[0] }
  else { 'unavailable' }
} catch { 'unavailable' }
`

function isBrowser(name: string): name is PetBrowser {
  return Object.prototype.hasOwnProperty.call(PET_BROWSER_NAMES, name)
}

export function closePetBrowserWindow(browser?: PetBrowser): Promise<PetBrowserClose> {
  if (process.platform !== 'win32' || (browser && !isBrowser(browser))) return Promise.resolve({ state: 'unavailable' })
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise(resolve => {
    // Only ask a window in the current Windows session to close. The browser
    // still handles its own tab confirmation and session recovery.
    execFile(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true, timeout: 3500, maxBuffer: 16 * 1024,
      env: { ...process.env, ECLIPSE_ORBIT_BROWSERS: Object.keys(PET_BROWSER_NAMES).join(','), ECLIPSE_ORBIT_BROWSER: browser ?? '' },
    }, (error, output) => {
      if (error) { resolve({ state: 'unavailable' }); return }
      const [state, names = ''] = output.trim().split(':', 2)
      const browsers = names.split(',').filter(isBrowser)
      if (state === 'sent' && browsers.length === 1) resolve({ state, browser: browsers[0] })
      else if (state === 'choose' && browsers.length > 1) resolve({ state, browsers })
      else resolve({ state: state === 'missing' ? 'missing' : 'unavailable' })
    })
  })
}
