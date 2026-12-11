export type AirPlayResolution = '720p' | '1080p' | '4K'
export type AirPlayFrameRate = 30 | 60
export type AirPlayLatency = 'low' | 'synchronized'
export const AIRPLAY_TOOLBAR_HEIGHT = 40
export const AIRPLAY_TOOLBAR_BUTTON = { width: 28, gap: 2, rightPadding: 8 } as const
export const DEFAULT_AIRPLAY_VOLUME = 25
const volumePanelWidth = 48
export const AIRPLAY_VOLUME_PANEL = {
  width: volumePanelWidth, height: 128, radius: 8,
  // Center the cutout under the speaker, to the left of the four window controls.
  inset: AIRPLAY_TOOLBAR_BUTTON.rightPadding + 4 * (AIRPLAY_TOOLBAR_BUTTON.width + AIRPLAY_TOOLBAR_BUTTON.gap)
    + (AIRPLAY_TOOLBAR_BUTTON.width - volumePanelWidth) / 2,
} as const

export function isAirPlayVolume(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
}

export interface AirPlayQuality {
  resolution: AirPlayResolution
  maxFps: AirPlayFrameRate
  latency?: AirPlayLatency
}

export const DEFAULT_AIRPLAY_QUALITY: AirPlayQuality = { resolution: '1080p', maxFps: 60, latency: 'low' }

export const AIRPLAY_RESOLUTIONS = {
  '720p': [1280, 720],
  '1080p': [1920, 1080],
  '4K': [3840, 2160],
} as const

export function isAirPlayQuality(value: unknown): value is AirPlayQuality {
  if (!value || typeof value !== 'object') return false
  const quality = value as Partial<AirPlayQuality>
  return (quality.resolution === '720p' || quality.resolution === '1080p' || quality.resolution === '4K')
    && (quality.maxFps === 30 || quality.maxFps === 60)
    && (quality.latency === undefined || quality.latency === 'low' || quality.latency === 'synchronized')
}

export type AirPlayPlayerAction = 'fullscreen' | 'pin' | 'minimize' | 'close' | 'show' | 'toggle-mute'

export type AirPlayPhase = 'idle' | 'starting' | 'waiting' | 'pairing' | 'streaming' | 'stopping' | 'error'
export type AirPlayError = 'missing' | 'unsupported' | 'startup' | 'discovery' | 'network-port' | 'media' | 'exit'

export interface AirPlayStatus {
  availability: 'available' | 'missing' | 'unsupported'
  phase: AirPlayPhase
  receiverName: string
  quality: AirPlayQuality
  pairingCode?: string
  incoming?: { width: number; height: number; codec: 'H.264' | 'HEVC'; fps?: number }
  error?: AirPlayError
  player?: { fullScreen: boolean; alwaysOnTop: boolean; volume: number; muted: boolean }
}

export interface AirPlayApi {
  status(): Promise<AirPlayStatus>
  start(quality: AirPlayQuality): Promise<AirPlayStatus>
  stop(): Promise<AirPlayStatus>
  setVolume(value: number): Promise<number>
  showVolumePanel(open: boolean): Promise<void>
  player(action: AirPlayPlayerAction): Promise<AirPlayStatus>
  onStatus(callback: (status: AirPlayStatus) => void): () => void
}
