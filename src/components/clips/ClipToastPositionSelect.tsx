import { clipToastPositionLabels, normalizeClipToastPosition, type ClipToastPosition } from '../../services/clipToastPosition'
import { Select } from '../shared/Select'

export function ClipToastPositionSelect({ value, language, onChange, className }: {
  value?: ClipToastPosition
  language?: string
  onChange: (position: ClipToastPosition) => void
  className?: string
}) {
  const lang = language === 'de' ? 'de' : 'en'
  return <Select aria-label={lang === 'de' ? 'Position des Clip-Overlays' : 'Clip overlay position'} className={className}
    value={normalizeClipToastPosition(value)} onChange={event => onChange(normalizeClipToastPosition(event.target.value))}>
    {Object.entries(clipToastPositionLabels).map(([position, labels]) => <option key={position} value={position}>{labels[lang]}</option>)}
  </Select>
}
