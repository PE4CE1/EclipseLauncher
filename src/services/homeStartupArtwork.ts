import type { QueryClient } from '@tanstack/react-query'
import { CURATED_HERO_GAMES } from '../hooks/useGames'
import { localizeCuratedGame } from '../i18n/gameContent'
import { homeDiscoveryQuery, homeRecommendationsQuery } from './homeQueries'
import { prepareHeroArtwork } from './heroArtwork'
import { warmHomePoster } from './libraryArtwork'
import { createConcurrentQueue } from './concurrentQueue'
import type { SteamGame } from './steamService'

function hero(game: SteamGame | undefined, signal: AbortSignal) {
  if (!game?.steamId) return
  return prepareHeroArtwork(game.steamId, game.name, game.screenshots?.[0] || game.headerImage, signal, game.heroImage)
}

export async function warmHomeStartup(client: QueryClient, language: string, startup: AbortSignal) {
  const signal = AbortSignal.any([startup, AbortSignal.timeout(8000)])
  void hero(CURATED_HERO_GAMES[0] && localizeCuratedGame(CURATED_HERO_GAMES[0], language), signal)
  const feed = await client.fetchQuery(homeDiscoveryQuery(language)).catch(() => undefined)
  if (signal.aborted) return
  const deals = (feed?.specials || []).slice(0, 5)
  const queue = createConcurrentQueue(3)
  const warm = (games: SteamGame[]) => Promise.all(games.map(game => queue.run(async () => {
    if (signal.aborted) return
    await warmHomePoster({ id: String(game.steamId), name: game.name, platform: 'steam', steamId: game.steamId, iconUrl: game.headerImage }, signal).catch(() => {})
  })))
  const quickCovers = warm(deals)
  const recommendations = await client.fetchQuery(homeRecommendationsQuery(language, feed)).catch(() => undefined)
  if (signal.aborted) return
  await Promise.all([quickCovers, hero(recommendations?.highlights[0], signal), warm((recommendations?.releases || []).slice(0, 6))])
}
