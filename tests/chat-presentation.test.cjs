const test = require('node:test')
const assert = require('node:assert/strict')
const { chatGifUrl, commonsGifSource, chatMessagePreview, chatDay, chatDayLabel, chatReplyPrefix, readChatReply } = require('./download-loader.cjs')()('src/services/chatPresentation.ts')

test('GIF previews normalize known providers without requesting arbitrary URLs', () => {
  const giphy = 'https://media.giphy.com/media/cZ7rmKfFYOvYI/giphy.gif'
  assert.equal(chatGifUrl('https://giphy.com/gifs/nice-one-cZ7rmKfFYOvYI'), giphy)
  assert.equal(chatGifUrl(giphy + '?tracking=123'), giphy)
  const tenor = 'https://media1.tenor.com/m/2wdlar795ZAAAAAd/reaction.gif'
  assert.equal(chatGifUrl(tenor), tenor)
  assert.equal(chatMessagePreview(tenor, true), 'GIF gesendet')
  const commons = 'https://upload.wikimedia.org/wikipedia/commons/f/f4/Volcano_%28animation%29.gif'
  assert.equal(chatGifUrl(commons + '?utm_source=commons.wikimedia.org'), commons)
  assert.equal(commonsGifSource(commons), 'https://commons.wikimedia.org/wiki/File:Volcano_%28animation%29.gif')
  assert.equal(commonsGifSource(tenor), null)
  assert.equal(chatGifUrl(commons.replace('upload.wikimedia.org', 'upload.wikimedia.org.example.com')), null)
  for (const value of ['hello ' + giphy, 'https://media.giphy.com.example.com/media/cZ7rmKfFYOvYI/giphy.gif', 'http://media.giphy.com/media/cZ7rmKfFYOvYI/giphy.gif', 'https://user@media.giphy.com/media/cZ7rmKfFYOvYI/giphy.gif', 'https://media.giphy.com:8443/media/cZ7rmKfFYOvYI/giphy.gif', 'https://media.giphy.com:443/headers/user.gif', 'javascript:alert(1)']) assert.equal(chatGifUrl(value), null)
})

test('chat dividers use local calendar days and format older messages by locale', () => {
  const now = new Date(2026, 10, 18, 0, 10)
  assert.equal(chatDayLabel(chatDay(+now), false, now), 'Today')
  assert.equal(chatDayLabel(chatDay(+new Date(2026, 10, 17, 23, 50)), true, now), 'Gestern')
  assert.equal(chatDayLabel(chatDay(+new Date(2026, 10, 9)), false, now), '9 Nov 2026')
  assert.equal(chatDay(0), null)
  assert.equal(chatDay(Infinity), null)
})

test('reply encoding keeps the body, renders GIF replies in summaries, and rejects invalid targets', () => {
  assert.deepEqual(readChatReply(chatReplyPrefix('message-abc') + 'Hello\nworld'), { text: 'Hello\nworld', replyTo: 'message-abc' })
  assert.equal(chatMessagePreview(chatReplyPrefix('message-abc') + 'https://media.giphy.com/media/cZ7rmKfFYOvYI/giphy.gif', false), 'Sent a GIF')
  assert.deepEqual(readChatReply(chatReplyPrefix('message-abc')), { text: chatReplyPrefix('message-abc') })
  assert.equal(chatReplyPrefix('../untrusted'), '')
  const legacy = '[ECL:reply/v1:../../other-chat]\nText'
  assert.deepEqual(readChatReply(legacy), { text: legacy })
})
