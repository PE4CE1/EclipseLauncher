import { collection, deleteField, doc, getDoc, getDocFromServer, getDocs, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, startAfter, where, type Firestore, type QueryDocumentSnapshot } from 'firebase/firestore'
import { createSharedChatInbox } from './sharedChatInbox'
import { isChatMessageId } from './chatPresentation'
import { CHAT_MAX_LENGTH, isChatEnvelope, isChatPublicKey, type ChatEncryptionAPI } from '../types/chatEncryption'

export const CHAT_COOLDOWN_MS = 5000
export { CHAT_MAX_LENGTH }
export interface ChatMessage { id:string; senderId:string; text:string; createdAt:number; deleted?:boolean; encrypted?:boolean; locked?:boolean }
export interface ChatThread { id:string; peerId:string; text:string; senderId:string; updatedAt:number; messageId?:string; deleted?:boolean; locked?:boolean }
export class ChatCooldownError extends Error { constructor(readonly retryAt:number){super('chat-cooldown')} }
const millis=(value:any)=>typeof value?.toMillis==='function'?value.toMillis():0
const validUid=(uid:string)=>typeof uid==='string'&&uid.length>0&&uid.length<=128&&!/[\/]/.test(uid)
export function friendChatId(a:string,b:string){
  if(!validUid(a)||!validUid(b)||a===b)throw Error('invalid-chat-recipient')
  return [a,b].sort().join('__')
}
export function createFriendChat({ db, requireUid, encryption = () => typeof window === 'undefined' ? undefined : window.electronAPI?.chatEncryption }: {
  db: Firestore; requireUid: () => Promise<string>; encryption?: () => ChatEncryptionAPI | undefined
}) {
  const registered = new Map<string, Promise<string>>()
  const opened = new Map<string, Promise<{ text: string; locked?: boolean }>>()
  function cryptoApi() {
    const api = encryption()
    if (!api) throw Error('chat-encryption-storage')
    return api
  }

  function prepareEncryption(uid: string) {
    const pending = registered.get(uid)
    if (pending) return pending
    const ready = (async () => {
      const key = await cryptoApi().publicKey(uid)
      if (!isChatPublicKey(key)) throw Error('chat-encryption-invalid')
      const ref = doc(db, 'chat_keys', uid)
      try {
        const existing = await getDocFromServer(ref)
        if (!existing.exists()) {
          await runTransaction(db, async transaction => {
            const current = await transaction.get(ref)
            if (!current.exists()) transaction.set(ref, { version: 1, key })
            else if (current.data().version !== 1 || current.data().key !== key) throw Error('chat-encryption-device')
          })
        } else if (existing.data().version !== 1 || existing.data().key !== key) throw Error('chat-encryption-device')
      } catch (error) {
        if ((error as { code?: string })?.code === 'permission-denied') throw Error('chat-encryption-server')
        throw error
      }
      return key
    })()
    registered.set(uid, ready)
    void ready.catch(() => { if (registered.get(uid) === ready) registered.delete(uid) })
    return ready
  }

  async function readPeerKey(peer: string) {
    const record = await getDocFromServer(doc(db, 'chat_keys', peer))
    if (!record.exists()) throw Error('chat-encryption-peer-unavailable')
    const { version, key } = record.data()
    if (version !== 1 || !isChatPublicKey(key)) throw Error('chat-encryption-invalid')
    return key
  }

  function content(uid: string, peer: string, sender: string, messageId: string, envelope: unknown, legacy: unknown, deleted: boolean) {
    if (deleted) return { text: 'Deleted' }
    if (envelope === undefined && typeof legacy === 'string') return { text: legacy }
    if ((sender !== peer && sender !== uid) || !isChatEnvelope(envelope)) return { text: '', locked: true }
    const cacheKey = JSON.stringify([uid, peer, sender, messageId, envelope])
    const cached = opened.get(cacheKey)
    if (cached) return cached
    const result = Promise.resolve().then(async () => ({ text: await cryptoApi().open(uid, {
      sender, recipient: sender === uid ? peer : uid, messageId,
    }, envelope) })).catch(() => {
      opened.delete(cacheKey)
      return { text: '', locked: true }
    })
    opened.set(cacheKey, result)
    if (opened.size > 200) opened.delete(opened.keys().next().value!)
    return result
  }
  async function parseMessage(uid: string, peer: string, snapshot: QueryDocumentSnapshot): Promise<ChatMessage> {
    const { senderId, text, sealed, encrypted, createdAt, deletedAt } = snapshot.data({ serverTimestamps: 'estimate' })
    const decoded = await content(uid, peer, senderId, snapshot.id, sealed, text, !!deletedAt)
    return { id: snapshot.id, senderId, createdAt: millis(createdAt), ...decoded,
      ...(sealed !== undefined || encrypted === true ? { encrypted: true } : {}), ...(deletedAt ? { deleted: true } : {}) }
  }
  const watchInbox = createSharedChatInbox((uid, receive, fail) => {
    let revision = 0
    const stop = onSnapshot(query(collection(db, 'chats'), where('members', 'array-contains', uid), orderBy('updatedAt', 'desc'), limit(100)), snapshot => {
      const current = ++revision
      void Promise.all(snapshot.docs.map(async item => {
        const data = item.data()
        const peerId = data.members.find((member: string) => member !== uid)
        const decoded = await content(uid, peerId, data.lastSenderId, data.lastMessageId, data.lastSealed, data.lastMessage, data.lastMessageDeleted === true)
        return { id: item.id, peerId, senderId: data.lastSenderId, updatedAt: millis(data.updatedAt), messageId: data.lastMessageId,
          ...decoded, ...(data.lastMessageDeleted === true ? { deleted: true } : {}) }
      })).then(items => { if (revision === current) receive(items) }).catch(error => { if (revision === current) fail(error) })
    }, fail)
    return () => { revision++; stop() }
  })
  return {
    requireUid,
    prepareEncryption,
    async safetyCode(peer: string) {
      const uid = await requireUid()
      friendChatId(uid, peer)
      await prepareEncryption(uid)
      const peerKey = await readPeerKey(peer)
      return cryptoApi().safetyCode(uid, peer, peerKey)
    },
    async exportBackup() {
      const uid = await requireUid()
      const key = await prepareEncryption(uid)
      return cryptoApi().exportBackup?.(uid, key)
    },
    async importBackup(code: string) {
      const uid = await requireUid()
      const key = await readPeerKey(uid)
      const restored = await cryptoApi().importBackup?.(uid, key, code.trim())
      if (restored) registered.delete(uid)
      return restored
    },
    watchInbox,
    watchCooldown(uid:string,receive:(until:number)=>void,fail:(error:unknown)=>void){return onSnapshot(doc(db,'chat_cooldowns',uid),snapshot=>receive(snapshot.exists()?millis(snapshot.data().lastSentAt)+CHAT_COOLDOWN_MS:0),fail)},
    watchMessages(uid:string,peer:string,receive:(messages:ChatMessage[])=>void,fail:(error:unknown)=>void){
      const ref=doc(db,'chats',friendChatId(uid,peer));let stopMessages:(()=>void)|undefined,closed=false,revision=0
      const stop=onSnapshot(ref,snapshot=>{
        if(closed)return
        if(!snapshot.exists()){receive([]);return}
        if(!snapshot.data().members?.includes(uid)){fail(Error('chat-access-denied'));return}
        if(!stopMessages)stopMessages=onSnapshot(query(collection(ref,'messages'),orderBy('createdAt','desc'),limit(50)),messages=>{
          const current = ++revision
          void Promise.all(messages.docs.map(item => parseMessage(uid, peer, item))).then(items => {
            if (!closed && revision === current) receive(items.reverse())
          }).catch(error => { if (!closed && revision === current) fail(error) })
        },fail)
      },fail)
      return()=>{closed=true;stop();stopMessages?.()}
    },
    async history(uid:string,peer:string,before:ChatMessage){
      const pivot=await getDoc(doc(db,'chats',friendChatId(uid,peer),'messages',before.id))
      if(!pivot.exists())return []
      const snapshot=await getDocs(query(collection(db,'chats',friendChatId(uid,peer),'messages'),orderBy('createdAt','desc'),startAfter(pivot as QueryDocumentSnapshot),limit(50)))
      return (await Promise.all(snapshot.docs.map(item => parseMessage(uid, peer, item)))).reverse()
    },
    async getMessage(uid: string, peer: string, messageId: string) {
      if (!isChatMessageId(messageId)) return null
      const snapshot = await getDoc(doc(db, 'chats', friendChatId(uid, peer), 'messages', messageId))
      return snapshot.exists() ? parseMessage(uid, peer, snapshot) : null
    },
    async deleteMessage(peer: string, messageId: string) {
      if (!isChatMessageId(messageId)) throw Error('invalid-chat-message')
      const uid = await requireUid()
      const chat = doc(db, 'chats', friendChatId(uid, peer))
      const message = doc(collection(chat, 'messages'), messageId)
      await runTransaction(db, async transaction => {
        const [thread, target] = await Promise.all([transaction.get(chat), transaction.get(message)])
        if (!thread.exists() || !target.exists() || target.data().senderId !== uid) throw Error('chat-access-denied')
        if (target.data().deletedAt) return
        if (target.data().sealed !== undefined) transaction.update(message, { sealed: deleteField(), encrypted: true, deletedAt: serverTimestamp() })
        else transaction.update(message, { text: 'Deleted', deletedAt: serverTimestamp() })
        if (thread.data().lastMessageId === messageId) {
          if (target.data().sealed !== undefined) transaction.update(chat, { lastSealed: deleteField(), lastMessageDeleted: true })
          else transaction.update(chat, { lastMessage: 'Deleted', lastMessageDeleted: true })
        }
      })
    },
    async send(peer:string,value:string){
      const text=value.trim()
      if(!text||text.length>CHAT_MAX_LENGTH)throw Error('invalid-chat-message')
      const uid=await requireUid(),id=friendChatId(uid,peer),chat=doc(db,'chats',id),message=doc(collection(chat,'messages')),cooldown=doc(db,'chat_cooldowns',uid)
      await prepareEncryption(uid)
      const peerKey = await readPeerKey(peer)
      const sealed = await cryptoApi().seal(uid, { sender: uid, recipient: peer, messageId: message.id }, peerKey, text)
      await runTransaction(db,async transaction=>{
        const [previous,thread]=await Promise.all([transaction.get(cooldown),transaction.get(chat)])
        const retryAt=previous.exists()?millis(previous.data().lastSentAt)+CHAT_COOLDOWN_MS:0
        if(Date.now()<retryAt)throw new ChatCooldownError(retryAt)
        const members=[uid,peer].sort()
        if(thread.exists()&&JSON.stringify(thread.data().members)!==JSON.stringify(members))throw Error('chat-access-denied')
        transaction.set(chat,{members,updatedAt:serverTimestamp(),lastSealed:sealed,lastSenderId:uid,lastMessageId:message.id})
        transaction.set(message,{senderId:uid,sealed,createdAt:serverTimestamp()})
        transaction.set(cooldown,{lastSentAt:serverTimestamp(),chatId:id,messageId:message.id})
      })
      return {id:message.id,nextAllowedAt:Date.now()+CHAT_COOLDOWN_MS}
    },
  }
}
