import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { type LocalWallpaper, type WallpaperKind } from '../src/types/wallpapers'
import { streamMediaFile } from './localMediaProtocol'

export const wallpaperScheme = 'wallpaper-media'
const images: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif' }
const videos: Record<string, string> = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm' }
const webTypes: Record<string, string> = { ...images, ...videos, '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.json': 'application/json' }
const sceneTypes: Record<string, string> = { ...images, ...videos, '.json': 'application/json',
  '.gif': 'image/gif', '.dds': 'application/octet-stream',
  '.tex': 'application/octet-stream', '.pkg': 'application/octet-stream', '.mdl': 'application/octet-stream',
  '.glb': 'application/octet-stream', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.vsh': 'text/plain', '.fsh': 'text/plain', '.glsl': 'text/plain', '.ini': 'text/plain',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' }
const scenePackageLimit = 384 * 1024 * 1024

export interface WallpaperFiles {
  item: LocalWallpaper
  input: string
  root: string
  source?: string
  remoteVideo?: string
  picture?: string
  webEntry?: string
  scene?: { file: string; packed: boolean }
}

const extension = (filename: string) => path.extname(filename).toLowerCase()
const hasType = (types: Record<string, string>, ext: string) => Object.prototype.hasOwnProperty.call(types, ext)
const inside = (root: string, file: string) => {
  const relative = path.relative(root, file)
  return relative !== '' && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)
}

async function localAsset(root: string, relative: unknown, types: Record<string, string>, maxSize = 2 ** 34) {
  if (typeof relative !== 'string' || relative.length > 2000 || /[\x00-\x1f:]/.test(relative)
    || path.isAbsolute(relative) || !hasType(types, extension(relative))) return
  const resolved = path.resolve(root, relative)
  if (!inside(root, resolved)) return
  try {
    const file = await fs.realpath(resolved)
    if (!inside(root, file) || !hasType(types, extension(file))) return
    const stat = await fs.stat(file)
    if (stat.isFile() && stat.size > 0 && stat.size <= maxSize) return file
  } catch { return }
}

export function wallpaperOrigin(id: string) {
  return `${wallpaperScheme}://w-${id}`
}

const types = new Set<WallpaperKind>(['scene', 'video', 'web', 'application'])

export async function loadWallpaper(input: string, workshopId?: string): Promise<WallpaperFiles | undefined> {
  try {
    const originalDirectory = path.dirname(input)
    const root = await fs.realpath(originalDirectory)
    const originalName = path.basename(input)
    const resolved = path.join(root, originalName)
    const id = createHash('sha256').update(process.platform === 'win32' ? resolved.toLowerCase() : resolved).digest('hex').slice(0, 32)
    const origin = wallpaperOrigin(id)
    let title = path.parse(originalName).name, kind: WallpaperKind = 'unknown'
    let source: string | undefined, picture: string | undefined, webEntry: string | undefined
    let scene: WallpaperFiles['scene']
    if (originalName.toLowerCase() === 'project.json') {
      const file = await localAsset(root, originalName, webTypes, 256 * 1024)
      if (!file) return
      const data = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
      if (!data || typeof data !== 'object') return
      const declared = typeof data.type === 'string' ? data.type.toLowerCase() : ''
      kind = types.has(declared as WallpaperKind) ? declared as WallpaperKind : 'unknown'
      title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : workshopId || path.basename(root)
      picture = await localAsset(root, data.preview, images, 24 * 1024 * 1024)
        || await localAsset(root, 'preview.jpg', images, 24 * 1024 * 1024)
        || await localAsset(root, 'preview.png', images, 24 * 1024 * 1024)
      if (kind === 'video') source = await localAsset(root, data.file, videos)
      if (kind === 'web' && typeof data.file === 'string' && /\.html?$/i.test(data.file)) webEntry = await localAsset(root, data.file, webTypes)
      if (kind === 'scene') {
        const packageName = typeof data.file === 'string' && /\.(?:json|pkg)$/i.test(data.file) ? data.file.replace(/\.json$/i, '.pkg') : 'scene.pkg'
        const packed = await localAsset(root, packageName, sceneTypes, scenePackageLimit)
          || await localAsset(root, 'scene.pkg', sceneTypes, scenePackageLimit)
        const loose = !packed && typeof data.file === 'string' && /\.json$/i.test(data.file)
          ? await localAsset(root, data.file, sceneTypes, 8 * 1024 * 1024) : undefined
        if (packed) scene = { file: packed, packed: true }
        else if (loose) scene = { file: loose, packed: false }
      }
    } else {
      const ext = extension(originalName)
      if (hasType(videos, ext)) {
        kind = 'video'
        source = await localAsset(root, originalName, videos)
      } else if (hasType(images, ext)) {
        kind = 'image'
        picture = await localAsset(root, originalName, images, 64 * 1024 * 1024)
      }
      if (!source && !picture) return
    }
    return { input: resolved, root, source, picture, webEntry, scene, item: {
      id, workshopId, title: title.slice(0, 180), kind, preview: picture ? origin + '/preview' : undefined,
      previewVideo: source ? origin + '/video' : undefined,
      filePath: source || webEntry || scene?.file || picture || resolved,
      playable: !!(source || webEntry || scene || (kind === 'image' && picture)), still: !!picture,
    } }
  } catch { return }
}

