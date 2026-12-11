import { DEFAULT_NOTIFICATION_SOUND } from '../src/services/soundService'
export { DEFAULT_CHAT_NOTIFICATION_SOUND, DEFAULT_NOTIFICATION_SOUND, getNotificationVolume } from '../src/services/soundService'

declare global { interface Window { __clipConfirmationSounds?: { at: number; preset: string }[] } }
export function playNotificationSound(preset = DEFAULT_NOTIFICATION_SOUND) {
  (window.__clipConfirmationSounds ??= []).push({ at: performance.now(), preset })
}
