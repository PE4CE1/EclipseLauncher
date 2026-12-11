import { execFile } from 'node:child_process'
import { STEAM_ACCOUNT_BASE, steamProfileUrl } from '../src/services/steamIdentity'

export function readActiveSteamId(registry: string): string | null {
  const value = /^[\t ]*ActiveUser[\t ]+REG_DWORD[\t ]+(0x[0-9a-f]{1,8})[\t \r]*$/im.exec(registry)?.[1]
  const accountId = value ? BigInt(value) : 0n
  return accountId === 0n ? null : String(STEAM_ACCOUNT_BASE + accountId)
}

let profile: string | null = null
let pending: Promise<string | null> | undefined

export const cachedSteamProfile = () => profile

export function detectSteamProfile(): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.resolve(null)
  if (pending) return pending
  pending = new Promise<string | null>(resolve => {
    execFile('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam\\ActiveProcess', '/v', 'ActiveUser'],
      { windowsHide: true, timeout: 2500, maxBuffer: 8192 }, (error, output) => {
        const id = error ? null : readActiveSteamId(output)
        profile = steamProfileUrl(id)
        resolve(profile)
      })
  }).finally(() => { pending = undefined })
  return pending
}

