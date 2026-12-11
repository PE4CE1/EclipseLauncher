import { useId, useState } from 'react'
import { Check, ChevronDown, ExternalLink, LayoutPanelLeft, Paintbrush, Trash2 } from 'lucide-react'
import { useTranslation } from '../../hooks/useTranslation'
import { persistAppSettings } from '../../services/settingsPersistence'
import { useGameStore } from '../../store/gameStore'
import { useThemeStore } from '../../store/themeStore'
import { motionPreferences, normalizeFriendsPresentation, normalizeMotionPreference, normalizeUIFont, normalizeUIScale, uiFonts, uiScales } from '../../types/appearance'
import { BUILTIN_THEMES, normalizeBuiltinTheme } from '../../types/theme'
import { BackgroundLightingControl } from './BackgroundLightingControl'
import { DesktopPetSettings } from './DesktopPetSettings'
import { WallpaperSettings } from './WallpaperSettings'
import { SidebarSelectionSettings } from './SidebarSelectionSettings'
import { SmoothCollapse } from '../shared/SmoothCollapse'
import { Select } from '../shared/Select'
import './appearance-settings.css'

const themeStoreUrl = 'https://eclipselauncher.pages.dev/#/themes'

function openWebStore() {
  if (window.electronAPI?.openUrl) void window.electronAPI.openUrl(themeStoreUrl)
  else window.open(themeStoreUrl, '_blank', 'noopener,noreferrer')
}

