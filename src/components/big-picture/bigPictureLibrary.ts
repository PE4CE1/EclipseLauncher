import { isLocallyInstalled } from '../../services/gameInstallation'
import { getLibrarySteamId } from '../../services/libraryArtwork'
import type { SteamGame } from '../../services/steamService'
import type { InstalledGame, LibraryGame } from '../../types/game'
import type { PictureGame } from './BigPictureArtwork'

type LibraryEntry = { game: PictureGame; steamId?: number }
const nameKey = (name: string) => name.replace(/[™®©]/g, '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

export function pictureLibrary(installed: InstalledGame[], saved: LibraryGame[], favorites: string[]): PictureGame[] {
  const favorite = new Set(favorites)
  const entries: LibraryEntry[] = []
  const byId = new Map<string, LibraryEntry>()
  const bySteam = new Map<number, LibraryEntry>()
  const byName = new Map<string, LibraryEntry>()

  for (const source of [...installed, ...saved]) {
    if (!source.name?.trim()) continue
    const steamId = getLibrarySteamId(source)
    const key = nameKey(source.name)
    const sameName = key ? byName.get(key) : undefined
    const sameIdentity = (steamId ? bySteam.get(steamId) : undefined) ?? byId.get(source.id)
      ?? (sameName && (!steamId || !sameName.steamId || sameName.steamId === steamId) ? sameName : undefined)
    const local = isLocallyInstalled(source)
    const target = local ? (source.launchUrl || ('executable' in source ? source.executable : undefined)) : undefined
    const game: PictureGame = { ...source, steamId: steamId ?? source.steamId, installed: local, launchUrl: target, isFavorite: favorite.has(source.id) }
    const entry = sameIdentity ?? { game, steamId }
    if (sameIdentity) {
      const previous = sameIdentity.game
      entry.game = {
        ...game, ...previous,
        steamId: previous.steamId ?? game.steamId,
        coverImage: previous.coverImage || game.coverImage,
        launchUrl: previous.launchUrl || target,
        installed: previous.installed || local,
        isFavorite: previous.isFavorite || game.isFavorite,
        lastPlayed: Math.max(previous.lastPlayed || 0, game.lastPlayed || 0),
        playTimeMinutes: Math.max(previous.playTimeMinutes || 0, game.playTimeMinutes || 0),
      }
    } else entries.push(entry)
    entry.steamId ??= steamId
    if (entry.steamId) bySteam.set(entry.steamId, entry)
    byId.set(source.id, entry)
    if (key && !sameName) byName.set(key, entry)
  }
  return entries.map(({ game }) => game).sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || a.name.localeCompare(b.name))
}

export function shopPictureGame(game: SteamGame, de: boolean, local?: PictureGame): PictureGame {
  return {
    id: `shop-${game.steamId}`, platform: 'steam', ...local, steamId: game.steamId, name: game.name,
    heroImage: game.heroImage, headerImage: game.headerImage, genres: game.genres,
    store: {
      price: game.isFree ? (de ? 'Kostenlos' : 'Free') : game.priceFormatted,
      initialPrice: game.initialPriceFormatted, discount: game.discountPercent, description: game.shortDescription,
    },
  }
}
