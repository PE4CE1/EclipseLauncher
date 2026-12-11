import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { normalizeStoredWallpaperEntry } from './wallpaperCatalog'
import { loadWallpaper } from './wallpaperLibrary'
import type { LiveWallpaperEntry } from '../src/types/wallpapers'

const videoName = 'wallpaper.mp4'
const originalName = 'wallpaper.mlw'
const projectName = 'project.json'
const maxBytes = 512 * 1024 * 1024
const isMlw = (bytes: Buffer) => bytes.toString('ascii', 0, 9) === 'MLW.VIDEO'

async function writeBounded(source: NodeJS.ReadableStream, file: string, signal: AbortSignal) {
  let bytes = 0
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length
      if (bytes > maxBytes) done(new Error('Wallpaper download is too large'))
      else done(null, chunk)
    },
  })
  await pipeline(source, limit, createWriteStream(file, { flags: 'wx' }), { signal })
  if (!bytes) throw new Error('Empty wallpaper download')
}

async function header(file: string) {
  const handle = await fs.open(file, 'r')
  try {
    const bytes = Buffer.alloc(12)
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
    return bytes.subarray(0, bytesRead)
  } finally { await handle.close() }
}

async function removeFiles(directory: string) {
  for (const name of [videoName, originalName, projectName]) {
    await fs.unlink(path.join(directory, name)).catch(error => { if (error.code !== 'ENOENT') throw error })
  }
  await fs.rmdir(directory)
}

export async function saveLiveWallpaperDownload(root: string,
  { entry, response }: { entry: LiveWallpaperEntry; response: Response }, signal: AbortSignal) {
  const length = Number(response.headers.get('content-length'))
  const contentType = response.headers.get('content-type') || ''
  if (response.status !== 200 || !response.body || length > maxBytes || /^text\//i.test(contentType)) {
    await response.body?.cancel()
    throw new Error('Invalid wallpaper download response')
  }
  try { await fs.mkdir(root, { recursive: true }) }
  catch (error) { await response.body.cancel(); throw error }
  const temporary = await fs.mkdtemp(path.join(root, '.download-')).catch(async error => {
    await response.body!.cancel()
    throw error
  })
  try {
    const video = path.join(temporary, videoName)
    await writeBounded(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream<Uint8Array>), video, signal)
    if ((await header(video)).toString('ascii', 4, 8) !== 'ftyp') throw new Error('Invalid desktop wallpaper download')
    await fs.writeFile(path.join(temporary, projectName), JSON.stringify({
      type: 'video', file: videoName, title: entry.title, liveWallpaper: entry,
    }), { flag: 'wx' })
    signal.throwIfAborted()
    await fs.rename(temporary, path.join(root, entry.id))
  } catch (error) {
    await removeFiles(temporary).catch(() => {})
    throw error
  }
}

export async function loadLiveWallpaperDownload(root: string, id: string) {
  if (!/^[\da-f]{32}$/.test(id)) return
  try {
    const directory = path.join(root, id)
    if (!(await fs.lstat(directory)).isDirectory()) return
    const project = path.join(directory, projectName)
    const stat = await fs.lstat(project)
    if (!stat.isFile() || stat.size > 4096) return
    const metadata = JSON.parse(await fs.readFile(project, 'utf8'))
    const entry = normalizeStoredWallpaperEntry(metadata.liveWallpaper ?? metadata.myLiveWallpaper)
    if (!entry || entry.id !== id) return
    const files = await loadWallpaper(project)
    if (!files) return
    if (metadata.file === originalName) {
      const filePath = path.join(directory, originalName)
      const file = await fs.lstat(filePath)
      if (!file.isFile() || file.size > maxBytes || !isMlw(await header(filePath))) return
      return { ...files, item: { ...files.item, preview: entry.preview, downloadedFrom: entry.page, originalFormat: 'mlw' as const, filePath } }
    }
    if (!files.source || path.basename(files.source) !== videoName) return
    return { ...files, item: { ...files.item, preview: entry.preview, downloadedFrom: entry.page,
      resolution: entry.resolution, previewCopy: metadata.previewCopy === true } }
  } catch { return }
}

export async function removeLiveWallpaperDownload(root: string, id: string) {
  if (!/^[\da-f]{32}$/.test(id)) throw new Error('Invalid wallpaper download')
  const directory = path.join(root, id)
  if (!(await fs.lstat(directory)).isDirectory()) throw new Error('Wallpaper download is missing')
  const retired = path.join(root, '.delete-' + randomUUID())
  await fs.rename(directory, retired)
  try { await removeFiles(retired) }
  catch (error) { await fs.rename(retired, directory).catch(() => {}); throw error }
}
