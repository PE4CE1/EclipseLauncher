import { app, BrowserWindow, dialog, safeStorage, type WebContents } from 'electron'
import { mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { CHAT_BACKUP_LIMIT, createChatEncryption } from './chatEncryption'
import type { ChatEnvelope, ChatMessageContext } from '../src/types/chatEncryption'

export function registerChatEncryptionIPC(ipc: {
  handle(channel: string, listener: (event: { sender: WebContents }, ...args: any[]) => unknown): unknown
}, allowed: (sender: WebContents, uid: string) => boolean) {
  const dir = () => path.join(app.getPath('userData'), 'chat-keys')
  async function requireStorage() {
    if (!await safeStorage.isAsyncEncryptionAvailable()
      || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
      throw Error('chat-encryption-storage')
    }
  }
  const encryption = createChatEncryption({
    async list(prefix) {
      const names = await readdir(dir())
      return names.filter(name => name.startsWith(prefix) && /^[a-f0-9]{64}$/.test(name.slice(prefix.length)))
    },
    async read(name) {
      await requireStorage()
      const data = await readFile(path.join(dir(), name)).catch(error => {
        if (error.code === 'ENOENT') return undefined
        throw error
      })
      return data === undefined ? undefined : (await safeStorage.decryptStringAsync(data)).result
    },
    async write(name, value) {
      await requireStorage()
      const folder = dir()
      await mkdir(folder, { recursive: true, mode: 0o700 })
      const target = path.join(folder, name)
      const pending = target + '.' + randomUUID()
      try {
        await writeFile(pending, await safeStorage.encryptStringAsync(value), { flag: 'wx', mode: 0o600, flush: true })
        await rename(pending, target)
      } finally { await rm(pending, { force: true }).catch(() => {}) }
    },
  })
  function check(sender: WebContents, uid: string) {
    if (!uid || !allowed(sender, uid)) throw Error('chat-encryption-account')
  }
  ipc.handle('chat:public-key', ({ sender }, uid: string) => {
    check(sender, uid)
    return encryption.publicKey(uid)
  })
  ipc.handle('chat:seal', ({ sender }, uid: string, context: ChatMessageContext, peerKey: string, text: string) => {
    check(sender, uid)
    return encryption.seal(uid, context, peerKey, text)
  })
  ipc.handle('chat:open-message', ({ sender }, uid: string, context: ChatMessageContext, envelope: ChatEnvelope) => {
    check(sender, uid)
    return encryption.open(uid, context, envelope)
  })
  ipc.handle('chat:safety-code', ({ sender }, uid: string, peer: string, peerKey: string) => {
    check(sender, uid)
    return encryption.safetyCode(uid, peer, peerKey)
  })
  ipc.handle('chat:export-backup', async ({ sender }, uid: string, expectedKey: string) => {
    check(sender, uid)
    const parent = BrowserWindow.fromWebContents(sender)
    if (!parent || await encryption.publicKey(uid) !== expectedKey) throw Error('chat-encryption-device')
    const choice = await dialog.showSaveDialog(parent, {
      defaultPath: 'Eclipse-chat.eclipse-chat-backup', filters: [{ name: 'Eclipse Chat', extensions: ['eclipse-chat-backup'] }],
    })
    check(sender, uid)
    if (choice.canceled || !choice.filePath) return null
    if (!choice.filePath.toLowerCase().endsWith('.eclipse-chat-backup')) throw Error('chat-encryption-backup')
    const { backup, code } = await encryption.exportBackup(uid)
    await writeFile(choice.filePath, backup, { mode: 0o600 })
    return code
  })
  ipc.handle('chat:import-backup', async ({ sender }, uid: string, expectedKey: string, code: string) => {
    check(sender, uid)
    const parent = BrowserWindow.fromWebContents(sender)
    if (!parent) throw Error('chat-encryption-backup')
    const choice = await dialog.showOpenDialog(parent, {
      properties: ['openFile'], filters: [{ name: 'Eclipse Chat', extensions: ['eclipse-chat-backup'] }],
    })
    check(sender, uid)
    if (choice.canceled || !choice.filePaths[0]) return false
    const file = await open(choice.filePaths[0], 'r')
    try {
      const size = (await file.stat()).size
      if (size > CHAT_BACKUP_LIMIT) throw Error('chat-encryption-backup')
      const limit = Buffer.alloc(size + 1)
      let offset = 0
      while (offset < limit.length) {
        const { bytesRead } = await file.read(limit, offset, limit.length - offset, offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      if (offset !== size) throw Error('chat-encryption-backup')
      await encryption.importBackup(uid, expectedKey, limit.subarray(0, offset).toString('utf8'), code)
      return true
    } finally { await file.close() }
  })
}
