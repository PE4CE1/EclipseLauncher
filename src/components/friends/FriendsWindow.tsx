import { DropdownSurface } from '../shared/DropdownSurface'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, useDragControls } from 'framer-motion'
import { X, Search, Plus, ChevronDown, User, Users, MoreHorizontal, Trash2, Check, Gamepad2, MessageCircle } from 'lucide-react'
import { useTranslation } from '../../hooks/useTranslation'
import { useRequestedFriendChat } from '../../hooks/useRequestedFriendChat'
import { useUIStore } from '../../store/uiStore'
import { useGameStore } from '../../store/gameStore'
import { removeFirebaseFriend, restoreFirebaseFriend, acceptFriendRequest, declineFriendRequest, cancelFriendRequest, refreshFriendsPresence, isFirestorePermissionDenied } from '../../services/socialService'
import { formatLastSeen } from '../../services/assetHelper'
import { safeProfileMedia } from '../../services/profileModel'
import { layoutRect, layoutViewport } from '../../services/layoutCoordinates'
import type { EclipseFriend } from '../../types/game'
import './friends.css'
import { AddFriendDialog } from './AddFriendModal'
import { FriendsChat } from './FriendsChat'
import { FriendMuteControl } from './FriendMuteControl'

function FriendAvatar({avatar,name,status}:{avatar?:string;name:string;status?:string}) {
  const [failed,setFailed]=useState<string>()
  const source=safeProfileMedia(avatar)
  return <span className="friends-avatar"><span><User size={18}/>{source&&source!==failed&&<img src={source} alt="" decoding="async" onError={()=>setFailed(source)}/>}</span>{status&&<i data-status={status} aria-hidden="true"/>}</span>
}

