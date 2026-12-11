import catalog from '../assets/wand-map-links.json'
import { desktopFetch } from './httpClient'
import { WAND_MAP_LANGUAGE, WAND_MAPS_ORIGIN } from './wandMapPolicy'

export type WandMapLink = { slug: string; title: string }

// Only public directory links are bundled. The individual maps stay on Wand.
export const wandMapGames: WandMapLink[] = catalog.map(([slug, title]) => ({ slug, title }))
const gamesBySlug = new Map(wandMapGames.map(game => [game.slug, game]))
const titleKey = (title: string) => title.replace(/[™®©]/g, '').normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const gamesByTitle = new Map<string, WandMapLink | undefined>()
for (const game of wandMapGames) {
  const key = titleKey(game.title)
  gamesByTitle.set(key, gamesByTitle.has(key) ? undefined : game)
}
const steamMapSlugs = new Map<number, string | null>([
  [254700, null], // Resident Evil 4 (2005) has different maps from the remake.
  [2050650, 'resident-evil-4'],
  [271590, 'grand-theft-auto-v'],
  [3240220, 'grand-theft-auto-v-enhanced'],
  [292030, 'the-witcher-3'],
  [739630, 'phasmophobia'],
])

export function findWandMapGame(title: string, steamId?: number | null): WandMapLink | undefined {
  const steamSlug = steamId ? steamMapSlugs.get(steamId) : undefined
  if (steamSlug !== undefined) return steamSlug ? gamesBySlug.get(steamSlug) : undefined
  const key = titleKey(title)
  if (key === 'residentevil4remake') return gamesBySlug.get('resident-evil-4')
  return gamesByTitle.get(key)
}

export function filterWandMapGames(games: WandMapLink[], search: string) {
  const key = titleKey(search)
  return key ? games.filter(game => titleKey(game.title).includes(key) || titleKey(game.slug).includes(key)) : games
}

function wandMapPath(game?: WandMapLink, map?: WandMapLink) {
  if (!game) return '/maps'
  const gamePath = `/maps/${encodeURIComponent(game.slug)}`
  return map ? `${gamePath}/${encodeURIComponent(map.slug)}` : gamePath
}

export function wandMapUrl(game?: WandMapLink, map?: WandMapLink) {
  return WAND_MAPS_ORIGIN + wandMapPath(game, map)
}

export function wandMapBrowserUrl(game?: WandMapLink, map?: WandMapLink) {
  return `${WAND_MAPS_ORIGIN}/en${wandMapPath(game, map)}`
}

export async function loadWandMapLinks(game: WandMapLink | undefined, signal: AbortSignal): Promise<WandMapLink[]> {
  const url = wandMapUrl(game)
  const response = await desktopFetch(url, { signal, credentials: 'omit', headers: { 'Accept-Language': WAND_MAP_LANGUAGE } })
  if (!response.ok || new URL(response.url || url).origin !== WAND_MAPS_ORIGIN) throw Error('Wand map index unavailable')

  // Read public navigation only. A detached template keeps site scripts and images inert.
  const template = document.createElement('template')
  template.innerHTML = await response.text()
  const links = new Map<string, WandMapLink>()
  const prefix = game ? `/maps/${game.slug}/` : '/maps/'
  for (const anchor of template.content.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')) {
    const href = (anchor.getAttribute('href') || '').replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/maps\/)/i, '')
    if (!href.startsWith(prefix)) continue
    const slug = href.slice(prefix.length)
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) continue
    const title = (game ? anchor.textContent : anchor.querySelector('h4')?.textContent)?.replace(/\s*→\s*$/, '').trim()
    if (title && title.length <= 160 && !links.has(slug)) links.set(slug, { slug, title })
  }
  if (!links.size) throw Error('No public map links found')
  return [...links.values()]
}