export async function scanWorkshopWallpapers(steamLibraries: string[]) {
  const entries = new Map<string, WallpaperFiles>()
  for (const library of steamLibraries) {
    const workshop = path.join(library, 'steamapps', 'workshop')
    const directory = await fs.realpath(path.join(workshop, 'content', '431960')).catch(() => undefined)
    if (!directory) continue
    const [children, staging] = await Promise.all([
      fs.readdir(directory, { withFileTypes: true }).catch(() => []),
      fs.readdir(path.join(workshop, 'downloads', '431960')).catch(() => []),
    ])
    const staged = new Set(staging)
    const folders = children.filter(entry => entry.isDirectory() && /^\d{1,20}$/.test(entry.name) && !staged.has(entry.name))
    for (let offset = 0; offset < folders.length; offset += 24) {
      const group = await Promise.all(folders.slice(offset, offset + 24).map(async entry => {
        const root = await fs.realpath(path.join(directory, entry.name)).catch(() => undefined)
        return root && inside(directory, root) ? loadWallpaper(path.join(root, 'project.json'), entry.name) : undefined
      }))
      for (const record of group) if (record?.item.workshopId && !entries.has(record.item.workshopId)) entries.set(record.item.workshopId, record)
    }
  }
  return [...entries.values()]
}

export async function hasWallpaperEngineManifest(steamLibraries: string[]) {
  for (const library of steamLibraries) {
    const manifest = await fs.stat(path.join(library, 'steamapps', 'appmanifest_431960.acf')).catch(() => undefined)
    if (manifest?.isFile()) return true
  }
  return false
}

export async function inspectWorkshopWallpaper(steamLibraries: string[], id: string) {
  if (!/^[1-9]\d{0,19}$/.test(id)) return { downloading: false, steamAppMissing: false }
  let downloading = false
  for (const library of steamLibraries) {
    const workshop = path.join(library, 'steamapps', 'workshop')
    const staged = await fs.stat(path.join(workshop, 'downloads', '431960', id)).catch(() => undefined)
    if (staged?.isDirectory()) {
      downloading = true
      continue
    }
    const directory = await fs.realpath(path.join(workshop, 'content', '431960')).catch(() => undefined)
    if (!directory) continue
    const root = await fs.realpath(path.join(directory, id)).catch(() => undefined)
    if (!root || !inside(directory, root)) continue
    const wallpaper = await loadWallpaper(path.join(root, 'project.json'), id)
    if (wallpaper) return { downloading: false, steamAppMissing: false, wallpaper }
  }
  return { downloading, steamAppMissing: !downloading && steamLibraries.length > 0 && !await hasWallpaperEngineManifest(steamLibraries) }
}

export function wallpaperIdFromUrl(raw: string) {
  try {
    const url = new URL(raw)
    if (url.protocol !== wallpaperScheme + ':' || url.username || url.password || url.port) return
    return /^w-([a-f0-9]{32})$/.exec(url.hostname)?.[1]
  } catch { return }
}

export async function serveWallpaperAsset(request: Request, wallpaper: WallpaperFiles, desktop: boolean) {
  const url = new URL(request.url)
  const pathname = url.pathname
  let file: string | undefined, mime: string | undefined
  let headers: HeadersInit | undefined
  let types = webTypes, limit: number | undefined
  if (pathname === '/preview') {
    types = images
    file = wallpaper.picture
    mime = file && images[extension(file)]
  } else if (pathname === '/video') {
    types = videos
    file = wallpaper.source
    mime = file && videos[extension(file)]
  } else if (desktop && wallpaper.scene && pathname === '/scene-project') {
    types = sceneTypes
    file = wallpaper.input
    mime = sceneTypes['.json']
    limit = 256 * 1024
  } else if (desktop && wallpaper.scene?.packed && pathname === '/scene-package') {
    types = sceneTypes
    file = wallpaper.scene.file
    mime = sceneTypes['.pkg']
    limit = scenePackageLimit
  } else if (desktop && wallpaper.scene && !wallpaper.scene.packed && pathname.startsWith('/scene-assets/')) {
    types = sceneTypes
    let relative: string
    try { relative = decodeURIComponent(pathname.slice(14)) } catch { return new Response(null, { status: 404 }) }
    limit = 96 * 1024 * 1024
    file = await localAsset(wallpaper.root, relative, sceneTypes, limit)
    mime = file && sceneTypes[extension(file)]
  } else if (desktop && wallpaper.webEntry && pathname.startsWith('/web/')) {
    let relative: string
    try { relative = decodeURIComponent(pathname.slice(5)) } catch { return new Response(null, { status: 404 }) }
    file = await localAsset(wallpaper.root, relative, webTypes)
    mime = file && webTypes[extension(file)]
    const origin = wallpaperOrigin(wallpaper.item.id)
    // Opaque sandbox origin, no external requests, and assets confined to this wallpaper directory.
    headers = {
      'Content-Security-Policy': `sandbox allow-scripts; default-src 'none'; script-src ${origin} 'unsafe-inline'; style-src ${origin} 'unsafe-inline'; img-src ${origin} data:; media-src ${origin} blob:; font-src ${origin} data:; connect-src ${origin}; frame-src 'none'; base-uri 'none'; form-action 'none'`,
      'Access-Control-Allow-Origin': '*',
    }
  }
  if (!file || !mime) return new Response(null, { status: 404 })
  // A Steam update may replace a project between browsing and applying it.
  const safeFile = await localAsset(wallpaper.root, path.relative(wallpaper.root, file), types, limit)
  return safeFile ? streamMediaFile(request, safeFile, mime, headers) : new Response(null, { status: 404 })
}
