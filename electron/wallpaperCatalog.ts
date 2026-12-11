import { createHash } from 'node:crypto'
import { load } from 'cheerio/slim'
import { liveWallpaperCategories, liveWallpaperProviderForPage, liveWallpaperProviders, type LiveWallpaperEntry,
  type LiveWallpaperPage, type LiveWallpaperProvider, type LiveWallpaperQuery } from '../src/types/wallpapers'
import { wallpaperOrigin, type WallpaperFiles } from './wallpaperLibrary'

const motion = liveWallpaperProviders.motionbgs.origin
const desktop = liveWallpaperProviders.desktophut.origin
const desktopMedia = 'https://media.desktophut.com'
const retiredOrigin = 'https://mylivewallpapers.com'
const cardLimit = 48
const htmlLimit = 2 * 1024 * 1024

function publicUrl(value: unknown, base?: string) {
  if (typeof value !== 'string' || !value || value.length > 2000) return
  try {
    const url = new URL(value, base)
    if (url.protocol === 'https:' && !url.username && !url.password) return url
  } catch { return }
}

export function liveWallpaperPageUrl(value: unknown) {
  const url = publicUrl(value)
  if (!url || !liveWallpaperProviderForPage(url.href) || !/^\/[a-z\d][a-z\d-]*\/?$/i.test(url.pathname)) return
  return url.origin + url.pathname.replace(/\/$/, '')
}

export function storedWallpaperPageUrl(value: unknown) {
  const current = liveWallpaperPageUrl(value)
  if (current) return current
  const url = publicUrl(value)
  if (url?.origin === retiredOrigin && /^\/[a-z\d-]+\/[a-z\d-]+\/$/i.test(url.pathname)) return retiredOrigin + url.pathname
}

function pictureUrl(value: unknown, provider: LiveWallpaperProvider) {
  const origin = liveWallpaperProviders[provider].origin
  const url = publicUrl(value, origin)
  if (!url || !/\.(?:png|webp|jpe?g|avif)$/i.test(url.pathname)) return
  if (provider === 'motionbgs' && url.origin === motion && /^\/(?:i\/c\/\d+x\d+\/)?media\/\d+\//.test(url.pathname)) return url.href
  if (provider === 'desktophut' && [desktop, desktopMedia].includes(url.origin) && url.pathname.startsWith('/images/')) return url.href
}

function mediaUrl(value: unknown, provider: LiveWallpaperProvider, original = false) {
  const url = publicUrl(value, liveWallpaperProviders[provider].origin)
  if (!url) return
  if (provider === 'motionbgs' && url.origin === motion) {
    if (original && /^\/dl\/(?:4k|hd|qhd|uw|fhd|2k|8k|sd|pc)\/\d+\/?$/.test(url.pathname)) {
      return motion + url.pathname.replace(/\/?$/, '/')
    }
    if (/^\/media\/\d+\/[^/]+\.mp4$/i.test(url.pathname)) return motion + url.pathname
  }
  if (provider === 'desktophut' && [desktop, desktopMedia].includes(url.origin)
    && new RegExp(original ? '^/files/[^/]+\\.mp4$' : '^/previews/[^/]+\\.mp4$', 'i').test(url.pathname)) return url.href
}

function resolutionLabel(value: unknown) {
  if (typeof value !== 'string') return
  const size = value.match(/\b(\d{3,5})\s*[x×]\s*(\d{3,5})\b/i)
  if (size) return size[1] + ' × ' + size[2]
  return value.trim().match(/^(?:[248]K|(?:\d{3,4})P|QHD|FHD|HD)$/i)?.[0].toUpperCase()
}

interface EntryFields { page?: unknown; title?: unknown; preview?: unknown; resolution?: unknown }
const titleText = (value: unknown) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 180) : ''
const idForPage = (page: string) => createHash('sha256').update(page).digest('hex').slice(0, 32)

export function normalizeStoredWallpaperEntry(detail: EntryFields | null | undefined) {
  const page = storedWallpaperPageUrl(detail?.page)
  const title = titleText(detail?.title)
  if (!page || !title) return
  const provider = liveWallpaperProviderForPage(page)
  return { page, id: idForPage(page), title, preview: provider ? pictureUrl(detail?.preview, provider) : undefined,
    resolution: resolutionLabel(detail?.resolution) }
}

export function normalizeLiveWallpaperEntry(detail: EntryFields | null | undefined): LiveWallpaperEntry | undefined {
  const record = normalizeStoredWallpaperEntry(detail)
  if (!record) return
  const provider = liveWallpaperProviderForPage(record.page)
  if (provider) return { ...record, provider, kind: 'video' }
}

