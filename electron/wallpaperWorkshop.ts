import { wallpaperGenres, wallpaperWorkshopUrl, type WallpaperKind, type WorkshopWallpaperPage, type WorkshopWallpaperQuery } from '../src/types/wallpapers'

const appId = 431960
const previewHosts = new Set(['images.steamusercontent.com', 'steamuserimages-a.akamaihd.net',
  'steamuserimages-a.akamaihd.net.edgesuite.net', 'ugc.akamai.steamstatic.com', 'ugc.fastly.steamstatic.com'])
const types = new Map<string, WallpaperKind>([['video', 'video'], ['web', 'web'], ['scene', 'scene'], ['application', 'application']])

export function makeWallpaperQuery(input: Partial<WorkshopWallpaperQuery> = {}) {
  const url = new URL(wallpaperWorkshopUrl)
  const page = Number.isInteger(input.page) ? Math.min(1000, Math.max(1, input.page!)) : 1
  const sort = input.sort === 'mostrecent' ? 'mostrecent' : 'trend'
  const search = typeof input.search === 'string' ? input.search.trim().slice(0, 100) : ''
  url.searchParams.set('l', input.language === 'de' ? 'german' : 'english')
  url.searchParams.set('actualsort', sort)
  url.searchParams.set('browsesort', sort)
  url.searchParams.set('p', String(page))
  if (search) url.searchParams.set('searchtext', search)
  if (input.kind && ['video', 'web', 'scene'].includes(input.kind)) {
    url.searchParams.append('requiredtags[]', input.kind[0].toUpperCase() + input.kind.slice(1))
  }
  const genre = wallpaperGenres.find(value => value === input.genre)
  if (genre) url.searchParams.append('requiredtags[]', genre)
  return url
}

function previewUrl(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 2000) return
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || !previewHosts.has(url.hostname) || url.username || url.password || url.port) return
    if (url.hostname === 'images.steamusercontent.com') url.searchParams.set('imw', '560')
    return url.href
  } catch { return }
}

const parse = (value: any) => typeof value === 'string' ? JSON.parse(value) : value

export function parseWallpaperPage(html: string): WorkshopWallpaperPage {
  const script = /<script\b[^>]*\bid="valve-ssr-data"[^>]*>([\s\S]*?)<\/script>/i.exec(html)
  if (!script) throw new Error('Steam Workshop returned an unsupported page')
  const root = JSON.parse(script[1])
  const queries = parse(parse(root.renderContext)?.queryData)?.queries
  const query = Array.isArray(queries) && queries.find(item => item?.queryKey?.[0] === 'workshop_browse' && item.queryKey[1]?.appid === appId)
  const result = query?.state?.data
  if (result?.eresult !== 1 || !Array.isArray(result.results)) throw new Error('Steam Workshop results are unavailable')
  const seen = new Set<string>()
  const items = (result.results as any[]).slice(0, 50).flatMap(item => {
    const id = item?.publishedfileid
    if (item?.consumer_appid !== appId || typeof id !== 'string' || !/^\d{1,20}$/.test(id) || seen.has(id)
      || typeof item.title !== 'string' || !item.title.trim()) return []
    seen.add(id)
    const tags: string[] = Array.isArray(item.tags) ? item.tags.slice(0, 30)
      .flatMap((tag: any) => typeof tag?.tag === 'string' ? [tag.tag.slice(0, 60)] : []) : []
    const kind = tags.map(tag => types.get(tag.toLowerCase())).find(Boolean) || 'unknown'
    return [{ id, title: item.title.trim().slice(0, 180), kind, tags,
      preview: previewUrl(item.preview_url),
      description: typeof item.short_description === 'string' ? item.short_description.trim().slice(0, 400) : undefined }]
  })
  return {
    items, page: Math.max(1, Number(result.current_page) || 1),
    lastPage: Math.max(1, Math.min(1000, Number(result.total_pages) || 1)),
    total: Math.max(0, Number(result.total_count) || 0),
  }
}

const cached = new Map<string, { expires: number; result: Promise<WorkshopWallpaperPage> }>()

export function fetchWorkshopWallpapers(input?: Partial<WorkshopWallpaperQuery>) {
  const url = makeWallpaperQuery(input ?? {})
  const key = url.href, existing = cached.get(key)
  if (existing && existing.expires > Date.now()) return existing.result
  const result = (async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(9000), redirect: 'error' })
    if (!response.ok || !response.body) throw new Error('Steam Workshop is unavailable')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let size = 0, html = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 3 * 1024 * 1024) throw new Error('Steam Workshop response is too large')
        html += decoder.decode(value, { stream: true })
      }
      return parseWallpaperPage(html + decoder.decode())
    } finally {
      await reader.cancel().catch(() => {})
    }
  })().catch(error => {
    if (cached.get(key)?.result === result) cached.delete(key)
    throw error
  })
  if (cached.size >= 24) cached.delete(cached.keys().next().value!)
  cached.set(key, { expires: Date.now() + 120_000, result })
  return result
}
