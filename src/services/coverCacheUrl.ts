export const COVER_CACHE_SCHEME = 'eclipse-cover'

const STEAM_IMAGE_HOSTS = new Set([
  'shared.fastly.steamstatic.com',
  'shared.akamai.steamstatic.com',
  'cdn.cloudflare.steamstatic.com',
])

export function isPublicSteamImage(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > 4096) return false
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' && STEAM_IMAGE_HOSTS.has(url.hostname) && !url.port && !url.username && !url.password
      && /^\/(?:store_item_assets\/)?steam\/apps\/\d+\/[\w./-]+\.(?:jpe?g|png|webp|avif)$/i.test(url.pathname)
  } catch { return false }
}

export function coverCacheUrl(original: string): string {
  if (typeof window === 'undefined' || !window.electronAPI?.coverCache || !isPublicSteamImage(original)) return original
  return `${COVER_CACHE_SCHEME}://image/?src=${encodeURIComponent(original)}`
}
