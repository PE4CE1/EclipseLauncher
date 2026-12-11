import { useId } from 'react'
import { Sun } from 'lucide-react'
import { persistAppSettings } from '../../services/settingsPersistence'
import { useGameStore } from '../../store/gameStore'

export function BackgroundLightingControl({ staticLighting = false }: { staticLighting?: boolean }) {
  const enabled = useGameStore(state => state.settings.backgroundLighting !== false)
  const de = useGameStore(state => state.settings.language === 'de')
  const descriptionId = useId()
  const label = de ? 'Hintergrundbeleuchtung' : 'Background lighting'
  const description = staticLighting
    ? de ? 'Dezente Beleuchtung in der gewählten Akzentfarbe.' : 'Subtle lighting in the selected accent color.'
    : de ? 'Beleuchtung in der gewählten Akzentfarbe. Im Hintergrund wird sie automatisch dunkler und pausiert.' : 'Lighting in the selected accent color. It dims and pauses when Eclipse is in the background.'

  return <div className="appearance-setting-row">
    <span className="appearance-custom-icon"><Sun size={16} aria-hidden="true" /></span>
    <div className="appearance-setting-copy">
      <h2>{label}</h2>
      <small id={descriptionId}>{description}</small>
    </div>
    <button
      id="settings-background-lighting"
      type="button"
      role="switch"
      aria-label={label}
      aria-describedby={descriptionId}
      aria-checked={enabled}
      onClick={() => { void persistAppSettings({ backgroundLighting: !enabled }) }}
      className="appearance-switch"
    >
      <span aria-hidden="true" />
    </button>
  </div>
}
