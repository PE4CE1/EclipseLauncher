import { useId, useState } from 'react'
import { ChevronDown, Crosshair, Gamepad2, Monitor, RotateCcw, Scissors, SlidersHorizontal } from 'lucide-react'
import { useGameStore } from '../../store/gameStore'
import { CROSSHAIR_PRESETS } from '../../services/crosshairConfig'
import { gameProfileKey, gameReplayPresets, type GameProfile } from '../../services/gameProfiles'
import { persistAppSettings } from '../../services/settingsPersistence'
import { Select } from './Select'
import './game-profile-settings.css'

const emptyProfile: GameProfile = {}
const replayLengths = [15, 30, 45, 60, 90, 120, 180, 300, 600]

export function GameProfileSettings({ name, de }: { name: string; de: boolean }) {
  const key = gameProfileKey({ name })
  const profile = useGameStore(state => {
    const profiles = state.settings.gameProfiles
    return profiles && Object.prototype.hasOwnProperty.call(profiles, key) ? profiles[key] : emptyProfile
  })
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  const isCustomized = Object.keys(profile).length > 0
  const title = de ? 'Einstellungen für dieses Spiel' : 'Settings for this game'
  const inherit = de ? 'Globaler Standard' : 'Global default'
  if (!key || key.length > 200) return null

  function save<K extends keyof GameProfile>(field: K, value: GameProfile[K]) {
    const updated = { ...profile }
    if (value === undefined) delete updated[field]
    else updated[field] = value
    const profiles = { ...useGameStore.getState().settings.gameProfiles, [key]: updated }
    if (!Object.keys(updated).length) delete profiles[key]
    void persistAppSettings({ gameProfiles: profiles })
  }

  function reset() {
    const profiles = { ...useGameStore.getState().settings.gameProfiles }
    delete profiles[key]
    void persistAppSettings({ gameProfiles: profiles })
  }

  const toggleFields = [
    ['performance', 'Performance-Overlay', 'Performance overlay'],
    ['cps', 'Klickzähler', 'Clicks per second'],
    ['media', 'Medien-Overlay', 'Media overlay'],
  ] as const
  const toggleOptions = <>
    <option value="">{inherit}</option>
    <option value="on">{de ? 'An' : 'On'}</option>
    <option value="off">{de ? 'Aus' : 'Off'}</option>
  </>
  const toggleValue = (value?: boolean) => value === undefined ? '' : value ? 'on' : 'off'
  const toggleSetting = (value: string) => value === '' ? undefined : value === 'on'

  return <section className="launcher-card game-detail-panel game-profile-card" data-game-profile>
    <button className="game-profile-trigger" type="button" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(!expanded)}>
      <SlidersHorizontal size={17} aria-hidden />
      <span><strong>{title}</strong><small>{isCustomized ? (de ? 'Eigenes Profil' : 'Custom profile') : inherit}</small></span>
      <ChevronDown size={15} aria-hidden />
    </button>
    {expanded && <div id={panelId} className="game-profile-body">
      <div className="game-profile-group">
        <h3><Crosshair size={15} />Overlays</h3>
        <ProfileField label={de ? 'Fadenkreuz' : 'Crosshair'}>
          <Select aria-label={de ? 'Fadenkreuz' : 'Crosshair'} value={profile.crosshair ?? ''} onChange={event => save('crosshair', event.target.value || undefined)}>
            <option value="">{inherit}</option>
            <option value="off">{de ? 'Aus' : 'Off'}</option>
            <option value="current">{de ? 'Aktuelles Design einschalten' : 'Enable current design'}</option>
            {Object.entries(CROSSHAIR_PRESETS).map(([id, preset]) => <option key={id} value={id}>{de ? preset.labelDe : preset.label}</option>)}
          </Select>
        </ProfileField>
        {toggleFields.map(([field, german, english]) => <ProfileField key={field} label={de ? german : english}>
          <Select aria-label={de ? german : english} value={toggleValue(profile[field])} onChange={event => save(field, toggleSetting(event.target.value))}>{toggleOptions}</Select>
        </ProfileField>)}
        <ProfileField label={de ? 'Performance-Layout' : 'Performance layout'}>
          <Select aria-label={de ? 'Performance-Layout' : 'Performance layout'} value={profile.overlayLayout ?? ''} onChange={event => save('overlayLayout', (event.target.value || undefined) as GameProfile['overlayLayout'])}>
            <option value="">{inherit}</option>
            <option value="vertical">{de ? 'Untereinander' : 'Vertical'}</option>
            <option value="horizontal">{de ? 'Nebeneinander' : 'Horizontal'}</option>
          </Select>
        </ProfileField>
      </div>
      <div className="game-profile-group">
        <h3><Scissors size={15} />{de ? 'Aufnahme' : 'Recording'}</h3>
        <ProfileField label={de ? 'Replay-Länge' : 'Replay length'}>
          <Select aria-label={de ? 'Replay-Länge' : 'Replay length'} value={profile.replaySeconds ?? ''} onChange={event => save('replaySeconds', Number(event.target.value) || undefined)}>
            <option value="">{inherit}</option>
            {replayLengths.map(seconds => <option key={seconds} value={seconds}>{seconds >= 60 && seconds % 60 === 0 ? seconds / 60 + ' min' : seconds + ' s'}</option>)}
          </Select>
        </ProfileField>
        <ProfileField label={de ? 'Videoqualität' : 'Video quality'}>
          <Select aria-label={de ? 'Videoqualität' : 'Video quality'} value={profile.replayPreset ?? ''} onChange={event => save('replayPreset', (event.target.value || undefined) as GameProfile['replayPreset'])}>
            <option value="">{inherit}</option>
            {Object.entries(gameReplayPresets).map(([id, preset]) => <option key={id} value={id}>{preset.quality} · {preset.fps} FPS</option>)}
          </Select>
        </ProfileField>
        <ProfileField label={de ? 'Mikrofon' : 'Microphone'}>
          <Select aria-label={de ? 'Mikrofon' : 'Microphone'} value={toggleValue(profile.microphone)} onChange={event => save('microphone', toggleSetting(event.target.value))}>{toggleOptions}</Select>
        </ProfileField>
        <p><Gamepad2 size={13} aria-hidden />{de ? 'Gilt ab dem nächsten Start der Aufnahme.' : 'Applies the next time recording starts.'}</p>
        <h3><Monitor size={15} />Wallpaper</h3>
        <ProfileField label={de ? 'Während des Spielens' : 'While playing'}>
          <Select aria-label={de ? 'Wallpaper beim Spielen' : 'Wallpaper while playing'} value={profile.wallpaper ?? ''} onChange={event => save('wallpaper', (event.target.value || undefined) as GameProfile['wallpaper'])}>
            <option value="">{inherit}</option>
            <option value="pause">{de ? 'Pausieren' : 'Pause'}</option>
            <option value="hide">{de ? 'Ausblenden' : 'Hide'}</option>
            <option value="play">{de ? 'Weiter abspielen' : 'Keep playing'}</option>
          </Select>
        </ProfileField>
      </div>
      {isCustomized && <button className="game-profile-reset" type="button" onClick={reset}><RotateCcw size={13} />{de ? 'Auf globale Einstellungen zurücksetzen' : 'Reset to global settings'}</button>}
    </div>}
  </section>
}

function ProfileField({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="game-profile-field"><span>{label}</span>{children}</div>
}
