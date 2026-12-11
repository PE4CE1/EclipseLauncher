import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowUp, ExternalLink } from 'lucide-react'
import type { DesktopPetAPI, PetLayout, PetPose, PetPreferences, PetReply, PetSurface } from '../types/desktopPet'
import { PetCharacter } from './PetCharacter'
import { OrbitCommandHint } from './OrbitCommandHint'
import './pet-window.css'

const api = (window as Window & { orbit?: DesktopPetAPI }).orbit
const DEFAULT_PREFERENCES: PetPreferences = { language: 'en', roaming: false, localAnswers: false }
const DEFAULT_LAYOUT: PetLayout = { petX: 0, petY: 0, composerY: 138, replyY: 0, replyHeight: 0 }
const COMMAND_EXAMPLES = {
  de: ['Öffne meinen Browser', 'Starte ein Spiel', 'Timer für 5 Minuten', 'Rechne 15 % von 80', 'Zeig mir einen Trick'],
  en: ['Start my browser', 'Start a game', 'Timer for 5 minutes', 'Calculate 15% of 80', 'Show me a trick'],
}
const HOVER_POSES = ['curious', 'wink', 'salute', 'peek', 'heart'] as const
type Turn = { question: string; reply: PetReply }

function Orbit() {
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES)
  const [position, setLayout] = useState<PetLayout>()
  const layout = position ?? DEFAULT_LAYOUT
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [held, setHeld] = useState(false)
  const [pose, setPose] = useState<PetPose>('wave')
  const [direction, setDirection] = useState<-1 | 1>(1)
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [searchError, setSearchError] = useState(false)
  const [notice, setNotice] = useState<string>()
  const sleeping = useRef(false), pending = useRef(false), cycle = useRef(0)
  const activity = useRef(false)
  const pointer = useRef<number>()
  const previousHoverPose = useRef(-1)
  const poseTimer = useRef<ReturnType<typeof setTimeout>>()
  const idleTimer = useRef<ReturnType<typeof setTimeout>>()
  const wakeTimer = useRef<ReturnType<typeof setTimeout>>()
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>()
  const stage = useRef<HTMLElement>(null)
  const petButton = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const focusInput = useRef(false)
  const de = preferences.language === 'de'
  const examples = COMMAND_EXAMPLES[preferences.language]
  const portal = pose === 'portal-out' || pose === 'portal-in'
  const visible = !held && !portal && (hovered || focused || busy)
  const standaloneNotice = !!notice && !visible && !held && !portal
  const surface: PetSurface = visible ? (turns.length || busy || notice ? 'reply' : 'compose') : standaloneNotice ? 'notice' : 'pet'
  activity.current = visible || held || standaloneNotice

  const flash = useCallback((value: PetPose, duration = 1800) => {
    clearTimeout(poseTimer.current)
    setPose(value)
    poseTimer.current = setTimeout(() => setPose(sleeping.current ? 'sleep' : 'idle'), duration)
  }, [])

  const rest = useCallback((value: boolean) => {
    sleeping.current = value
    clearTimeout(poseTimer.current)
    clearTimeout(wakeTimer.current)
    api?.rest(value)
    if (value) setPose('sleep')
    else flash('stretch', 1300)
  }, [flash])

  const collapse = useCallback(() => {
    focusInput.current = false
    cycle.current++
    pending.current = false
    api?.dismissHover()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setHovered(false)
    setFocused(false)
    setBusy(false)
    setNotice(undefined)
    clearTimeout(noticeTimer.current)
  }, [])

  useEffect(() => {
    if (visible || held || portal || notice || sleeping.current) return
    const nap = () => {
      if (activity.current || sleeping.current) return
      rest(true)
      wakeTimer.current = setTimeout(() => { rest(false); idleTimer.current = setTimeout(nap, 110_000) }, 32_000 + Math.random() * 18_000)
    }
    idleTimer.current = setTimeout(nap, 110_000)
    return () => clearTimeout(idleTimer.current)
  }, [visible, held, portal, notice, rest])

  useEffect(() => {
    let disposed = false, receivedEvent = false
    const unsubscribe = api?.onPreferences(value => { receivedEvent = true; setPreferences(value) })
    void api?.preferences().then(value => { if (value && !disposed && !receivedEvent) setPreferences(value) }).catch(() => {})
    const unsubscribeLayout = api?.onLayout(setLayout)
    const unsubscribeNotice = api?.onNotice(text => {
      if (sleeping.current) rest(false)
      if (!activity.current && !pending.current) flash('happy', 1700)
      clearTimeout(noticeTimer.current)
      setNotice(text)
      noticeTimer.current = setTimeout(() => setNotice(undefined), 9500)
    })
    const unsubscribeHover = api?.onHover(value => {
      setHovered(value)
      if (value && !sleeping.current && !pending.current && !activity.current) {
        const step = 1 + Math.floor(Math.random() * (HOVER_POSES.length - 1))
        const pick = (previousHoverPose.current + step) % HOVER_POSES.length
        previousHoverPose.current = pick
        flash(HOVER_POSES[pick], 1680)
      }
    })
    const unsubscribeLook = api?.onLook(({ x, y }) => {
      stage.current?.style.setProperty('--orbit-look-x', `${x * 6}px`)
      stage.current?.style.setProperty('--orbit-look-y', `${y * 4}px`)
    })
    const motion = api?.onMotion(value => {
      if (value.gameTransition) {
        if (value.pose === 'portal-out') {
          const captured = pointer.current
          pointer.current = undefined
          if (captured !== undefined && petButton.current?.hasPointerCapture(captured)) petButton.current.releasePointerCapture(captured)
          collapse()
          sleeping.current = false
          clearTimeout(idleTimer.current)
          clearTimeout(wakeTimer.current)
          setHeld(false)
        }
        clearTimeout(poseTimer.current)
        setDirection(value.direction)
        setPose(value.pose)
        return
      }
      if (value.pose === 'held') {
        if (sleeping.current) rest(false)
        collapse()
        setHeld(true)
        clearTimeout(poseTimer.current)
        setPose('held')
        return
      }
      if (value.pose === 'land') { setHeld(false); flash('land', 760); return }
      if (activity.current || sleeping.current || pointer.current !== undefined) return
      clearTimeout(poseTimer.current)
      setDirection(value.direction)
      setPose(value.pose)
    })
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const updateMotion = () => api?.reduceMotion(reduced.matches)
    const blurWindow = () => {
      setFocused(false)
      if (pointer.current !== undefined) { pointer.current = undefined; void api?.endGrab().catch(() => {}) }
    }
    window.addEventListener('blur', blurWindow)
    reduced.addEventListener('change', updateMotion)
    updateMotion()
    flash('wave')
    return () => {
      disposed = true
      unsubscribe?.(); unsubscribeLayout?.(); unsubscribeNotice?.(); unsubscribeHover?.(); unsubscribeLook?.(); motion?.()
      window.removeEventListener('blur', blurWindow)
      reduced.removeEventListener('change', updateMotion)
      clearTimeout(poseTimer.current); clearTimeout(idleTimer.current); clearTimeout(wakeTimer.current); clearTimeout(noticeTimer.current)
    }
  }, [collapse, flash, rest])

  useEffect(() => { document.documentElement.lang = preferences.language }, [preferences.language])
  useLayoutEffect(() => {
    let active = true
    void api?.surface(surface).then(value => { if (active && value) setLayout(value) }).catch(() => {})
    if (visible && focusInput.current) { focusInput.current = false; field.current?.focus({ preventScroll: true }) }
    return () => { active = false }
  }, [surface, visible])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [turns, busy, visible, notice])

  function openInput() {
    if (portal) return
    if (sleeping.current) rest(false)
    if (visible) field.current?.focus({ preventScroll: true })
    else focusInput.current = true
    setFocused(true)
  }

  function take(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || portal) return
    event.preventDefault()
    pointer.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    api?.beginGrab()
  }

  async function release(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    if (pointer.current !== event.pointerId) return
    pointer.current = undefined
    const dragged = await api?.endGrab().catch(() => true)
    if (!dragged && !cancelled) openInput()
  }

  async function send(text: string) {
    const question = text.trim().slice(0, 400)
    if (!question || pending.current || !api) return
    pending.current = true
    const request = ++cycle.current
    if (sleeping.current) rest(false)
    clearTimeout(poseTimer.current)
    setPose('thinking')
    setSearchError(false)
    setInput('')
    setBusy(true)
    try {
      const reply = await api.ask(question).catch((): PetReply => ({ text: de ? 'Ich bin gerade nicht erreichbar.' : 'I’m unavailable right now.', pose: 'sad' }))
      if (cycle.current !== request) return
      setTurns(previous => [...previous.slice(-9), { question, reply }])
      if (reply.pose === 'sleep') rest(true)
      else flash(reply.pose, reply.duration ?? (reply.pose === 'recharge' ? 3300 : 1800))
      if (reply.dismiss) collapse()
    } finally {
      if (cycle.current === request) { pending.current = false; setBusy(false) }
    }
  }

  const submit = (event: FormEvent) => { event.preventDefault(); void send(input) }
  return <main ref={stage} className="orbit-desktop" data-surface={surface} data-positioned={!!position || !api || undefined}
    onFocus={() => setFocused(true)} onBlur={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); collapse() } }}>
    <button ref={petButton} type="button" className="orbit-pet-button" data-held={held || undefined} data-portal={portal || undefined}
      style={{ left: layout.petX, top: layout.petY + 13 }} aria-label={de ? 'Mit Orbit sprechen' : 'Talk to Orbit'}
      onPointerDown={take} onPointerUp={event => void release(event)} onPointerCancel={event => void release(event, true)} onLostPointerCapture={event => void release(event, true)}
      onClick={event => { if (event.detail === 0) openInput() }}>
      <PetCharacter pose={pose} direction={direction} />
    </button>
      {standaloneNotice && <p className="orbit-pet-notice" role="status" style={{ top: layout.replyY + Math.max(0, layout.replyHeight - 36) }}>{notice}</p>}
      {layout.replyHeight > 0 && (turns.length > 0 || busy || (notice && visible)) && <div className="orbit-reply-list" data-open={surface === 'reply'} role="log" aria-hidden={surface !== 'reply'} aria-label={de ? 'Antworten von Orbit' : 'Orbit replies'} ref={scroll}
        style={{ top: layout.replyY, height: layout.replyHeight }}>
        {turns.map(({ question, reply }, index) => <div className="orbit-turn" key={index}>
          <p className="orbit-question">{question}</p><p>{reply.text}</p>
          {reply.search && <button type="button" className="orbit-search" tabIndex={surface === 'reply' ? 0 : -1} onClick={() => { const query = reply.search; if (query) void api?.search(query).then(ok => setSearchError(!ok)).catch(() => setSearchError(true)) }}><ExternalLink size={12}/>{de ? 'Im Web suchen' : 'Search the web'}</button>}
        </div>)}
        {busy && <p className="orbit-thinking" role="status"><i/><i/><i/><span>{de ? 'Orbit denkt nach …' : 'Orbit is thinking…'}</span></p>}
        {notice && visible && <p className="orbit-inline-notice" role="status">{notice}</p>}
        {searchError && <p role="alert">{de ? 'Der Browser ließ sich nicht öffnen.' : 'Could not open the browser.'}</p>}
      </div>}
      <form className="orbit-compose" data-open={visible} aria-hidden={!visible} onSubmit={submit} style={{ top: layout.composerY }}>
        <div className="orbit-field">
          <input ref={field} aria-label={de ? 'Nachricht an Orbit' : 'Message Orbit'} value={input} onChange={event => setInput(event.target.value)} maxLength={400} tabIndex={visible ? 0 : -1} autoComplete="off" />
          {visible && !input && !busy && <OrbitCommandHint key={preferences.language} examples={examples} />}
        </div>
        <button type="submit" disabled={!visible || busy || !input.trim()} aria-label={de ? 'Senden' : 'Send'}><ArrowUp size={15}/></button>
      </form>
  </main>
}

const root = document.getElementById('orbit-root')
if (root) createRoot(root).render(<Orbit />)
