export type PetLanguage = 'de' | 'en'
export type PetPose = 'idle' | 'curious' | 'happy' | 'wave' | 'thinking' | 'sad' | 'sleep' | 'stretch' | 'dance' | 'shuffle-dance' | 'wave-dance' | 'walk' | 'jump' | 'held' | 'land' | 'scan' | 'sit' | 'juggle' | 'firefly' | 'eclipse' | 'recharge' | 'star-trick' | 'ring-trick' | 'comet-trick' | 'hollow-purple' | 'wink' | 'salute' | 'peek' | 'heart' | 'portal-out' | 'portal-in'
export type PetView = 'home' | 'library' | 'clips' | 'settings' | 'profile' | 'downloads' | 'friends'
export interface PetReply { text: string; pose: PetPose; search?: string; dismiss?: boolean; duration?: number }
export type PetFolder = 'downloads' | 'desktop' | 'documents' | 'pictures' | 'music' | 'videos'
export type PetUtility = 'calculator' | 'notepad'
export interface PetPreferences { language: PetLanguage; roaming: boolean; localAnswers: boolean }
export interface PetMotion { pose: PetPose; direction: -1 | 1; gameTransition?: true }
export interface PetGame { name: string; target: string }
export type PetSurface = 'pet' | 'compose' | 'reply' | 'notice'
export interface PetLayout { petX: number; petY: number; composerY: number; replyY: number; replyHeight: number }
export interface PetLook { x: number; y: number }
export const PET_BROWSER_NAMES = {
  chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', brave: 'Brave', opera: 'Opera', vivaldi: 'Vivaldi',
  chromium: 'Chromium', waterfox: 'Waterfox', librewolf: 'LibreWolf', zen: 'Zen', arc: 'Arc',
} as const
export type PetBrowser = keyof typeof PET_BROWSER_NAMES

export interface DesktopPetAPI {
  preferences: () => Promise<PetPreferences>
  ask: (text: string) => Promise<PetReply>
  search: (text: string) => Promise<boolean>
  surface: (surface: PetSurface) => Promise<PetLayout | undefined>
  beginGrab: () => void
  endGrab: () => Promise<boolean>
  dock: () => Promise<void>
  rest: (sleeping: boolean) => void
  dismissHover: () => void
  reduceMotion: (reduced: boolean) => void
  onPreferences: (listener: (preferences: PetPreferences) => void) => () => void
  onMotion: (listener: (motion: PetMotion) => void) => () => void
  onNotice: (listener: (text: string) => void) => () => void
  onLook: (listener: (look: PetLook) => void) => () => void
  onLayout: (listener: (layout: PetLayout) => void) => () => void
  onHover: (listener: (hovered: boolean) => void) => () => void
}
