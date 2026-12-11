import { app, BrowserWindow, dialog, nativeImage } from 'electron'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ipcMain } from './ipcSecurity'
import { writeClipboardImage } from './clipboardService'
import { WRAPPED_CARD_HEIGHT, WRAPPED_CARD_WIDTH, type WrappedCardRequest, type WrappedCardResult } from '../src/services/wrappedCardFormat'

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const MAX_PNG_BYTES = 7 * 1024 * 1024
let exporting = false

function validateRequest(value: unknown): WrappedCardRequest | undefined {
  if (!value || typeof value !== 'object') return
  const { action, month, png } = value as Partial<WrappedCardRequest>
  if ((action !== 'copy' && action !== 'save') || typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
    !(png instanceof Uint8Array) || png.byteLength < 33 || png.byteLength > MAX_PNG_BYTES) return
  const bytes = Buffer.from(png.buffer, png.byteOffset, png.byteLength)
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR' ||
    bytes.readUInt32BE(16) !== WRAPPED_CARD_WIDTH || bytes.readUInt32BE(20) !== WRAPPED_CARD_HEIGHT) return
  return { action, month, png: bytes }
}

export async function exportWrappedCard(owner: BrowserWindow | null, input: unknown): Promise<WrappedCardResult> {
  const request = validateRequest(input)
  if (!request || exporting) return { success: false }
  exporting = true
  try {
    const bytes = Buffer.from(request.png.buffer, request.png.byteOffset, request.png.byteLength)
    const image = nativeImage.createFromBuffer(bytes)
    const { width, height } = image.getSize()
    if (image.isEmpty() || width !== WRAPPED_CARD_WIDTH || height !== WRAPPED_CARD_HEIGHT) return { success: false }
    if (request.action === 'copy') return { success: await writeClipboardImage(bytes) }
    const options: Electron.SaveDialogOptions = {
      defaultPath: path.join(app.getPath('pictures'), 'Eclipse-Wrapped-' + request.month + '.png'),
      filters: [{ name: 'PNG', extensions: ['png'] }],
    }
    const { canceled, filePath } = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
    if (canceled || !filePath) return { success: false, canceled: true }
    const hasExtension = /\.png$/i.test(filePath)
    await writeFile(hasExtension ? filePath : filePath + '.png', bytes, { flag: hasExtension ? 'w' : 'wx' })
    return { success: true }
  } catch {
    return { success: false }
  } finally { exporting = false }
}

export function initWrappedCardIPC() {
  ipcMain.handle('wrapped:export-card', (event, request: unknown) =>
    exportWrappedCard(BrowserWindow.fromWebContents(event.sender), request))
}
