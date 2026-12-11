import { app } from 'electron'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { ClownfishAvailability, ClownfishSelection } from '../src/types/voiceEffects'

type Result = { availability: 'running'; pid: number } | { availability: Exclude<ClownfishAvailability, 'running'> }

export function parseClownfishSelection(value: unknown): ClownfishSelection | undefined {
  if (!value || typeof value !== 'object') return
  const { id, pitch } = value as { id?: unknown; pitch?: unknown }
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > 14) return
  if (id === 13) {
    if (typeof pitch !== 'number' || !Number.isFinite(pitch) || pitch < -15 || pitch > 15) return
    return { id, pitch: Number(pitch.toFixed(2)) }
  }
  if (pitch !== undefined) return
  return { id: id as ClownfishSelection['id'] }
}

export async function controlClownfish(selection?: ClownfishSelection): Promise<Result> {
  if (process.platform !== 'win32') return { availability: 'unsupported' }
  const helper = path.join(app.getAppPath(), 'electron/native/EclipseClownfishControl.exe').replace(/([\\/])app\.asar([\\/])/i, '$1app.asar.unpacked$2')
  if (!fs.existsSync(helper)) return { availability: 'bridge-missing' }
  const args = selection ? ['set', String(selection.id)] : ['status']
  if (selection?.id === 13 && selection.pitch !== undefined) args.push(String(selection.pitch))
  return new Promise(resolve => execFile(helper, args, { windowsHide: true, timeout: 2500, maxBuffer: 4096, encoding: 'utf8' }, (error, stdout) => {
    if (error) {
      resolve({ availability: error.code === 2 ? 'not-running' : 'unreachable' })
      return
    }
    const pid = Number(stdout.trim())
    resolve(Number.isInteger(pid) && pid > 0 ? { availability: 'running', pid } : { availability: 'unreachable' })
  }))
}