const motionTags: Record<string, string> = { cars: 'car', animals: 'animal', movies: 'tv' }
const desktopTags: Record<string, string> = { games: 'gaming', movies: 'movies-and-tv' }

export function makeLiveWallpaperQuery(query: Partial<LiveWallpaperQuery> = {}) {
  const provider: LiveWallpaperProvider = query.provider === 'desktophut' ? 'desktophut' : 'motionbgs'
  const origin = liveWallpaperProviders[provider].origin
  const page = typeof query.page === 'number' && Number.isInteger(query.page) ? Math.min(5000, Math.max(1, query.page)) : 1
  const category = liveWallpaperCategories.find(([id]) => id === query.category)?.[0]
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : ''
  if (provider === 'desktophut') {
    const term = search.replace(/[\/\\]+/g, ' ').trim() || (category && (desktopTags[category] || category))
    const url = new URL(term && term !== '.' && term !== '..' ? '/search/' + encodeURIComponent(term) : '/', origin)
    if (page > 1) url.searchParams.set('page', String(page))
    return { url, page, provider }
  }
  if (search) {
    const url = new URL('/search', origin)
    url.searchParams.set('q', search)
    if (page > 1) url.searchParams.set('page', String(page))
    return { url, page, provider }
  }
  const prefix = category === '4k' ? '/4k/' : category ? '/tag:' + (motionTags[category] || category) + '/' : '/'
  return { url: new URL(prefix + (page > 1 ? page + '/' : ''), origin), page, provider }
}

export function parseLiveWallpaperPage(html: string, url: URL, provider: LiveWallpaperProvider, page: number): LiveWallpaperPage {
  const $ = load(html)
  const entries = new Map<string, LiveWallpaperEntry>()
  const isMotion = provider === 'motionbgs'
  const cards = $(isMotion ? 'main .tmb > a[href]' : 'a.wallpaper-card[href]')
  for (const card of cards.get()) {
    if (entries.size >= cardLimit) break
    const node = $(card)
    const resolution = (node.find(isMotion ? '.frm' : '.badge-res').first().text()).trim()
    const dimensions = resolution.match(/^(\d+)\s*[x×]\s*(\d+)$/i)
    if (!isMotion && (!dimensions || Number(dimensions[1]) < Number(dimensions[2]))) continue
    const pageUrl = publicUrl(node.attr('href'), url.href)
    if (pageUrl?.origin !== url.origin) continue
    const item = normalizeLiveWallpaperEntry({ page: pageUrl.href,
      title: isMotion ? node.find('.ttl').text() : node.attr('aria-label')?.replace(/\s+—\s+animated wallpaper$/i, ''),
      preview: node.find('img').first().attr('src'), resolution })
    if (item) entries.set(item.page, item)
  }
  const next = publicUrl($('link[rel="next"], a[rel="next"], .larrow a[href="/2/"]').first().attr('href'), url.href)
  return { items: [...entries.values()], page, hasNext: !!next && next.origin === url.origin && next.href !== url.href }
}

export function parseLiveWallpaperDetails(html: string, page: string) {
  const provider = liveWallpaperProviderForPage(page)
  if (!provider) return
  const $ = load(html)
  const video = $(provider === 'motionbgs' ? 'main video' : '#nativePlayer').first()
  const previewVideo = mediaUrl(video.find('source').first().attr('src') || video.attr('src') || video.attr('data-src'), provider)
  const picture = video.attr('poster') || $('meta[property="og:image"]').attr('content')
  let download: { url: string; resolution?: string } | undefined
  if (provider === 'motionbgs') {
    let bestPixels = 0
    for (const anchor of $('.download a[href]').get()) {
      const link = $(anchor)
      const url = mediaUrl(link.attr('href'), provider, true)
      const size = resolutionLabel(link.find('.text-xs').text())
      const parts = size?.match(/^(\d+) × (\d+)$/)
      if (!url || !parts || Number(parts[1]) < Number(parts[2])) continue
      const pixels = Number(parts[1]) * Number(parts[2])
      if (pixels > bestPixels) { bestPixels = pixels; download = { url, resolution: size } }
    }
  } else {
    const anchor = $('#primaryDownloadBtn')
    const url = mediaUrl(anchor.attr('href'), provider, true)
    if (url) download = { url, resolution: resolutionLabel(anchor.text().match(/\b\d{3,5}\s*[x×]\s*\d{3,5}\b|\b4K\b|\b1080p\b/i)?.[0]) }
  }
  if (!previewVideo && !download) return
  const heading = $('h1').first().text().replace(/\s+Live Wallpaper\s*$/i, '')
  const entry = normalizeLiveWallpaperEntry({ page, title: heading, preview: picture, resolution: download?.resolution })
  if (entry) return { entry, previewVideo, download }
}

