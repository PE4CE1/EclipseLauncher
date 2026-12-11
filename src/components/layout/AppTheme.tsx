import { useEffect, useLayoutEffect } from 'react'
import { sendAppNotification } from '../../services/notificationService'
import { useGameStore } from '../../store/gameStore'
import { useThemeStore } from '../../store/themeStore'
import { useUIStore } from '../../store/uiStore'
import { normalizeBuiltinTheme, type CustomTheme } from '../../types/theme'
import catalog from '../../../themes/index.json'

const bundledThemes = import.meta.glob<string>('../../../themes/*.css', { query: '?raw', import: 'default' })
const normalizeName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

function catalogEntry(theme?: CustomTheme) {
  if (!theme) return
  return catalog.find(entry => entry.id === theme.id || (
    theme.id.startsWith('theme_') && normalizeName(entry.name) === normalizeName(theme.name)
    && (!theme.author || theme.author === 'Eclipse Community' || theme.author === entry.author)
  ))
}

function matchesCatalogCss(css: string, id: string): boolean {
  return css.trimStart().startsWith(`/* Eclipse Web Store Theme v2: ${id} */`)
}

function installTheme(theme: CustomTheme) {
  if (!theme?.css) return
  useThemeStore.getState().installTheme(theme)
  const de = useGameStore.getState().settings.language === 'de'
  void sendAppNotification({
    title: de ? 'Neues Theme installiert! 🎨' : 'New Theme Installed! 🎨',
    body: de
      ? `Das Theme "${theme.name}" wurde erfolgreich importiert und aktiviert!`
      : `Theme "${theme.name}" was successfully imported and activated!`,
    type: 'info',
  })
  useUIStore.getState().showNotification(de ? `Theme "${theme.name}" importiert & aktiviert! ✨` : `Theme "${theme.name}" imported & activated! ✨`, 'success')
}

export function AppTheme({ allowCustom }: { allowCustom: boolean }) {
  const builtin = useThemeStore(state => normalizeBuiltinTheme(state.builtinTheme))
  const custom = useThemeStore(state => allowCustom ? state.getActiveTheme() : undefined)
  const customId = custom?.id
  const official = catalogEntry(custom)
  const css = custom && (!official || matchesCatalogCss(custom.css, official.id)) ? custom.css : undefined

  useLayoutEffect(() => {
    const root = document.documentElement
    if (!css && builtin !== 'orange') root.dataset.eclipsePalette = builtin
    else delete root.dataset.eclipsePalette

    if (!css) return
    const style = document.createElement('style')
    style.id = 'eclipse-custom-theme-style'
    style.textContent = css
    document.head.appendChild(style)
    return () => style.remove()
  }, [builtin, css])

  useEffect(() => {
    if (allowCustom) return
    const sync = (event: StorageEvent) => {
      if (event.key === useThemeStore.persist.getOptions().name) void useThemeStore.persist.rehydrate()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [allowCustom])

  useEffect(() => {
    if (!allowCustom) return
    const api = window.electronAPI
    const unsubscribe = api?.onThemeInstallRequest?.(installTheme)
    void api?.getPendingTheme?.().then(theme => { if (theme) installTheme(theme) }).catch(() => {})
    return unsubscribe
  }, [allowCustom])

  useEffect(() => {
    if (!customId || !official) return
    const controller = new AbortController()
    const { id, file, url, accentColor, description } = official

    async function refresh() {
      const state = useThemeStore.getState()
      const active = state.getActiveTheme()
      if (!active || active.id !== customId) return
      if (import.meta.env.DEV || !matchesCatalogCss(active.css, id)) {
        const bundled = await bundledThemes[`../../../themes/${file}`]?.()
        if (controller.signal.aborted) return
        if (bundled) state.refreshThemeCss(active.id, active.css, bundled, { accentColor, description })
      }
      if (import.meta.env.DEV) return
      const current = useThemeStore.getState().getActiveTheme()
      if (!current || current.id !== customId) return
      const response = await fetch(url, { signal: controller.signal, cache: 'no-cache' })
      if (!response.ok) return
      const update = await response.text()
      if (!controller.signal.aborted && matchesCatalogCss(update, id)) {
        state.refreshThemeCss(current.id, current.css, update)
      }
    }

    void refresh().catch(() => {})
    return () => controller.abort()
  }, [customId, official])

  return null
}
