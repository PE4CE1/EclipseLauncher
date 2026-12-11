import { ArrowLeft, Camera, FolderOpen, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useReducedMotionPreference } from '../../hooks/useReducedMotionPreference'
import { useTranslation } from '../../hooks/useTranslation'
import { useScreenshots } from '../../services/screenshots'
import { useGameStore } from '../../store/gameStore'
import { DEFAULT_SCREENSHOT_HOTKEY, type EclipseScreenshot } from '../../types/screenshot'
import './screenshots.css'

export function ScreenshotsView({ onBack }: { onBack: () => void }) {
  const { language, locale } = useTranslation(), de = language === 'de'
  const shortcut = useGameStore(state => state.settings.screenshotHotkey ?? DEFAULT_SCREENSHOT_HOTKEY)
  const { data = [], isPending, isError, refetch } = useScreenshots()
  const [selected, setSelected] = useState<EclipseScreenshot>()
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement>()
  const closing = useRef<Animation>()
  const backdropPointer = useRef<number>()
  const reducedMotion = useReducedMotionPreference()
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  useLayoutEffect(() => {
    const element = dialog.current
    if (!selected || !element || element.open) return
    element.showModal()
    closeButton.current?.focus({ preventScroll: true })
    return () => {
      closing.current?.cancel()
      closing.current = undefined
      element.close()
    }
  }, [selected])

  const dismiss = () => {
    const element = dialog.current
    if (!element?.open || closing.current) return
    if (reducedMotion) { element.close(); return }
    const fade = element.animate([{ opacity: getComputedStyle(element).opacity }, { opacity: 0 }], {
      duration: 150, easing: 'ease-in', fill: 'forwards',
    })
    closing.current = fade
    void fade.finished.then(() => element.close(), () => {})
  }
  const previewLabel = de ? 'Screenshot-Vorschau' : 'Screenshot preview'

  return <div className="launcher-page-surface clips-studio screenshot-gallery view-scroll">
    <header className="screenshot-header">
      <div>
        <button type="button" className="clip-settings-back" onClick={onBack}><ArrowLeft size={15}/>{de ? 'Zurück zu Clips' : 'Back to Clips'}</button>
        <h1>Screenshots</h1>
        <p>{shortcut ? (de ? 'Aufnehmen mit ' : 'Capture with ') : (de ? 'Tastenkürzel unter Clip-Einstellungen → Screenshots festlegen.' : 'Set a shortcut in Clip settings → Screenshots.')}{shortcut && <kbd>{shortcut}</kbd>}</p>
      </div>
    </header>
    {isPending ? <p role="status">{de ? 'Screenshots werden geladen…' : 'Loading screenshots…'}</p> : isError ? <button className="clip-settings-button" type="button" onClick={() => void refetch()}>{de ? 'Erneut versuchen' : 'Try again'}</button> : data.length ?
      <div className="screenshot-grid">{data.map(item => <button type="button" className="screenshot-card" key={item.id} onClick={event => {
        opener.current = event.currentTarget
        setSelected(item)
      }}>
        <img src={item.imageUrl} alt="" loading="lazy" decoding="async"/><span>{date.format(item.createdAt)}</span>
      </button>)}</div> : <div className="screenshot-empty"><Camera size={36} strokeWidth={1.25}/><h2>{de ? 'Noch keine Screenshots' : 'No screenshots yet'}</h2></div>}
    <dialog ref={dialog} className="screenshot-dialog" aria-label={previewLabel}
      onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        dismiss()
      }}
      onCancel={event => { event.preventDefault(); dismiss() }}
      onClose={event => {
        if (event.currentTarget.open) return
        backdropPointer.current = undefined
        setSelected(undefined)
        opener.current?.focus({ preventScroll: true })
      }}
      onPointerDown={event => { backdropPointer.current = event.target === event.currentTarget && event.button === 0 ? event.pointerId : undefined }}
      onPointerUp={event => { if (event.target !== event.currentTarget || backdropPointer.current !== event.pointerId) backdropPointer.current = undefined }}
      onPointerCancel={() => { backdropPointer.current = undefined }}
      onClick={event => {
        const startedOutside = backdropPointer.current !== undefined
        backdropPointer.current = undefined
        if (startedOutside && event.target === event.currentTarget) dismiss()
      }}>
      {selected && <div className="screenshot-dialog-content">
        <div className="screenshot-dialog-bar">
          <time dateTime={new Date(selected.createdAt).toISOString()}>{date.format(selected.createdAt)}</time>
          <button className="clip-settings-button" type="button" onClick={() => void window.electronAPI?.revealScreenshot?.(selected.id)}><FolderOpen size={16}/>{de ? 'Datei anzeigen' : 'Show in folder'}</button>
          <button ref={closeButton} className="clip-settings-button screenshot-dialog-close" type="button" aria-label={de ? 'Schließen' : 'Close'} onClick={dismiss}><X size={18}/></button>
        </div>
        <img src={selected.imageUrl} alt={previewLabel}/>
      </div>}
    </dialog>
  </div>
}
