import { useEffect, useRef, useState } from 'react'

/** Keep the decoded picture visible until the replacement is ready to paint. */
export function DecodedMediaImage({ sources, alt, className = '', onUnavailable }: {
  sources: string[]; alt: string; className?: string; onUnavailable: () => void
}) {
  const [visible, setVisible] = useState<string>()
  const unavailableRef = useRef(onUnavailable)
  unavailableRef.current = onUnavailable
  useEffect(() => {
    let active = true
    const image = new Image()
    image.decoding = 'async'
    image.referrerPolicy = 'no-referrer'
    let index = 0
    image.onload = () => {
      const source = sources[index]
      void image.decode().catch(() => {}).then(() => { if (active) setVisible(source) })
    }
    image.onerror = () => {
      if (!active) return
      index++
      if (sources[index]) image.src = sources[index]
      else unavailableRef.current()
    }
    image.src = sources[0]
    return () => { active = false; image.onload = null; image.onerror = null }
  }, [sources])
  return visible ? <img data-lightbox-image src={visible} alt={alt} className={className} decoding="sync" referrerPolicy="no-referrer" onClick={event => event.stopPropagation()} /> : <div role="status" className="text-white/50 text-sm">{alt}</div>
}
