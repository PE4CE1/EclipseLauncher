import { useId, type CSSProperties } from 'react'
import { Play, Square, X } from 'lucide-react'
import { CLIP_OUTRO_BACKGROUND, CLIP_OUTRO_DURATION, CLIP_WATERMARK_MARGIN, CLIP_WATERMARK_OPACITY, CLIP_WATERMARK_SIZE, type ClipBranding } from '../../services/clipBranding'
import eclipseOutline from '/clip-eclipse-outline.png?url'
import outroVideo from '/clip-outro.mp4?url'

export function ClipBrandingControls({ de, watermark, outro, previewing, change, preview }: ClipBranding & {
  de: boolean
  previewing: boolean
  change: (patch: ClipBranding) => void
  preview: () => void
}) {
  const heading = useId()
  const group = useId()
  const positions = de ? { off: 'Aus', left: 'Links', right: 'Rechts' } : { off: 'Off', left: 'Left', right: 'Right' }
  return <section className="clip-branding" aria-labelledby={heading}>
    <h3 id={heading}><img src={eclipseOutline} alt="" />{de ? 'Eclipse-Branding' : 'Eclipse branding'}</h3>
    <fieldset className="clip-branding-positions">
      <legend>{de ? 'Wasserzeichen' : 'Watermark'}</legend>
      <div>
        {(['off', 'left', 'right'] as const).map(position => <label key={position} data-position={position}>
          <input type="radio" name={group} className="sr-only" value={position} checked={(watermark ?? 'off') === position}
            onChange={() => change({ watermark: position === 'off' ? undefined : position })}
            aria-label={position === 'off' ? positions.off : (de ? (position === 'left' ? 'Unten links' : 'Unten rechts') : (position === 'left' ? 'Bottom left' : 'Bottom right'))} />
          {position !== 'off' && <i aria-hidden="true" />}
          <span>{positions[position]}</span>
        </label>)}
      </div>
    </fieldset>
    <div className="clip-branding-row clip-branding-outro-row">
      <span>{de ? 'Eclipse-Abspann' : 'Eclipse outro'} <small>+{CLIP_OUTRO_DURATION} s</small></span>
      <button type="button" className="clip-branding-toggle" role="switch" aria-checked={!!outro}
        aria-label={de ? 'Eclipse-Abspann' : 'Eclipse outro'} onClick={() => change({ outro: !outro })}><span aria-hidden="true" /></button>
    </div>
    {outro && <button className="clip-branding-preview-button" type="button" onClick={preview} aria-pressed={previewing}>
      {previewing ? <Square size={12} /> : <Play size={12} />}
      {previewing ? (de ? 'Vorschau stoppen' : 'Stop preview') : (de ? 'Abspann ansehen' : 'Preview outro')}
    </button>}
    {(outro || watermark) && <p>{de ? 'Export maximal in Originalgröße.' : 'Export capped at original file size.'}</p>}
  </section>
}

export function ClipBrandPreview({ watermark, ratio, outro, de, onEnd, onError }: {
  watermark?: ClipBranding['watermark']
  ratio: number
  outro: boolean
  de: boolean
  onEnd: () => void
  onError: () => void
}) {
  const frame = {
    '--brand-frame-ratio': ratio,
    '--brand-mark-size': CLIP_WATERMARK_SIZE * 100,
    '--brand-mark-margin': CLIP_WATERMARK_MARGIN * 100,
    '--brand-mark-opacity': CLIP_WATERMARK_OPACITY,
    '--brand-outro-background': CLIP_OUTRO_BACKGROUND,
  } as CSSProperties
  return <div className="clip-brand-frame" style={frame}>
    {outro ? <div className="clip-brand-outro">
      <video src={outroVideo} autoPlay muted playsInline onEnded={onEnd} onError={onError} aria-label={de ? 'Vorschau des Eclipse-Abspanns' : 'Eclipse outro preview'} />
      <button type="button" onClick={onEnd} aria-label={de ? 'Vorschau schließen' : 'Close preview'}><X size={15} /></button>
    </div> : watermark && <img className="clip-brand-mark" src={eclipseOutline} alt="" data-side={watermark} draggable={false} />}
  </div>
}
