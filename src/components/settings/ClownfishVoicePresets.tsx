import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { openExternalUrl } from '../../services/keyforsteamService'
import { clownfishPresets, type ClownfishSelection, type ClownfishStatus } from '../../types/voiceEffects'

const queryKey = ['clownfish-voice'] as const
const unavailable: ClownfishStatus = { availability: 'unsupported' }
const downloadUrl = 'https://clownfish-translator.com/voicechanger/download.html'

export function ClownfishVoicePresets({ de }: { de: boolean }) {
  const api = window.electronAPI?.voiceEffects
  const cache = useQueryClient()
  const sliderId = useId()
  const [pitchDraft, setPitchDraft] = useState<number>()
  const [openPitch, setOpenPitch] = useState(false)
  const query = useQuery({ queryKey, queryFn: () => api?.getClownfish?.() ?? Promise.resolve(unavailable), retry: false, refetchOnWindowFocus: 'always' })
  const change = useMutation({
    mutationFn: (selection: ClownfishSelection) => api?.setClownfish?.(selection) ?? Promise.resolve(unavailable),
    onSuccess: async result => {
      await cache.cancelQueries({ queryKey })
      cache.setQueryData(queryKey, result)
      void cache.invalidateQueries({ queryKey: ['voice-effects'], refetchType: 'none' })
    },
  })
  const status = query.data
  const running = status?.availability === 'running'
  const busy = query.isPending || change.isPending
  const selected = status?.lastSelection
  const selectedLabel = selected?.id === 0 ? 'Original' : clownfishPresets.find(preset => preset.id === selected?.id)?.name
  const pitch = pitchDraft ?? selected?.pitch ?? 0
  const choices = [{ id: 0, name: 'Original' } as const, ...clownfishPresets]
  const availability = {
    running: de ? 'Clownfish läuft' : 'Clownfish is running',
    'not-running': de ? 'Clownfish starten' : 'Start Clownfish',
    unsupported: de ? 'Verfügbar unter Windows' : 'Available on Windows',
    'bridge-missing': de ? 'Clownfish-Steuerung fehlt in diesem Build' : 'Clownfish control is missing from this build',
    unreachable: de ? 'Clownfish antwortet nicht' : 'Clownfish is not responding',
  }[status?.availability ?? 'unreachable']
  const error = status?.error
  const errorText = error === 'eclipse-effect' ? (de ? 'Der Eclipse-Effekt konnte nicht deaktiviert werden.' : 'The Eclipse effect could not be turned off.')
    : error === 'restore-failed' ? (de ? 'Der vorherige Eclipse-Effekt konnte nicht wiederhergestellt werden.' : 'The previous Eclipse effect could not be restored.')
    : error || query.isError || change.isError ? (de ? 'Das Preset konnte nicht gesendet werden.' : 'The preset could not be sent.') : ''

  return <div className="mt-4 space-y-3" data-clownfish-presets>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="status" className={running ? 'text-xs text-emerald-300/90' : 'text-xs text-white/60'}>
        {query.isPending ? (de ? 'Clownfish wird gesucht …' : 'Looking for Clownfish…') : availability}
      </span>
      <div className="flex items-center gap-2">
        {!running && <button type="button" className="game-quick-link" onClick={() => openExternalUrl(downloadUrl)}><ExternalLink size={13} aria-hidden="true" />
          {de ? 'Clownfish herunterladen' : 'Download Clownfish'}</button>}
        <button type="button" className="game-quick-link" aria-label={de ? 'Clownfish-Status aktualisieren' : 'Refresh Clownfish status'}
          disabled={busy || query.isFetching} onClick={() => { change.reset(); void query.refetch() }}><RefreshCw size={14} /></button>
      </div>
    </div>
    <p className="text-xs leading-relaxed text-white/55">{de
      ? 'Wähle dein Mikrofon einmal in Clownfish unter „Setup“. In Discord bleibt dasselbe Mikrofon ausgewählt.'
      : 'Set up your microphone once in Clownfish. Keep the same microphone selected in Discord.'}</p>

    <div role="group" aria-label={de ? 'Clownfish-Presets' : 'Clownfish presets'} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,128px),1fr))] gap-2">
      {choices.map(({ id, name }) => <button key={id} type="button" data-clownfish-effect={id}
        aria-pressed={selected?.id === id} disabled={!running || busy}
        onClick={() => {
          setOpenPitch(id === 13)
          if (id !== 13) change.mutate({ id })
        }} className="min-h-9 rounded-lg border border-white/[0.1] bg-white/[0.025] px-3 text-left text-xs text-white/75 transition-colors enabled:hover:bg-white/[0.065] aria-pressed:border-[var(--eclipse-accent)] aria-pressed:text-white disabled:opacity-45">
        {name}
      </button>)}
    </div>

    {openPitch && <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/[0.08] px-3 py-2.5">
      <label htmlFor={sliderId} className="text-xs text-white/75">{de ? 'Tonhöhe' : 'Pitch'}</label>
      <input id={sliderId} type="range" min="-15" max="15" step="0.25" value={pitch} disabled={!running || busy}
        onChange={event => setPitchDraft(Number(event.currentTarget.value))} className="min-w-24 flex-1 accent-[var(--eclipse-accent)]" />
      <output htmlFor={sliderId} className="min-w-12 text-right font-mono text-xs text-white/65">{pitch > 0 ? '+' : ''}{pitch} st</output>
      <button type="button" className="game-quick-link" data-clownfish-apply disabled={!running || busy} onClick={() => change.mutate({ id: 13, pitch })}>
        {de ? 'Anwenden' : 'Apply'}
      </button>
    </div>}
    {selectedLabel && running && <p className="text-xs text-white/55" role="status">{de ? 'Zuletzt an Clownfish gesendet' : 'Last sent to Clownfish'} · {selectedLabel}
      {selected?.id === 13 && selected.pitch !== undefined ? ` · ${selected.pitch > 0 ? '+' : ''}${selected.pitch} st` : ''}</p>}
    {errorText && <p className="text-xs text-[var(--eclipse-accent)]" role="status">{errorText}</p>}
  </div>
}
