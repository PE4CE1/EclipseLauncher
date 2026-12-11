import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, Film, Gamepad2, Orbit, Pause, Play, RotateCcw, X } from 'lucide-react'
import { useTranslation } from '../../hooks/useTranslation'
import { useReducedMotionPreference } from '../../hooks/useReducedMotionPreference'
import { useGameStore } from '../../store/gameStore'
import { useWrappedStore, type WrappedPresentation } from '../../store/wrappedStore'
import { previousWrappedMonth, wrappedMonthStart, type WrappedGame, type WrappedOverview, type WrappedReport } from '../../services/wrappedStats'
import { getNonSteamArtwork } from '../../services/nonSteamArtwork'
import { PosterArt } from '../shared/PosterArt'
import { WrappedShareCard } from './WrappedShareCard'
import { formatWrappedDuration } from '../../services/wrappedCardFormat'
import './wrapped.css'

const SCENES = [
  { id: 'opening', de: 'Auftakt', en: 'Opening', time: 6500, theme: 'amber' },
  { id: 'play', de: 'Spielzeit', en: 'Playtime', time: 11_000, theme: 'amber' },
  { id: 'encore', de: 'Der Favorit', en: 'The favorite', time: 6500, theme: 'violet' },
  { id: 'rank', de: 'Top-Spiele', en: 'Top games', time: 15_000, theme: 'violet' },
  { id: 'clips', de: 'Clips', en: 'Clips', time: 11_000, theme: 'coral' },
  { id: 'trail', de: 'Dein Rhythmus', en: 'Your rhythm', time: 6500, theme: 'mint' },
  { id: 'days', de: 'Spieltage', en: 'Days played', time: 16_000, theme: 'mint' },
  { id: 'sessions', de: 'Sitzungen', en: 'Sessions', time: 14_000, theme: 'blue' },
  { id: 'summary', de: 'Übersicht', en: 'Summary', time: 0, theme: 'amber' },
] as const
const LAST = SCENES.length - 1
const COUNT_DURATION = 1800

function sampleReport(now: number): WrappedReport {
  const hour = 3600_000
  const month = previousWrappedMonth(now)
  const days = [1, 2, 4, 5, 6, 9, 10, 13, 14, 15, 16, 20, 21, 22, 24, 27, 28]
  const hours = [1.5, 1, 2.5, 1.25, 2.75, 4.5, 1.25, 3.75, 1.5, 1.25, 3.5, 1.5, 2.25, 2.5, 1, 2.5, 3]
  return {
    month, trackedFrom: wrappedMonthStart(month), openMs: 66.4 * hour, playMs: 37.5 * hour,
    clips: 24, activeDays: days.length, days: days.map((day, i) => ({ day, playMs: hours[i] * hour })), streakDays: 4,
    sessions: 29, longestMs: 3.2 * hour, gamesPlayed: 7,
    games: [
      { name: 'VALORANT', playMs: 14.5 * hour, sessions: 12, longestMs: 3.2 * hour },
      { name: 'Counter-Strike 2', steamId: 730, playMs: 8.25 * hour, sessions: 6, longestMs: 2 * hour },
      { name: 'PEAK', steamId: 3527290, playMs: 6.5 * hour, sessions: 5, longestMs: 2.4 * hour },
    ],
  }
}

function EclipseArtwork() {
  return <div className="wrapped-eclipse" aria-hidden="true">
    <i className="wrapped-eclipse-halo" />
    <i className="wrapped-eclipse-body" />
    <i className="wrapped-eclipse-glint" />
    <i className="wrapped-eclipse-orbit wrapped-eclipse-orbit-a" />
    <i className="wrapped-eclipse-orbit wrapped-eclipse-orbit-b" />
  </div>
}

function ClockArtwork() {
  return <div className="wrapped-clock" aria-hidden="true">
    <i className="wrapped-clock-dial" />
    <i className="wrapped-clock-hand" />
  </div>
}

