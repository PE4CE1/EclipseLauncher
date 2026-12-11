export interface CustomTheme {
  id: string
  name: string
  author?: string
  version?: string
  description?: string
  accentColor?: string
  previewImage?: string
  css: string
  installedAt: number
}

export const BUILTIN_THEMES = [
  { id: 'orange', en: 'Orange', de: 'Orange' },
  { id: 'purple', en: 'Purple', de: 'Lila' },
  { id: 'green', en: 'Green', de: 'Grün' },
  { id: 'blue', en: 'Blue', de: 'Blau' },
] as const

export type BuiltinTheme = typeof BUILTIN_THEMES[number]['id']

export function normalizeBuiltinTheme(value: unknown): BuiltinTheme {
  return BUILTIN_THEMES.find(theme => theme.id === value)?.id ?? 'orange'
}
