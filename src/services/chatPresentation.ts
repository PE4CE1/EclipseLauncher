export function chatGifUrl(text: string): string | null {
  const value = text.trim()
  if (!/^https:\/\//i.test(value) || value.length > 600 || /[\s\\]/.test(value)) return null
  let url: URL
  try { url = new URL(value) } catch { return null }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null

  if (url.hostname === 'giphy.com' || url.hostname === 'www.giphy.com') {
    const id = /^\/gifs\/(?:[\w-]+-)?([a-zA-Z0-9]{5,40})\/?$/.exec(url.pathname)?.[1]
    return id ? `https://media.giphy.com/media/${id}/giphy.gif` : null
  }
  if (/^media\d?\.giphy\.com$/.test(url.hostname)) {
    const path = /^\/media\/(?:v1\.[\w=-]+\/)?([a-zA-Z0-9]{5,40}\/[\w-]+\.gif)$/.exec(url.pathname)?.[1]
    return path ? `https://${url.hostname}/media/${path}` : null
  }
  if (/^(?:media\d?|c)\.tenor\.com$/.test(url.hostname) && /^\/(?:m\/)?[\w-]+\/[\w.-]+\.gif$/i.test(url.pathname)) {
    return url.origin + url.pathname
  }
  if (url.hostname === 'upload.wikimedia.org' && /^\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/[^/]+\.gif$/i.test(url.pathname)) {
    return url.origin + url.pathname
  }
  return null
}

export function commonsGifSource(value: string): string | null {
  const url = chatGifUrl(value)
  if (!url?.startsWith('https://upload.wikimedia.org/')) return null
  return `https://commons.wikimedia.org/wiki/File:${url.slice(url.lastIndexOf('/') + 1)}`
}

// Keep the reply reference within the existing Firestore message and cooldown transaction.
const replyHeader = /^\[ECL:reply\/v1:([A-Za-z0-9_-]{1,128})\]\n/
export const isChatMessageId = (value: string) => /^[A-Za-z0-9_-]{1,128}$/.test(value)

export function chatReplyPrefix(id: string) {
  return isChatMessageId(id) ? `[ECL:reply/v1:${id}]\n` : ''
}

export function readChatReply(text: string): { text: string; replyTo?: string } {
  const header = replyHeader.exec(text)
  return header && text.length > header[0].length ? { text: text.slice(header[0].length), replyTo: header[1] } : { text }
}

export function chatMessagePreview(value: string, de: boolean) {
  const { text } = readChatReply(value)
  return chatGifUrl(text) ? (de ? 'GIF gesendet' : 'Sent a GIF') : text
}

export function chatDay(timestamp: number): number | null {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null
  const date = new Date(timestamp)
  date.setHours(0, 0, 0, 0)
  return Number.isFinite(+date) ? +date : null
}

export function chatDayLabel(day: number, de: boolean, now = new Date()): string {
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (day === chatDay(+now)) return de ? 'Heute' : 'Today'
  if (day === chatDay(+yesterday)) return de ? 'Gestern' : 'Yesterday'
  return new Intl.DateTimeFormat(de ? 'de-DE' : 'en-GB', { dateStyle: 'medium' }).format(day)
}