function useRisingValue(reduced: boolean, running: boolean) {
  const [ratio, setRatio] = useState(reduced ? 1 : 0)
  const elapsed = useRef(0)
  useEffect(() => {
    if (reduced) { setRatio(1); return }
    if (!running || elapsed.current >= COUNT_DURATION) return
    let frame = 0
    let previous = performance.now()
    let lastPaint = previous - 35
    const animate = (time: number) => {
      elapsed.current = Math.min(COUNT_DURATION, elapsed.current + Math.max(0, time - previous))
      previous = time
      const value = elapsed.current / COUNT_DURATION
      if (value === 1 || time - lastPaint >= 32) {
        setRatio(1 - (1 - value) ** 3)
        lastPaint = time
      }
      if (value < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [reduced, running])
  return ratio
}

function WrappedChapter({ index, report, locale, de, demo, reduced, running, onInspect }: {
  index: number; report: WrappedReport; locale: string; de: boolean; demo: boolean; reduced: boolean; running: boolean; onInspect: () => void
}) {
  const id = SCENES[index].id
  const animatedNumbers = id === 'play' || id === 'clips' || id === 'days' || id === 'sessions'
  const ratio = useRisingValue(reduced, running && animatedNumbers)
  const installed = useGameStore(state => state.installedGames)
  const library = useGameStore(state => state.library)
  const number = useMemo(() => new Intl.NumberFormat(locale), [locale])
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }), [locale])
  const monthStart = new Date(wrappedMonthStart(report.month))
  const daysInMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate()
  const dayDate = (day: number) => new Date(monthStart.getFullYear(), monthStart.getMonth(), day)
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  const weekdayOffset = (monthStart.getDay() + 6) % 7
  const hours = (ms: number) => formatWrappedDuration(ms, number)
  const tally = (value: number) => number.format(Math.round(value))
  const counter = (value: number, format: (value: number) => string = tally) => <span className="wrapped-number"
    aria-label={format(value)} data-final={format(value)}>{format(value * ratio)}</span>
  const favorite = report.games[0]
  const busiest = report.days.reduce<(typeof report.days)[number] | undefined>((best, row) =>
    (row.playMs || 0) > (best?.playMs || 0) ? row : best, undefined)
  const [selectedRank, setSelectedRank] = useState(0)
  const [selectedDay, setSelectedDay] = useState(busiest?.day || report.days[0]?.day || 1)
  const selectedGame = report.games[selectedRank]
  const selectedActivity = report.days.find(day => day.day === selectedDay)
  const averageSession = report.sessions ? report.playMs / report.sessions : 0
  const gameCover = (game?: WrappedGame) => {
    if (!game) return
    const name = game.name.toLowerCase()
    const match = installed.find(item => item.name.toLowerCase() === name) || library.find(item => item.name.toLowerCase() === name)
    if (match) return match
    if (game.steamId) return { id: 'steam_' + game.steamId, name: game.name, platform: 'steam' as const, steamId: game.steamId }
    if (getNonSteamArtwork(game.name)) return { id: game.name, name: game.name, platform: 'custom' as const }
  }
  const cover = id === 'rank' ? gameCover(selectedGame) : undefined
  const fragment = (caption: string, value: ReactNode, extra?: string) =>
    <div className="wrapped-metric"><dt>{caption}</dt><dd>{value}</dd>{extra && <dd className="wrapped-metric-note">{extra}</dd>}</div>
  const pauseReading = () => onInspect()

  return <section className={'wrapped-scene wrapped-scene-' + id} data-wrapped-scene={id} aria-label={SCENES[index][de ? 'de' : 'en']}>
    {id === 'opening' && <div className="wrapped-layout wrapped-big-copy">
      <EclipseArtwork />
      <div className="wrapped-copy">
        <p className="wrapped-kicker"><Orbit size={17} /> {new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(monthStart)}</p>
        <h2>{de ? <>Ein Monat.<br /><em>Dein Orbit.</em></> : <>One month.<br /><em>Your orbit.</em></>}</h2>
        <p>{de ? 'Was auf dem Desktop begann, hat seine eigene Geschichte.' : 'What started on your desktop has a story of its own.'}</p>
      </div>
    </div>}
    {id === 'play' && <div className="wrapped-layout wrapped-big-copy">
      <EclipseArtwork />
      <div className="wrapped-copy">
        <p className="wrapped-kicker"><Gamepad2 size={17} /> {de ? 'Spielzeit im letzten Monat' : 'Time spent playing'}</p>
        <h2 className="wrapped-counter">{counter(report.playMs, hours)}</h2>
        <p>{de ? 'Spielzeit, die Eclipse gemessen hat.' : 'Game time recorded by Eclipse.'}</p>
        <dl className="wrapped-metrics wrapped-metrics-short">
          {fragment(de ? 'Spielsitzungen' : 'Sessions', counter(report.sessions))}
          {fragment(de ? 'Verschiedene Spiele' : 'Different games', counter(report.gamesPlayed))}
        </dl>
      </div>
    </div>}
    {id === 'encore' && <div className="wrapped-layout wrapped-interlude">
      <div className="wrapped-interlude-mark" aria-hidden="true" />
      <div className="wrapped-copy">
        <h2>{(favorite?.sessions || 0) > 1
          ? de ? <>Manches spielt man einmal.<br /><em>Hier bist du zurückgekommen.</em></> : <>Some games you play once.<br /><em>This one drew you back.</em></>
          : favorite ? de ? <>Ein Spiel hat<br /><em>die Rangliste angeführt.</em></> : <>One game came out<br /><em>on top.</em></>
          : de ? <>Jeder Monat beginnt<br /><em>mit dem ersten Spiel.</em></> : <>Every month starts<br /><em>with the first game.</em></>}</h2>
        {favorite && <p>{de ? 'Hier sind deine meistgespielten Titel.' : 'Here are the games you played most.'}</p>}
      </div>
    </div>}
    {id === 'rank' && <div className="wrapped-layout wrapped-rank-layout">
      <div className="wrapped-copy">
        <p className="wrapped-kicker"><Gamepad2 size={17} /> {de ? 'Nach Spielzeit' : 'Ranked by playtime'}</p>
        <h2>{de ? 'Deine Top-Spiele' : 'Your top games'}</h2>
        {report.games.length ? <ol className="wrapped-rank-list" aria-label={de ? 'Spiel auswählen' : 'Select a game'}>
          {report.games.map((game, rank) => <li key={game.name} style={{ '--rank-index': rank } as CSSProperties}>
            <button type="button" aria-pressed={rank === selectedRank} data-wrapped-rank={rank} onClick={() => { setSelectedRank(rank); pauseReading() }}>
              <span>{rank + 1}</span><strong>{game.name}</strong><time>{hours(game.playMs)}</time>
              <i style={{ width: Math.min(100, game.playMs / Math.max(1, favorite.playMs) * 100) + '%' }} />
            </button>
          </li>)}
        </ol> : <p>{de ? 'Für diesen Monat gibt es noch keine gemessene Spielzeit.' : 'There is no recorded playtime for this month yet.'}</p>}
      </div>
      {selectedGame && <aside key={selectedGame.name} className="wrapped-game-detail" aria-live="polite">
        {cover && <div className="wrapped-game-art"><PosterArt game={cover} cacheOnDisk /></div>}
        <div className="wrapped-game-detail-copy">
          <strong>{selectedGame.name}</strong>
          <p>{number.format(Math.round(selectedGame.playMs / Math.max(1, report.playMs) * 100))}% {de ? 'deiner Spielzeit' : 'of your playtime'}</p>
          <p>{number.format(selectedGame.sessions)} {de ? 'Sitzungen' : 'sessions'}</p>
        </div>
      </aside>}
    </div>}
    {id === 'clips' && <div className="wrapped-layout wrapped-big-copy">
      <div className="wrapped-film" aria-hidden="true">
        <div className="wrapped-film-track"><i /><i><Play /></i><i /><i /></div>
      </div>
      <div className="wrapped-copy">
        <p className="wrapped-kicker"><Film size={17} /> {de ? 'Gespeicherte Highlights' : 'Saved highlights'}</p>
        <h2 className="wrapped-counter">{counter(report.clips)}</h2>
        <p>{de ? 'Clips für die Momente, die du festhalten wolltest.' : 'Clips for the moments worth keeping.'}</p>
      </div>
    </div>}
    {id === 'trail' && <div className="wrapped-layout wrapped-interlude">
      <div className="wrapped-interlude-mark" data-wave aria-hidden="true" />
      <div className="wrapped-copy">
        <h2>{de ? <>Jeder Monat hat<br /><em>seinen eigenen Rhythmus.</em></> : <>Every month has<br /><em>its own rhythm.</em></>}</h2>
        <p>{de ? 'Wähle gleich einen Tag aus und schau, wie lange du gespielt hast.' : 'Pick a day on the next page to see how long you played.'}</p>
      </div>
    </div>}
    {id === 'days' && <div className="wrapped-layout wrapped-calendar">
      <div className="wrapped-copy">
        <p className="wrapped-kicker"><CalendarDays size={17} /> {de ? 'Kalender' : 'Calendar'}</p>
        <h2>{counter(report.activeDays)} {de ? 'Spieltage' : 'days played'}</h2>
        <dl className="wrapped-metrics wrapped-metrics-short">
          {fragment(de ? 'Längste Serie' : 'Longest streak', <>{counter(report.streakDays)} {de ? 'Tage' : 'days'}</>)}
          {fragment(de ? 'Meiste Spielzeit an einem Tag' : 'Busiest day', busiest ? counter(busiest.playMs || 0, hours) : '—', busiest ? dateFormat.format(dayDate(busiest.day)) : undefined)}
        </dl>
      </div>
      <div className="wrapped-calendar-card">
        <div className="wrapped-day-grid" aria-label={de ? 'Tag auswählen' : 'Select a day'}>
          {Array.from({ length: 7 }, (_, index) => <span key={index} className="wrapped-weekday" aria-hidden="true">
            {weekday.format(dayDate(index + 1 - weekdayOffset))}
          </span>)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1
            const row = report.days.find(entry => entry.day === day)
            return <button key={day} type="button" data-wrapped-day={day} data-played={!!row || undefined}
              aria-pressed={selectedDay === day} aria-label={dateFormat.format(dayDate(day))}
              style={{ '--heat': row ? Math.max(.17, (row.playMs || 0) / (busiest?.playMs || 1) * .68) : .04, '--day-index': i, gridColumnStart: i === 0 ? weekdayOffset + 1 : undefined } as CSSProperties}
              onClick={() => { setSelectedDay(day); pauseReading() }}
              onKeyDown={event => {
                const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
                const offset = offsets[event.key]
                if (!offset) return
                event.preventDefault()
                event.stopPropagation()
                const targetDay = day + offset
                const target = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[data-wrapped-day="' + targetDay + '"]')
                target?.focus({ preventScroll: true })
                target?.click()
              }}>{day}</button>
          })}
        </div>
        <p className="wrapped-calendar-selection" aria-live="polite"><strong>{dateFormat.format(dayDate(selectedDay))}</strong>
          <span>{selectedActivity
            ? selectedActivity.playMs ? hours(selectedActivity.playMs) : (de ? 'Spieltagsdauer unbekannt' : 'Playtime unavailable')
            : (de ? '0 min erfasst' : '0 min recorded')}</span>
        </p>
      </div>
    </div>}
    {id === 'sessions' && <div className="wrapped-layout wrapped-big-copy">
      <ClockArtwork />
      <div className="wrapped-copy">
        <p className="wrapped-kicker"><Clock3 size={17} /> {de ? 'Zeit mit Eclipse' : 'Time with Eclipse'}</p>
        <h2 className="wrapped-counter">{counter(report.openMs, hours)}</h2>
        <p>{de ? 'So lange war dein Eclipse-Fenster offen.' : 'How long your Eclipse window was open.'}</p>
        <dl className="wrapped-metrics wrapped-metrics-short">
          {fragment(de ? 'Längste Spielsitzung' : 'Longest session', counter(report.longestMs, hours))}
          {fragment(de ? 'Ø pro Spielsitzung' : 'Average session', counter(averageSession, hours))}
        </dl>
      </div>
    </div>}
    {id === 'summary' && <WrappedShareCard report={report} locale={locale} de={de} demo={demo} />}
  </section>
}

