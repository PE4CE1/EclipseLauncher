import { useEffect, useRef, useState } from 'react'
import { Download, ExternalLink, Puzzle, RefreshCw, Trash2 } from 'lucide-react'
import type { EquicordAction, EquicordError, EquicordStatus } from '../../types/equicord'

const branchNames = { stable: 'Discord', canary: 'Discord Canary', ptb: 'Discord PTB' }
const conflictNames = { vencord: 'Vencord', openasar: 'OpenAsar', other: '' }

function errorMessage(error: EquicordError, isDe: boolean): string {
  switch (error) {
    case 'busy': return isDe ? 'Eine Discord-Änderung läuft bereits.' : 'A Discord change is already in progress.'
    case 'invalid-state':
    case 'discord-changed': return isDe ? 'Die Discord-Installation hat sich geändert. Prüfe den Status und versuche es erneut.' : 'The Discord installation changed. Check its status and try again.'
    case 'installer-download': return isDe ? 'Equilotl konnte nicht geladen oder verifiziert werden.' : 'Could not download or verify Equilotl.'
    case 'installer-failed': return isDe ? 'Equilotl konnte die Änderung nicht abschließen.' : 'Equilotl could not complete the change.'
  }
}

export function EquicordPluginCard({ isDe, refreshVersion, onChanged }: {
  isDe: boolean
  refreshVersion: number
  onChanged: () => void
}) {
  const api = window.electronAPI?.equicord
  const [status, setStatus] = useState<EquicordStatus | null>(null)
  const [action, setAction] = useState<EquicordAction | null>(null)
  const [result, setResult] = useState<{ action: EquicordAction; error?: EquicordError } | null>(null)
  const [statusError, setStatusError] = useState(false)
  const [retry, setRetry] = useState(0)
  const busy = useRef(false)

  useEffect(() => {
    if (!api) return
    let active = true
    api.getStatus().then(next => {
      if (active) {
        setStatus(next)
        setStatusError(false)
      }
    }).catch(() => {
      if (active) setStatusError(true)
    })
    return () => { active = false }
  }, [api, refreshVersion, retry])

  async function change(nextAction: EquicordAction) {
    if (!api || busy.current) return
    busy.current = true
    setAction(nextAction)
    setResult(null)
    try {
      const response = await api[nextAction]()
      setResult({ action: nextAction, error: response.success ? undefined : response.error })
    } catch {
      setResult({ action: nextAction, error: 'installer-failed' })
    } finally {
      try {
        setStatus(await api.getStatus())
        setStatusError(false)
      } catch {
        setStatusError(true)
      }
      setAction(null)
      busy.current = false
      onChanged()
    }
  }

  const installed = status?.state === 'installed'
  const branch = status?.branch ? branchNames[status.branch] : undefined
  const conflict = status?.conflict ? conflictNames[status.conflict] : undefined
  const canChange = !!api && !statusError && (installed || status?.state === 'available')
  const badge = installed ? (isDe ? 'Installiert' : 'Installed') : status?.state === 'available' ? (isDe ? 'Nicht installiert' : 'Not installed') : undefined
  let detail: string
  if (!api || status?.state === 'unsupported') detail = isDe ? 'Verfügbar in Eclipse für Windows (x64 und ARM64).' : 'Available in Eclipse for Windows (x64 and ARM64).'
  else if (statusError) detail = isDe ? 'Discord-Status konnte nicht geprüft werden.' : 'Could not check Discord status.'
  else if (!status) detail = isDe ? 'Discord wird gesucht …' : 'Checking for Discord…'
  else if (status.state === 'discord-missing') detail = isDe ? 'Installiere Discord, um Equicord zu nutzen.' : 'Install Discord to use Equicord.'
  else if (status.state === 'conflict') detail = isDe
    ? `Entferne ${conflict || 'die vorhandene Modifikation'} aus ${branch}, um Equicord zu installieren.`
    : `Remove ${conflict || 'the existing modification'} from ${branch} to install Equicord.`
  else detail = isDe ? `${branch} wird für Änderungen geschlossen.` : `${branch} closes while applying changes.`

  const progressLabels = isDe
    ? { install: 'Wird installiert …', repair: 'Wird aktualisiert …', uninstall: 'Wird deinstalliert …' }
    : { install: 'Installing…', repair: 'Updating…', uninstall: 'Uninstalling…' }
  const successLabels = isDe
    ? { install: 'Equicord installiert.', repair: 'Equicord aktualisiert.', uninstall: 'Equicord deinstalliert.' }
    : { install: 'Equicord installed.', repair: 'Equicord updated.', uninstall: 'Equicord uninstalled.' }
  const primaryAction = installed ? 'repair' : 'install'
  const PrimaryIcon = installed ? RefreshCw : Download

  return (
    <section data-plugin="equicord" aria-labelledby="equicord-title" className="settings-glass-card rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
      <div className="flex items-center gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5">
          <Puzzle size={20} className="text-white" aria-hidden="true" />
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="equicord-title" className="text-sm font-bold tracking-tight text-white">Equicord</h3>
            {badge && <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-white/70">{badge}</span>}
          </div>
          <p className="mt-0.5 text-xs text-white/50">{isDe ? 'Discord-Mod auf Basis von Vencord mit zusätzlichen Plugins und Themes.' : 'Discord mod based on Vencord with additional plugins and themes.'}</p>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.06] pt-4">
        <div className="flex flex-wrap items-center gap-2">
          {canChange && (
            <>
              <button type="button" onClick={() => void change(primaryAction)} disabled={action !== null}
                className="flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-black transition-colors hover:bg-white/90 disabled:cursor-default disabled:opacity-60">
                {action === primaryAction ? <RefreshCw size={13} className="motion-safe:animate-spin" /> : <PrimaryIcon size={13} />}
                {action === primaryAction ? progressLabels[action] : installed ? (isDe ? 'Aktualisieren / Reparieren' : 'Update / Repair') : (isDe ? 'Equicord installieren' : 'Install Equicord')}
              </button>
              {installed && (
                <button type="button" onClick={() => void change('uninstall')} disabled={action !== null}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs text-white/60 transition-colors hover:bg-red-500/10 hover:text-red-300 disabled:cursor-default disabled:opacity-60">
                  {action === 'uninstall' ? <RefreshCw size={12} className="motion-safe:animate-spin" /> : <Trash2 size={12} />}
                  {action === 'uninstall' ? progressLabels.uninstall : (isDe ? 'Deinstallieren' : 'Uninstall')}
                </button>
              )}
            </>
          )}
          {statusError && <button type="button" onClick={() => setRetry(value => value + 1)} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/70 hover:text-white">{isDe ? 'Erneut prüfen' : 'Check again'}</button>}
          <p className="text-xs text-white/60" role="status">{detail}</p>
        </div>
        <button type="button" onClick={() => void window.electronAPI?.openUrl('https://github.com/Equicord/Equicord')}
          aria-label={isDe ? 'Equicord auf GitHub' : 'Equicord on GitHub'}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.03] px-3 py-1.5 text-xs text-white/60 transition-colors hover:bg-white/[0.07] hover:text-white">
          <ExternalLink size={12} /> GitHub
        </button>
      </div>
      {result && (
        <p role={result.error ? 'alert' : 'status'} className={`mt-3 text-xs ${result.error ? 'text-red-300' : 'text-emerald-300'}`}>
          {result.error ? errorMessage(result.error, isDe) : successLabels[result.action]}
        </p>
      )}
    </section>
  )
}
