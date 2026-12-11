import type { InstalledGame } from '../types/game'
import { isLocallyInstalled } from './gameInstallation'
import { extractAppIdFromPlaceholder, getHardcodedSteamId, getKnownSteamGameName, isPlaceholderAppName } from './steamService'

export const SIDEBAR_GAME_LIMIT = 50
type ActiveGame = { id: string; name: string } | null | undefined

export const sidebarGameNameKey = (name?: string) => name?.toLowerCase().replace(/[^a-z0-9]/g, '') || ''

export function getSidebarGameDetails(game: InstalledGame) {
  const roblox = game.name.toLowerCase() === 'roblox' || game.id === 'roblox' || game.steamId === 999001
  const steamId = game.steamId || (game.platform === 'steam' ? Number(game.appId) : 0) || (roblox ? 999001 :
    extractAppIdFromPlaceholder(game.name, game.appId) || getHardcodedSteamId(game.name) || undefined)
  const name = steamId && isPlaceholderAppName(game.name, game.appId || steamId) ? getKnownSteamGameName(steamId) || game.name : game.name
  return { steamId, name }
}

export function isSidebarGamePlaying(game: InstalledGame, active: ActiveGame): boolean {
  if (!active) return false
  const roblox = game.name.toLowerCase() === 'roblox' || game.id === 'roblox' || game.steamId === 999001
  if (roblox && (sidebarGameNameKey(active.name) === 'roblox' || /^roblox$|^999001$/i.test(active.id))) return true
  return sidebarGameNameKey(active.name) === sidebarGameNameKey(game.name) ||
    active.id === String(game.steamId) || active.id === game.launchUrl || active.id === game.id
}

export function sortSidebarGames(games: InstalledGame[], active: ActiveGame): InstalledGame[] {
  return games.filter(isLocallyInstalled).sort((a, b) =>
    Number(isSidebarGamePlaying(b, active)) - Number(isSidebarGamePlaying(a, active)) ||
    (b.lastPlayed || 0) - (a.lastPlayed || 0) ||
    (b.playTimeMinutes || 0) - (a.playTimeMinutes || 0) || a.name.localeCompare(b.name))
}