export function WrappedDialog({ presentation, overview }: { presentation: WrappedPresentation; overview?: WrappedOverview }) {
  const { language, locale } = useTranslation()
  const de = language === 'de'
  const reduced = useReducedMotionPreference()
  const dialog = useRef<HTMLDialogElement>(null)
  const start = useRef<HTMLButtonElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const swipe = useRef<{ id: number; x: number; y: number }>()
  const [demo] = useState(() => sampleReport(Date.now()))
  const [{ step, direction }, setChapter] = useState({ step: -1, direction: 'forward' })
  const [paused, setPaused] = useState(false)
  const [reading, setReading] = useState(false)
  const [focused, setFocused] = useState(() => !document.hidden && document.hasFocus())
  const report = presentation === 'demo' ? demo : overview?.latest
  const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(report ? wrappedMonthStart(report.month) : Date.now())
  const theme = SCENES[Math.max(0, step)].theme
  const playing = focused && !paused && !reduced
  const move = (offset: number) => {
    setReading(false)
    setChapter(current => {
      const step = Math.max(0, Math.min(LAST, current.step + offset))
      return step === current.step ? current : { step, direction: offset > 0 ? 'forward' : 'backward' }
    })
  }
  const next = () => move(1)
  const previous = () => move(-1)
  const switchStep = (step: number) => {
    setPaused(false)
    setReading(false)
    setChapter(current => current.step === step ? current : { step, direction: step > current.step ? 'forward' : 'backward' })
  }
  const togglePlayback = () => { if (reading) { setReading(false); setPaused(false) } else setPaused(value => !value) }

  const acknowledge = () => {
    if (!report || presentation === 'demo') return
    const saved = useWrappedStore.getState().overview
    if (saved?.latest?.month === report.month && saved.pending) {
      useWrappedStore.setState({ overview: { ...saved, pending: false } })
      void window.electronAPI?.markWrappedSeen?.(report.month).catch(() => {})
    }
  }
  const close = () => {
    acknowledge()
    useWrappedStore.setState({ presentation: undefined })
  }

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const previousFocus = document.activeElement
    element.showModal()
    start.current?.focus({ preventScroll: true })
    return () => {
      element.close()
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    if (step === 0) stage.current?.focus({ preventScroll: true })
  }, [step])

  useEffect(() => {
    const focus = () => setFocused(!document.hidden)
    const blur = () => setFocused(false)
    const visibility = () => setFocused(!document.hidden && document.hasFocus())
    window.addEventListener('focus', focus)
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('focus', focus)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])

  const endSwipe = (event: PointerEvent<HTMLDivElement>) => {
    const origin = swipe.current
    swipe.current = undefined
    if (step < 0 || !origin || event.pointerId !== origin.id) return
    const distance = event.clientX - origin.x
    if (Math.abs(distance) < 70 || Math.abs(event.clientY - origin.y) > 85) return
    if (distance < 0) next()
    else previous()
  }

  return createPortal(<dialog
    ref={dialog} className="wrapped-dialog" data-wrapped-theme={theme} data-wrapped-story={step >= 0 || undefined}
    data-wrapped-moving={playing || undefined} aria-label="Eclipse Wrapped" onCancel={event => { event.preventDefault(); close() }}
    onKeyDown={event => {
      if (step < 0) return
      if (event.key === 'ArrowLeft') { event.preventDefault(); previous() }
      if (event.key === 'ArrowRight') { event.preventDefault(); next() }
      if (!reduced && event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); togglePlayback() }
    }}>
    <div className="wrapped-atmosphere" aria-hidden="true"><i /><i /><i /></div>
    <header className="wrapped-top">
      <div className="wrapped-brand"><Orbit size={20} /><span>Eclipse Wrapped</span>{step >= 0 && <span className="wrapped-brand-month">{month}</span>}</div>
      <div className="wrapped-top-actions">
        {presentation === 'demo' && <span className="wrapped-sample">{de ? 'Vorschaudaten' : 'Sample data'}</span>}
        {!reduced && step >= 0 && step < LAST && <button className="wrapped-icon-button" type="button" data-wrapped-pause
          aria-label={paused || reading ? (de ? 'Fortsetzen' : 'Resume') : 'Pause'} onClick={togglePlayback}>
          {paused || reading ? <Play size={18} /> : <Pause size={18} />}
        </button>}
        <button className="wrapped-icon-button" type="button" aria-label={de ? 'Schließen' : 'Close'} onClick={close}><X size={21} /></button>
      </div>
    </header>
    {step < 0 ? <main className="wrapped-intro">
      <EclipseArtwork />
      <div className="wrapped-intro-body">
        <p className="wrapped-kicker">{month}</p>
        <h1><span className="wrapped-intro-title-line">Eclipse</span> <em>Wrapped</em></h1>
        <p>{de ? 'Dein Monat in Spielen, Clips und Momenten.' : 'Your month in games, clips and moments.'}</p>
        <button ref={start} type="button" className="wrapped-primary" disabled={!report} data-wrapped-start onClick={() => { acknowledge(); switchStep(0) }}>
          <Play size={17} fill="currentColor" />{de ? 'Eclipse Wrapped starten' : 'Start Eclipse Wrapped'}
        </button>
        {presentation !== 'demo' && overview?.availableUntil && <small>
          {de ? 'Verfügbar bis ' : 'Available through '}
          {new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(overview.availableUntil - 1)}
        </small>}
      </div>
    </main> : report && <>
      <div className="wrapped-stage" ref={stage} tabIndex={-1} data-direction={direction}
        onPointerDown={event => {
          if (event.pointerType === 'touch' && !(event.target as Element).closest('button')) swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        }} onPointerUp={endSwipe} onPointerCancel={() => { swipe.current = undefined }}>
        <WrappedChapter key={step} index={step} report={report} locale={locale} de={de} demo={presentation === 'demo'} reduced={reduced} running={playing} onInspect={() => { if (!reduced) setReading(true) }} />
      </div>
      <footer className="wrapped-footer">
        <button className="wrapped-icon-button" type="button" aria-label={de ? 'Zurück' : 'Previous'} disabled={step === 0} onClick={previous}><ArrowLeft size={20} /></button>
        <nav className="wrapped-progress" aria-label={de ? 'Kapitel' : 'Chapters'}>
          {SCENES.map((scene, index) => <button key={scene.id} type="button"
            aria-label={scene[de ? 'de' : 'en']} aria-current={index === step ? 'step' : undefined}
            data-state={index < step ? 'done' : index === step ? 'active' : undefined} onClick={() => switchStep(index)}>
            <span className="wrapped-progress-track"><i key={index === step ? 'active' : 'idle'}
              data-timed={index === step && scene.time > 0 && !reduced || undefined}
              style={{ animationDuration: scene.time + 'ms', animationPlayState: playing && !reading ? 'running' : 'paused' }}
              onAnimationEnd={event => { if (index === step && event.animationName === 'wrapped-progress') next() }} /></span>
          </button>)}
        </nav>
        {step < LAST ? <button className="wrapped-primary wrapped-next" type="button" data-wrapped-next onClick={next}>
          {de ? 'Weiter' : 'Next'} <ArrowRight size={19} />
        </button> : <div className="wrapped-finish">
          <button className="wrapped-icon-button" type="button" aria-label={de ? 'Noch einmal ansehen' : 'Replay'} data-wrapped-replay onClick={() => switchStep(0)}><RotateCcw size={19} /></button>
          <button className="wrapped-primary wrapped-next" type="button" data-wrapped-done onClick={close}>{de ? 'Fertig' : 'Done'} <Check size={19} /></button>
        </div>}
      </footer>
    </>}
  </dialog>, document.body)
}
