export const WRAPPED_CARD_WIDTH = 1080
export const WRAPPED_CARD_HEIGHT = 1350

export type WrappedCardRequest = {
  action: 'save' | 'copy'
  month: string
  png: Uint8Array
}

export type WrappedCardResult =
  | { success: true }
  | { success: false; canceled?: true }

export function formatWrappedDuration(ms: number, number: Intl.NumberFormat): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes === 0 && ms > 0) return '<1 min'
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours ? number.format(hours) + ' h' + (rest ? ' ' + number.format(rest) + ' min' : '') : number.format(minutes) + ' min'
}
