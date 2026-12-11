import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { app } from 'electron'
import {
  AIRPLAY_RESOLUTIONS, AIRPLAY_TOOLBAR_HEIGHT, AIRPLAY_VOLUME_PANEL, DEFAULT_AIRPLAY_QUALITY, DEFAULT_AIRPLAY_VOLUME, isAirPlayQuality, isAirPlayVolume,
  type AirPlayError, type AirPlayQuality, type AirPlayStatus,
} from '../src/types/airPlay'

const receiverName = `Eclipse - ${hostname().replace(/[^a-z0-9-]/gi, '').slice(0, 22) || 'PC'}`
const executableName = 'uxplay.exe'
const runtimeDirectory = () => path.join(app.getAppPath(), 'electron', 'native', 'airplay', process.arch)
  .replace(/([\\/])app\.asar([\\/])/i, '$1app.asar.unpacked$2')
const mediaDirectory = 'gstreamer'
const scannerRelativePath = path.join('libexec', 'gstreamer-1.0', 'gst-plugin-scanner.exe')

export function airPlayArguments(quality: AirPlayQuality, pairingCode: string) {
  const [width, height] = AIRPLAY_RESOLUTIONS[quality.resolution]
  return [
    '-n', receiverName, '-nh', '-pin', pairingCode, '-p',
    '-rc', 'receiver-only.conf', '-reg', 'trusted-devices', '-key', 'identity-key',
    ...(quality.resolution === '4K' ? ['-h265'] : []),
    '-s', `${width}x${height}@${quality.maxFps}`, '-fps', String(quality.maxFps),
    '-vs', 'd3d11videosink', '-as', 'wasapisink', '-vsync',
    ...(quality.latency === 'synchronized' ? [] : ['no']),
  ]
}

type ReceiverEvent =
  | { type: 'ready' | 'streaming' | 'waiting' | 'closed' }
  | { type: 'pin'; code: string }
  | { type: 'format'; width: number; height: number; codec: 'H.264' | 'HEVC' }
  | { type: 'fps'; fps: number }
  | { type: 'error'; error: 'media' | 'discovery' | 'network-port' }

export function parseAirPlayTelemetry(line: string): ReceiverEvent | undefined {
  if (/^\*\*\* ERROR: Error (?:initialising socket \d{1,5}|listening to IPv[46] socket)$/.test(line)) {
    return { type: 'error', error: 'network-port' }
  }
  if (line.length > 80 || !line.startsWith('ECLIPSE_AIRPLAY ')) return
  const [, operation, first, second, third, extra] = line.split(' ')
  if (extra !== undefined) return
  if (first === undefined && (operation === 'ready' || operation === 'streaming' || operation === 'waiting' || operation === 'closed')) return { type: operation }
  if (operation === 'pin' && /^\d{4}$/.test(first) && second === undefined) return { type: 'pin', code: first }
  if (operation === 'error' && (first === 'discovery' || first === 'media') && second === undefined) return { type: 'error', error: first }
  if (operation === 'format' && (third === 'H.264' || third === 'HEVC') && /^\d{1,4}$/.test(first) && /^\d{1,4}$/.test(second)) {
    const width = Number(first), height = Number(second)
    if (width > 0 && height > 0 && width <= 8192 && height <= 8192) return { type: 'format', width, height, codec: third }
  }
  if (operation === 'fps' && /^\d{1,3}$/.test(first) && second === undefined && Number(first) <= 240) return { type: 'fps', fps: Number(first) }
}

interface RunningReceiver {
  child: ChildProcessByStdio<Writable, Readable, Readable>
  startupTimer?: ReturnType<typeof setTimeout>
  stopTimer?: ReturnType<typeof setTimeout>
  stopping: boolean
  error?: AirPlayError
}

