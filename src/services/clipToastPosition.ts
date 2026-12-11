export const clipToastPositionLabels = {
  'top-left': { de: 'Oben links', en: 'Top left' },
  'top-right': { de: 'Oben rechts', en: 'Top right' },
  'bottom-left': { de: 'Unten links', en: 'Bottom left' },
  'bottom-right': { de: 'Unten rechts', en: 'Bottom right' },
} as const

export type ClipToastPosition = keyof typeof clipToastPositionLabels

export function normalizeClipToastPosition(value: unknown): ClipToastPosition {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(clipToastPositionLabels, value) ? value as ClipToastPosition : 'bottom-right'
}
