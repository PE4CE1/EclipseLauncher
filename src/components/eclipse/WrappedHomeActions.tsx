import { Orbit, Sparkles } from 'lucide-react'
import { openWrapped, useWrappedStore } from '../../store/wrappedStore'

export function WrappedHomeActions({ de }: { de: boolean }) {
  const latest = useWrappedStore(state => !!state.overview?.latest && (state.overview.availableUntil || 0) > Date.now())
  const previewEnabled = useWrappedStore(state => state.previewEnabled)
  if (!latest && !previewEnabled) return null
  return <div className="home-wrapped-actions">
    {latest && <button type="button" data-wrapped-latest onClick={() => openWrapped('latest')}><Orbit size={14} /> <span>Eclipse Wrapped</span></button>}
    {previewEnabled && <button type="button" data-wrapped-test onClick={() => openWrapped('demo')}><Sparkles size={14} /> <span>{de ? 'Wrapped testen' : 'Test Wrapped'}</span></button>}
  </div>
}
