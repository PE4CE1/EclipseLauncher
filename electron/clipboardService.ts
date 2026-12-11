import { clipboard, ClipboardItem } from 'electron'
import { ipcMain } from './ipcSecurity'

async function writeWithRetry(write: () => Promise<void>): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await write()
      return true
    } catch {
      // Windows can briefly lock the clipboard while another application reads it.
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 30 * (attempt + 1)))
    }
  }
  return false
}

export async function writeClipboardText(value: unknown): Promise<{ success: boolean }> {
  if (typeof value !== 'string' || !value.length || value.length > 65_536 || value.includes('\0')) return { success: false }
  return { success: await writeWithRetry(() => clipboard.writeText(value)) }
}

export function writeClipboardImage(png: Uint8Array): Promise<boolean> {
  const item = new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })
  return writeWithRetry(() => clipboard.write([item]))
}

export function initClipboardIPC(): void {
  ipcMain.handle('clipboard:write-text', (_event, value: unknown) => writeClipboardText(value))
}
