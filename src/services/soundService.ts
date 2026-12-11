import justMaybe from '../assets/notifications/just-maybe.ogg?url'
import meToo from '../assets/notifications/me-too.ogg?url'
import softMessage from '../assets/notifications/soft-message.wav?url'
import messagePop from '../assets/notifications/message-pop.wav?url'
import glassChime from '../assets/notifications/glass-chime.wav?url'
import softBell from '../assets/notifications/soft-bell.wav?url'

export type SoundPreset = { id: string; name: string; desc: string }
export const DEFAULT_NOTIFICATION_SOUND = 'just_maybe'
export const DEFAULT_CHAT_NOTIFICATION_SOUND = 'me_too'

const presets = [
  { id: DEFAULT_NOTIFICATION_SOUND, url: justMaybe, name: 'Just Maybe', en: 'Default for general notifications', de: 'Standard für allgemeine Benachrichtigungen' },
  { id: DEFAULT_CHAT_NOTIFICATION_SOUND, url: meToo, name: 'Me Too!', en: 'Default for friend messages', de: 'Standard für Nachrichten von Freunden' },
  { id: 'eclipse_calm', url: softMessage, name: 'Soft Message', en: 'A short, soft notification tone', de: 'Ein kurzer, sanfter Nachrichtenton' },
  { id: 'minimal_pop', url: messagePop, name: 'Message Pop', en: 'A quick, crisp pop', de: 'Ein kurzer, klarer Pop' },
  { id: 'cosmic_shimmer', url: glassChime, name: 'Glass Chime', en: 'A bright bell tone', de: 'Ein heller Glockenton' },
  { id: 'soft_velvet', url: softBell, name: 'Soft Bell', en: 'Two gentle bell notes', de: 'Zwei sanfte Glockentöne' },
]

const legacyPresets = new Map([
  ['arcade_chime', 'minimal_pop'],
  ['cyber_pulse', 'cosmic_shimmer'],
  ['birch_tap', 'minimal_pop'],
  ['copper_bell', 'soft_velvet'],
  ['paper_tap', 'eclipse_calm'],
])

export function getNotificationSoundPresetId(id = DEFAULT_NOTIFICATION_SOUND): string {
  if (id === 'silent') return id
  const resolved = legacyPresets.get(id) ?? id
  return presets.find(preset => preset.id === resolved)?.id ?? DEFAULT_NOTIFICATION_SOUND
}

export function getSoundPresets(lang: 'en' | 'de' = 'en'): SoundPreset[] {
  return [
    ...presets.map(preset => ({ id: preset.id, name: preset.name, desc: preset[lang] })),
    { id: 'silent', name: lang === 'de' ? 'Stumm' : 'Silent', desc: lang === 'de' ? 'Kein Ton' : 'No sound' },
  ]
}

export const SOUND_PRESETS = getSoundPresets('en')
let cue: HTMLAudioElement | undefined
let cueUrl: string | undefined

export function getNotificationVolume(volume?: number): number {
  return typeof volume === 'number' && Number.isFinite(volume) ? Math.max(0, Math.min(100, Math.round(volume))) : 100
}

export function playNotificationSound(presetId?: string, volume?: number): void {
  const selected = getNotificationSoundPresetId(presetId)
  const level = getNotificationVolume(volume)
  if (selected === 'silent' || level === 0 || typeof Audio === 'undefined') return
  const url = presets.find(preset => preset.id === selected)?.url ?? justMaybe
  try {
    // Reuse a single player. Repeated previews do not stack or keep other sounds decoded.
    cue ??= new Audio()
    cue.pause()
    if (cueUrl !== url) { cue.src = url; cueUrl = url }
    cue.volume = level / 100
    cue.currentTime = 0
    void cue.play().catch(() => {})
  } catch { /* Audio may be unavailable while the window is closing. */ }
}

export function playNotificationChime(presetId?: string) {
  playNotificationSound(presetId)
}

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext
    if (AudioContextClass) {
      audioCtx = new AudioContextClass()
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {})
  }
  return audioCtx
}

/**
 * Play a subtle tactile click sound
 */
export function playTactileClick() {
  try {
    const ctx = getAudioContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(280, now)
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.03)
    gain.gain.setValueAtTime(0.02, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.03)
  } catch (e) {}
}

/**
 * Play a warm game launch cue
 */
export function playLaunchCue() {
  try {
    const ctx = getAudioContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(220.0, now)
    osc.frequency.exponentialRampToValueAtTime(329.63, now + 0.2)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.05)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.5)
  } catch (e) {}
}
