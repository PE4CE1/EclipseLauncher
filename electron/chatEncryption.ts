import { Aes256Gcm, CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from '@hpke/core'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { CHAT_MAX_LENGTH, isChatEnvelope, isChatPublicKey, type ChatEncryptionAPI, type ChatMessageContext } from '../src/types/chatEncryption'

const suite = new CipherSuite({ kem: new DhkemP256HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() })
const encoder = new TextEncoder()
const info = encoder.encode('Eclipse friends chat HPKE v1')
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const encode = (value: ArrayBuffer) => Buffer.from(value).toString('base64url')
function decode(value: string) {
  const bytes = Buffer.from(value, 'base64url')
  if (bytes.toString('base64url') !== value) throw Error('chat-encryption-invalid')
  return bytes
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
}

async function importPublic(value: string) {
  if (!isChatPublicKey(value)) throw Error('chat-encryption-invalid')
  return suite.kem.deserializePublicKey(decode(value))
}

function authenticatedData(context: ChatMessageContext, senderKey: string, recipientKey: string, target: string) {
  return encoder.encode(JSON.stringify([context.sender, context.recipient, context.messageId, senderKey, recipientKey, target]))
}

type ProtectedStore = {
  read(name: string): Promise<string | undefined>
  write(name: string, value: string): Promise<void>
  list?(prefix: string): Promise<string[]>
}

const identityName = (uid: string) => digest(['identity', uid])
const pinPrefix = (uid: string) => digest(['verified-peers', uid]) + '-'
export const CHAT_BACKUP_LIMIT = 256_000

async function importPair(jwk: JsonWebKey) {
  const [privateKey, publicKey] = await Promise.all([
    suite.kem.importKey('jwk', jwk, false),
    suite.kem.importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, true),
  ])
  return { pair: { privateKey, publicKey }, publicKey: encode(await suite.kem.serializePublicKey(publicKey)) }
}

