import { memo, useEffect } from 'react'
import { ArrowUpCircle } from 'lucide-react'
import { useTranslation } from '../../hooks/useTranslation'
import { APP_VERSION } from '../../services/appVersion'
import { useUIStore } from '../../store/uiStore'
import type { AppUpdateState } from '../../types/appUpdate'

const CACHE_KEY = 'eclipse-startup-update'
const validVersion = (version: unknown): version is string => typeof version === 'string' && /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?$/i.test(version)

function readKnownVersion(): string | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null')
    if (saved?.current === APP_VERSION && validVersion(saved.latest) && saved.latest !== APP_VERSION) return saved.latest
  } catch { /* The updater still works without persistent storage. */ }
}

export function AppUpdateStatusSync() {
  useEffect(() => {
    const api = window.electronAPI
    if (!api?.getUpdaterStatus || !api.onUpdaterStatus) return
    let knownVersion = readKnownVersion()
    let receivedEvent = false
    let disposed = false
    function receive(state: AppUpdateState) {
      const latest = 'version' in state && validVersion(state.version) ? state.version : undefined
      try {
        if (latest && latest !== knownVersion) {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ current: APP_VERSION, latest }))
          knownVersion = latest
        } else if (state.status === 'current') {
          localStorage.removeItem(CACHE_KEY)
          knownVersion = undefined
        }
      } catch { /* Rendering the live state is independent of storage. */ }
      useUIStore.getState().setAppUpdate(state)
    }
    const unsubscribe = api.onUpdaterStatus(state => {
      if (disposed) return
      receivedEvent = true
      receive(state)
    })
    // A live event can arrive before the initial snapshot reply.
    void api.getUpdaterStatus().then(state => {
      if (!disposed && !receivedEvent) receive(state)
    }).catch(error => console.warn('[Updater] Could not load initial status:', error))
    return () => { disposed = true; unsubscribe() }
  }, [])
  return null
}

export const StartupUpdateNotice = memo(function StartupUpdateNotice() {
  const { t } = useTranslation()
  const liveVersion = useUIStore(({ appUpdate }) => appUpdate.status === 'current' ? null : 'version' in appUpdate ? appUpdate.version : undefined)
  const version = liveVersion === undefined ? readKnownVersion() : liveVersion
  return <span className="launch-screen__update" role="status">
    {version && <><ArrowUpCircle size={14} aria-hidden="true" />{t('uiNewerVersionAvailable')} <strong>v{version}</strong></>}
  </span>
})
