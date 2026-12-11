import type { ReactNode } from 'react'
import { Download, RotateCw } from 'lucide-react'
import { useTranslation } from '../../hooks/useTranslation'
import { useUIStore } from '../../store/uiStore'
import { runUpdateAction } from './appUpdateActions'
import './app-update.css'

export function AppUpdateIndicator({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const update = useUIStore(state => state.appUpdate)

  const { status } = update
  if (status === 'idle' || status === 'checking' || status === 'current' || (status === 'error' && update.step === 'check')) {
    return <span className="app-update-slot">{children}</span>
  }

  const percent = update.status === 'downloading' ? Math.floor(update.percent) : undefined
  const label = status === 'downloading' ? t('uiUpdateDownloading') : status === 'ready' ? t('uiUpdateAvailable')
    : status === 'installing' ? t('uiUpdateInstalling') : t('uiUpdateDownloadFailed')
  const detail = percent === undefined ? (status === 'error' ? t('uiUpdateRetry') : '') : `${percent}%`
  const actionable = status === 'ready' || status === 'error'

  return <span className="app-update-slot" data-app-update-state={status}>
    <button type="button" className="app-update-indicator" aria-disabled={!actionable || undefined} aria-haspopup={status === 'ready' ? 'dialog' : undefined}
      aria-label={detail ? `${label} · ${detail}` : label} onClick={() => { if (actionable) void runUpdateAction(status === 'ready' ? 'install' : 'check') }}>
      {status === 'ready' ? <Download size={13} strokeWidth={1.8} aria-hidden="true"/>
        : status === 'error' ? <RotateCw size={12} strokeWidth={1.8} aria-hidden="true"/>
        : <svg viewBox="0 0 20 20" className="app-update-ring" aria-hidden="true">
          <circle cx="10" cy="10" r="7.1" className="app-update-ring__track"/>
          <circle cx="10" cy="10" r="7.1" pathLength="100" strokeDasharray={`${percent ?? 40} 100`} className="app-update-ring__arc"/>
        </svg>}
    </button>
    <span className="app-update-tooltip" aria-hidden="true"><span>{label}</span>{detail && <span>{detail}</span>}</span>
  </span>
}