export function FriendsWindow({isStandalone=false,docked=false,portalTarget,requestedChat,onVisit}:{
  isStandalone?:boolean; docked?:boolean; portalTarget?:HTMLElement; requestedChat?:{peer:string}; onVisit?:(id:string)=>void
}) {
  const {t,language}=useTranslation()
  const open=useUIStore(state=>state.isFriendsOpen)
  const bigPicture=useUIStore(state=>state.isBigPictureOpen)
  const visible=isStandalone||(open&&(docked||!bigPicture))
  const setOpen=useUIStore(state=>state.setIsFriendsOpen)
  const setAdd=useUIStore(state=>state.setIsAddFriendOpen)
  const openProfile=useUIStore(state=>state.openFriendProfile)
  const settings=useGameStore(state=>state.settings)
  const activeGame=useGameStore(state=>state.activeGame)
  const [search,setSearch]=useState(''),[onlineExpanded,setOnlineExpanded]=useState(true),[offlineExpanded,setOfflineExpanded]=useState(true)
  const [tab,setTab]=useState<'friends'|'requests'|'messages'>('friends')
  const [chatFriend,setChatFriend]=useState<string|null>(null),[unreadChats,setUnreadChats]=useState(0)
  const [adding,setAdding]=useState(false)
  const chat=(id:string)=>{setAdding(false);setChatFriend(id);setTab('messages')}
  useEffect(()=>{if(docked&&requestedChat)chat(requestedChat.peer)},[docked,requestedChat])
  useRequestedFriendChat(isStandalone, chat)
  const [error,setError]=useState(false),[removed,setRemoved]=useState<EclipseFriend|null>(null),[pending,setPending]=useState<string|null>(null)
  const [requestError,setRequestError]=useState(false)
  const refreshLock=useRef(false),removeLock=useRef(false),mounted=useRef(false),undoTimer=useRef<ReturnType<typeof setTimeout>>()
  const drag=useDragControls()
  const origin=useRef({left:Math.max(12,window.innerWidth-364),top:Math.max(0,Math.min(80,window.innerHeight-540))})
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;clearTimeout(undoTimer.current)}},[])
  useEffect(()=>{
    if(!visible||refreshLock.current)return
    refreshLock.current=true
    void refreshFriendsPresence().then(()=>{if(mounted.current)setError(false)})
      .catch(()=>{if(mounted.current)setError(true)})
      .finally(()=>{refreshLock.current=false})
  },[visible])
  const friends=settings.eclipseFriends||[],requests=settings.incomingFriendRequests||[],outgoing=settings.outgoingFriendRequests||[]
  const conversationOpen=tab==='messages'&&friends.some(friend=>friend.id===chatFriend)
  const query=search.trim().toLocaleLowerCase(language)
  const online=friends.filter(friend=>friend.status==='online'||friend.status==='ingame')
  const filtered=friends.filter(friend=>!query||friend.username.toLocaleLowerCase(language).includes(query))
  const onlineResults=filtered.filter(friend=>friend.status==='online'||friend.status==='ingame'),offlineResults=filtered.filter(friend=>friend.status==='offline')
  const selfPlaying=!!activeGame
  const visit=(id:string)=>{if(onVisit)onVisit(id);else if(isStandalone&&window.electronAPI?.openFriendProfileModal)void window.electronAPI.openFriendProfileModal(id);else openProfile(id)}
  const add=()=>setAdding(true)
  const close=()=>{setOpen(false);if(isStandalone)void window.electronAPI?.closeFriendsWindow?.()}
  const remove=async(friend:EclipseFriend)=>{
    if(removeLock.current)return
    removeLock.current=true
    try{await removeFirebaseFriend(friend.id);if(mounted.current){setRemoved(friend);clearTimeout(undoTimer.current);undoTimer.current=setTimeout(()=>setRemoved(null),5000)}}
    catch{if(mounted.current)setError(true)}
    finally{removeLock.current=false}
  }
  const undo=async()=>{
    if(!removed||removeLock.current)return
    removeLock.current=true
    try{await restoreFirebaseFriend(removed);if(mounted.current)setRemoved(null);clearTimeout(undoTimer.current)}catch{if(mounted.current)setError(true)}finally{removeLock.current=false}
  }
  const requestLock=useRef(false)
  const requestAction=async(id:string,action:'accept'|'decline'|'cancel')=>{
    if(requestLock.current)return
    requestLock.current=true
    setPending(id)
    setRequestError(false)
    try {
      const result = await (action === 'accept' ? acceptFriendRequest(id) : action === 'cancel' ? cancelFriendRequest(id) : declineFriendRequest(id))
      if (mounted.current) setRequestError(!result.success)
    } catch {
      if (mounted.current) setRequestError(true)
    } finally {
      requestLock.current = false
      if (mounted.current) setPending(null)
    }
  }
  if(!visible&&!docked)return null
  const draggable=!isStandalone&&!docked
  return <motion.section initial={false} drag={draggable} dragListener={false} dragControls={drag} dragMomentum={false}
    dragConstraints={{left:-origin.current.left,right:Math.max(0,window.innerWidth-340)-origin.current.left,top:-origin.current.top,bottom:Math.max(0,window.innerHeight-540)-origin.current.top}}
    className="friends-window" data-friends-window data-standalone={isStandalone||undefined} data-docked={docked||undefined} style={draggable?{left:origin.current.left,top:origin.current.top}:undefined} aria-label={t('friends')}>
    <header className="friends-titlebar" data-friends-drag onPointerDown={event=>{if(draggable&&!(event.target as HTMLElement).closest('button'))drag.start(event)}}>
      <div><Users size={15}/><h2>{t('friends')}</h2><span>{online.length}</span></div>
      <nav><button data-friends-close onClick={close} aria-label={t('close')}><X size={17}/></button></nav>
    </header>
    {!conversationOpen&&<div className="friends-self"><FriendAvatar avatar={settings.avatarUrl} name={settings.username||'Eclipse'} status={selfPlaying?'ingame':'online'}/><div><strong>{settings.username||'Eclipse'}</strong><span data-playing={selfPlaying||undefined}>{selfPlaying&&<Gamepad2 size={11}/>}<span>{selfPlaying?activeGame?.name:t('online')}</span></span></div></div>}
    {adding?<AddFriendDialog embedded onClose={()=>setAdding(false)} onVisit={visit}/>:<>
    {!conversationOpen&&<div className="friends-toolbar"><label><Search size={14}/><input data-friends-search value={search} onChange={event=>setSearch(event.target.value)} placeholder={t('searchFriends')} aria-label={t('searchFriends')}/>{search&&<button onClick={()=>setSearch('')} aria-label={t('friendsClearSearch')}><X size={12}/></button>}</label><button data-friends-add className="friends-add" onClick={add}><Plus size={14}/>{t('add')}</button></div>}
    {!conversationOpen&&<div className="friends-tabs" role="tablist" aria-label={t('friends')}><button role="tab" aria-selected={tab==='friends'} data-friends-tab="friends" onClick={()=>setTab('friends')}>{t('friends')}<span>{friends.length}</span></button><button role="tab" aria-selected={tab==='requests'} data-friends-tab="requests" onClick={()=>setTab('requests')}>{t('friendsRequests')}{(requests.length>0||outgoing.length>0)&&<span data-pending={requests.length>0||undefined}>{requests.length||outgoing.length}</span>}</button><button role="tab" aria-selected={tab==='messages'} data-friends-tab="messages" onClick={()=>setTab('messages')}>{language==='de'?'Nachrichten':'Messages'}{unreadChats>0&&<span data-pending>{unreadChats}</span>}</button></div>}
    {tab!=='messages'&&<div className="friends-list" data-friends-list>
      {tab==='requests'&&requestError?<p className="friends-notice" role="status">{t('friendsRequestFailed')}</p>:
        (error||isFirestorePermissionDenied)&&<p className="friends-notice" role="status">{t('friendsSyncFailed')}</p>}
      {tab==='requests'?<>
        {requests.length>0&&<section className="friends-requests"><h3>{t('friendsRequests')}<span>{requests.length}</span></h3>{requests.map(request=><div key={request.fromUid} className="friend-request"><FriendAvatar avatar={request.fromAvatarUrl} name={request.fromUsername}/><div><button className="friend-request-profile" onClick={()=>visit(request.fromUid)}><strong>{request.fromUsername}</strong></button><span>{request.fromFriendCode}</span></div><button className="friend-request-accept" data-friend-accept={request.fromUid} disabled={!!pending} onClick={()=>void requestAction(request.fromUid,'accept')} aria-label={t('friendsAccept')} title={t('friendsAccept')}><Check size={12}/>{t('friendsAcceptShort')}</button><button data-friend-decline={request.fromUid} disabled={!!pending} onClick={()=>void requestAction(request.fromUid,'decline')} aria-label={t('friendsDecline')} title={t('friendsDecline')}><X size={14}/></button></div>)}</section>}
        {outgoing.length>0&&<section className="friends-requests"><h3>{t('friendsSentRequests')}<span>{outgoing.length}</span></h3>{outgoing.map(request=><div key={request.toUid} className="friend-request"><FriendAvatar avatar={request.toAvatarUrl} name={request.toUsername}/><div><button className="friend-request-profile" onClick={()=>visit(request.toUid)}><strong>{request.toUsername}</strong></button><span>{request.toFriendCode}</span></div><button data-friend-cancel={request.toUid} disabled={!!pending} onClick={()=>void requestAction(request.toUid,'cancel')} title={t('friendsCancelRequest')} aria-label={t('friendsCancelRequest')}><X size={14}/></button></div>)}</section>}
        {!requests.length&&!outgoing.length&&<div className="friends-request-empty"><Users size={25}/><strong>{t('friendsRequestsEmpty')}</strong><p>{t('friendsRequestsEmptyHint')}</p></div>}
      </>:<>
      {requests.length>0&&<button className="friends-request-hint" data-friends-show-requests onClick={()=>setTab('requests')}><Users size={13}/><span>{requests.length===1?t('friendsPendingSingle'):t('friendsPendingHint',{count:requests.length})}</span><ChevronDown size={12}/></button>}
      {query&&filtered.length===0?<p className="friends-empty">{t('friendsNoResults')}</p>:<>
        <section className="friends-group"><button data-friends-online className="friends-group-title" onClick={()=>setOnlineExpanded(value=>!value)} aria-expanded={onlineExpanded}><ChevronDown size={12} data-collapsed={!onlineExpanded||undefined}/><span>{t('online')}</span><small>{onlineResults.length}</small></button>{onlineExpanded&&(onlineResults.length?onlineResults.map(friend=><FriendRow key={friend.id} friend={friend} visit={visit} remove={remove} chat={chat} portalTarget={portalTarget}/>):<p className="friends-empty">{t('friendsNoOnline')}</p>)}</section>
        <section className="friends-group"><button data-friends-offline className="friends-group-title" onClick={()=>setOfflineExpanded(value=>!value)} aria-expanded={offlineExpanded}><ChevronDown size={12} data-collapsed={!offlineExpanded||undefined}/><span>{t('offline')}</span><small>{offlineResults.length}</small></button>{offlineExpanded&&(offlineResults.length?offlineResults.map(friend=><FriendRow key={friend.id} friend={friend} visit={visit} remove={remove} chat={chat} portalTarget={portalTarget}/>):!friends.length&&<p className="friends-empty">{t('friendsEmpty')}</p>)}</section>
      </>}
      </>}
    </div>}
    <FriendsChat key={settings.userUid||'anonymous'} friends={friends} selected={chatFriend} select={setChatFriend} active={visible&&tab==='messages'} language={language} unreadChanged={setUnreadChats} identityKey={settings.userUid}/>
    </>}
    <footer className="friends-footer"><span><i/>{t('friendsOnlineCount',{count:online.length})}</span><span>ECLIPSE</span></footer>
    {removed&&<div className="friends-undo" role="status"><span>{t('friendsRemoved',{name:removed.username})}</span><button onClick={()=>void undo()}>{/^\d{17}$/.test(removed.id)||removed.id.startsWith('steam_')?t('friendsUndo'):t('friendsRequestAgain')}</button></div>}
  </motion.section>
}