export function createAirPlayReceiver(publish: (status: AirPlayStatus) => void) {
  const getAvailability = (): AirPlayStatus['availability'] => {
    if (process.platform !== 'win32' || process.arch !== 'x64') return 'unsupported'
    const directory = runtimeDirectory()
    return existsSync(path.join(directory, executableName)) && existsSync(path.join(directory, scannerRelativePath))
      ? 'available' : 'missing'
  }
  let status: AirPlayStatus = { availability: getAvailability(), phase: 'idle', receiverName, quality: DEFAULT_AIRPLAY_QUALITY }
  let session: RunningReceiver | undefined

  const set = (patch: Partial<AirPlayStatus>) => {
    status = { ...status, ...patch }
    publish(status)
    return status
  }
  const read = () => ({ ...status, availability: getAvailability() })

  const stopProcess = (active: RunningReceiver) => {
    clearTimeout(active.startupTimer)
    if (active.stopping) return
    active.stopping = true
    active.child.stdin.end()
    active.stopTimer = setTimeout(() => active.child.kill(), 3500)
    active.stopTimer.unref()
  }

  const fail = (active: RunningReceiver, error: AirPlayError) => {
    active.error = error
    set({ phase: 'error', error, pairingCode: undefined, incoming: undefined })
    stopProcess(active)
  }

  const start = (quality: unknown, hostWindow?: string, volume = DEFAULT_AIRPLAY_VOLUME) => {
    if (!isAirPlayQuality(quality) || session) return read()
    const availability = getAvailability()
    if (availability !== 'available') return set({ availability, phase: 'error', error: availability })
    const directory = runtimeDirectory()
    const profile = path.join(app.getPath('userData'), 'AirPlay')
    try {
      // iOS can close the initial request while the user is still entering its code.
      const pairingCode = String(randomInt(1, 10_000)).padStart(4, '0')
      mkdirSync(profile, { recursive: true })
      writeFileSync(path.join(profile, 'receiver-only.conf'), '')
      const child = spawn(path.join(directory, executableName), airPlayArguments(quality, pairingCode), {
        // The GUI binary needs its first Direct3D window to honor ShowWindow normally.
        cwd: profile, stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env, PATH: `${directory};${process.env.SystemRoot || 'C:\\Windows'}\\System32`,
          ECLIPSE_AIRPLAY_PIPE: '1',
          ECLIPSE_AIRPLAY_HOST: hostWindow,
          ECLIPSE_AIRPLAY_TOOLBAR: String(AIRPLAY_TOOLBAR_HEIGHT),
          ECLIPSE_AIRPLAY_VOLUME_PANEL: `${AIRPLAY_VOLUME_PANEL.width} ${AIRPLAY_VOLUME_PANEL.height} ${AIRPLAY_VOLUME_PANEL.inset} ${AIRPLAY_VOLUME_PANEL.radius}`,
          ECLIPSE_AIRPLAY_VOLUME: String(isAirPlayVolume(volume) ? volume : DEFAULT_AIRPLAY_VOLUME),
          ECLIPSE_AIRPLAY_LOW_LATENCY: quality.latency === 'synchronized' ? undefined : '1',
          GST_PLUGIN_PATH: '', GST_PLUGIN_PATH_1_0: '',
          GST_PLUGIN_SYSTEM_PATH: '', GST_PLUGIN_SYSTEM_PATH_1_0: path.join(directory, mediaDirectory),
          GST_PLUGIN_SCANNER: path.join(directory, scannerRelativePath),
          GST_REGISTRY_1_0: path.join(profile, 'gstreamer-registry.bin'),
        },
      })
      const active: RunningReceiver = { child, stopping: false }
      session = active
      child.stdin.on('error', () => {})
      // Forward typed events only. Device log strings never reach the renderer.
      child.stderr.resume()
      const output = createInterface({ input: child.stdout, crlfDelay: Infinity })
      output.on('line', line => {
        if (session !== active || active.stopping) return
        const event = parseAirPlayTelemetry(line)
        if (!event) return
        switch (event.type) {
          case 'ready':
            clearTimeout(active.startupTimer)
            if (status.phase === 'starting') set({ phase: 'waiting', pairingCode })
            break
          case 'pin':
            if (event.code === pairingCode && status.phase !== 'streaming') set({ phase: 'pairing', pairingCode })
            break
          case 'streaming': set({ phase: 'streaming', pairingCode: undefined }); break
          case 'waiting': set({ phase: 'waiting', pairingCode, incoming: undefined }); break
          case 'closed': stop(); break
          case 'format':
            set({ incoming: { width: event.width, height: event.height, codec: event.codec } })
            break
          case 'fps':
            if (status.incoming && status.phase === 'streaming' && status.incoming.fps !== event.fps) {
              set({ incoming: { ...status.incoming, fps: event.fps } })
            }
            break
          case 'error': fail(active, event.error); break
        }
      })
      active.startupTimer = setTimeout(() => fail(active, 'startup'), 18_000)
      active.startupTimer.unref()
      child.once('error', () => {
        if (session === active && !active.stopping) fail(active, 'startup')
      })
      child.once('close', (code, signal) => {
        clearTimeout(active.startupTimer)
        clearTimeout(active.stopTimer)
        output.close()
        if (session !== active) return
        session = undefined
        const error = active.error ?? (active.stopping ? undefined : status.phase === 'starting' ? 'startup' : 'exit')
        if (error === 'exit') console.warn('[AirPlay] Receiver exited', { phase: status.phase, code, signal })
        set({ phase: error ? 'error' : 'idle', error, pairingCode: undefined, incoming: undefined })
      })
      return set({ availability, phase: 'starting', quality, error: undefined, pairingCode: undefined, incoming: undefined })
    } catch {
      return set({ phase: 'error', error: 'startup' })
    }
  }

  const stop = () => {
    if (session) {
      if (!session.stopping) {
        set({ phase: 'stopping', pairingCode: undefined, incoming: undefined })
        stopProcess(session)
      }
      return status
    }
    return status.phase === 'idle' ? status : set({ phase: 'idle', error: undefined, pairingCode: undefined, incoming: undefined })
  }

  const layout = (visible: boolean) => {
    if (session && !session.stopping) session.child.stdin.write(visible ? 'layout\n' : 'hide\n')
  }

  const setVolume = (volume: number) => {
    if (session && !session.stopping && isAirPlayVolume(volume)) session.child.stdin.write('volume ' + volume + '\n')
  }

  const showVolumePanel = (open: boolean) => {
    if (session && !session.stopping) session.child.stdin.write(open ? 'volume-panel open\n' : 'volume-panel close\n')
  }

  return { read, canStart: () => !session, start, stop, layout, setVolume, showVolumePanel }
}
