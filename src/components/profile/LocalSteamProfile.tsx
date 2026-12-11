import { ExternalLink, Link2 } from 'lucide-react'
import { useGameStore } from '../../store/gameStore'

export function LocalSteamProfile() {
  const url = useGameStore(state => state.localSteamProfile)
  const de = useGameStore(state => state.settings.language === 'de')
  return <section className="settings-glass-card rounded-xl border border-white/10 bg-white/[0.02] p-5 space-y-3" data-local-steam-profile>
    <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
      <Link2 size={15} aria-hidden="true"/>{de ? 'Steam-Profillink' : 'Steam profile link'}
    </h3>
    {url ? <>
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-2 break-all text-xs text-emerald-300 hover:text-emerald-200">
        {url}<ExternalLink size={12} className="shrink-0" aria-hidden="true"/>
      </a>
      <p className="text-xs text-white/55">{de ? 'Automatisch auf diesem PC erkannt.' : 'Automatically detected on this PC.'}</p>
    </> : <p className="text-xs text-white/55">{url === undefined && window.electronAPI?.detectSteamProfile
      ? (de ? 'Steam-Profil wird gesucht …' : 'Detecting Steam profile…')
      : (de ? 'Öffne Steam mit deinem Konto. Eclipse übernimmt den Profillink automatisch.' : 'Open Steam with your account and Eclipse will add the profile link automatically.')}</p>}
  </section>
}
