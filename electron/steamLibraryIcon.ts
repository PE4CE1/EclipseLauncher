import { open, readdir } from 'node:fs/promises'
import path from 'node:path'
import type { InstalledGame } from '../src/types/game'

const MAX_ICON_BYTES = 24 * 1024

export async function readSteamLibraryIcon(steamPath: string, appId: string): Promise<InstalledGame['steamLibraryIcon']> {
  if (!/^\d+$/.test(appId)) return
  const directory = path.join(steamPath, 'appcache', 'librarycache', appId)
  try {
    const entries = await readdir(directory, { withFileTypes: true })
    // Steam stores its compact app icon as a root-level JPEG named by hash.
    // If multiple revisions exist, let the Store API identify the current one.
    const icons = entries.filter(entry => entry.isFile() && /^[a-f0-9]{40}\.jpg$/i.test(entry.name))
    if (icons.length !== 1) return
    const filename = icons[0].name
    const file = await open(path.join(directory, filename), 'r')
    try {
      const { size } = await file.stat()
      if (size < 4 || size > MAX_ICON_BYTES) return
      const bytes = Buffer.alloc(size)
      const { bytesRead } = await file.read(bytes, 0, size, 0)
      if (bytesRead !== size || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return
      return { hash: filename.slice(0, -4).toLowerCase(), dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}` }
    } finally {
      await file.close()
    }
  } catch { /* The public icon remains available if Steam has no local copy. */ }
}
