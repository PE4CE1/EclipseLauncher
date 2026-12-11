import { useEffect, useState } from 'react'
import { chatGifUrl } from '../../services/chatPresentation'

function readFavorites(key: string): string[] {
  if (!key) return []
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(data)) return []
    return [...new Set(data.slice(0, 80).flatMap(value => {
      const url = typeof value === 'string' ? chatGifUrl(value) : null
      return url ? [url] : []
    }))]
  } catch { return [] }
}

export function useFavoriteGifs(uid: string) {
  const key = uid ? `eclipse-chat-gifs.v1:${uid}` : ''
  const [saved, setSaved] = useState(() => ({ key, values: readFavorites(key) }))

  useEffect(() => {
    const refresh = () => setSaved({ key, values: readFavorites(key) })
    refresh()
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) refresh() }
    if (key) window.addEventListener('storage', storage)
    return () => window.removeEventListener('storage', storage)
  }, [key])

  return {
    items: saved.key === key ? saved.values : [],
    toggle(value: string, add: boolean) {
      const url = chatGifUrl(value)
      if (!key || !url) return
      const previous = readFavorites(key).filter(item => item !== url)
      const values = add ? [url, ...previous].slice(0, 80) : previous
      try { localStorage.setItem(key, JSON.stringify(values)) }
      catch { return }
      setSaved({ key, values })
    },
  }
}
