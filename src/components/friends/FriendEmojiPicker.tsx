import { useEffect, useRef } from 'react'

const categories = [
  { en: 'Smileys', de: 'Smileys', symbols: '😀 😃 😄 😁 😆 😅 😂 🤣 😊 🙂 🙃 😉 😌 😍 🥰 😘 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🫡 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮 😯 😲 😳 🥺 😢 😭 😤 😠 😡 🤬 🤯 😱 😨 😰 😥 😓 😴 🥱 🤤 😪 🤢 🤧 🤒 😎 🤓 🥸 🥳 😇 😈 👿 💀 👻 🤖 👽 🤡 💩' },
  { en: 'Gestures', de: 'Gesten', symbols: '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 🫶 👐 🤲 🤝 🙏 💪 👀 👁️ 💅' },
  { en: 'Animals & nature', de: 'Tiere & Natur', symbols: '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🦆 🦉 🦄 🐝 🦋 🐢 🐍 🐙 🦀 🦈 🐬 🐈 🐕 🐾 🌵 🌿 🌷 🌻 🍀 🍂 🌙 ☀️ ⭐ 🌈 ⚡ ❄️ 🌊' },
  { en: 'Food & drinks', de: 'Essen & Trinken', symbols: '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🍍 🥝 🥑 🌽 🥕 🌶️ 🧄 🍞 🥐 🧀 🍳 🍔 🍟 🍕 🌭 🥪 🌮 🍜 🍣 🍿 🍦 🍩 🍪 🎂 🍫 🍬 ☕ 🧋 🥤 🍺 🥂' },
  { en: 'Games & activities', de: 'Gaming & Aktivitäten', symbols: '🎮 🕹️ 🎲 🧩 ♟️ 🎯 ⚽ 🏀 🏈 ⚾ 🎾 🏐 🏓 🏸 🏒 🏹 🛹 ⛸️ 🏆 🥇 🥈 🥉 🎸 🎧 🎤 🎹 🎵 🎶 🎬 🎨 🎟️ 🎁 🎉 🎊 🎈' },
  { en: 'Symbols & objects', de: 'Symbole & Objekte', symbols: '❤️ 🩷 🧡 💛 💚 💙 🩵 💜 🤎 🖤 🩶 🤍 💔 💖 💞 💟 🔥 ✨ 💫 💯 ✅ ❌ ❗ ❓ ‼️ 💬 💭 💡 🔔 🔕 🚀 📌 📎 🔗 🔒 🔓 🗑️ 🔍 📷 💻 🖥️ 🛠️ 💎 🪙 ♻️ 🏳️‍🌈 🏴‍☠️' },
].map(category => ({ ...category, symbols: category.symbols.split(' ') }))

export function FriendEmojiPicker({ de, open, insert }: { de: boolean; open: boolean; insert: (emoji: string) => void }) {
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) scroll.current?.focus({ preventScroll: true }) }, [open])

  return <section className="friends-chat-emoji-picker" aria-label={de ? 'Emojis auswählen' : 'Choose an emoji'}>
    <div ref={scroll} tabIndex={0} className="friends-chat-emoji-scroll" role="region" aria-label={de ? 'Emoji-Kategorien' : 'Emoji categories'}>
      {categories.map(category => <section key={category.en} className="friends-chat-emoji-category">
        <h3>{de ? category.de : category.en}</h3>
        <div className="friends-chat-emoji-grid">
          {category.symbols.map(emoji => <button type="button" key={emoji} onClick={() => insert(emoji)}>{emoji}</button>)}
        </div>
      </section>)}
    </div>
  </section>
}
