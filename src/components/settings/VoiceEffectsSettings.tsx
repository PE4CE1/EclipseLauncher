import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AudioLines, Mic, Radio, RefreshCw, UserRound } from 'lucide-react'
import type { VoiceEffect, VoiceEffectError, VoiceEffectStatus } from '../../types/voiceEffects'
import { Select } from '../shared/Select'
import { ClownfishVoicePresets } from './ClownfishVoicePresets'

const queryKey = ['voice-effects'] as const
const optionIcons = { original: Mic, 'walkie-talkie': Radio, baby: AudioLines, female: UserRound, male: UserRound } as const
const empty: VoiceEffectStatus = { effect: 'original', inputs: [], error: 'unsupported' }

export function VoiceEffectsSettings({ de }: { de: boolean }) {
  const id = useId()
  const api = window.electronAPI?.voiceEffects
  const cache = useQueryClient()
  const [provider, setProvider] = useState<'eclipse' | 'clownfish'>('eclipse')
  const [picked, setPicked] = useState('')
  const [selectorError, setSelectorError] = useState(false)
  const query = useQuery({ queryKey, queryFn: () => api?.get() ?? Promise.resolve(empty), enabled: provider === 'eclipse', refetchOnWindowFocus: 'always', retry: false })
  const change = useMutation({
    mutationFn: ({ deviceId, effect }: { deviceId: string; effect: VoiceEffect }) => api?.set(deviceId, effect) ?? Promise.resolve(empty),
    onSuccess: async result => {
      await cache.cancelQueries({ queryKey })
      cache.setQueryData(queryKey, result)
      void cache.invalidateQueries({ queryKey: ['clownfish-voice'], refetchType: 'none' })
    },
  })
  const status = query.data
  const deviceId = picked || status?.deviceId || status?.inputs.find(input => input.default)?.deviceId || status?.inputs[0]?.deviceId || ''
  const mic = status?.inputs.find(input => input.deviceId === deviceId)
  const error: VoiceEffectError | undefined = status?.error || (query.isError || change.isError || selectorError ? 'unavailable' : undefined)
  const errors: Record<VoiceEffectError, string> = {
    unsupported: de ? 'Verfügbar in Eclipse für Windows.' : 'Available in Eclipse for Windows.',
    'equalizer-missing': de ? 'Installiere Equalizer APO und aktiviere es für dein Mikrofon.' : 'Install Equalizer APO and enable it for your microphone.',
    'device-missing': de ? 'Dieses Mikrofon ist gerade nicht verfügbar.' : 'This microphone is currently unavailable.',
    'device-unconfigured': de ? 'Aktiviere Equalizer APO für dieses Mikrofon.' : 'Enable Equalizer APO for this microphone.',
    'effect-missing': de ? 'Die Eclipse-Audioeffekte fehlen in diesem Build.' : 'The Eclipse voice effects are missing from this build.',
    'config-conflict': de ? 'Der Eclipse-Abschnitt in der Equalizer-APO-Konfiguration wurde verändert. Prüfe ihn im Konfigurationseditor.' : 'The Eclipse section in the Equalizer APO configuration was changed. Check it in the Configuration Editor.',
    'access-denied': de ? 'Windows hat das Speichern im Equalizer-APO-Ordner blockiert.' : 'Windows blocked saving in the Equalizer APO folder.',
    'clownfish-unreachable': de ? 'Der zuvor gewählte Clownfish-Effekt konnte nicht ausgeschaltet werden.' : 'The previously selected Clownfish effect could not be turned off.',
    unavailable: de ? 'Die Audioeffekte konnten gerade nicht aktualisiert werden.' : 'The voice effects could not be updated right now.',
  }
  const labels: Record<VoiceEffect, string> = {
    original: 'Original', 'walkie-talkie': 'Walkie-Talkie', baby: de ? 'Babystimme' : 'Baby voice',
    female: de ? 'Frauenstimme' : 'Female voice', male: de ? 'Männerstimme' : 'Male voice',
  }
  const busy = query.isPending || change.isPending
  const hasEqualizer = status && error !== 'equalizer-missing' && error !== 'unsupported'
  const activeDevice = status?.deviceId
  const activeMic = status?.inputs.find(input => input.deviceId === status.deviceId)?.label
  const setEffect = (effect: VoiceEffect) => { setSelectorError(false); change.mutate({ deviceId, effect }) }

  return <section className="settings-glass-card rounded-xl border border-white/10 p-5" aria-labelledby={`${id}-title`} data-voice-effects>
    <div className="flex items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-[var(--eclipse-accent)]" aria-hidden="true"><AudioLines size={17} /></span>
      <div className="min-w-0 flex-1">
        <h2 id={`${id}-title`} className="text-sm font-semibold text-white">{de ? 'Stimmenverzerrer' : 'Voice changer'}</h2>
        <p className="mt-1 text-xs leading-relaxed text-white/55">{provider === 'eclipse'
          ? (de ? 'Eclipse-Effekte über Equalizer APO.' : 'Eclipse effects through Equalizer APO.')
          : (de ? 'Original-Presets aus der Clownfish-App.' : 'Original presets from the Clownfish app.')}</p>
      </div>
      {provider === 'eclipse' && <button type="button" className="game-quick-link" aria-label={de ? 'Mikrofone aktualisieren' : 'Refresh microphones'}
        disabled={busy || query.isFetching} onClick={() => { setSelectorError(false); void query.refetch() }}><RefreshCw size={14} /></button>}
    </div>
    <div role="group" aria-label={de ? 'Effektquelle' : 'Effect source'} className="mt-4 inline-flex gap-1 rounded-lg border border-white/[0.09] bg-black/20 p-1">
      {(['eclipse', 'clownfish'] as const).map(source => <button type="button" key={source} data-voice-source={source} aria-pressed={provider === source}
        onClick={() => setProvider(source)} className="rounded-md px-3 py-1.5 text-xs text-white/65 transition-colors hover:text-white aria-pressed:bg-white/[0.09] aria-pressed:text-white">
        {source === 'eclipse' ? 'Eclipse' : 'Clownfish'}
      </button>)}
    </div>
    {provider === 'clownfish' ? <ClownfishVoicePresets de={de} /> : query.isPending ? <p className="mt-4 text-xs text-white/55" role="status">{de ? 'Mikrofone werden geladen …' : 'Loading microphones…'}</p> : <>
      {hasEqualizer && <div className="mt-4 space-y-3 border-t border-white/[0.07] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="text-xs text-white/75" htmlFor={`${id}-mic`}>{de ? 'Mikrofon' : 'Microphone'}</label>
          <Select id={`${id}-mic`} value={mic ? deviceId : ''} disabled={busy || !status.inputs.length} className="min-w-48 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs"
            onChange={event => setPicked(event.currentTarget.value)}>
            {!mic && <option value="" disabled>{de ? 'Kein Mikrofon ausgewählt' : 'No microphone selected'}</option>}
            {status.inputs.map(input => <option key={input.deviceId} value={input.deviceId}>{input.label}{input.default ? (de ? ' · Windows-Standard' : ' · Windows default') : ''}</option>)}
          </Select>
        </div>
        <div role="group" aria-label={de ? 'Stimmeffekt' : 'Voice effect'} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,120px),1fr))] gap-2">
          {(Object.keys(optionIcons) as VoiceEffect[]).map(effect => {
            const Icon = optionIcons[effect]
            const current = status.effect === effect && (effect === 'original' || status.deviceId === deviceId)
            return <button type="button" key={effect} aria-pressed={current} data-voice-effect={effect}
              disabled={busy || current || (effect !== 'original' && !mic?.equalizerReady)} onClick={() => setEffect(effect)}
              className={`flex min-h-10 items-center gap-2 rounded-lg border px-3 text-left text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--eclipse-accent)] ${current ? 'border-[var(--eclipse-accent)] bg-white/[0.065] text-white' : 'border-white/[0.09] bg-white/[0.025] text-white/65 enabled:hover:bg-white/[0.065] disabled:opacity-45'}`}>
              <Icon size={15} aria-hidden="true" />{labels[effect]}
            </button>
          })}
        </div>
        {mic && !mic.equalizerReady && <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-white/55">{errors['device-unconfigured']}</p>
          <button type="button" className="game-quick-link" onClick={() => {
            void api?.openDeviceSelector().then(opened => setSelectorError(!opened), () => setSelectorError(true))
          }}>{de ? 'Equalizer APO öffnen' : 'Open Equalizer APO'}</button>
        </div>}
        {status.effect !== 'original' && <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-white/55" role="status">{de ? 'Aktiver Effekt' : 'Active effect'} · {labels[status.effect]}{activeMic ? ` · ${activeMic}` : ''}</p>
          {status.updateAvailable && activeDevice && <button type="button" className="game-quick-link" disabled={busy}
            onClick={() => change.mutate({ deviceId: activeDevice, effect: status.effect })}>{de ? 'Effekt aktualisieren' : 'Update effect'}</button>}
        </div>}
      </div>}
      {error && <p className="mt-3 text-xs text-[var(--eclipse-accent)]" role="status">{errors[error]}</p>}
    </>}
  </section>
}
