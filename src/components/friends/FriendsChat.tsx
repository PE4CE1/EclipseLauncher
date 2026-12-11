import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, LockKeyhole, MessageCircle, Loader2, RefreshCw, Reply, Star, Trash2 } from 'lucide-react'
import { friendChat } from '../../services/socialService'
import { CHAT_COOLDOWN_MS, CHAT_MAX_LENGTH, ChatCooldownError, type ChatMessage, type ChatThread } from '../../services/friendChat'
import { chatDay, chatDayLabel, chatGifUrl, chatMessagePreview, chatReplyPrefix, readChatReply } from '../../services/chatPresentation'
import { useReducedMotionPreference } from '../../hooks/useReducedMotionPreference'
import type { EclipseFriend } from '../../types/game'
import { FriendMuteControl } from './FriendMuteControl'
import { FriendChatComposer } from './FriendChatComposer'
import { ChatGif } from './ChatGif'
import { useFavoriteGifs } from './useFavoriteGifs'

function encryptionError(error: unknown, de: boolean) {
  const message = error instanceof Error ? error.message : ''
  if (message.includes('chat-encryption-peer-unavailable')) return de ? 'Dein Freund muss Eclipse mit Chat-Verschlüsselung einmal öffnen.' : 'Your friend needs to open a version of Eclipse with encrypted chat.'
  if (message.includes('chat-encryption-key-changed')) return de ? 'Der Sicherheitsschlüssel hat sich geändert. Der Versand wurde blockiert.' : 'The security key changed. Sending was blocked.'
  if (message.includes('chat-encryption-device')) return de ? 'Der Chat-Schlüssel für dieses Konto fehlt auf diesem Gerät.' : 'This device is missing the chat key for this account.'
  if (message.includes('chat-encryption-storage')) return de ? 'Der sichere Schlüsselspeicher ist nicht verfügbar.' : 'Secure key storage is unavailable.'
  if (message.includes('chat-encryption-server')) return de ? 'Der Server hat verschlüsselte Chats noch nicht freigegeben.' : 'Encrypted chats are not available on the server yet.'
  return ''
}

