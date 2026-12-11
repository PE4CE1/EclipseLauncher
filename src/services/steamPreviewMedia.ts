import { desktopFetch } from './httpClient'
import { parseSteamArtwork } from './steamArtwork'
import type { SteamAppDetails } from './steamService'

export interface GamePreviewMedia {
  id: string
  type: 'video' | 'image'
  sources: string[]
  thumbnails: string[]
  name?: string
}

const imageCdn = 'https://shared.fastly.steamstatic.com/store_item_assets/'
const trailerCdn = 'https://video.fastly.steamstatic.com/store_trailers/steam/apps/'

function mediaUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try {
    const url = new URL(value)
    if ((url.protocol === 'https:' || url.protocol === 'blob:') && !url.username && !url.password) return url.href
  } catch { /* Missing or malformed media link. */ }
}

export function steamMediaSources(...values: unknown[]): string[] {
  const urls = values.flatMap(value => mediaUrl(value) ?? [])
  const mirrors = urls.flatMap(value => {
    const url = new URL(value)
    const host = /^(shared|video|cdn)\.(fastly|akamai)\.steamstatic\.com$/.exec(url.hostname)
    if (!host) return []
    url.hostname = `${host[1]}.${host[2] === 'fastly' ? 'akamai' : 'fastly'}.steamstatic.com`
    return url.href
  })
  return [...new Set([...urls, ...mirrors])]
}

export function appDetailMedia(detail?: SteamAppDetails | null): GamePreviewMedia[] {
  const trailers = detail?.movies?.flatMap(movie => {
    const sources = steamMediaSources(movie.hls_h264, movie.mp4?.max, movie.webm?.max, movie.mp4?.[480], movie.webm?.[480])
    return sources.length ? [{
      type: 'video' as const, id: `movie-${movie.id}`, sources, thumbnails: steamMediaSources(movie.thumbnail), name: movie.name,
    }] : []
  }) ?? []
  const screenshots = detail?.screenshots?.flatMap(screen => {
    // Older cached StoreSearch results presented guessed header/hero paths as screenshots.
    const full = mediaUrl(screen.path_full)
    const thumb = mediaUrl(screen.path_thumbnail)
    const original = full?.replace(/\.\d+x\d+(?=\.(?:jpg|jpeg|png)(?:\?|$))/i, '')
    const screenshotUrls = [full, original, thumb].filter(url => url && !/\/(?:library_hero|header)\.jpg(?:\?|$)/i.test(url))
    const sources = steamMediaSources(...screenshotUrls)
    return sources.length ? [{
      type: 'image' as const, id: `screen-${screen.id}`, sources,
      thumbnails: steamMediaSources(...(thumb && screenshotUrls.includes(thumb) ? [thumb, ...sources] : sources)),
    }] : []
  }) ?? []
  return [...trailers, ...screenshots]
}

type JsonRecord = Record<string, unknown>
const record = (value: unknown): JsonRecord => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {}
const records = (value: unknown): JsonRecord[] => Array.isArray(value) ? value.map(record) : []

export function parseSteamPreviewMedia(raw: unknown, appId: number) {
  const item = records(record(record(raw).response).store_items)
    .find(item => item.appid === appId && item.success === 1 && item.visible === true)
  const artwork = parseSteamArtwork(appId, item?.assets)
  const trailers = record(item?.trailers)
  const hlsPath = new RegExp(`^${appId}/\\d+/[a-f0-9]{32,64}/\\d+/[a-z0-9_-]+\\.m3u8$`, 'i')
  const movies = [...records(trailers.highlights), ...records(trailers.other_trailers)].flatMap((trailer): GamePreviewMedia[] => {
    if (!Number.isSafeInteger(trailer.trailer_id)) return []
    const sources = steamMediaSources(...records(trailer.adaptive_trailers).flatMap(source =>
      source.encoding === 'hls_h264' && typeof source.cdn_path === 'string' && hlsPath.test(source.cdn_path)
        ? [trailerCdn + source.cdn_path] : []))
    if (!sources.length) return []
    const format = trailer.trailer_url_format
    const thumbnails = typeof format === 'string' && /^steam\/apps\/\$\{FILENAME\}(?:\?t=\d+)?$/.test(format)
      ? steamMediaSources(...[trailer.screenshot_medium, trailer.screenshot_full].flatMap(filename =>
        typeof filename === 'string' && /^\d+\/(?:[a-f0-9]{32,64}\/)?movie[._a-z0-9]+\.jpg$/i.test(filename)
          ? [imageCdn + format.replace('${FILENAME}', filename)] : []))
      : []
    return [{ type: 'video', id: `browse-movie-${trailer.trailer_id}`, sources, thumbnails,
      name: typeof trailer.trailer_name === 'string' ? trailer.trailer_name : undefined }]
  })
  const screenshotPath = new RegExp(`^steam/apps/${appId}/(?:[a-f0-9]{32,64}/)?ss_[a-f0-9]{32,64}\\.jpg(?:\\?t=\\d+)?$`, 'i')
  const screenshots = records(record(item?.screenshots).all_ages_screenshots).flatMap((screen): GamePreviewMedia[] => {
    if (typeof screen.filename !== 'string' || !screenshotPath.test(screen.filename)) return []
    const full = imageCdn + screen.filename
    const thumbnail = full.replace(/\.jpg(?=\?|$)/i, '.600x338.jpg')
    return [{ type: 'image', id: `browse-screen-${screen.filename.split('?')[0]}`, sources: steamMediaSources(full, thumbnail),
      thumbnails: steamMediaSources(thumbnail, full) }]
  })
  const items = new Map([...movies, ...screenshots].map(media => [media.id, media]))
  return { items: [...items.values()], artwork }
}

export async function fetchSteamPreviewMedia(appId: number, language: string, countryCode: string, signal: AbortSignal) {
  const input = {
    ids: [{ appid: appId }],
    context: { language, country_code: countryCode },
    data_request: { include_assets: true, include_screenshots: true, include_trailers: true },
  }
  const response = await desktopFetch(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
  })
  if (!response.ok) throw new Error('Steam preview media unavailable')
  return parseSteamPreviewMedia(await response.json(), appId)
}
