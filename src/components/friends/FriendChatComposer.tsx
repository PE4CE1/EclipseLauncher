import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Loader2, Reply, Send, Smile, X } from 'lucide-react'
import { CHAT_MAX_LENGTH } from '../../services/friendChat'
import { chatReplyPrefix } from '../../services/chatPresentation'
import { FriendGifPicker } from './FriendGifPicker'
import { FriendEmojiPicker } from './FriendEmojiPicker'
import { DropdownSurface } from '../shared/DropdownSurface'

export function FriendChatComposer({ de, draft, changeDraft, send, enabled, sending, seconds, reduceMotion, reply, clearReply, favorites, toggleFavorite, allowFavorites }: {
  de: boolean; draft: string; changeDraft: (value: string) => void; send: (gif?: string) => Promise<boolean>
  enabled: boolean; sending: boolean; seconds: number; reduceMotion: boolean
  reply?: { id: string; author: string; preview: string }; clearReply: () => void
  favorites: ReadonlySet<string>; toggleFavorite: (url: string, add: boolean) => void; allowFavorites: boolean
}) {
  const input = useRef<HTMLTextAreaElement>(null)
  const composer = useRef<HTMLFormElement>(null)
  const [panel, setPanel] = useState<'emoji' | 'gif' | null>(null)
  const [pickerHeight, setPickerHeight] = useState<number>()
  const pickerStyle = { '--chat-picker-height': pickerHeight === undefined ? undefined : `${pickerHeight}px` } as CSSProperties
  const maxLength = CHAT_MAX_LENGTH - (reply ? chatReplyPrefix(reply.id).length : 0)
  const tooLong = draft.trim().length > maxLength
  const replyId = reply?.id
  useEffect(() => { input.current?.focus({ preventScroll: true }) }, [replyId])
  useLayoutEffect(() => {
    const form = composer.current, chat = form?.closest('.friends-chat')
    if (!panel || !form || !chat) return
    const fit = () => setPickerHeight(Math.max(0, Math.floor(form.getBoundingClientRect().top - chat.getBoundingClientRect().top - 11)))
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(form)
    observer.observe(chat)
    return () => observer.disconnect()
  }, [panel])
  useEffect(() => {
    if (!panel) return
    const dismiss = (event: PointerEvent) => { if (!composer.current?.contains(event.target as Node)) setPanel(null) }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [panel])

  const insert = (emoji: string) => {
    const start = input.current?.selectionStart ?? draft.length
    const end = input.current?.selectionEnd ?? start
    const next = draft.slice(0, start) + emoji + draft.slice(end)
    if (next.length > maxLength) return
    changeDraft(next)
    setPanel(null)
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true })
      input.current?.setSelectionRange(start + emoji.length, start + emoji.length)
    })
  }

  const submitGif = async (url: string) => {
    if (await send(url)) {
      setPanel(null); input.current?.focus({ preventScroll: true })
    }
  }

  return <form ref={composer} className="friends-chat-composer" onSubmit={event => { event.preventDefault(); void send() }} onKeyDown={event => {
    if (event.key === 'Escape' && (panel || reply)) {
      event.stopPropagation()
      if (panel) setPanel(null)
      else clearReply()
      input.current?.focus({ preventScroll: true })
    }
  }}>
    {reply && <section className="friends-chat-reply-draft" data-chat-reply-draft>
      <Reply size={14} aria-hidden="true"/>
      <div><strong>{de ? `Antwort an ${reply.author}` : `Replying to ${reply.author}`}</strong><span>{reply.preview}</span></div>
      <button type="button" data-chat-reply-cancel aria-label={de ? 'Antwort abbrechen' : 'Cancel reply'} onClick={clearReply}><X size={13}/></button>
    </section>}
    <DropdownSurface open={panel === 'emoji'} className="friends-chat-picker" style={pickerStyle}>
      <FriendEmojiPicker de={de} open={panel === 'emoji'} insert={insert}/>
    </DropdownSurface>
    <DropdownSurface open={panel === 'gif'} className="friends-chat-picker" style={pickerStyle}>
      <FriendGifPicker de={de} enabled={enabled} open={panel === 'gif'} reduceMotion={reduceMotion} send={submitGif} favorites={favorites} toggleFavorite={toggleFavorite} allowFavorites={allowFavorites}/>
    </DropdownSurface>
    <textarea ref={input} data-chat-input aria-label={de ? 'Nachricht' : 'Message'} placeholder={de ? 'Nachricht schreiben…' : 'Write a message…'} maxLength={maxLength} value={draft} onChange={event => changeDraft(event.target.value)} onKeyDown={event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send() }
    }}/>
    <div className="friends-chat-composer-actions">
      <small role="status">{tooLong ? (de ? 'Kürze deine Antwort.' : 'Shorten your reply.') : sending ? (de ? 'Wird gesendet…' : 'Sending…') : seconds > 0 ? (de ? `Noch ${seconds} s` : `Wait ${seconds}s`) : (de ? 'Enter senden · Shift+Enter neue Zeile' : 'Enter to send · Shift+Enter new line')}</small>
      <span>
        <button type="button" data-chat-emoji aria-label="Emojis" aria-expanded={panel === 'emoji'} onClick={() => setPanel(value => value === 'emoji' ? null : 'emoji')}><Smile size={15}/></button>
        <button type="button" data-chat-gif aria-expanded={panel === 'gif'} onClick={() => setPanel(value => value === 'gif' ? null : 'gif')}>GIF</button>
        <button data-chat-send type="submit" disabled={!draft.trim() || !enabled || tooLong} aria-label={de ? 'Nachricht senden' : 'Send message'}>{sending ? <Loader2 size={15}/> : <Send size={15}/>}</button>
      </span>
    </div>
  </form>
}