export function createChatEncryption(store: ProtectedStore): Omit<ChatEncryptionAPI, 'exportBackup' | 'importBackup'> & {
  exportBackup(uid: string): Promise<{ backup: string; code: string }>
  importBackup(uid: string, expectedKey: string, backup: string, code: string): Promise<void>
} {
  const identities = new Map<string, Promise<{ pair: CryptoKeyPair; publicKey: string }>>()
  const pinWrites = new Map<string, Promise<void>>()

  function identity(uid: string) {
    if (!validId(uid)) throw Error('chat-encryption-invalid')
    const cached = identities.get(uid)
    if (cached) return cached
    const ready = (async () => {
      const name = identityName(uid)
      const saved = await store.read(name)
      if (saved !== undefined) return importPair(JSON.parse(saved))
      const pair = await suite.kem.generateKeyPair()
      await store.write(name, JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)))
      return { pair, publicKey: encode(await suite.kem.serializePublicKey(pair.publicKey)) }
    })()
    identities.set(uid, ready)
    void ready.catch(() => { if (identities.get(uid) === ready) identities.delete(uid) })
    return ready
  }

  async function checkPin(name: string, peerKey: string, accept: boolean) {
    const work = (pinWrites.get(name) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const saved = await store.read(name)
      if (saved !== undefined && saved !== peerKey) throw Error('chat-encryption-key-changed')
      if (saved === undefined && accept) await store.write(name, peerKey)
    })
    pinWrites.set(name, work)
    try { await work } finally { if (pinWrites.get(name) === work) pinWrites.delete(name) }
  }
  function checkPeer(uid: string, peer: string, peerKey: string, accept: boolean) {
    return checkPin(pinPrefix(uid) + digest(peer), peerKey, accept)
  }

  function validContext(context: ChatMessageContext) {
    return validId(context?.sender) && validId(context.recipient) && validId(context.messageId)
      && context.sender !== context.recipient
  }

  return {
    async exportBackup(uid) {
      await identity(uid)
      const prefix = pinPrefix(uid)
      const names = await store.list?.(prefix) ?? []
      if (names.length > 1000) throw Error('chat-encryption-backup')
      const pins = await Promise.all(names.map(async name => [name.slice(prefix.length), await store.read(name)]))
      const payload = Buffer.from(JSON.stringify({ identity: await store.read(identityName(uid)), pins }))
      const key = randomBytes(32)
      const nonce = randomBytes(12)
      try {
        const cipher = createCipheriv('aes-256-gcm', key, nonce)
        cipher.setAAD(encoder.encode(JSON.stringify(['Eclipse chat backup v1', uid])))
        const sealed = Buffer.concat([cipher.update(payload), cipher.final(), cipher.getAuthTag()])
        return { backup: ['EclipseChat1', nonce.toString('base64url'), sealed.toString('base64url')].join('.'), code: key.toString('base64url') }
      } finally { key.fill(0); payload.fill(0) }
    },
    async importBackup(uid, expectedKey, backup, code) {
      if (!validId(uid) || !isChatPublicKey(expectedKey) || backup.length > CHAT_BACKUP_LIMIT || !/^[A-Za-z0-9_-]{43}$/.test(code)) {
        throw Error('chat-encryption-backup')
      }
      const [version, encodedNonce, encodedSealed, extra] = backup.trim().split('.')
      if (version !== 'EclipseChat1' || extra !== undefined || !/^[A-Za-z0-9_-]{16}$/.test(encodedNonce)
        || !/^[A-Za-z0-9_-]{23,}$/.test(encodedSealed)) throw Error('chat-encryption-backup')
      const key = decode(code), bytes = decode(encodedSealed)
      let payload: Buffer
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, decode(encodedNonce))
        decipher.setAAD(encoder.encode(JSON.stringify(['Eclipse chat backup v1', uid])))
        decipher.setAuthTag(bytes.subarray(-16))
        payload = Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()])
      } catch { throw Error('chat-encryption-backup') }
      finally { key.fill(0) }
      try {
        const data = JSON.parse(payload.toString('utf8'))
        if (typeof data.identity !== 'string' || !Array.isArray(data.pins) || data.pins.length > 1000) throw Error('chat-encryption-backup')
        const restored = await importPair(JSON.parse(data.identity))
        if (restored.publicKey !== expectedKey) throw Error('chat-encryption-backup')
        const prefix = pinPrefix(uid)
        for (const [id, key] of data.pins) {
          if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id) || !isChatPublicKey(key)) throw Error('chat-encryption-backup')
          const previous = await store.read(prefix + id)
          if (previous !== undefined && previous !== key) throw Error('chat-encryption-key-changed')
        }
        const pending = identities.get(uid)
        if (pending) await pending.catch(() => {})
        for (const [id, key] of data.pins) await checkPin(prefix + id, key, true)
        await store.write(identityName(uid), data.identity)
        identities.set(uid, Promise.resolve(restored))
      } finally { payload.fill(0) }
    },
    async publicKey(uid) { return (await identity(uid)).publicKey },
    async safetyCode(uid, peer, peerKey) {
      if (!validId(peer) || peer === uid) throw Error('chat-encryption-invalid')
      const own = await identity(uid)
      await importPublic(peerKey)
      await checkPeer(uid, peer, peerKey, true)
      const parties = uid < peer ? [[uid, own.publicKey], [peer, peerKey]] : [[peer, peerKey], [uid, own.publicKey]]
      return digest(['Eclipse chat safety code v1', parties]).slice(0, 32).toUpperCase().match(/.{4}/g)!.join(' ')
    },
    async seal(uid, context, recipientKey, text) {
      if (!validContext(context) || context.sender !== uid || typeof text !== 'string' || !text.trim() || text.length > CHAT_MAX_LENGTH) {
        throw Error('chat-encryption-invalid')
      }
      const { pair, publicKey: senderKey } = await identity(uid)
      const recipientPublicKey = await importPublic(recipientKey)
      if (recipientKey === senderKey) throw Error('chat-encryption-invalid')
      await checkPeer(uid, context.recipient, recipientKey, true)
      const plain = encoder.encode(text)
      const sealFor = async (target: string, publicKey: CryptoKey) => {
        const { enc, ct } = await suite.seal({ recipientPublicKey: publicKey, senderKey: pair, info }, plain,
          authenticatedData(context, senderKey, recipientKey, target))
        return encode(enc) + '.' + encode(ct)
      }
      try {
        const [toRecipient, toSender] = await Promise.all([
          sealFor(context.recipient, recipientPublicKey),
          sealFor(context.sender, pair.publicKey),
        ])
        return { version: 1, senderKey, recipientKey, toRecipient, toSender }
      } finally { plain.fill(0) }
    },
    async open(uid, context, envelope) {
      if (!validContext(context) || (uid !== context.sender && uid !== context.recipient) || !isChatEnvelope(envelope)) {
        throw Error('chat-encryption-invalid')
      }
      const { senderKey, recipientKey } = envelope
      const sent = context.sender === uid
      const { pair, publicKey } = await identity(uid)
      if ((sent ? senderKey : recipientKey) !== publicKey || senderKey === recipientKey) throw Error('chat-encryption-device')
      const peer = sent ? context.recipient : context.sender
      const peerKey = sent ? recipientKey : senderKey
      await checkPeer(uid, peer, peerKey, false)
      const senderPublicKey = sent ? pair.publicKey : await importPublic(senderKey)
      const [enc, ct] = (sent ? envelope.toSender : envelope.toRecipient).split('.').map(decode)
      const plain = new Uint8Array(await suite.open({ recipientKey: pair, senderPublicKey, enc, info }, ct,
        authenticatedData(context, senderKey, recipientKey, uid)))
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(plain)
        if (!text.trim() || text.length > CHAT_MAX_LENGTH) throw Error('chat-encryption-invalid')
        await checkPeer(uid, peer, peerKey, true)
        return text
      } finally { plain.fill(0) }
    },
  }
}
