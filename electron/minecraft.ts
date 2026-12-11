import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { spawnExternalApplication } from './externalLaunch'
import type { GameCandidate } from './gameDetection'
import type { DiscoveredGame } from './nonSteamDiscovery'
import { getNonSteamGame } from '../src/services/nonSteamGames'

const startApps = {
  launcher: 'Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft',
  java: 'Microsoft.MinecraftJavaEdition_8wekyb3d8bbwe!Game',
  bedrock: 'Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game',
} as const
type MinecraftApp = keyof typeof startApps
const appOrder: readonly MinecraftApp[] = ['launcher', 'java', 'bedrock']
const minecraft = getNonSteamGame('minecraft')!
const javaExecutables = new Set(['java.exe', 'javaw.exe'])
export const isMinecraftJavaExecutable = (exe: string) => javaExecutables.has(exe)

function readWindowsOutput(command: string, args: string[], timeout: number): Promise<string | undefined> {
  return new Promise(resolve => execFile(command, args, { windowsHide: true, timeout, maxBuffer: 1024 * 1024 },
    (error, output) => resolve(error ? undefined : output)))
}

export function parseMinecraftJavaWindows(output: string, running?: ReadonlyMap<string, readonly number[]>): GameCandidate[] {
  const games: GameCandidate[] = []
  for (const line of output.split(/\r?\n/)) {
    const fields = [...line.matchAll(/"((?:[^"]|"")*)"/g)]
    const exe = fields[0]?.[1].toLowerCase() ?? ''
    const pid = Number(fields[1]?.[1])
    const title = fields[8]?.[1].trim() ?? ''
    // Vanilla and common mod loaders preserve the Minecraft version in the client title.
    if (!isMinecraftJavaExecutable(exe) || !Number.isSafeInteger(pid) || pid <= 0 ||
      !/^Minecraft(?:\*|:? Java Edition)?\s+v?(?:\d+\.\d+|\d{2}w\d{2}[a-z]|(?:beta|alpha|indev|infdev)\b)/i.test(title) ||
      (running && !running.get(exe)?.includes(pid))) continue
    games.push({ name: minecraft.name, exe, pid })
  }
  return games
}

export async function readMinecraftJavaWindows(running: ReadonlyMap<string, readonly number[]>): Promise<GameCandidate[] | undefined> {
  const outputs = await Promise.all([...javaExecutables].filter(exe => running.has(exe)).map(exe =>
    readWindowsOutput('tasklist.exe', ['/FI', `IMAGENAME eq ${exe}`, '/V', '/FO', 'CSV', '/NH'], 2500)))
  if (outputs.some(output => output === undefined)) return undefined
  return parseMinecraftJavaWindows(outputs.join('\n'), running)
}

async function installedStartApps() {
  const output = await readWindowsOutput(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', 'Get-StartApps | Select-Object -ExpandProperty AppID'], 4500)
  return new Set(output?.split(/\r?\n/).map(line => line.trim().toLowerCase()))
}

export async function discoverMinecraft(): Promise<DiscoveredGame[]> {
  if (process.platform !== 'win32') return []
  const apps = await installedStartApps()
  const app = appOrder.find(candidate => apps.has(startApps[candidate].toLowerCase()))
  const entry = { id: 'minecraft', name: minecraft.name, platform: 'custom' as const, iconUrl: minecraft.hero, installed: true }
  if (app) return [{ ...entry, installPath: '', launchUrl: `eclipse-game://minecraft/${app}` }]

  const directories = [...new Set([process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')])]
  for (const root of directories) {
    if (!root || !path.isAbsolute(root)) continue
    const installPath = path.join(root, 'Minecraft Launcher')
    const executable = path.join(installPath, 'MinecraftLauncher.exe')
    if (await stat(executable).then(info => info.isFile(), () => false)) return [{ ...entry, installPath, executable, launchUrl: executable }]
  }
  return []
}

export async function launchMinecraftGame(target: string): Promise<void> {
  const app = appOrder.find(candidate => target === `eclipse-game://minecraft/${candidate}`)
  if (!app) throw new Error('Unsupported Minecraft launch target')
  const installed = await installedStartApps()
  if (!installed.has(startApps[app].toLowerCase())) throw new Error('The Minecraft app is no longer installed')
  const explorer = path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe')
  const child = await spawnExternalApplication(explorer, [`shell:AppsFolder\\${startApps[app]}`], path.dirname(explorer))
  child.unref()
}
