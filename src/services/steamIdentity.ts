export const STEAM_ACCOUNT_BASE = 76561197960265728n

export function isSteamId(value: unknown): value is string {
  return typeof value === 'string' && /^\d{17}$/.test(value) &&
    BigInt(value) > STEAM_ACCOUNT_BASE && BigInt(value) <= STEAM_ACCOUNT_BASE + 0xffffffffn
}

export function steamProfileUrl(value: unknown): string | null {
  return isSteamId(value) ? 'https://steamcommunity.com/profiles/' + value : null
}
