import { app, net, protocol } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, open, readdir, rename, stat, unlink, utimes } from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { COVER_CACHE_SCHEME, isPublicSteamImage } from '../src/services/coverCacheUrl'
import { createConcurrentQueue } from '../src/services/concurrentQueue'

export const COVER_CACHE_PROTOCOL: Electron.CustomScheme = {
  scheme: COVER_CACHE_SCHEME,
  privileges: { standard: true, secure: true, stream: true },
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const MAX_CACHE_BYTES = 128 * 1024 * 1024
const MAX_ENTRIES = 512
const TOUCH_INTERVAL_MS = 6 * 60 * 60_000
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function imageType(header: Buffer): string | undefined {
  if (header.length >= 3 && header[0] === 255 && header[1] === 216 && header[2] === 255) return 'image/jpeg'
  if (header.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png'
  if (header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (header.toString('ascii', 4, 8) === 'ftyp' && /avi[fs]/.test(header.toString('ascii', 8))) return 'image/avif'
}

async function inspect(file: string) {
  const handle = await open(file, 'r').catch(() => undefined)
  if (!handle) return
  try {
    const info = await handle.stat()
    if (!info.isFile() || !info.size || info.size > MAX_IMAGE_BYTES) return
    const header = Buffer.alloc(40)
    const { bytesRead } = await handle.read(header, 0, header.length, 0)
    const type = imageType(header.subarray(0, bytesRead))
    if (type) return { type, size: info.size, modified: info.mtimeMs }
  } finally { await handle.close() }
}

export function createCoverCache(directory: string, fetchImage = net.fetch) {
  const queue = createConcurrentQueue(6)
  const pending = new Map<string, Promise<void>>()
  let cleanup: ReturnType<typeof setTimeout> | undefined
  let pruning = false

  const prune = async () => {
    const names = await readdir(directory)
    const entries = await Promise.all(names.map(async name => {
      if (!/^[a-f0-9]{64}\.cover(?:\.[a-f0-9-]+\.tmp)?$/.test(name)) return
      const file = path.join(directory, name)
      const info = await stat(file).catch(() => undefined)
      if (!info?.isFile()) return
      if (name.endsWith('.tmp')) {
        if (Date.now() - info.mtimeMs > 60 * 60_000) await unlink(file).catch(() => {})
        return
      }
      return { file, info }
    }))
    const files = entries.filter(entry => entry !== undefined).sort((a, b) => b.info.mtimeMs - a.info.mtimeMs)
    let bytes = 0
    await Promise.all(files.map(({ file, info }, index) => {
      bytes += info.size
      if (index >= MAX_ENTRIES || bytes > MAX_CACHE_BYTES) return unlink(file).catch(() => {})
    }))
  }
  const schedulePrune = () => {
    if (cleanup) return
    cleanup = setTimeout(() => {
      cleanup = undefined
      if (pruning) { schedulePrune(); return }
      pruning = true
      void prune().catch(() => {}).finally(() => { pruning = false })
    }, 1200)
    cleanup.unref()
  }

  const download = async (url: string, file: string) => {
    await mkdir(directory, { recursive: true })
    const temporary = `${file}.${randomUUID()}.tmp`
    const signal = AbortSignal.timeout(8000)
    const response = await fetchImage(url, { credentials: 'omit', cache: 'force-cache', redirect: 'error', signal })
    const type = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
    if (!response.ok || !response.body || !type || !IMAGE_TYPES.has(type) || Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
      await response.body?.cancel()
      throw new Error('Unsupported cover')
    }

    let written = 0
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        written += chunk.length
        if (written > MAX_IMAGE_BYTES) done(new Error('Cover exceeds file size limit'))
        else done(null, chunk)
      },
    })
    try {
      await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream<Uint8Array>), limit, createWriteStream(temporary, { flags: 'wx' }), { signal })
      if ((await inspect(temporary))?.type !== type) throw new Error('Invalid cover data')
      await rename(temporary, file)
      schedulePrune()
    } finally { await unlink(temporary).catch(() => {}) }
  }

  const prepare = async (source: string, signal?: AbortSignal) => {
    if (!isPublicSteamImage(source) || signal?.aborted) return
    const original = new URL(source)
    original.hash = ''
    const url = original.href
    const file = path.join(directory, createHash('sha256').update(url).digest('hex') + '.cover')

    try {
      const hit = await inspect(file)
      if (hit && !signal?.aborted) {
        if (Date.now() - hit.modified > TOUCH_INTERVAL_MS) {
          const now = new Date()
          void utimes(file, now, now).catch(() => {})
        }
        return { file, ...hit }
      }
      if (signal?.aborted) return
      let task = pending.get(file)
      if (!task) {
        if (pending.size >= 64) return
        task = queue.run(async () => {
          // A prior download may have finished while this request was checking the disk.
          if (!await inspect(file)) await download(url, file)
        }).finally(() => pending.delete(file))
        pending.set(file, task)
      }
      await task
      if (signal?.aborted) return
      const cached = await inspect(file)
      if (cached) return { file, ...cached }
    } catch { /* The renderer can fall back to the original image URL. */ }
  }

  const handle = async (request: Request): Promise<Response> => {
    if (request.method !== 'GET' || request.url.length > 12_500) return new Response(null, { status: 404 })
    const address = new URL(request.url)
    const source = address.searchParams.get('src')
    if (address.protocol !== `${COVER_CACHE_SCHEME}:` || address.host !== 'image' || address.pathname !== '/' ||
      address.username || address.password || !source) return new Response(null, { status: 404 })
    const cover = await prepare(source, request.signal)
    if (!cover) return new Response(null, { status: 404 })
    const file = await open(cover.file, 'r').catch(() => undefined)
    if (!file) return new Response(null, { status: 404 })
    const stream = file.createReadStream()
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
      headers: { 'Content-Type': cover.type, 'Content-Length': String(cover.size), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' },
    })
  }

  schedulePrune()
  return { handle, prepare }
}

let cache: ReturnType<typeof createCoverCache> | undefined

export function initCoverCacheProtocol(): void {
  cache = createCoverCache(path.join(app.getPath('userData'), 'home-cover-cache'))
  protocol.handle(COVER_CACHE_SCHEME, cache.handle)
}

export async function prefetchCachedCover(url: string, signal?: AbortSignal): Promise<boolean> {
  return !!await cache?.prepare(url, signal)
}
