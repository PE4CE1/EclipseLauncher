import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDownWideNarrow, ChevronDown, ListChecks, Loader2, Trash2, X } from 'lucide-react'
import { DropdownSurface } from '../shared/DropdownSurface'
import { layoutRect, layoutViewport } from '../../services/layoutCoordinates'

interface Props {
  de: boolean
  selecting: boolean
  age: number
  count: number
  size: string
  hasCandidates: boolean
  allSelected: boolean
  deleting: boolean
  canDelete: boolean
  onStart: () => void
  onFinish: () => void
  onAgeChange: (age: number) => void
  onSelectAll: () => void
  onSelectLargest: () => void
  onDelete: () => void
}

export function ClipCleanupMenu({ de, selecting, age, count, size, hasCandidates, allSelected, deleting, canDelete,
  onStart, onFinish, onAgeChange, onSelectAll, onSelectLargest, onDelete }: Props) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<CSSProperties>()
  const [above, setAbove] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const label = de ? 'Aufräumen' : 'Clean up'

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      if (!trigger.current) return
      const viewport = layoutViewport()
      const rect = layoutRect(trigger.current, viewport.scale)
      const gap = 6, margin = 10
      const width = Math.min(310, viewport.width - 2 * margin)
      const left = Math.min(viewport.width - width - margin, Math.max(margin, rect.right - width))
      const belowSpace = viewport.height - rect.bottom - gap - margin
      const aboveSpace = rect.top - gap - margin
      const preferAbove = belowSpace < (menu.current?.scrollHeight || 224) && aboveSpace > belowSpace
      setAbove(preferAbove)
      setPosition(preferAbove ? { left, width, bottom: viewport.height - rect.top + gap, maxHeight: Math.max(0, aboveSpace) } : { left, width, top: rect.bottom + gap, maxHeight: Math.max(0, belowSpace) })
    }
    const scroll = (event: Event) => { if (!(event.target instanceof Node) || !menu.current?.contains(event.target)) place() }
    place()
    const observer = new ResizeObserver(place)
    if (trigger.current) observer.observe(trigger.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', scroll, true)
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', scroll, true) }
  }, [open])

  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus({ preventScroll: true })
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape) }
  }, [open])

  return <>
    <button ref={trigger} type="button" className="clip-library-select-toggle clip-cleanup-trigger" data-clip-select-mode data-selecting={selecting || undefined}
      aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? menuId : undefined} onClick={() => setOpen(value => !value)}>
      <ListChecks size={15} aria-hidden="true"/>{label}{count > 0 && <span className="clip-cleanup-count">{count}</span>}<ChevronDown size={12} aria-hidden="true"/>
    </button>
    {createPortal(<DropdownSurface ref={menu} open={open} id={menuId} role="dialog" aria-label={label} className="clip-cleanup-menu" data-clip-cleanup-menu data-above={above || undefined} style={position}>
      <div className="clip-cleanup-age" role="group" aria-label={de ? 'Alter der Clips' : 'Clip age'}>
        <span>{de ? 'Clip-Alter' : 'Clip age'}</span>
        <div>
          {[0, 30, 90, 180].map(days => <button key={days} type="button" data-clip-cleanup-age={days} aria-pressed={age === days} disabled={deleting}
            aria-label={days ? (de ? `Älter als ${days} Tage` : `Older than ${days} days`) : undefined} onClick={() => { if (age !== days) onAgeChange(days) }}>
            {days ? `${days}+ ${de ? 'Tage' : 'days'}` : (de ? 'Alle' : 'Any')}
          </button>)}
        </div>
      </div>
      <div className="clip-cleanup-actions">
        <button type="button" data-clip-start-selection disabled={deleting || (!selecting && !hasCandidates)} onClick={() => {
          if (!selecting) onStart()
          setOpen(false)
          trigger.current?.focus({ preventScroll: true })
        }}><ListChecks size={15}/>{selecting ? (de ? 'Auswahl im Raster bearbeiten' : 'Edit selection in grid') : (de ? 'Clips einzeln markieren' : 'Select clips individually')}</button>
        <button type="button" data-clip-select-all disabled={deleting || !hasCandidates} onClick={onSelectAll}><ListChecks size={15}/>{allSelected ? (de ? 'Auswahl aufheben' : 'Clear selection') : (de ? 'Sichtbare Clips auswählen' : 'Select visible clips')}</button>
        <button type="button" data-clip-select-largest disabled={deleting || !hasCandidates} onClick={onSelectLargest}><ArrowDownWideNarrow size={15}/>{de ? '10 größte auswählen' : 'Select 10 largest'}</button>
      </div>
      <div className="clip-cleanup-footer">
        <span aria-live="polite">{count} {de ? 'ausgewählt' : 'selected'}{size && ` · ${size}`}</span>
        {selecting && <button type="button" className="clip-cleanup-done" data-clip-cleanup-done aria-label={de ? 'Aufräumen beenden' : 'Exit cleanup'} title={de ? 'Aufräumen beenden' : 'Exit cleanup'} disabled={deleting} onClick={() => { onFinish(); setOpen(false); trigger.current?.focus({ preventScroll: true }) }}><X size={14}/></button>}
        <button type="button" className="clip-cleanup-delete" data-clip-delete-selection disabled={!canDelete} onClick={onDelete}>
          {deleting ? <Loader2 size={14} className="animate-spin"/> : <Trash2 size={14}/>} {deleting ? (de ? 'Lösche …' : 'Deleting…') : (de ? 'Löschen' : 'Delete')}
        </button>
      </div>
    </DropdownSurface>, document.body)}
  </>
}
