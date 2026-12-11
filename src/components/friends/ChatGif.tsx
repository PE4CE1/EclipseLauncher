import { useEffect, useRef, useState } from 'react'
import { commonsGifSource } from '../../services/chatPresentation'

const visibleGifs = new Map<Element, (visible: boolean) => void>()
let observer: IntersectionObserver | undefined

export function ChatGif({ url, de, reduceMotion = false }: { url: string; de: boolean; reduceMotion?: boolean }) {
  const [failed, setFailed] = useState('')
  const [playing, play] = useState('')
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  const frame = useRef<HTMLSpanElement>(null)
  const showFrame = failed !== url && (!reduceMotion || playing === url)
  useEffect(() => {
    const element = frame.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) visibleGifs.get(entry.target)?.(entry.isIntersecting)
    })
    visibleGifs.set(element, setVisible)
    observer.observe(element)
    return () => {
      observer?.unobserve(element)
      visibleGifs.delete(element)
      if (!visibleGifs.size) { observer?.disconnect(); observer = undefined }
    }
  }, [showFrame])

  const source = commonsGifSource(url)
  return <>
    {showFrame ? <span className="friends-chat-gif" ref={frame}>
      {visible && <img src={url} alt="GIF" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(url)}/>}
    </span> : failed === url ? <a className="friends-chat-gif-link" href={url} target="_blank" rel="noreferrer">{de ? 'GIF im Browser öffnen' : 'Open GIF in browser'}</a>
      : <button type="button" className="friends-chat-gif-link" onClick={() => play(url)}>{de ? 'GIF abspielen' : 'Play GIF'}</button>}
    {source && <a className="friends-chat-gif-source" href={source} target="_blank" rel="noreferrer" title={de ? 'Dateiquelle, Urheber und Lizenz' : 'File source, creator and license'}>Wikimedia Commons</a>}
  </>
}
