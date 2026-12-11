import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, unlink, rmdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { EquicordAction, EquicordResult, EquicordStatus } from '../src/types/equicord'
import { findDiscordTargets } from './discordModState'
import { ipcMain } from './ipcSecurity'
import { downloadServiceFile } from './serviceDownload'

const repository = 'Equicord/Equilotl'
const supported = () => process.platform === 'win32' && (process.arch === 'x64' || process.arch === 'arm64')
type ReleaseAsset = { name?: unknown; browser_download_url?: unknown; digest?: unknown }

function getTarget() {
  const targets = findDiscordTargets()
  return targets.find(target => target.mod === 'equicord') ?? targets[0]
}

function getStatus(): EquicordStatus {
  if (!supported()) return { state: 'unsupported' }
  const target = getTarget()
  if (!target) return { state: 'discord-missing' }
  const { branch, mod } = target
  if (mod === 'equicord') return { state: 'installed', branch }
  if (mod === 'none') return { state: 'available', branch }
  return { state: 'conflict', branch, conflict: mod }
}

export function getEquilotlAsset(release: unknown, arch: string) {
  if (arch !== 'x64' && arch !== 'arm64') throw new Error('Unsupported installer architecture')
  if (!release || typeof release !== 'object') throw new Error('Invalid release data')
  const { tag_name: tag, assets } = release as { tag_name?: string; assets?: unknown[] }
  if (typeof tag !== 'string' || !/^v?\d+\.\d+\.\d+$/.test(tag) || !Array.isArray(assets)) throw new Error('Invalid release data')

  const names = arch === 'arm64' ? ['EquilotlCli-arm64.exe'] : ['EquilotlCli-x64.exe', 'EquilotlCli.exe']
  for (const name of names) {
    const url = `https://github.com/${repository}/releases/download/${tag}/${name}`
    const asset = assets.find((item): item is ReleaseAsset => !!item && typeof item === 'object' && 'name' in item && item.name === name)
    if (asset?.browser_download_url === url && typeof asset.digest === 'string' && /^sha256:[a-f0-9]{64}$/i.test(asset.digest)) {
      return { name, url, digest: asset.digest.slice(7).toLowerCase() }
    }
  }
  throw new Error('Official installer or SHA-256 digest is missing')
}

async function downloadInstaller(directory: string) {
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'EclipseLauncher' },
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`)
  const asset = getEquilotlAsset(await response.json(), process.arch)
  const filename = path.join(directory, 'EquilotlCli.exe')
  await downloadServiceFile(asset.url, filename)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filename)) hash.update(chunk)
  if (hash.digest('hex') !== asset.digest) throw new Error('Installer checksum mismatch')
  return filename
}

function runInstaller(filename: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(filename, args, { windowsHide: true, stdio: 'ignore', timeout: 180_000, cwd: path.dirname(filename) })
    child.once('error', reject)
    child.once('close', code => code === 0 ? resolve() : reject(new Error(`Equilotl exited with code ${code}`)))
  })
}

async function changeEquicord(action: EquicordAction): Promise<EquicordResult> {
  const target = supported() ? getTarget() : undefined
  if (!target || target.mod !== (action === 'install' ? 'none' : 'equicord')) return { success: false, error: 'invalid-state' }

  let directory: string | undefined
  let phase: 'installer-download' | 'installer-failed' = 'installer-download'
  try {
    directory = await mkdtemp(path.join(os.tmpdir(), 'eclipse-equilotl-'))
    const filename = await downloadInstaller(directory)
    const current = getTarget()
    if (current?.resources !== target.resources || current?.mod !== target.mod) return { success: false, error: 'discord-changed' }

    phase = 'installer-failed'
    // Equilotl's install path refreshes stale builds and propagates download and patch errors.
    await runInstaller(filename, [action === 'uninstall' ? '-uninstall' : '-install', '-branch', target.branch])
    const updated = findDiscordTargets().find(candidate => candidate.branch === target.branch)
    if (updated?.resources !== target.resources) return { success: false, error: 'discord-changed' }
    if (action === 'uninstall' ? updated.mod === 'equicord' || updated.mod === 'other' : updated.mod !== 'equicord') {
      return { success: false, error: 'installer-failed' }
    }
    return { success: true }
  } catch (error) {
    console.warn('[Equicord]', phase, error)
    return { success: false, error: phase }
  } finally {
    if (directory) {
      await unlink(path.join(directory, 'EquilotlCli.exe')).catch(() => {})
      await rmdir(directory).catch(() => {})
    }
  }
}

export function initEquicordIPC() {
  ipcMain.handle('equicord:get-status', getStatus)
  for (const action of ['install', 'repair', 'uninstall'] as const) {
    ipcMain.handle(`equicord:${action}`, () => changeEquicord(action))
  }
}
