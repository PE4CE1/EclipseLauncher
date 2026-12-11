import type { NativeMicrophoneDevice } from './microphone'

export const voiceEffectPresets = { 'walkie-talkie': 0, female: 0.25, male: 0.5, baby: 1 } as const
export type VoiceEffect = 'original' | keyof typeof voiceEffectPresets
export type VoiceEffectError = 'unsupported' | 'equalizer-missing' | 'device-missing' | 'device-unconfigured' | 'effect-missing' | 'config-conflict' | 'access-denied' | 'clownfish-unreachable' | 'unavailable'

// Clownfish's Control API addresses the factory effects by numeric ID.
export const clownfishPresets = [
  { id: 1, name: 'Alien' }, { id: 2, name: 'Atari' }, { id: 3, name: 'Clone' },
  { id: 4, name: 'Mutation' }, { id: 5, name: 'Fast Mutation' }, { id: 6, name: 'Slow Mutation' },
  { id: 7, name: 'Male pitch' }, { id: 8, name: 'Female pitch' }, { id: 9, name: 'Helium pitch' },
  { id: 10, name: 'Baby pitch' }, { id: 11, name: 'Radio' }, { id: 12, name: 'Robot' },
  { id: 13, name: 'Custom pitch' }, { id: 14, name: 'Silence' },
] as const

export type ClownfishSelection = { id: 0 | typeof clownfishPresets[number]['id']; pitch?: number }
export type ClownfishAvailability = 'running' | 'not-running' | 'unsupported' | 'bridge-missing' | 'unreachable'
export interface ClownfishStatus {
  availability: ClownfishAvailability
  lastSelection?: ClownfishSelection
  error?: 'invalid-preset' | 'eclipse-effect' | 'restore-failed'
}

export interface VoiceEffectStatus {
  effect: VoiceEffect
  deviceId?: string
  updateAvailable?: boolean
  inputs: Array<NativeMicrophoneDevice & { equalizerReady: boolean }>
  error?: VoiceEffectError
}

export interface VoiceEffectsAPI {
  get: () => Promise<VoiceEffectStatus>
  set: (deviceId: string, effect: VoiceEffect) => Promise<VoiceEffectStatus>
  openDeviceSelector: () => Promise<boolean>
  getClownfish: () => Promise<ClownfishStatus>
  setClownfish: (selection: ClownfishSelection) => Promise<ClownfishStatus>
}
