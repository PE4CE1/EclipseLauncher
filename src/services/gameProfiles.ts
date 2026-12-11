import type { AppSettings, ClipSettings } from '../types/game'
import { CROSSHAIR_PRESETS, normalizeCrosshair } from './crosshairConfig'
import { identifyCrosshairGame, resolveGameCrosshair } from './gameCrosshairs'
import { clipProfileDuration } from './clipProfiles'

export const gameReplayPresets = {
  low: { quality: '480p', fps: 30, bitrate: '1.5M' },
  standard: { quality: '720p', fps: 60, bitrate: '6M' },
  high: { quality: '1080p', fps: 60, bitrate: '10M' },
} as const satisfies Record<string, Partial<ClipSettings>>

export interface GameProfile {
  crosshair?: string
  performance?: boolean
  cps?: boolean
  media?: boolean
  overlayLayout?: 'horizontal' | 'vertical'
  replayPreset?: keyof typeof gameReplayPresets
  replaySeconds?: number
  microphone?: boolean
  wallpaper?: 'play' | 'pause' | 'hide'
}

export type GameProfiles = Record<string, GameProfile>
type GameIdentity = { name?: string; exeName?: string } | null | undefined

export function gameProfileKey(game: GameIdentity): string {
  const known = identifyCrosshairGame(game)
  const name = (game?.name ?? '').replace(/[®™©]/g, '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
  return known || (name === 'overwatch' ? 'overwatch 2' : name) || ''
}

function isPreset(value: unknown): value is string {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CROSSHAIR_PRESETS, value)
}

export function normalizeGameProfiles(value: unknown): GameProfiles {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const profiles: GameProfiles = Object.create(null)
  for (const [key, settings] of Object.entries(value).slice(0, 1000)) {
    if (!key || key.length > 200 || !settings || typeof settings !== 'object' || Array.isArray(settings)) continue
    const raw = settings as GameProfile
    const profile: GameProfile = {}
    if (raw.crosshair === 'off' || raw.crosshair === 'current' || isPreset(raw.crosshair)) profile.crosshair = raw.crosshair
    for (const field of ['performance', 'cps', 'media', 'microphone'] as const) {
      if (typeof raw[field] === 'boolean') profile[field] = raw[field]
    }
    if (raw.overlayLayout === 'horizontal' || raw.overlayLayout === 'vertical') profile.overlayLayout = raw.overlayLayout
    if (typeof raw.replayPreset === 'string' && Object.prototype.hasOwnProperty.call(gameReplayPresets, raw.replayPreset)) profile.replayPreset = raw.replayPreset
    if (typeof raw.replaySeconds === 'number' && Number.isInteger(raw.replaySeconds) && raw.replaySeconds >= 5 && raw.replaySeconds <= 600) profile.replaySeconds = raw.replaySeconds
    if (raw.wallpaper === 'play' || raw.wallpaper === 'pause' || raw.wallpaper === 'hide') profile.wallpaper = raw.wallpaper
    if (Object.keys(profile).length) profiles[key] = profile
  }
  return profiles
}

export function resolveGameProfile(profiles: GameProfiles | undefined, game: GameIdentity): GameProfile | undefined {
  const key = gameProfileKey(game)
  return key && profiles && Object.prototype.hasOwnProperty.call(profiles, key) ? profiles[key] : undefined
}

export function resolveProfileCrosshair(settings: Partial<AppSettings>, game: GameIdentity, profile?: GameProfile) {
  const original = resolveGameCrosshair(settings, game)
  if (profile?.crosshair === 'off') return { ...original, enabled: false }
  if (profile?.crosshair === 'current') return { ...original, enabled: true }
  if (isPreset(profile?.crosshair)) {
    return { enabled: true, config: normalizeCrosshair({ preset: profile.crosshair, color: original.config.color }) }
  }
  return original
}

export function resolveGameClipSettings(settings: ClipSettings, game: GameIdentity, profile?: GameProfile): ClipSettings {
  const preset = profile?.replayPreset
  return {
    ...settings,
    ...(preset ? gameReplayPresets[preset] : undefined),
    replayDurationSeconds: profile?.replaySeconds ?? clipProfileDuration(settings, game?.name),
    captureMic: profile?.microphone ?? settings.captureMic,
  }
}