function FriendRow({friend,visit,remove,chat,portalTarget}:{friend:EclipseFriend;visit:(id:string)=>void;remove:(friend:EclipseFriend)=>Promise<void>;chat:(id:string)=>void;portalTarget?:HTMLElement}) {
  const {t,language}=useTranslation()
  const [menu,setMenu]=useState<{left:number;top:number}|null>(null)
  const anchor=useRef<HTMLButtonElement>(null),popup=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(!menu)return
    popup.current?.querySelector('button')?.focus({preventScroll:true})
    const close=()=>setMenu(null)
    const outside=(event:PointerEvent)=>{if(!anchor.current?.contains(event.target as Node)&&!popup.current?.contains(event.target as Node))close()}
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();anchor.current?.focus({preventScroll:true})}}
    document.addEventListener('pointerdown',outside);document.addEventListener('scroll',close,true);window.addEventListener('keydown',key,true);window.addEventListener('resize',close)
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('scroll',close,true);window.removeEventListener('keydown',key,true);window.removeEventListener('resize',close)}
  },[menu])
  const toggleMenu=()=>{
    if(menu){setMenu(null);return}
    if(!anchor.current)return
    const {scale,width,height}=layoutViewport(), rect=layoutRect(anchor.current,scale)
    setMenu({left:Math.max(8,Math.min(rect.right-232,width-240)),top:Math.max(8,Math.min(rect.bottom+5,height-100))})
  }
  const playing=friend.status==='ingame'&&!!friend.currentGame
  return <div className="friend-row" data-friend-row={friend.id} data-offline={friend.status==='offline'||undefined}>
    <button className="friend-open" onClick={()=>visit(friend.id)}><FriendAvatar avatar={friend.avatarUrl} name={friend.username} status={friend.profilePending?undefined:friend.status}/><span><strong>{friend.username}</strong><span data-playing={playing||undefined}>{friend.profilePending?t('friendsProfilePending'):playing?<><Gamepad2 size={11}/><span>{friend.currentGame}</span></>:friend.status!=='offline'?t('online'):formatLastSeen(friend.lastSeen,language)}</span></span></button>
    <button className="friend-chat-open" data-friend-chat={friend.id} disabled={!friend.friendCode&&/^\d{17}$/.test(friend.id)} aria-label={language==='de'?`Chat mit ${friend.username}`:`Chat with ${friend.username}`} title={language==='de'?'Nachricht schreiben':'Send a message'} onClick={()=>chat(friend.id)}><MessageCircle size={15}/></button>
    <button ref={anchor} className="friend-options" aria-haspopup="menu" aria-expanded={!!menu} aria-label={t('friendsOptions',{name:friend.username})} onClick={toggleMenu}><MoreHorizontal size={16}/></button>
    {createPortal(<DropdownSurface open={!!menu} ref={popup} role="menu" className="friend-menu" style={menu||undefined}><FriendMuteControl peer={friend.id} label menu done={()=>setMenu(null)}/><button role="menuitem" data-friend-remove={friend.id} onClick={()=>{setMenu(null);void remove(friend)}}><Trash2 size={13}/>{t('friendsRemove')}</button></DropdownSurface>,portalTarget||document.body)}
  </div>
}
