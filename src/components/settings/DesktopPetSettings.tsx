import { useId, useState } from 'react'
import { ChevronDown, LocateFixed } from 'lucide-react'
import { PetCharacter } from '../../pet/PetCharacter'
import { useGameStore } from '../../store/gameStore'
import { persistAppSettings } from '../../services/settingsPersistence'
import type { PetPose } from '../../types/desktopPet'
import { SmoothCollapse } from '../shared/SmoothCollapse'

type PetSetting = 'petEnabled' | 'petAlwaysOnTop' | 'petHideWhileGaming' | 'petRoam' | 'petLocalAnswers'
const poses = ['curious', 'wave', 'happy', 'dance', 'stretch'] as const satisfies readonly PetPose[]

export function DesktopPetSettings() {
  const settings = useGameStore(state => state.settings)
  const [preview, setPreview] = useState(-1)
  const [open, setOpen] = useState(false)
  const titleId = useId(), panelId = useId()
  const de = settings.language === 'de'
  const enabled = settings.petEnabled === true
  const alwaysOnTopLabel = de ? 'Immer im Vordergrund' : 'Always on top'
  const hideWhileGamingLabel = de ? 'Beim Spielen ausblenden' : 'Hide while gaming'
  const api = window.electronAPI?.desktopPet
  const toggle = (key: PetSetting, label: string, disabled = false) => {
    const checked = key === 'petAlwaysOnTop' ? settings[key] !== false : settings[key] === true
    return <button type="button" role="switch" aria-checked={checked} aria-label={label}
      disabled={disabled} onClick={() => { void persistAppSettings({ [key]: !checked }) }}
      className="appearance-switch">
      <span aria-hidden="true" />
    </button>
  }

  return <section className="appearance-card appearance-setting" aria-labelledby={titleId}>
    <div className="appearance-setting-row">
      <button type="button" onClick={() => setPreview(previous => (previous + 1) % poses.length)} aria-label={de ? 'Orbit animieren' : 'Animate Orbit'}
        className="appearance-custom-icon appearance-orbit-icon">
        <span><PetCharacter key={preview} pose={poses[preview] ?? 'curious'} /></span>
      </button>
      <button type="button" aria-label={de ? 'Orbit-Einstellungen' : 'Orbit settings'} aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen(value => !value)} className="appearance-setting-toggle">
        <span className="appearance-setting-copy">
          <strong id={titleId}>Orbit</strong>
          <small>{de ? 'Ein Eclipse-Pet für deinen Desktop.' : 'An Eclipse pet for your desktop.'}</small>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {toggle('petEnabled', de ? 'Orbit auf dem Desktop anzeigen' : 'Show Orbit on the desktop', !api)}
    </div>
    <div id={panelId}><SmoothCollapse open={open} className="mx-4 mb-4 divide-y divide-white/10 border-t border-white/10">
      <div className="flex items-center justify-between gap-4 py-3">
        <div className="space-y-1"><p className="text-xs font-medium text-white/90">{alwaysOnTopLabel}</p><p className="text-xs text-white/50">{de ? 'Orbit bleibt über anderen Fenstern sichtbar.' : 'Keep Orbit visible above other windows.'}</p></div>
        {toggle('petAlwaysOnTop', alwaysOnTopLabel, !api)}
      </div>
      <div className="flex items-center justify-between gap-4 py-3">
        <div className="space-y-1"><p className="text-xs font-medium text-white/90">{hideWhileGamingLabel}</p><p className="text-xs text-white/50">{de ? 'Orbit verschwindet beim Spielstart durch ein Portal und kommt nach dem Spiel zurück.' : 'Orbit leaves through a portal when you start a game and returns when you finish.'}</p></div>
        {toggle('petHideWhileGaming', hideWhileGamingLabel, !api)}
      </div>
      <div className="flex items-center justify-between gap-4 py-3">
        <div className="space-y-1"><p className="text-xs font-medium text-white/90">{de ? 'Frei bewegen' : 'Roam freely'}</p><p className="text-xs text-white/50">{de ? 'Orbit läuft zwischen angeschlossenen Monitoren. Im Chat und beim Schlafen bleibt er stehen.' : 'Orbit can travel between connected monitors. It stays put while chatting or sleeping.'}</p></div>
        {toggle('petRoam', de ? 'Frei bewegen' : 'Roam freely')}
      </div>
      <div className="flex items-center justify-between gap-4 py-3">
        <div className="space-y-1"><p className="text-xs font-medium text-white/90">{de ? 'Lokale KI-Antworten' : 'Local AI answers'}</p><p className="text-xs leading-relaxed text-white/50">{de ? 'Für allgemeine Fragen. Benötigt ein laufendes Ollama mit lokalem Chatmodell und zusätzliche Rechenleistung beim Antworten.' : 'For general questions. Requires Ollama running with a local chat model and uses extra resources while answering.'}</p></div>
        {toggle('petLocalAnswers', de ? 'Lokale KI-Antworten' : 'Local AI answers')}
      </div>
      <div className="pt-3">
        <button type="button" disabled={!enabled || !api} onClick={() => { void api?.dock().catch(() => {}) }} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/75 hover:bg-white/10 hover:text-white disabled:cursor-default disabled:opacity-40">
          <LocateFixed size={14} aria-hidden="true" />{de ? 'Zum Hauptmonitor holen' : 'Bring back to main monitor'}
        </button>
      </div>
    </SmoothCollapse></div>
  </section>
}