export function liveWallpaperRecord(address: unknown, detail: { video?: unknown; title?: unknown; picture?: unknown; resolution?: unknown }): WallpaperFiles | undefined {
  const entry = normalizeLiveWallpaperEntry({ page: address, title: detail.title, preview: detail.picture, resolution: detail.resolution })
  if (!entry) return
  const remoteVideo = mediaUrl(detail.video, entry.provider)
  return { input: entry.page, root: '', remoteVideo, item: {
    id: entry.id, title: entry.title, kind: 'video', preview: entry.preview, resolution: entry.resolution,
    previewVideo: remoteVideo ? wallpaperOrigin(entry.id) + '/video' : undefined, playable: !!remoteVideo, still: false,
  } }
}

async function fetchPublic(url: string, accept: (next: URL) => boolean, options: RequestInit) {
  let address = url
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetch(address, { ...options, redirect: 'manual' })
    if (![301, 302, 303, 307, 308].includes(response.status)) return response
    const next = publicUrl(response.headers.get('location'), address)
    await response.body?.cancel()
    if (!next || !accept(next)) throw new Error('Unsupported wallpaper redirect')
    address = next.href
  }
  throw new Error('Too many wallpaper redirects')
}

async function readHtml(url: URL, signal: AbortSignal) {
  const response = await fetchPublic(url.href, next => next.origin === url.origin, { signal })
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/html')) {
    await response.body?.cancel()
    throw new Error('Wallpaper catalog is unavailable')
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0, html = ''
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) return html + decoder.decode()
      bytes += chunk.value.byteLength
      if (bytes > htmlLimit) throw new Error('Wallpaper catalog page is too large')
      html += decoder.decode(chunk.value, { stream: true })
    }
  } finally { await reader.cancel().catch(() => {}) }
}

export function createWallpaperCatalog() {
  const lifetime = new AbortController()
  const cache = new Map<string, { until: number; result: Promise<string> }>()
  function read(url: URL) {
    const saved = cache.get(url.href)
    if (saved && saved.until > Date.now()) return saved.result
    const result = readHtml(url, AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)]))
    const entry = { until: Date.now() + 180_000, result }
    if (cache.size >= 24) {
      const oldest = cache.keys().next().value
      if (oldest) cache.delete(oldest)
    }
    cache.set(url.href, entry)
    void result.catch(() => { if (cache.get(url.href) === entry) cache.delete(url.href) })
    return result
  }
  async function details(address: unknown) {
    const page = liveWallpaperPageUrl(address)
    if (!page) throw new Error('Invalid wallpaper page')
    return parseLiveWallpaperDetails(await read(new URL(page)), page)
  }
  return {
    async catalog(query?: Partial<LiveWallpaperQuery>) {
      const { url, page, provider } = makeLiveWallpaperQuery(query ?? {})
      return parseLiveWallpaperPage(await read(url), url, provider, page)
    },
    async details(address: unknown) {
      const info = await details(address)
      if (info) return liveWallpaperRecord(info.entry.page, {
        video: info.previewVideo, title: info.entry.title, picture: info.entry.preview, resolution: info.entry.resolution,
      })
    },
    async download(address: string, signal: AbortSignal) {
      const info = await details(address)
      if (!info?.download) throw new Error('No desktop download is available')
      const response = await fetchPublic(info.download.url, next => !!mediaUrl(next.href, info.entry.provider, true), {
        signal, headers: { Referer: info.entry.page },
      })
      return { entry: info.entry, response }
    },
    dispose() { lifetime.abort(); cache.clear() },
  }
}

export async function serveLiveWallpaperVideo(request: Request, raw: string) {
  const url = mediaUrl(raw, 'motionbgs') || mediaUrl(raw, 'desktophut')
  if (!url || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 })
  const range = request.headers.get('range')
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return new Response(null, { status: 416 })
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), 9000)
  try {
    const response = await fetch(url, { method: request.method, redirect: 'error',
      headers: range ? { Range: range } : undefined, signal: AbortSignal.any([deadline.signal, request.signal]) })
    if ((!response.ok && response.status !== 416) || (response.ok && !/^video\/mp4(?:;|$)/i.test(response.headers.get('content-type') || ''))) {
      await response.body?.cancel()
      return new Response(null, { status: 502 })
    }
    const headers = new Headers({ 'Content-Type': 'video/mp4', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' })
    for (const name of ['accept-ranges', 'content-length', 'content-range']) {
      const value = response.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new Response(response.body, { status: response.status, headers })
  } catch { return new Response(null, { status: 502 }) }
  finally { clearTimeout(timer) }
}
