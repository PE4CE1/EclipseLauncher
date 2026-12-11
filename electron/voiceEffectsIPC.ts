import { app, shell } from 'electron'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { controlClownfish, parseClownfishSelection } from './clownfishVoice'
import { captureEndpointGuid, decodeEqualizerConfig, readVoiceConfig, updateVoiceConfig, VoiceConfigConflict } from './equalizerVoiceConfig'
import { ipcMain } from './ipcSecurity'
import { listNativeMicrophoneDevices } from './microphoneCapture'
import { voiceEffectPresets, type ClownfishSelection, type ClownfishStatus, type VoiceEffect, type VoiceEffectError, type VoiceEffectStatus } from '../src/types/voiceEffects'

const exec = promisify(execFile)
const equalizerKey = 'HKLM\\SOFTWARE\\EqualizerAPO'
let pending: Promise<unknown> = Promise.resolve()
let lastClownfish: { pid: number; selection: ClownfishSelection } | undefined

function serializeVoiceChange<T>(operation: () => Promise<T>) {
  const change = pending.then(operation)
  pending = change.catch(() => {})
  return change
}

function reportError(error: unknown): VoiceEffectError {
  if (error instanceof VoiceConfigConflict) return 'config-conflict'
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  return code === 'EACCES' || code === 'EPERM' || code === 'EBUSY' ? 'access-denied' : 'unavailable'
}

async function readRegistry(key: string) {
  const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
  try {
    const { stdout } = await exec(reg, ['query', key, '/reg:64'], { windowsHide: true, timeout: 3500, maxBuffer: 512 * 1024, encoding: 'utf8' })
    return stdout
  } catch { return '' }
}

async function findEqualizer() {
  const values = await readRegistry(equalizerKey)
  const directory = /^\s*ConfigPath\s+REG_SZ\s+([^\r\n]+)$/im.exec(values)?.[1].trim()
  const installPath = /^\s*InstallPath\s+REG_SZ\s+([^\r\n]+)$/im.exec(values)?.[1].trim()
  if (!directory || !path.isAbsolute(directory)) return undefined
  return { configFile: path.join(directory, 'config.txt'), installPath }
}

async function loadStatus() {
  const status: VoiceEffectStatus = { effect: 'original', inputs: [] }
  if (process.platform !== 'win32') return { status: { ...status, error: 'unsupported' as const } }
  const equalizer = await findEqualizer()
  if (!equalizer || !fs.existsSync(equalizer.configFile)) return { status: { ...status, error: 'equalizer-missing' as const } }
  try {
    const [microphones, registered] = await Promise.all([
      listNativeMicrophoneDevices().catch(() => ({ supported: false, inputs: [] })),
      readRegistry(`${equalizerKey}\\Child APOs`),
    ])
    const endpoints = new Set(registered.split(/\r?\n/).map(line => line.trim().split('\\').pop()?.toLowerCase()))
    status.inputs = microphones.inputs.map(input => ({ ...input, equalizerReady: endpoints.has(captureEndpointGuid(input.deviceId)) }))
    const bytes = fs.readFileSync(equalizer.configFile)
    if (bytes.length > 2 * 1024 * 1024) throw new VoiceConfigConflict()
    const { config, encode } = decodeEqualizerConfig(bytes)
    const { library, ...current } = readVoiceConfig(config)
    const update = library && bundledPlugin(equalizer.configFile)
    const updateAvailable = !!(library && update && path.normalize(library).toLowerCase() !== update.target.toLowerCase())
    return { status: { ...status, ...current, updateAvailable }, file: { ...equalizer, bytes, config, encode } }
  } catch (error) {
    return { status: { ...status, error: reportError(error) } }
  }
}

function bundledPlugin(configFile: string) {
  const bundled = path.join(app.getAppPath(), 'electron/native/EclipseVoiceEffects.dll').replace(/([\\/])app\.asar([\\/])/i, '$1app.asar.unpacked$2')
  if (!fs.existsSync(bundled)) return undefined
  const data = fs.readFileSync(bundled)
  const revision = createHash('sha256').update(data).digest('hex').slice(0, 16)
  return { target: path.join(path.dirname(configFile), `EclipseVoiceEffects-${revision}.dll`), data }
}

function stagePlugin(configFile: string) {
  const plugin = bundledPlugin(configFile)
  if (!plugin) return undefined
  const { target, data } = plugin
  try { fs.writeFileSync(target, data, { flag: 'wx' }) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    if (!fs.lstatSync(target).isFile() || !fs.readFileSync(target).equals(data)) throw new VoiceConfigConflict()
  }
  return target
}