export function FriendsChat({friends,selected,select,active,language,unreadChanged,identityKey}:{friends:EclipseFriend[];selected:string|null;select:(id:string|null)=>void;active:boolean;language:string;unreadChanged:(count:number)=>void;identityKey?:string}){
  const de=language==='de',peer=friends.find(friend=>friend.id===selected)
  const reduceMotion = useReducedMotionPreference()
  const [focused, setFocused] = useState(() => document.hasFocus() && !document.hidden)
  useEffect(() => {
    const update = () => setFocused(document.hasFocus() && !document.hidden)
    window.addEventListener('focus', update); window.addEventListener('blur', update); document.addEventListener('visibilitychange', update)
    return () => { window.removeEventListener('focus', update); window.removeEventListener('blur', update); document.removeEventListener('visibilitychange', update) }
  }, [])
  const [uid,setUid]=useState(''),[threads,setThreads]=useState<ChatThread[]>([]),[messages,setMessages]=useState<ChatMessage[]>([]),[older,setOlder]=useState<ChatMessage[]>([]),[reads,setReads]=useState<Record<string,number>>({})
  const favorites = useFavoriteGifs(uid)
  const favoriteSet = useMemo(() => new Set(favorites.items), [favorites.items])
  const [loading,setLoading]=useState(false),[sending,setSending]=useState(false),[error,setError]=useState(false),[retry,setRetry]=useState(0),[nextSend,setNextSend]=useState(0),[seconds,setSeconds]=useState(0),[online,setOnline]=useState(navigator.onLine),[drafts,setDrafts]=useState<Record<string,string>>({}),[historyBusy,setHistoryBusy]=useState(false),[historyEnd,setHistoryEnd]=useState(false)
  const [reply, setReply] = useState<{ peerId: string; message: ChatMessage } | null>(null)
  const [quoteLookups, setQuoteLookups] = useState(() => new Map<string, ChatMessage | null | 'loading' | 'failed'>())
  const [highlighted, highlight] = useState('')
  const [deleteError, setDeleteError] = useState(false)
  const [sendError, setSendError] = useState('')
  const [security, setSecurity] = useState<{ peer: string; value?: string; error?: string }>()
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupCode, setBackupCode] = useState('')
  const [restoreCode, setRestoreCode] = useState<string>()
  const [backupNotice, setBackupNotice] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const deleteLock = useRef(false)
  const highlightTimer = useRef<ReturnType<typeof setTimeout>>()
  const body=useRef<HTMLDivElement>(null),nearBottom=useRef(true),sendLock=useRef(false),generation=useRef(0),draftRef=useRef(drafts)
  useEffect(() => {
    const api = window.electronAPI?.chatNotifications
    if (!api || !uid) return
    api.setContext({ uid, peerId: selected, visible: active && !!peer && !document.hidden })
    return () => api.setContext({ uid, peerId: null, visible: false })
  }, [uid, selected, active, !!peer, focused])
  const readKey=(id:string)=>'eclipse-chat-reads:'+id
  const loadReads=(id:string)=>{try{const data=JSON.parse(localStorage.getItem(readKey(id))||'{}');return Object.fromEntries(Object.entries(data).filter(([key,value])=>key.length<300&&typeof value==='number'&&Number.isFinite(value)).slice(-1000)) as Record<string,number>}catch{return {}}}
  useEffect(()=>{
    let alive=true,stops:(()=>void)[]=[]
    setError(false);setUid('');setThreads([])
    void friendChat.requireUid().then(identity=>{
      if(!alive)return
      setUid(identity);setReads(loadReads(identity))
      stops.push(friendChat.watchInbox(identity,items=>{if(alive){setThreads(items);setError(false)}},()=>{if(alive)setError(true)}))
      stops.push(friendChat.watchCooldown(identity,until=>{if(alive)setNextSend(previous=>Math.max(previous,until))},()=>{if(alive)setError(true)}))
    }).catch(()=>{if(alive)setError(true)})
    return()=>{alive=false;stops.forEach(stop=>stop())}
  },[retry,identityKey])
  useEffect(()=>{draftRef.current={};setDrafts({})},[identityKey])
  useEffect(() => { setReply(null); setDeleteError(false); setSendError(''); setSecurity(undefined) }, [selected, identityKey])
  useEffect(() => { setBackupCode(''); setRestoreCode(undefined); setBackupNotice('') }, [security?.peer, identityKey])
  useEffect(() => () => clearTimeout(highlightTimer.current), [])
  useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)}},[])
  useEffect(()=>{const update=(event:StorageEvent)=>{if(uid&&event.key===readKey(uid))setReads(loadReads(uid))};window.addEventListener('storage',update);return()=>window.removeEventListener('storage',update)},[uid])
  useEffect(()=>{
    generation.current++;setMessages([]);setOlder([]);setHistoryEnd(false);setHistoryBusy(false);nearBottom.current=true
    setQuoteLookups(new Map()); highlight(''); clearTimeout(highlightTimer.current)
    if(!uid||!selected||!active||!peer){setLoading(false);return}
    let alive=true;setLoading(true);setError(false)
    const stop=friendChat.watchMessages(uid,selected,items=>{if(alive){setMessages(items);setLoading(false)}},()=>{if(alive){setError(true);setLoading(false)}})
    return()=>{alive=false;stop()}
  },[uid,selected,active,!!peer,retry])
  const markRead=(timestamp:number)=>{
    if(!uid||!selected||!timestamp||!focused)return
    setReads(previous=>{if((previous[selected]||0)>=timestamp)return previous;const next={...previous,[selected]:timestamp};try{localStorage.setItem(readKey(uid),JSON.stringify(next))}catch{}return next})
  }
  useEffect(()=>{if(active&&messages.length&&nearBottom.current){if(body.current)body.current.scrollTop=body.current.scrollHeight;markRead(messages[messages.length-1].createdAt)}},[messages,active,selected,focused])
  const visibleThreads=threads.filter(thread=>friends.some(friend=>friend.id===thread.peerId))
  const unread=visibleThreads.filter(thread=>thread.senderId!==uid&&thread.updatedAt>(reads[thread.peerId]||0))
  useEffect(()=>unreadChanged(unread.length),[unread.length,unreadChanged])
  useEffect(()=>{let timer:ReturnType<typeof setInterval>|undefined;const tick=()=>{const remaining=Math.max(0,Math.ceil((nextSend-Date.now())/1000));setSeconds(remaining);if(!remaining&&timer)clearInterval(timer)};tick();if(nextSend>Date.now())timer=setInterval(tick,250);return()=>clearInterval(timer)},[nextSend])
  const changeDraft=(value:string)=>{if(!selected)return;const next={...draftRef.current,[selected]:value};draftRef.current=next;setDrafts(next)}
  const activeReply = reply?.peerId === selected ? reply : null
  const deletedLabel = de ? 'Gelöscht' : 'Deleted'
  const lockedLabel = de ? 'Verschlüsselte Nachricht' : 'Encrypted message'
  const preview = (message: ChatMessage) => message.deleted ? deletedLabel : message.locked ? lockedLabel : chatMessagePreview(message.text, de)
  const author = (message: ChatMessage) => message.senderId === uid ? (de ? 'dir selbst' : 'yourself') : peer?.username || ''
  const beginReply = (message: ChatMessage) => {
    if (!selected || message.deleted || message.locked || !chatReplyPrefix(message.id)) return
    setReply({ peerId: selected, message })
    body.current?.parentElement?.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.focus({ preventScroll: true })
  }
  async function removeMessage(message: ChatMessage) {
    if (!uid || !selected || message.senderId !== uid || message.deleted || deleteLock.current || !online) return
    if (!confirm(de ? 'Diese Nachricht für beide löschen?' : 'Delete this message for everyone?')) return
    const version = generation.current
    deleteLock.current = true; setDeleting(message.id); setDeleteError(false)
    try {
      await friendChat.deleteMessage(selected, message.id)
      if (version !== generation.current) return
      const replace = (item: ChatMessage) => item.id === message.id ? { ...item, text: 'Deleted', deleted: true } : item
      setMessages(items => items.map(replace))
      setOlder(items => items.map(replace))
      setReply(current => current?.message.id === message.id ? null : current)
      setQuoteLookups(previous => previous.has(message.id) ? new Map(previous).set(message.id, replace(message)) : previous)
    } catch { if (version === generation.current) setDeleteError(true) }
    finally { deleteLock.current = false; setDeleting(null) }
  }
  async function send(gif?: string) {
    if(!selected||!peer||!uid||sendLock.current||Date.now()<nextSend||!online)return false
    const recipient=selected,draftText=(draftRef.current[recipient]||'').trim(),version=generation.current
    const content = gif || chatGifUrl(draftText) || draftText
    const text = (activeReply ? chatReplyPrefix(activeReply.message.id) : '') + content
    if (!content || text.length > CHAT_MAX_LENGTH) return false
    sendLock.current=true;setSending(true);setError(false);setSendError('')
    try{
      const result=await friendChat.send(recipient,text)
      setNextSend(Math.max(result.nextAllowedAt,Date.now()+CHAT_COOLDOWN_MS))
      if(!gif&&(draftRef.current[recipient]||'').trim()===draftText){const next={...draftRef.current,[recipient]:''};draftRef.current=next;setDrafts(next)}
      if (activeReply) setReply(current => current === activeReply ? null : current)
      if(version===generation.current){nearBottom.current=true;if(body.current)body.current.scrollTop=body.current.scrollHeight}
      return true
    } catch (reason) {
      if (reason instanceof ChatCooldownError) setNextSend(Math.max(reason.retryAt, Date.now() + 1000))
      else if (version === generation.current) {
        const specific = encryptionError(reason, de)
        if (specific) setSendError(specific)
        else setError(true)
      }
      return false
    } finally { sendLock.current=false;setSending(false) }
  }
  async function history(){
    if(!selected||historyBusy||historyEnd)return
    const version=generation.current,before=older[0]||messages[0]
    if(!before)return
    setHistoryBusy(true)
    const height=body.current?.scrollHeight||0
    try{const items=await friendChat.history(uid,selected,before);if(version!==generation.current)return;nearBottom.current=false;setOlder(previous=>[...items,...previous].slice(-450));setHistoryEnd(items.length<50);requestAnimationFrame(()=>{if(body.current&&version===generation.current)body.current.scrollTop+=body.current.scrollHeight-height})}catch{if(version===generation.current)setError(true)}finally{if(version===generation.current)setHistoryBusy(false)}
  }
  const notice=error?<div className="friends-chat-error" role="status"><span>{de?'Chat nicht erreichbar. Deine Nachricht bleibt erhalten.':'Chat unavailable. Your message has been kept.'}</span><button onClick={()=>setRetry(value=>value+1)} aria-label={de?'Erneut verbinden':'Reconnect'}><RefreshCw size={13}/></button></div>:!online?<p className="friends-chat-error" role="status">{de?'Offline · Verbindung wird wiederhergestellt':'Offline · Reconnecting'}</p>:null
  const draft=selected?drafts[selected]||'':''
  const { timeline, byId } = useMemo(() => {
    const live = new Set(messages.map(message => message.id))
    let previousDay: number | null = null
    const ordered = [...older.filter(message => !live.has(message.id)), ...messages]
    const timeline = ordered.map(message => {
      const day = chatDay(message.createdAt)
      const divider = day !== previousDay ? day : null
      if (day !== null) previousDay = day
      const { text, replyTo } = message.deleted ? { text: '' } : readChatReply(message.text)
      return { message, day, divider, text, replyTo: replyTo === message.id ? undefined : replyTo, gif: chatGifUrl(text) }
    })
    return { timeline, byId: new Map(ordered.map(message => [message.id, message])) }
  }, [messages, older])
  async function revealQuote(id: string) {
    const element = body.current?.querySelector(`[data-chat-message-id="${CSS.escape(id)}"]`)
    if (element) {
      element.scrollIntoView({ block: 'center' })
      highlight(id); clearTimeout(highlightTimer.current)
      highlightTimer.current = setTimeout(() => highlight(''), 1400)
      return
    }
    const status = quoteLookups.get(id)
    if (!uid || !selected || (status !== undefined && status !== 'failed')) return
    const version = generation.current
    const update = (value: ChatMessage | null | 'loading' | 'failed') => {
      if (version === generation.current) setQuoteLookups(previous => new Map(previous).set(id, value))
    }
    update('loading')
    try { update(await friendChat.getMessage(uid, selected, id)) }
    catch { update('failed') }
  }
  const clock = useMemo(() => new Intl.DateTimeFormat(de ? 'de-DE' : 'en-GB', {hour:'2-digit', minute:'2-digit'}), [de])
  function toggleSecurity() {
    if (!selected) return
    if (security?.peer === selected) { setSecurity(undefined); return }
    const request = { peer: selected }
    setSecurity(request)
    void friendChat.safetyCode(selected).then(value => {
      setSecurity(current => current === request ? { ...request, value } : current)
    }).catch(error => {
      const detail = encryptionError(error, de) || (de ? 'Sicherheitscode gerade nicht verfügbar.' : 'Safety code is unavailable.')
      setSecurity(current => current === request ? { ...request, error: detail } : current)
    })
  }
  async function chatBackup(mode: 'export' | 'import') {
    if (backupBusy || (mode === 'import' && !restoreCode?.trim())) return
    const version = generation.current
    setBackupBusy(true); setBackupNotice(''); setBackupCode('')
    try {
      if (mode === 'export') {
        const code = await friendChat.exportBackup()
        if (code && version === generation.current) setBackupCode(code)
      } else if (await friendChat.importBackup(restoreCode!.trim()) && version === generation.current) {
        setRestoreCode(undefined)
        setBackupNotice(de ? 'Chat-Schlüssel wiederhergestellt. Starte Eclipse neu, um den Verlauf zu laden.' : 'Chat key restored. Restart Eclipse to load your history.')
      }
    } catch (error) {
      if (version === generation.current) setBackupNotice(encryptionError(error, de) || (de
        ? 'Das Chat-Backup konnte nicht verarbeitet werden. Prüfe Datei und Backup-Code.'
        : 'Could not process the chat backup. Check the file and backup code.'))
    } finally { setBackupBusy(false) }
  }
  return <div className="friends-chat" hidden={!active}>
    {selected&&peer?<>
      <header className="friends-chat-heading"><button onClick={()=>select(null)} aria-label={de?'Zu den Nachrichten':'Back to messages'}><ArrowLeft size={16}/></button><div><strong>{peer.username}</strong><small>{peer.status==='ingame'?peer.currentGame:peer.status==='online'?(de?'Online':'Online'):(de?'Offline':'Offline')}</small></div>
        <button type="button" disabled={backupBusy} onClick={toggleSecurity} aria-expanded={security?.peer === selected} aria-label={de ? 'Chat-Sicherheit' : 'Chat security'} title={de ? 'Chat-Sicherheit' : 'Chat security'}><LockKeyhole size={14}/></button>
        <FriendMuteControl peer={peer.id}/>
      </header>
      {security?.peer === selected && <div className="friends-chat-security" role="status">
        <strong>{de ? 'Ende-zu-Ende-Verschlüsselung' : 'End-to-end encryption'}</strong>
        {security.value ? <>
          <p>{de ? 'Vergleicht den Sicherheitscode persönlich oder über einen anderen vertrauten Kanal.' : 'Compare the safety code in person or over another trusted channel.'}</p>
          <code>{security.value}</code>
        </> : <span>{security.error || (de ? 'Sicherheitscode wird geladen …' : 'Loading safety code…')}</span>}
        {window.electronAPI?.chatEncryption && <div className="friends-chat-backup">
          <button type="button" disabled={backupBusy} onClick={() => void chatBackup('export')}>{de ? 'Backup speichern' : 'Save backup'}</button>
          <button type="button" disabled={backupBusy} onClick={() => setRestoreCode(current => current === undefined ? '' : undefined)}>{de ? 'Backup wiederherstellen' : 'Restore backup'}</button>
          {backupCode && <label>{de ? 'Backup-Code getrennt von der Datei aufbewahren.' : 'Keep the backup code separate from the file.'}
            <input readOnly value={backupCode} onFocus={event => event.target.select()} autoComplete="off"/>
          </label>}
          {restoreCode !== undefined && <form onSubmit={event => { event.preventDefault(); void chatBackup('import') }}>
            <input type="password" autoComplete="off" aria-label={de ? 'Backup-Code' : 'Backup code'} placeholder={de ? 'Backup-Code' : 'Backup code'} value={restoreCode} maxLength={64} onChange={event => setRestoreCode(event.target.value)}/>
            <button type="submit" disabled={backupBusy || !/^[A-Za-z0-9_-]{43}$/.test(restoreCode.trim())}>{de ? 'Datei wählen' : 'Choose file'}</button>
          </form>}
          {backupNotice && <p role="status">{backupNotice}</p>}
        </div>}
      </div>}
      {notice}
      {sendError && <p className="friends-chat-error" role="alert">{sendError}</p>}
      {deleteError && <p className="friends-chat-error" role="alert">{de ? 'Nachricht konnte nicht gelöscht werden.' : 'Could not delete the message.'}</p>}
      <div ref={body} className="friends-chat-messages" role="log" aria-live="polite" aria-label={de?'Chatverlauf':'Conversation'} onScroll={()=>{if(body.current){nearBottom.current=body.current.scrollHeight-body.current.scrollTop-body.current.clientHeight<60;if(nearBottom.current&&messages.length)markRead(messages[messages.length-1].createdAt)}}}>
        {messages.length===50&&!historyEnd&&older.length<450&&<button className="friends-chat-history" disabled={historyBusy} onClick={()=>void history()}>{historyBusy?'…':de?'Ältere Nachrichten laden':'Load older messages'}</button>}
        {loading?<div className="friends-chat-empty"><Loader2 size={19}/><span>{de?'Chat wird geladen…':'Loading conversation…'}</span></div>:!timeline.length?<div className="friends-chat-empty"><MessageCircle size={25}/><strong>{de?'Sag Hallo!':'Say hello!'}</strong><span>{de?'Nachrichten erscheinen hier in Echtzeit.':'Messages appear here in real time.'}</span></div>:timeline.map(({message,day,divider,gif,text,replyTo}) => {
          const loaded = replyTo ? byId.get(replyTo) : undefined
          const lookup = replyTo ? quoteLookups.get(replyTo) : undefined
          const quote = loaded || (lookup && typeof lookup === 'object' ? lookup : null)
          return <div key={message.id}>
          {divider !== null && <div className="friends-chat-date" data-chat-date>{chatDayLabel(divider, de)}</div>}
          <div className="friends-chat-bubble" data-own={message.senderId===uid||undefined} data-deleted={message.deleted || undefined} data-chat-message-id={message.id} data-highlighted={highlighted === message.id || undefined} onDoubleClick={event => {
            if ((event.target as Element).closest('button, a')) return
            window.getSelection()?.removeAllRanges()
            beginReply(message)
          }}>
            {replyTo && <button type="button" className="friends-chat-quote" data-chat-quoted-message={replyTo} disabled={!loaded && (lookup === null || lookup === 'loading' || !!quote)} onClick={() => void revealQuote(replyTo)}>
              <Reply size={12} aria-hidden="true"/>
              {quote ? <span><strong>{quote.senderId === uid ? (de ? 'Du' : 'You') : author(quote)}</strong>{preview(quote)}</span>
                : <span>{lookup === 'loading' ? (de ? 'Zitat wird geladen …' : 'Loading quote…') : lookup === null ? (de ? 'Nachricht nicht verfügbar' : 'Message unavailable') : lookup === 'failed' ? (de ? 'Zitat erneut laden' : 'Retry loading quote') : (de ? 'Frühere Nachricht' : 'Earlier message')}</span>}
            </button>}
            {gif ? <ChatGif url={gif} de={de} reduceMotion={reduceMotion}/> : <p>{message.deleted ? deletedLabel : message.locked ? lockedLabel : text}</p>}
            <time dateTime={day !== null ? new Date(message.createdAt).toISOString() : undefined}>{day !== null ? clock.format(message.createdAt) : '…'}</time>
            {!message.deleted && <div className="friends-chat-message-actions">
              {gif && uid && <button type="button" data-chat-message-favorite aria-pressed={favoriteSet.has(gif)} title={de ? 'GIF-Favorit' : 'Favorite GIF'} aria-label={de ? 'GIF-Favorit' : 'Favorite GIF'} onClick={() => favorites.toggle(gif, !favoriteSet.has(gif))}><Star size={13} fill={favoriteSet.has(gif) ? 'currentColor' : 'none'}/></button>}
              {!message.locked && <button data-chat-reply type="button" title={de ? 'Auf Nachricht antworten' : 'Reply to message'} aria-label={de ? 'Auf Nachricht antworten' : 'Reply to message'} onClick={() => beginReply(message)}><Reply size={13}/></button>}
              {message.senderId === uid && <button data-chat-delete type="button" disabled={!!deleting || !online} title={de ? 'Nachricht löschen' : 'Delete message'} aria-label={de ? 'Nachricht löschen' : 'Delete message'} onClick={() => void removeMessage(message)}>{deleting === message.id ? <Loader2 size={13}/> : <Trash2 size={13}/>}</button>}
            </div>}
          </div>
        </div>})}
      </div>
      {active && <FriendChatComposer key={selected} de={de} draft={draft} changeDraft={changeDraft} send={send} enabled={!!uid && !sending && seconds === 0 && online} sending={sending} seconds={seconds} reduceMotion={reduceMotion}
        favorites={favoriteSet} toggleFavorite={favorites.toggle} allowFavorites={!!uid}
        reply={activeReply ? { id: activeReply.message.id, author: author(activeReply.message), preview: preview(byId.get(activeReply.message.id) || activeReply.message) } : undefined} clearReply={() => setReply(null)}/>}
    </>:<>{notice}<div className="friends-chat-inbox">{visibleThreads.length?visibleThreads.map(thread=>{const friend=friends.find(friend=>friend.id===thread.peerId)!;return <button key={thread.id} onClick={()=>select(thread.peerId)} data-chat-thread={thread.peerId}><MessageCircle size={18}/><span><strong>{friend.username}</strong><small>{thread.senderId===uid?(de?'Du: ':'You: '):''}{thread.deleted ? deletedLabel : thread.locked ? lockedLabel : chatMessagePreview(thread.text,de)}</small></span>{unread.some(item=>item.id===thread.id)&&<i aria-label={de?'Ungelesen':'Unread'}/>}</button>}):<div className="friends-chat-empty"><MessageCircle size={26}/><strong>{de?'Deine Nachrichten':'Your messages'}</strong><span>{de?'Öffne einen Chat über das Sprechblasen-Symbol neben einem Freund.':'Use the chat button next to a friend to start a conversation.'}</span></div>}</div></>}
  </div>
}
