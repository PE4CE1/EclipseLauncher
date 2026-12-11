import { useId } from 'react'
import { Check, House, PanelLeft } from 'lucide-react'
import { persistAppSettings } from '../../services/settingsPersistence'
import { useGameStore } from '../../store/gameStore'
import { normalizeSidebarSelection, sidebarSelectionPresets } from '../../types/appearance'

export function SidebarSelectionSettings({ de }: { de: boolean }) {
  const heading = useId()
  const group = useId()
  const animationLabel = useId()
  const borderTraceLabel = useId()
  const selection = normalizeSidebarSelection(useGameStore(state => state.settings.sidebarSelection))

  return <section className="appearance-card appearance-setting sidebar-selection-card" aria-labelledby={heading}>
    <header className="appearance-setting-row">
      <span className="appearance-custom-icon"><PanelLeft size={16} aria-hidden="true" /></span>
      <div className="appearance-setting-copy">
        <h2 id={heading}>{de ? 'Sidebar-Auswahl' : 'Sidebar selection'}</h2>
        <small>{de ? 'Bestimmt, wie der aktive Menüpunkt hervorgehoben wird.' : 'Choose how the active page is highlighted.'}</small>
      </div>
    </header>
    <div className="sidebar-selection-controls">
      <fieldset className="sidebar-selection-presets">
        <legend className="appearance-screen-reader">{de ? 'Stil der Sidebar-Auswahl' : 'Sidebar selection style'}</legend>
        {sidebarSelectionPresets.map(option => {
          const selected = selection.preset === option.id
          return <label className="sidebar-selection-option" key={option.id} data-sidebar-selection={option.id}>
            <input className="appearance-screen-reader" type="radio" name={group} value={option.id} checked={selected}
              onChange={() => void persistAppSettings({ sidebarSelection: { ...selection, preset: option.id } })} />
            <span className="sidebar-selection-sample" aria-hidden="true"><House size={13} /><span>Home</span></span>
            <span className="sidebar-selection-name">{option[de ? 'de' : 'en']}{selected && <Check size={12} aria-hidden="true" />}</span>
          </label>
        })}
      </fieldset>
      <div className="sidebar-selection-animation appearance-interface-row">
        <span className="appearance-setting-copy">
          <strong id={animationLabel}>{de ? 'Auswahl animieren' : 'Animate selection'}</strong>
          <small>{de ? 'Lässt die Markierung beim Wechsel zwischen Seiten oder installierten Spielen gleiten.' : 'Slides the highlight when switching between pages or installed games.'}</small>
        </span>
        <button type="button" className="appearance-switch" role="switch" aria-labelledby={animationLabel}
          aria-checked={selection.animated}
          onClick={() => void persistAppSettings({ sidebarSelection: { ...selection, animated: !selection.animated } })}>
          <span />
        </button>
      </div>
      <div className="sidebar-selection-animation appearance-interface-row">
        <span className="appearance-setting-copy">
          <strong id={borderTraceLabel}>{de ? 'Animierte Umrandung' : 'Animated border'}</strong>
          <small>{de ? 'Ein Lichtakzent läuft langsam um den aktiven Eintrag.' : 'A light slowly circles the active item.'}</small>
        </span>
        <button type="button" className="appearance-switch" role="switch" aria-labelledby={borderTraceLabel}
          aria-checked={selection.animatedBorder}
          onClick={() => void persistAppSettings({ sidebarSelection: { ...selection, animatedBorder: !selection.animatedBorder } })}>
          <span />
        </button>
      </div>
    </div>
  </section>
}
