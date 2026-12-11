import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { normalizeBuiltinTheme, type BuiltinTheme, type CustomTheme } from '../types/theme'

interface ThemeState {
  installedThemes: CustomTheme[]
  activeThemeId: string | null
  builtinTheme: BuiltinTheme
  installTheme: (theme: CustomTheme) => void
  refreshThemeCss: (id: string, previousCss: string, css: string, details?: Pick<CustomTheme, 'accentColor' | 'description'>) => void
  selectBuiltinTheme: (id: BuiltinTheme) => void
  deleteTheme: (themeId: string) => void
  toggleTheme: (themeId: string) => void
  getActiveTheme: () => CustomTheme | undefined
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      installedThemes: [],
      activeThemeId: null,
      builtinTheme: 'orange',

      selectBuiltinTheme: (id) => set({ builtinTheme: normalizeBuiltinTheme(id), activeThemeId: null }),

      refreshThemeCss: (id, previousCss, css, details) => {
        if (!css) return
        const state = get()
        const entry = state.installedThemes.find(theme => theme.id === id && theme.css === previousCss)
        if (!entry || (css === previousCss &&
          (!details || (entry.accentColor === details.accentColor && entry.description === details.description)))) return
        set({ installedThemes: state.installedThemes.map(theme => theme === entry ? { ...theme, ...details, css } : theme) })
      },

      installTheme: (theme: CustomTheme) => {
        set((state) => {
          // Replace theme if already installed with same ID or name
          const existingIndex = state.installedThemes.findIndex(
            (t) => t.id === theme.id || t.name.toLowerCase() === theme.name.toLowerCase()
          )

          let updated: CustomTheme[]
          if (existingIndex >= 0) {
            updated = [...state.installedThemes]
            updated[existingIndex] = { ...theme, installedAt: Date.now() }
          } else {
            updated = [...state.installedThemes, { ...theme, installedAt: Date.now() }]
          }

          return {
            installedThemes: updated,
            activeThemeId: theme.id, // Auto-activate on import!
          }
        })
      },

      deleteTheme: (themeId: string) => {
        set((state) => ({
          installedThemes: state.installedThemes.filter((t) => t.id !== themeId),
          activeThemeId: state.activeThemeId === themeId ? null : state.activeThemeId,
        }))
      },

      toggleTheme: (themeId: string) => {
        set((state) => ({
          activeThemeId: state.activeThemeId === themeId ? null : themeId,
        }))
      },

      getActiveTheme: () => {
        const { installedThemes, activeThemeId } = get()
        return installedThemes.find((t) => t.id === activeThemeId)
      },
    }),
    {
      name: 'eclipse_themes_storage',
    }
  )
)
