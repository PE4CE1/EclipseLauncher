import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { fetchCalendarTrailers, type ReleaseCalendarGame } from '../../services/releaseCalendar'
import { useReducedMotionPreference } from '../../hooks/useReducedMotionPreference'
import { useTranslation } from '../../hooks/useTranslation'
import { useMediaCleanup } from '../../hooks/useMediaCleanup'
import { layoutRect, layoutViewport } from '../../services/layoutCoordinates'

export interface CalendarPreviewTarget {
  anchor: HTMLButtonElement
  game: ReleaseCalendarGame
  status: string
  playTrailer: boolean
}

export function ReleaseCalendarTrailer({ steamId }: { steamId: number }) {
  const { language } = useTranslation()
  const reducedMotion = useReducedMotionPreference()
  const media = useRef<HTMLSpanElement>(null)
  const [playing, setPlaying] = useState(false)
  useMediaCleanup(media)
  const { data } = useQuery({
    queryKey: ['steam', 'release-calendar-trailers', steamId, language],
    queryFn: ({ signal }) => fetchCalendarTrailers(steamId, language, signal),
    enabled: !reducedMotion, staleTime: 30 * 60_000, gcTime: 15 * 60_000, retry: false,
    refetchOnWindowFocus: false,
  })
  return <span ref={media} className="release-calendar-trailer" aria-hidden="true">
    {!reducedMotion && !!data?.length && <video data-playing={playing || undefined} autoPlay muted playsInline loop
      onPlaying={() => setPlaying(true)} onError={() => setPlaying(false)}>
      {data.map(source => <source key={source.url} src={source.url} type={source.type} />)}
    </video>}
  </span>
}

export function ReleaseCalendarPreview({ target, id }: { target: CalendarPreviewTarget; id: string }) {
  const { game, anchor, status } = target
  const { t } = useTranslation()
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = panel.current
    if (!element) return
    const viewport = layoutViewport()
    const card = layoutRect(anchor, viewport.scale)
    const { width, height } = layoutRect(element, viewport.scale)
    const gutter = 12, gap = 10
    const clamp = (value: number, size: number, viewport: number) => Math.max(gutter, Math.min(value, viewport - size - gutter))
    const toRight = card.right + gap + width <= viewport.width - gutter
    const toLeft = card.left - gap - width >= gutter
    const side = toRight || toLeft
    const left = toRight ? card.right + gap : toLeft ? card.left - gap - width : card.left
    const idealTop = side ? card.top : card.bottom + gap + height <= viewport.height - gutter ? card.bottom + gap : card.top - gap - height
    element.style.left = `${clamp(left, width, viewport.width)}px`
    element.style.top = `${clamp(idealTop, height, viewport.height)}px`
  }, [anchor, game])

  return createPortal(
    <div ref={panel} id={id} className="release-calendar-preview" role="tooltip">
      <div className="release-calendar-preview-info">
        <h4>{game.name}</h4>
        <div className="release-calendar-preview-meta">
          <span>{status}{game.releaseDate || game.releaseWindow ? ` · ${game.releaseDate || game.releaseWindow}` : ''}</span>
          {(game.isFree || game.priceFormatted) && <span className="release-calendar-price">
            {game.initialPriceFormatted && <del>{game.initialPriceFormatted}</del>}
            {game.isFree ? t('uiFree') : game.priceFormatted}
          </span>}
        </div>
        {game.shortDescription && <p>{game.shortDescription}</p>}
        {!!game.developers?.length && <small>{game.developers.join(' · ')}</small>}
      </div>
    </div>,
    document.body,
  )
}
