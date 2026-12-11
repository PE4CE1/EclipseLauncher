export interface ChatEnvelope {
  version: 1
  senderKey: string
  recipientKey: string
  toRecipient: string
  toSender: string
}

export interface ChatMessageContext {
  sender: string
  recipient: string
  messageId: string
}

export interface ChatEncryptionAPI {
  publicKey(uid: string): Promise<string>
  seal(uid: string, context: ChatMessageContext, peerKey: string, text: string): Promise<ChatEnvelope>
  open(uid: string, context: ChatMessageContext, envelope: ChatEnvelope): Promise<string>
  safetyCode(uid: string, peer: string, peerKey: string): Promise<string>
  exportBackup?(uid: string, expectedKey: string): Promise<string | null>
  importBackup?(uid: string, expectedKey: string, code: string): Promise<boolean>
}

export const CHAT_MAX_LENGTH = 2000
export const isChatPublicKey = (value: unknown): value is string => typeof value === 'string' && /^B[A-Za-z0-9_-]{86}$/.test(value)
export function isChatEnvelope(value: unknown): value is ChatEnvelope {
  const box = value as Partial<ChatEnvelope> | null
  const packet = (part: unknown) => typeof part === 'string' && part.length <= 8200 && /^B[A-Za-z0-9_-]{86}\.[A-Za-z0-9_-]{23,}$/.test(part)
  return box?.version === 1 && isChatPublicKey(box.senderKey) && isChatPublicKey(box.recipientKey)
    && packet(box.toSender) && packet(box.toRecipient)
}
