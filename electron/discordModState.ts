import path from 'node:path'
import type * as fs from 'node:fs'
// @ts-ignore Electron exposes the unmodified filesystem under this module name.
import * as rawFs from 'original-fs'

const disk: typeof fs = rawFs
const branches = [
  { branch: 'stable', folder: 'Discord' },
  { branch: 'canary', folder: 'DiscordCanary' },
  { branch: 'ptb', folder: 'DiscordPTB' },
] as const
export type DiscordBranch = typeof branches[number]['branch']
type DiscordMod = 'equicord' | 'vencord' | 'openasar' | 'other' | 'none'

function inspectLoader(filename: string): DiscordMod {
  const entry = disk.statSync(filename, { throwIfNoEntry: false })
  if (!entry) return 'none'
  const loader = entry.isDirectory() ? path.join(filename, 'index.js') : filename
  const info = disk.statSync(loader, { throwIfNoEntry: false })
  if (!info?.isFile() || info.size > 128 * 1024) return 'none'
  const contents = disk.readFileSync(loader, 'utf8').replace(/\\+/g, '/')
  if (/require\s*\(\s*(["'])[^\r\n]*?\/equicord\.asar\1\s*\)/i.test(contents)) return 'equicord'
  if (/require\s*\(\s*(["'])[^\r\n]*?\/vencord\/dist\/patcher\.js\1\s*\)/i.test(contents)) return 'vencord'
  return 'none'
}

export function inspectDiscordResources(resources: string): DiscordMod {
  try {
    const archive = path.join(resources, 'app.asar')
    const unpackedApp = path.join(resources, 'app')
    const backup = disk.existsSync(path.join(resources, '_app.asar'))
    const loader = inspectLoader(archive)
    if (backup && loader !== 'none') return loader
    if (disk.existsSync(path.join(resources, 'app.asar.backup')) || disk.existsSync(path.join(resources, '_app.asar.backup'))) return 'openasar'
    if (backup || loader !== 'none' || disk.existsSync(unpackedApp)) return 'other'
    return 'none'
  } catch {
    return 'other'
  }
}

export function findDiscordTargets(localAppData = process.env.LOCALAPPDATA, installer: 'equicord' | 'vencord' = 'equicord') {
  if (!localAppData || !path.isAbsolute(localAppData)) return []

  return branches.flatMap(({ branch, folder }) => {
    const root = path.join(localAppData, folder)
    try {
      const candidates = disk.readdirSync(root, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && (installer === 'vencord' ? entry.name.startsWith('app-') : /^app-\d+(?:\.\d+)*$/.test(entry.name)))
        .map(entry => ({ name: entry.name, resources: path.join(root, entry.name, 'resources') }))
        .filter(({ resources }) => installer === 'vencord'
          ? disk.existsSync(resources)
          : disk.existsSync(path.join(resources, 'app.asar')) || disk.existsSync(path.join(resources, '_app.asar')))
      // Vencord still sorts version folders as strings. Match the installer that will modify the directory.
      const target = candidates.sort((a, b) => installer === 'vencord'
        ? (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)
        : compareVersions(b.name, a.name))[0]
      return target ? [{ branch, resources: target.resources, mod: inspectDiscordResources(target.resources) }] : []
    } catch {
      return []
    }
  })
}

function compareVersions(a: string, b: string): number {
  const left = a.slice(4).split('.').map(Number)
  const right = b.slice(4).split('.').map(Number)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0)
    if (difference) return difference
  }
  return 0
}
