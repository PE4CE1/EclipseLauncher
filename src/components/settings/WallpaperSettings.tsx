import { lazy, Suspense, useId, useState } from 'react'
import { ChevronDown, Image } from 'lucide-react'
import { useTranslation } from '../../hooks/useTranslation'
import { SmoothCollapse } from '../shared/SmoothCollapse'
import './wallpaper-settings.css'

const WallpaperGallery = lazy(() => import('./WallpaperGallery').then(module => ({ default: module.WallpaperGallery })))

export function WallpaperSettings() {
  const { language } = useTranslation()
  const de = language === 'de'
  const api = window.electronAPI?.wallpaper
  const [open, setOpen] = useState(false)
  const panel = useId()
  if (!api) return null
  return <section className="appearance-card wallpaper-settings">
    <button className="appearance-setting-row wallpaper-settings-trigger" type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(value => !value)}>
      <span className="appearance-custom-icon"><Image size={17} aria-hidden="true" /></span>
      <span className="appearance-setting-copy"><strong>Wallpapers</strong><small>{de ? 'Live-Katalog, Steam-Workshop und eigene Dateien' : 'Live catalog, Steam Workshop and personal files'}</small></span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    <div id={panel}><SmoothCollapse open={open}>
      <Suspense fallback={<p className="wallpaper-settings-loading" role="status">{de ? 'Wallpapers werden geladen …' : 'Loading wallpapers…'}</p>}>
        <WallpaperGallery api={api} de={de} />
      </Suspense>
    </SmoothCollapse></div>
  </section>
}
