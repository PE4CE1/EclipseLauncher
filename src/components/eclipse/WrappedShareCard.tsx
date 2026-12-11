import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Download, Image as ImageIcon, LoaderCircle } from 'lucide-react'
import { paintWrappedCard, WRAPPED_CARD_PALETTES, type WrappedCardPalette } from '../../services/wrappedCardArtwork'
import { WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT, formatWrappedDuration, type WrappedCardRequest } from '../../services/wrappedCardFormat'
import { wrappedMonthStart, type WrappedReport } from '../../services/wrappedStats'

export function WrappedShareCard({ report, locale, de, demo }: { report: WrappedReport; locale: string; de: boolean; demo: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const busy = useRef(false)
  const [palette, setPalette] = useState<WrappedCardPalette>('corona')
  const [painted, setPainted] = useState<{ report: WrappedReport; locale: string; palette: WrappedCardPalette }>()
  const [action, setAction] = useState<WrappedCardRequest['action']>()
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>()
  const exportCard = window.electronAPI?.exportWrappedCard
  const ready = painted?.report === report && painted.locale === locale && painted.palette === palette
  const canExport = ready && !!exportCard
  const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' })
  const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(wrappedMonthStart(report.month))
  const number = new Intl.NumberFormat(locale)
  const playtime = formatWrappedDuration(report.playMs, number)
  const statsLabel = de
    ? `Eclipse Wrapped, ${month}. ${playtime} Spielzeit, ${number.format(report.clips)} Clips, ${number.format(report.activeDays)} Spieltage.`
    : `Eclipse Wrapped, ${month}. ${playtime} of playtime, ${number.format(report.clips)} clips, ${number.format(report.activeDays)} days played.`

  useEffect(() => {
    let disposed = false
    let rendered = false
    const paint = () => {
      if (disposed || rendered || !canvas.current) return
      rendered = true
      try {
        if (paintWrappedCard(canvas.current, report, locale, de, demo, palette)) setPainted({ report, locale, palette })
        else setFeedback({ message: de ? 'Das Bild konnte nicht erstellt werden.' : 'The image could not be created.', error: true })
      } catch {
        setFeedback({ message: de ? 'Das Bild konnte nicht erstellt werden.' : 'The image could not be created.', error: true })
      }
    }
    const timer = setTimeout(paint, 210)
    const fonts = document.fonts?.load('800 32px Inter')
    void (fonts || Promise.resolve()).catch(() => undefined).then(() => { clearTimeout(timer); paint() })
    return () => { disposed = true; clearTimeout(timer) }
  }, [report, locale, de, demo, palette])

  const runExport = async (target: WrappedCardRequest['action']) => {
    const source = canvas.current
    if (!canExport || !exportCard || !source || busy.current) return
    busy.current = true
    setAction(target)
    setFeedback(undefined)
    try {
      const blob = await new Promise<Blob | null>(resolve => source.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('Empty Wrapped card')
      const result = await exportCard({ action: target, month: report.month, png: new Uint8Array(await blob.arrayBuffer()) })
      if (!result.success) {
        if (result.canceled) return
        throw new Error('Wrapped card export failed')
      }
      setFeedback({ message: target === 'copy'
        ? de ? 'Bild kopiert. In Discord mit Strg+V einfügen.' : 'Image copied. Paste it into Discord with Ctrl+V.'
        : de ? 'PNG gespeichert.' : 'PNG saved.' })
    } catch {
      setFeedback({ message: target === 'copy'
        ? de ? 'Das Bild konnte nicht kopiert werden.' : 'The image could not be copied.'
        : de ? 'Das Bild konnte nicht gespeichert werden.' : 'The image could not be saved.', error: true })
    } finally { busy.current = false; setAction(undefined) }
  }

  return <div className="wrapped-layout wrapped-share">
    <div className="wrapped-copy wrapped-share-copy">
      <p className="wrapped-kicker"><ImageIcon size={17} /> {de ? 'Deine Wrapped-Karte' : 'Your Wrapped card'}</p>
      <h2>{de ? <>Dein Monat<br /><em>auf einen Blick.</em></> : <>Your month<br /><em>at a glance.</em></>}</h2>
      <fieldset className="wrapped-finishes" disabled={!!action}>
        <legend>{de ? 'Farbvariante' : 'Color palette'}</legend>
        {Object.keys(WRAPPED_CARD_PALETTES).map(value => {
          const key = value as WrappedCardPalette
          const label = key === 'corona' ? (de ? 'Korona' : 'Corona') : (de ? 'Mitternacht' : 'Midnight')
          return <button key={key} type="button" aria-pressed={palette === key} data-wrapped-palette={key}
            data-finish={key} onClick={() => { setPalette(key); setFeedback(undefined) }}><i aria-hidden="true" />{label}</button>
        })}
      </fieldset>
      <div className="wrapped-share-actions">
        <button className="wrapped-primary" type="button" data-wrapped-copy disabled={!canExport || !!action} onClick={() => void runExport('copy')}>
          {action === 'copy' ? <LoaderCircle size={17} className="wrapped-export-spinner" /> : <Copy size={17} />}
          {de ? 'Für Discord kopieren' : 'Copy for Discord'}
        </button>
        <button className="wrapped-share-save" type="button" data-wrapped-save disabled={!canExport || !!action} onClick={() => void runExport('save')}>
          {action === 'save' ? <LoaderCircle size={17} className="wrapped-export-spinner" /> : <Download size={17} />}
          {de ? 'Bild speichern' : 'Save image'}
        </button>
      </div>
      <p className="wrapped-share-note" data-wrapped-feedback data-error={feedback?.error || undefined} role="status">
        {feedback && !feedback.error && <Check size={15} aria-hidden="true" />}
        {feedback?.message || 'PNG · 1080 × 1350'}
      </p>
      {report.trackedFrom > wrappedMonthStart(report.month) && <p className="wrapped-coverage">
        {de ? 'Zeitmessung aktiv seit ' : 'Time tracking started '}{date.format(report.trackedFrom)}
      </p>}
    </div>
    <figure className="wrapped-poster-frame" data-finish={palette} data-ready={ready || undefined}>
      <canvas ref={canvas} width={WRAPPED_CARD_WIDTH} height={WRAPPED_CARD_HEIGHT} role="img"
        aria-label={demo ? (de ? 'Vorschaudaten. ' : 'Sample data. ') + statsLabel : statsLabel} />
    </figure>
  </div>
}
