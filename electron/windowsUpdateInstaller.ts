import { promises as fs } from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { app } from 'electron'
import { spawnExternalApplication } from './externalLaunch'

export interface VerifiedWindowsUpdate {
  file: string
  version: string
  sha512: string
  requiresElevation: boolean
}

export class InvalidUpdateInstallerError extends Error {}

export async function launchWindowsUpdate(update: VerifiedWindowsUpdate, language: 'de' | 'en'): Promise<void> {
  // NSIS replaces the app files. The progress window and its working directory
  // must stay outside the installation so Windows can replace those files.
  const runtime = path.join(app.getPath('userData'), 'update-runtime')
  await fs.mkdir(runtime, { recursive: true })
  const helper = path.join(runtime, 'EclipseUpdate.exe')
  await fs.copyFile(path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'native', 'EclipseUpdate.exe'), helper)
  const attempt = await fs.mkdtemp(path.join(runtime, 'attempt-'))
  const signal = path.join(attempt, 'status')
  let committed = false
  try {
    const child = await spawnExternalApplication(helper, [
      attempt, String(process.pid), app.getPath('exe'), update.file, update.sha512, update.version, language, update.requiresElevation ? 'elevate' : 'user',
    ], runtime, true)
    let exited = false
    child.once('exit', () => { exited = true })
    child.unref()

    // Do not quit Eclipse until the independent window is visible and the
    // installer has been checked again. Without a commit, the helper exits.
    const deadline = Date.now() + 20_000
    while (!exited && Date.now() < deadline) {
      const status = await fs.readFile(signal, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
        return ''
      })
      if (status === 'invalid') throw new InvalidUpdateInstallerError('The downloaded installer is missing or has changed')
      if (status === 'failed') throw new Error('The update window could not open the installer')
      if (status === 'ready') {
        await fs.writeFile(path.join(attempt, 'install'), '', { flag: 'wx' })
        committed = true
        return
      }
      await delay(75)
    }
    // The helper may write its final status just before its exit event.
    if (await fs.readFile(signal, 'utf8').catch(() => '') === 'invalid') {
      throw new InvalidUpdateInstallerError('The downloaded installer is missing or has changed')
    }
    throw new Error('The update window did not become ready')
  } finally {
    if (!committed) {
      await fs.unlink(signal).catch(() => {})
      await fs.rmdir(attempt).catch(() => {})
    }
  }
}
