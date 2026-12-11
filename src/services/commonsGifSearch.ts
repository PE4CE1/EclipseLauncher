import { chatGifUrl } from './chatPresentation'

export interface CommonsGif { id: string; title: string; url: string; thumbnail: string }

interface CommonsResponse {
  error?: unknown
  continue?: { gsroffset?: number }
  query?: { pages?: { pageid: number; index: number; title: string; imageinfo?: { url?: string; thumburl?: string; mime?: string; size?: number }[] }[] }
}

function usableThumbnail(value: string | undefined, original: string, size: number) {
  if (!value) return null
  if (size <= 256_000 && chatGifUrl(value) === original) return original
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      ['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname) &&
      url.pathname.startsWith('/wikipedia/commons/thumb/') && /\.(gif|jpe?g|png|webp)$/i.test(url.pathname) ? url.origin + url.pathname : null
  } catch { return null }
}

export async function searchCommonsGifs(term: string, offset: number, signal: AbortSignal) {
  const query = term.trim().slice(0, 72).replace(/["\\:]/g, ' ')
  const params = new URLSearchParams({ action: 'query', origin: '*', format: 'json', formatversion: '2', generator: 'search', gsrnamespace: '6',
    gsrsearch: `filemime:image/gif ${query}`, gsrlimit: '18', gsroffset: String(offset), prop: 'imageinfo', iiprop: 'url|mime|size', iiurlwidth: '160' })
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]), credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
  })
  if (!response.ok) throw Error('GIF search unavailable')
  const data: CommonsResponse = await response.json()
  if (data.error) throw Error('GIF search unavailable')
  const items: CommonsGif[] = []
  const pages = Array.isArray(data.query?.pages) ? data.query.pages.slice(0, 18) : []
  for (const page of pages.sort((a, b) => a.index - b.index)) {
    const media = page.imageinfo?.[0]
    if (media?.mime !== 'image/gif' || !media.size || media.size > 10_000_000 || typeof media.url !== 'string' || typeof page.title !== 'string') continue
    const url = chatGifUrl(media.url)
    if (!url?.startsWith('https://upload.wikimedia.org/')) continue
    const thumbnail = usableThumbnail(media.thumburl, url, media.size)
    items.push({ id: `commons-${page.pageid}`, url, thumbnail: thumbnail ?? '', title: page.title.replace(/^File:/i, '').replace(/\.gif$/i, '').replace(/_/g, ' ').slice(0, 130) })
  }
  const next = data.continue?.gsroffset
  return { items, next: typeof next === 'number' && Number.isInteger(next) && next > offset && next < 5000 ? next : null }
}
