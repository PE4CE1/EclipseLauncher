export const WAND_MAPS_ORIGIN = 'https://wand.com'
export const WAND_MAP_LANGUAGE = 'en-US,en;q=0.9'

export function isWandMapFrameUrl(url: string) {
  return /^https:\/\/wand\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?maps\/[a-z0-9-]+\/[a-z0-9-]+\/?$/i.test(url)
}
