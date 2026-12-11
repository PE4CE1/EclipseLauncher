const test = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { createChatEncryption } = require('./download-loader.cjs')()('electron/chatEncryption.ts')

function device(storage = new Map()) {
  return createChatEncryption({
    read: async name => storage.get(name),
    write: async (name, value) => { storage.set(name, value) },
    list: async prefix => [...storage.keys()].filter(name => name.startsWith(prefix)),
  })
}

const context = { sender: 'alice', recipient: 'bob', messageId: 'message-1' }
const changeLastByte = encoded => {
  const bytes = Buffer.from(encoded, 'base64url')
  bytes[bytes.length - 1] ^= 1
  return bytes.toString('base64url')
}

test('both endpoints can decrypt authenticated messages and the encrypted self-copy survives a restart', async () => {
  const aliceStorage = new Map()
  const [alice, bob, outsider] = [device(aliceStorage), device(), device()]
  const text = '👋 Hallo!'.repeat(200)
  const bobKey = await bob.publicKey('bob')
  const box = await alice.seal('alice', context, bobKey, text)
  assert.equal(await bob.open('bob', context, box), text)
  assert.equal(await device(aliceStorage).open('alice', context, box), text)
  await assert.rejects(outsider.open('bob', context, box), /chat-encryption-device/)
  await assert.rejects(outsider.open('other', context, box), /chat-encryption-invalid/)
  assert.equal(await alice.safetyCode('alice', 'bob', bobKey), await bob.safetyCode('bob', 'alice', box.senderKey))
  assert.equal(JSON.stringify(box).includes(text), false)
})

test('modified ciphertext, message replay in another context and silent key replacement are rejected', async () => {
  const [alice, bob, replacement] = [device(), device(), device()]
  const box = await alice.seal('alice', context, await bob.publicKey('bob'), 'private')
  const [enc, ct] = box.toRecipient.split('.')
  await assert.rejects(bob.open('bob', context, { ...box, toRecipient: enc + '.' + changeLastByte(ct) }))
  await assert.rejects(bob.open('bob', { ...context, messageId: 'different' }, box))
  assert.equal(await bob.open('bob', context, box), 'private')
  await assert.rejects(alice.seal('alice', context, await replacement.publicKey('bob'), 'private'), /chat-encryption-key-changed/)
  await assert.rejects(bob.open('bob', context, await replacement.seal('alice', context, box.recipientKey, 'impostor')), /chat-encryption-key-changed/)
})

test('account-bound backup restores decryption and peer pins with the right file and code', async () => {
  const [alice, bob, restored] = [device(), device(), device()]
  const box = await alice.seal('alice', context, await bob.publicKey('bob'), 'Older message')
  const { backup, code } = await alice.exportBackup('alice')
  assert.equal(backup.includes(code), false)
  await assert.rejects(restored.importBackup('alice', box.senderKey, backup, randomBytes(32).toString('base64url')))
  await assert.rejects(restored.importBackup('other', box.senderKey, backup, code))
  await assert.rejects(restored.importBackup('alice', box.recipientKey, backup, code))
  await restored.importBackup('alice', box.senderKey, backup, code)
  assert.equal(await restored.open('alice', context, box), 'Older message')
  await assert.rejects(restored.safetyCode('alice', 'bob', await device().publicKey('bob')), /chat-encryption-key-changed/)
})
