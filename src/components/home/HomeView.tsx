import { HomePreview } from './HomePreview'
import { useHomeAutoRefresh } from './useHomeAutoRefresh'
import './home-preview.css'

export function HomeView({ active }: { active: boolean }) {
  useHomeAutoRefresh(active)
  return <div className="home-workspace" data-home-layout="preview">
    <HomePreview active={active} />
  </div>
}