function writeConfigRevision(configFile: string, expected: Buffer, next: Buffer) {
  const temporary = `${configFile}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(temporary, next, { flag: 'wx' })
    if (!fs.readFileSync(configFile).equals(expected)) throw new VoiceConfigConflict()
    fs.renameSync(temporary, configFile)
  } finally {
    try { fs.unlinkSync(temporary) } catch { /* The successful rename consumed the file. */ }
  }
}

async function setVoiceEffect(deviceId: string, effect: VoiceEffect): Promise<VoiceEffectStatus> {
  const { status, file } = await loadStatus()
  if (!file) return status
  if (effect !== 'original') {
    const endpoint = captureEndpointGuid(deviceId)
    const microphone = endpoint && status.inputs.find(input => captureEndpointGuid(input.deviceId) === endpoint)
    if (!microphone) return { ...status, error: 'device-missing' }
    if (!microphone.equalizerReady) return { ...status, error: 'device-unconfigured' }
  }
  try {
    const plugin = effect === 'original' ? '' : stagePlugin(file.configFile)
    if (plugin === undefined) return { ...status, error: 'effect-missing' }
    const next = updateVoiceConfig(file.config, effect, deviceId, plugin)
    if (next === file.config) return status
    writeConfigRevision(file.configFile, file.bytes, file.encode(next))
    return { ...status, effect, deviceId: effect === 'original' ? undefined : deviceId, updateAvailable: false }
  } catch (error) {
    return { ...status, error: reportError(error) }
  }
}

function rememberClownfish(pid: number, selection: ClownfishSelection): ClownfishStatus {
  lastClownfish = { pid, selection }
  return { availability: 'running', lastSelection: selection }
}

async function restoreClownfish(previous: NonNullable<typeof lastClownfish>) {
  const current = await controlClownfish()
  if (current.availability !== 'running' || current.pid !== previous.pid) return
  const restored = await controlClownfish(previous.selection)
  if (restored.availability === 'running' && restored.pid === previous.pid) rememberClownfish(restored.pid, previous.selection)
}

async function selectEclipseEffect(deviceId: string, effect: VoiceEffect) {
  const previous = lastClownfish
  if (effect === 'original' || !previous?.selection.id) return setVoiceEffect(deviceId, effect)

  const current = await controlClownfish()
  if (current.availability === 'not-running' || (current.availability === 'running' && current.pid !== previous.pid)) {
    lastClownfish = undefined
    return setVoiceEffect(deviceId, effect)
  }
  if (current.availability !== 'running') return { ...(await loadStatus()).status, error: 'clownfish-unreachable' as const }
  const cleared = await controlClownfish({ id: 0 })
  if (cleared.availability !== 'running') return { ...(await loadStatus()).status, error: 'clownfish-unreachable' as const }
  rememberClownfish(cleared.pid, { id: 0 })
  const updated = await setVoiceEffect(deviceId, effect)
  if (updated.error) await restoreClownfish(previous)
  return updated
}

async function getClownfishStatus(): Promise<ClownfishStatus> {
  const current = await controlClownfish()
  const selection = current.availability === 'running' && current.pid === lastClownfish?.pid ? lastClownfish.selection : undefined
  return { availability: current.availability, lastSelection: selection }
}

async function selectClownfishEffect(selection: ClownfishSelection): Promise<ClownfishStatus> {
  const current = await getClownfishStatus()
  if (current.availability !== 'running') return current
  const previous = selection.id ? await loadStatus() : undefined
  if (previous?.status.error && previous.status.error !== 'equalizer-missing') return { ...current, error: 'eclipse-effect' }
  const file = previous?.status.effect !== 'original' ? previous?.file : undefined
  let clearedBytes: Buffer | undefined
  if (file) {
    try {
      clearedBytes = file.encode(updateVoiceConfig(file.config, 'original', '', ''))
      writeConfigRevision(file.configFile, file.bytes, clearedBytes)
    } catch { return { ...current, error: 'eclipse-effect' } }
  }
  const result = await controlClownfish(selection)
  if (result.availability === 'running') return rememberClownfish(result.pid, selection)
  if (file && clearedBytes) {
    try { writeConfigRevision(file.configFile, clearedBytes, file.bytes) }
    catch { return { availability: result.availability, error: 'restore-failed' } }
  }
  return { ...current, availability: result.availability }
}

export function initVoiceEffectsIPC() {
  ipcMain.handle('voice-effects:get', async () => (await loadStatus()).status)
  ipcMain.handle('voice-effects:set', (_event, deviceId: unknown, effect: unknown) => {
    if (typeof deviceId !== 'string' || deviceId.length > 100 || typeof effect !== 'string' || (effect !== 'original' && !Object.prototype.hasOwnProperty.call(voiceEffectPresets, effect)))
      return { effect: 'original', inputs: [], error: 'unavailable' }
    return serializeVoiceChange(() => selectEclipseEffect(deviceId, effect as VoiceEffect))
  })
  ipcMain.handle('voice-effects:clownfish-status', getClownfishStatus)
  ipcMain.handle('voice-effects:clownfish-set', (_event, value: unknown) => {
    const selection = parseClownfishSelection(value)
    if (!selection) return { availability: 'unreachable', error: 'invalid-preset' }
    return serializeVoiceChange(() => selectClownfishEffect(selection))
  })
  ipcMain.handle('voice-effects:device-selector', async () => {
    if (process.platform !== 'win32') return false
    const equalizer = await findEqualizer()
    const folder = equalizer?.installPath
    if (!folder || !path.isAbsolute(folder)) return false
    const selector = path.join(folder, 'DeviceSelector.exe')
    return fs.existsSync(selector) && await shell.openPath(selector) === ''
  })
}
