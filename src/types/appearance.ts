export const uiScales = [90, 100, 110, 125] as const
export const motionPreferences = ['system', 'reduced', 'off'] as const
export const uiFonts = [
  { id: 'inter', name: 'Inter' },
  { id: 'segoe', name: 'Segoe UI' },
  { id: 'bahnschrift', name: 'Bahnschrift' },
  { id: 'verdana', name: 'Verdana' },
  { id: 'georgia', name: 'Georgia' },
] as const

export type UIScale = typeof uiScales[number]
export type MotionPreference = typeof motionPreferences[number]
export type UIFont = typeof uiFonts[number]['id']
export type FriendsPresentation = 'popup' | 'drawer'

export function normalizeFriendsPresentation(value: unknown): FriendsPresentation {
  return value === 'popup' ? 'popup' : 'drawer'
}

export const sidebarSelectionPresets = [
  { id: 'soft', de: 'Standard', en: 'Default' },
  { id: 'framed', de: 'Klassisch', en: 'Classic' },
  { id: 'theme', de: 'Akzent', en: 'Theme accent' },
  { id: 'outline', de: 'Kontur', en: 'Outline' },
  { id: 'minimal', de: 'Minimal', en: 'Minimal' },
] as const

type SidebarSelectionPreset = typeof sidebarSelectionPresets[number]['id']

export interface SidebarSelection {
  preset: SidebarSelectionPreset
  animated: boolean
  animatedBorder: boolean
}

export const defaultSidebarSelection: SidebarSelection = { preset: 'soft', animated: false, animatedBorder: false }

export function normalizeSidebarSelection(value: unknown): SidebarSelection {
  if (!value || typeof value !== 'object') return defaultSidebarSelection
  const { preset, animated, animatedBorder } = value as Partial<SidebarSelection>
  return {
    preset: sidebarSelectionPresets.find(option => option.id === preset)?.id ?? defaultSidebarSelection.preset,
    animated: animated === true,
    animatedBorder: animatedBorder === true,
  }
}

export function normalizeUIScale(value: unknown): UIScale {
  return uiScales.find(scale => scale === value) ?? 100
}

export function normalizeMotionPreference(value: unknown): MotionPreference {
  return motionPreferences.find(preference => preference === value) ?? 'system'
}

export function normalizeUIFont(value: unknown): UIFont {
  return uiFonts.find(font => font.id === value)?.id ?? 'inter'
}