export function AppearanceSettings({ staticLighting = false }: { staticLighting?: boolean }) {
  const { t, language } = useTranslation()
  const de = language === 'de'
  const group = useId()
  const customHeading = useId()
  const customPanel = useId()
  const layoutHeading = useId()
  const [customOpen, setCustomOpen] = useState(false)
  const builtin = useThemeStore(state => normalizeBuiltinTheme(state.builtinTheme))
  const active = useThemeStore(state => state.getActiveTheme()?.id)
  const installed = useThemeStore(state => state.installedThemes)
  const selectBuiltin = useThemeStore(state => state.selectBuiltinTheme)
  const toggleTheme = useThemeStore(state => state.toggleTheme)
  const deleteTheme = useThemeStore(state => state.deleteTheme)
  const scale = useGameStore(state => normalizeUIScale(state.settings.uiScale))
  const font = useGameStore(state => normalizeUIFont(state.settings.uiFont))
  const compact = useGameStore(state => state.settings.compactLayout === true)
  const motion = useGameStore(state => normalizeMotionPreference(state.settings.motionPreference))
  const friendsPresentation = useGameStore(state => normalizeFriendsPresentation(state.settings.friendsPresentation))
  const friendsLabel = de ? 'Freunde und Chat' : 'Friends and chat'
  const motionLabels = de
    ? { system: 'Wie Windows', reduced: 'Reduziert', off: 'Aus' }
    : { system: 'Follow Windows', reduced: 'Reduced', off: 'Off' }
  const motionDescriptions = de
    ? { system: 'Folgt der Windows-Einstellung für Animationseffekte.', reduced: 'Reduziert Bewegung in Menüs und Übergängen.', off: 'Überspringt Oberflächenanimationen.' }
    : { system: 'Follows the Windows animation effects setting.', reduced: 'Reduces motion in menus and transitions.', off: 'Skips interface animations.' }

  return <div className="appearance-settings">
    <fieldset className="appearance-card appearance-palettes">
      <legend className="appearance-screen-reader">{de ? 'Farbschema' : 'Color theme'}</legend>
      <h2>{de ? 'Farbschema' : 'Color theme'}</h2>
      <p className="appearance-description">{de ? 'Wähle die Farben für die Eclipse-Oberfläche.' : 'Choose the colors for the Eclipse interface.'}</p>
      <div className="appearance-swatches">
        {BUILTIN_THEMES.map(theme => {
          const selected = !active && builtin === theme.id
          return <label className="appearance-swatch" key={theme.id} data-theme-preview={theme.id} data-selected={selected || undefined}>
            <input className="appearance-screen-reader" type="radio" name={group} value={theme.id}
              checked={selected} onChange={() => selectBuiltin(theme.id)} />
            <span className="appearance-preview" aria-hidden="true">
              <span className="appearance-preview-toolbar"><i/><i/><i/></span>
              <span className="appearance-preview-sidebar"><i/><i/><i/></span>
              <span className="appearance-preview-content"><i/><i/><i/></span>
            </span>
            <span className="appearance-swatch-label">
              <span>{theme[de ? 'de' : 'en']}</span>
              {theme.id === 'orange' && <small>{de ? 'Standard' : 'Default'}</small>}
              {selected && <Check size={14} aria-hidden="true" />}
            </span>
          </label>
        })}
      </div>
    </fieldset>

    <section className="appearance-card appearance-setting" aria-labelledby={layoutHeading}>
      <header className="appearance-setting-row">
        <span className="appearance-custom-icon"><LayoutPanelLeft size={16} aria-hidden="true" /></span>
        <div className="appearance-setting-copy">
          <h2 id={layoutHeading}>{de ? 'Oberfläche' : 'Interface'}</h2>
          <small>{de ? 'Schrift, Größe, Abstände und Bewegung anpassen.' : 'Adjust typography, size, spacing and motion.'}</small>
        </div>
      </header>
      <div className="appearance-interface-options">
        <div className="appearance-interface-row">
          <span className="appearance-setting-copy">
            <strong>{de ? 'UI-Größe' : 'UI scale'}</strong>
            <small>{de ? 'Skaliert Texte und Bedienelemente im Launcher.' : 'Scales text and controls in the launcher.'}</small>
          </span>
          <Select aria-label={de ? 'UI-Größe' : 'UI scale'} value={scale}
            onChange={event => void persistAppSettings({ uiScale: normalizeUIScale(Number(event.target.value)) })}>
            {uiScales.map(value => <option key={value} value={value}>{value}%</option>)}
          </Select>
        </div>
        <div className="appearance-interface-row">
          <span className="appearance-setting-copy">
            <strong>{de ? 'Schriftart' : 'Font'}</strong>
            <small className="appearance-font-preview" data-eclipse-font={font}>
              {de ? 'Vorschau · Bibliothek · Ää 0123' : 'Preview · Library · Aa 0123'}
            </small>
          </span>
          <Select aria-label={de ? 'Schriftart' : 'Font'} value={font} menuClassName="appearance-font-menu"
            onChange={event => void persistAppSettings({ uiFont: normalizeUIFont(event.target.value) })}>
            {uiFonts.map(option => <option key={option.id} value={option.id} data-eclipse-font={option.id}>
              {option.id === 'inter' ? `${option.name} (${de ? 'Standard' : 'Default'})` : option.name}
            </option>)}
          </Select>
        </div>
        <div className="appearance-interface-row">
          <span className="appearance-setting-copy">
            <strong>{de ? 'Kompaktes Layout' : 'Compact layout'}</strong>
            <small>{de ? 'Schmalere Seitenleiste und engere Spielelisten.' : 'Narrower sidebar and denser game lists.'}</small>
          </span>
          <button type="button" className="appearance-switch" role="switch" aria-checked={compact}
            aria-label={de ? 'Kompaktes Layout' : 'Compact layout'}
            onClick={() => void persistAppSettings({ compactLayout: !compact })}><span /></button>
        </div>
        <div className="appearance-interface-row">
          <span className="appearance-setting-copy">
            <strong>{de ? 'Animationen' : 'Animations'}</strong>
            <small>{motionDescriptions[motion]}</small>
          </span>
          <Select aria-label={de ? 'Animationen' : 'Animations'} value={motion}
            onChange={event => void persistAppSettings({ motionPreference: normalizeMotionPreference(event.target.value) })}>
            {motionPreferences.map(value => <option key={value} value={value}>{motionLabels[value]}</option>)}
          </Select>
        </div>
        <div className="appearance-interface-row">
          <span className="appearance-setting-copy">
            <strong>{friendsLabel}</strong>
            <small>{de ? 'Wähle, wie sich das Freundemenü im Launcher öffnet.' : 'Choose how the friends menu opens in the launcher.'}</small>
          </span>
          <Select aria-label={friendsLabel} value={friendsPresentation}
            onChange={event => void persistAppSettings({ friendsPresentation: normalizeFriendsPresentation(event.target.value) })}>
            <option value="popup">{de ? 'Separates Fenster' : 'Separate window'}</option>
            <option value="drawer">{de ? 'Rechte Seitenleiste' : 'Right sidebar'}</option>
          </Select>
        </div>
      </div>
    </section>

    <SidebarSelectionSettings de={de} />

    <section className="appearance-card appearance-setting" aria-labelledby={customHeading}>
      <header className="appearance-setting-row">
        <span className="appearance-custom-icon"><Paintbrush size={16} aria-hidden="true" /></span>
        {installed.length > 0 ? <button className="appearance-setting-toggle" type="button" aria-expanded={customOpen} aria-controls={customPanel} onClick={() => setCustomOpen(value => !value)}>
          <span className="appearance-setting-copy">
            <strong id={customHeading}>{de ? 'Eigene Themes' : 'Custom themes'}</strong>
            <small>{de ? `${installed.length} installiert` : `${installed.length} installed`}</small>
          </span>
          <ChevronDown size={16} aria-hidden="true" />
        </button> : <div className="appearance-setting-copy">
          <h2 id={customHeading}>{de ? 'Eigene Themes' : 'Custom themes'}</h2>
          <small>{de ? 'Noch keine eigenen Themes installiert.' : 'No custom themes installed yet.'}</small>
        </div>}
        <button className="appearance-action" type="button" onClick={openWebStore}>
          <ExternalLink size={13} aria-hidden="true" />{t('webStore')}
        </button>
      </header>
      {installed.length > 0 && <div id={customPanel}><SmoothCollapse open={customOpen}><ul className="appearance-custom-list">
        {installed.map(theme => <li key={theme.id} className="appearance-custom-row" data-selected={active === theme.id || undefined}>
          <span className="appearance-custom-icon" style={{ color: theme.accentColor }}><Paintbrush size={16} aria-hidden="true" /></span>
          <div className="appearance-custom-copy">
            <strong>{theme.name}</strong>
            <span>{theme.author || 'Eclipse Community'}{theme.description && ` · ${theme.description}`}</span>
          </div>
          <button className="appearance-action" type="button" aria-pressed={active === theme.id} onClick={() => toggleTheme(theme.id)}
            title={active === theme.id ? (de ? 'Theme deaktivieren' : 'Disable theme') : undefined}>
            {active === theme.id ? <><Check size={13} aria-hidden="true" />{de ? 'Aktiv' : 'Active'}</> : (de ? 'Aktivieren' : 'Enable')}
          </button>
          <button className="appearance-action appearance-remove" type="button" onClick={() => deleteTheme(theme.id)}
            aria-label={de ? `${theme.name} löschen` : `Delete ${theme.name}`} title={de ? 'Theme löschen' : 'Delete theme'}>
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </li>)}
      </ul></SmoothCollapse></div>}
    </section>

    <section className="appearance-card appearance-setting">
      <BackgroundLightingControl staticLighting={staticLighting} />
    </section>
    <WallpaperSettings />
    <DesktopPetSettings />
  </div>
}
