import { EventEmitter } from 'node:events'
import type { IncomingMessage, RequestOptions } from 'node:http'
import { PassThrough, type Readable } from 'node:stream'

export const UPDATE_GAME_LIMIT = 2_000_000
const GAME_CHUNK_BYTES = 512 * 1024
const IDLE_CHUNK_BYTES = 32 * 1024 * 1024

type Response = Readable & Pick<IncomingMessage, 'statusCode' | 'statusMessage' | 'headers'>
type Request = Pick<EventEmitter, 'on'> & { end(): void; abort(): void }
type Executor = { createRequest(options: RequestOptions, receive: (response: Response) => void): Request }

export function limitUpdateTransfers(executor: Executor, isDownloading: () => boolean, isGaming: () => boolean): () => void {
  const original = executor.createRequest
  let nextRequestAt = 0
  executor.createRequest = function (options, receive) {
    if (!isDownloading() || (options.method && options.method !== 'GET')) return original.call(this, options, receive)
    const rawRange = Object.entries(options.headers ?? {}).find(([key]) => key.toLowerCase() === 'range')?.[1]
    const explicit = typeof rawRange === 'string' ? /^bytes=(\d+)-(\d+)$/.exec(rawRange) : null
    if (rawRange !== undefined && !explicit) return original.call(this, options, receive)
    const start = explicit ? Number(explicit[1]) : 0
    let end = explicit ? Number(explicit[2]) : Infinity
    let offset = start
    let source = options
    let headers = Object.fromEntries(Object.entries(options.headers ?? {}).filter(([key]) => key.toLowerCase() !== 'range'))
    let size: number | undefined
    let etag: string | string[] | undefined
    let body: (PassThrough & Pick<Response, 'statusCode' | 'headers'>) | undefined
    let active: Request | undefined
    let delay: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const base = this
    const transfer = Object.assign(new EventEmitter(), {
      abort() {
        stopped = true
        clearTimeout(delay)
        active?.abort()
        body?.destroy()
      },
      end: schedule,
    })

    function fail(error: Error) {
      if (stopped) return
      stopped = true
      active?.abort()
      if (body) body.destroy(error)
      else transfer.emit('error', error)
    }

    function schedule() {
      if (stopped) return
      const now = performance.now()
      const gaming = isGaming()
      if (!gaming) nextRequestAt = 0
      if (gaming && now < nextRequestAt) {
        delay = setTimeout(schedule, Math.ceil(nextRequestAt - now))
        return
      }
      const last = Math.min(end, offset + (gaming ? GAME_CHUNK_BYTES : IDLE_CHUNK_BYTES) - 1)
      if (gaming) nextRequestAt = now + (last - offset + 1) * 1000 / UPDATE_GAME_LIMIT
      requestChunk(last, 0)
    }

    function requestChunk(last: number, redirects: number) {
      // Request bounded ranges because Electron may buffer a complete response before the stream is read.
      const request = original.call(base, {
        ...source, redirect: 'manual', headers: { ...headers, range: `bytes=${offset}-${last}` },
      } as RequestOptions, response => {
        if (stopped) { response.destroy(); return }
        if (response.statusCode !== 206 && !body) { receive(response); return }
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(response.headers['content-range'] ?? ''))
        const total = Number(range?.[3])
        const receivedEnd = Number(range?.[2])
        if (response.statusCode !== 206 || Number(range?.[1]) !== offset || !Number.isSafeInteger(total) ||
          receivedEnd !== Math.min(last, total - 1) || receivedEnd < offset ||
          (size !== undefined && (total !== size || etag !== response.headers.etag))) {
          response.destroy()
          fail(new Error('Invalid byte range for update download'))
          return
        }
        if (!body) {
          size = total
          etag = response.headers.etag
          end = Math.min(end, total - 1)
          const outputHeaders = { ...response.headers, 'content-length': String(end - start + 1) }
          if (explicit) outputHeaders['content-range'] = `bytes ${start}-${end}/${total}`
          else delete outputHeaders['content-range']
          body = Object.assign(new PassThrough(), { statusCode: explicit ? 206 : 200, headers: outputHeaders })
          receive(body)
        }
        let received = 0
        response.on('data', chunk => { received += chunk.length })
        response.on('error', fail)
        response.on('aborted', () => fail(new Error('Update download was interrupted')))
        const output = body
        response.pipe(output, { end: false })
        response.once('end', () => {
          if (stopped) return
          if (received !== receivedEnd - offset + 1) { fail(new Error('Incomplete update byte range')); return }
          offset = receivedEnd + 1
          if (offset > end) output.end()
          else schedule()
        })
      })
      active = request
      request.on('error', fail)
      request.on('aborted', () => fail(new Error('Update download was interrupted')))
      request.on('redirect', (_status, _method, url: string) => {
        if (stopped) return
        try {
          const destination = new URL(url)
          if (redirects >= 10 || destination.protocol !== 'https:') throw new Error('Invalid update redirect')
          if (destination.hostname !== source.hostname) {
            headers = Object.fromEntries(Object.entries(headers).filter(([key]) => /^(?:user-agent|accept|cache-control)$/i.test(key)))
          }
          source = { ...source, protocol: destination.protocol, hostname: destination.hostname, host: undefined, port: destination.port, path: destination.pathname + destination.search }
          request.abort()
          requestChunk(last, redirects + 1)
        } catch (error) {
          fail(error as Error)
        }
      })
      request.end()
    }

    return transfer
  }
  return () => { executor.createRequest = original }
}
