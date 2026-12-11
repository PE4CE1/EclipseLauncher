import type { WrappedReport } from './wrappedStats'
import { wrappedMonthStart } from './wrappedStats'
import { formatWrappedDuration, WRAPPED_CARD_HEIGHT, WRAPPED_CARD_WIDTH } from './wrappedCardFormat'

export const WRAPPED_CARD_PALETTES = {
  corona: { bright: '#ffc28c', rim: '#fff0d6', ink: '#100c16', dusk: '#2d1727', rgb: '255, 164, 103' },
  midnight: { bright: '#d8cdff', rim: '#f5f0ff', ink: '#0a0c1a', dusk: '#20183b', rgb: '158, 124, 255' },
} as const

export type WrappedCardPalette = keyof typeof WRAPPED_CARD_PALETTES
type Paint = CanvasRenderingContext2D
const FONT = 'Inter, "Segoe UI", sans-serif'
const margin = 78
const end = WRAPPED_CARD_WIDTH - margin

function text(ctx: Paint, value: string, x: number, y: number, size: number, weight: number, color: string, maxWidth?: number) {
  ctx.fillStyle = color
  ctx.font = weight + ' ' + size + 'px ' + FONT
  if (maxWidth && ctx.measureText(value).width > maxWidth) {
    const letters = Array.from(value)
    while (letters.length && ctx.measureText(letters.join('') + '…').width > maxWidth) letters.pop()
    value = letters.join('') + '…'
  }
  ctx.fillText(value, x, y)
}

function line(ctx: Paint, x: number, y: number, right: number, bottom: number, color: string, width = 1) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(right, bottom)
  ctx.lineWidth = width
  ctx.strokeStyle = color
  ctx.stroke()
}

function roundRect(ctx: Paint, x: number, y: number, width: number, height: number, radius: number, color: string) {
  if (width <= 0 || height <= 0) return
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, radius)
  ctx.fillStyle = color
  ctx.fill()
}

function paintEclipse(ctx: Paint, palette: typeof WRAPPED_CARD_PALETTES[WrappedCardPalette]) {
  const x = 807, y = 256, radius = 176
  const halo = ctx.createRadialGradient(x, y, radius * .59, x, y, radius * 2.45)
  halo.addColorStop(0, 'rgba(' + palette.rgb + ', .6)')
  halo.addColorStop(.31, 'rgba(' + palette.rgb + ', .19)')
  halo.addColorStop(1, 'rgba(' + palette.rgb + ', 0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, 680)

  for (const [rotation, opacity] of [[-.36, .44], [.47, .24], [-.65, .19]]) {
    ctx.beginPath()
    ctx.ellipse(x, y, 309, 81, rotation, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(' + palette.rgb + ', ' + opacity + ')'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  const shade = ctx.createLinearGradient(x + 95, y - 116, x - 139, y + 71)
  shade.addColorStop(0, palette.dusk)
  shade.addColorStop(.6, palette.ink)
  shade.addColorStop(1, '#080910')
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fillStyle = shade
  ctx.fill()

  const rim = ctx.createConicGradient(-1.5, x, y)
  rim.addColorStop(0, palette.rim)
  rim.addColorStop(.24, palette.bright)
  rim.addColorStop(.51, 'rgba(' + palette.rgb + ', .14)')
  rim.addColorStop(.78, 'rgba(' + palette.rgb + ', .24)')
  rim.addColorStop(1, palette.rim)
  ctx.save()
  ctx.strokeStyle = rim
  ctx.lineWidth = 3
  ctx.shadowColor = palette.bright
  ctx.shadowBlur = 17
  ctx.stroke()
  ctx.restore()

  const starX = x + 123, starY = y - 126
  const light = ctx.createRadialGradient(starX, starY, 1, starX, starY, 49)
  light.addColorStop(0, '#fff8e9')
  light.addColorStop(.1, palette.rim)
  light.addColorStop(.3, 'rgba(' + palette.rgb + ', .43)')
  light.addColorStop(1, 'rgba(' + palette.rgb + ', 0)')
  ctx.fillStyle = light
  ctx.fillRect(starX - 49, starY - 49, 98, 98)
}

export function paintWrappedCard(canvas: HTMLCanvasElement, report: WrappedReport, locale: string, de: boolean, demo: boolean, finish: WrappedCardPalette) {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return false
  const palette = WRAPPED_CARD_PALETTES[finish]
  const number = new Intl.NumberFormat(locale)
  const duration = (ms: number) => formatWrappedDuration(ms, number)
  const monthDate = new Date(wrappedMonthStart(report.month))
  const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(monthDate)
  const dayCount = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate()

  const backdrop = ctx.createLinearGradient(0, 0, WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT)
  backdrop.addColorStop(0, palette.dusk)
  backdrop.addColorStop(.58, palette.ink)
  backdrop.addColorStop(1, '#080a13')
  ctx.fillStyle = backdrop
  ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT)

  let seed = Number(report.month.replace('-', '')) || 42
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
  for (let i = 0; i < 92; i++) {
    const x = random() * WRAPPED_CARD_WIDTH, y = random() * 520
    const radius = random() * 1.8 + .35
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255,244,235,' + (random() * .28 + .07) + ')'
    ctx.fill()
  }
  paintEclipse(ctx, palette)
  ctx.strokeStyle = 'rgba(255,255,255,.115)'
  ctx.lineWidth = 1
  ctx.strokeRect(29, 29, WRAPPED_CARD_WIDTH - 58, WRAPPED_CARD_HEIGHT - 58)
  line(ctx, margin, 122, margin + 44, 122, palette.bright, 4)
  text(ctx, month.toLocaleUpperCase(locale), margin + 63, 130, 23, 760, palette.rim)

  if (demo) {
    const label = de ? 'VORSCHAU' : 'SAMPLE DATA'
    roundRect(ctx, end - 173, 93, 173, 46, 7, '#14101f')
    ctx.textAlign = 'center'
    text(ctx, label, end - 86, 124, 18, 780, palette.rim)
    ctx.textAlign = 'start'
  }

  text(ctx, 'Eclipse', margin - 5, 271, 119, 820, '#fff5ee')
  text(ctx, 'Wrapped', margin - 5, 393, 119, 820, palette.bright)

  roundRect(ctx, margin, 478, end - margin, 288, 13, '#090b14d6')
  line(ctx, 540, 500, 540, 744, '#ffffff22')
  line(ctx, 105, 622, 975, 622, '#ffffff22')
  const stats = [
    { label: de ? 'Spielzeit' : 'Playtime', value: duration(report.playMs) },
    { label: de ? 'Clips' : 'Clips', value: number.format(report.clips) },
    { label: de ? 'Spieltage' : 'Days played', value: number.format(report.activeDays) },
    { label: de ? 'Eclipse-Fenster offen' : 'Eclipse window open', value: duration(report.openMs) },
  ]
  stats.forEach(({ label, value }, i) => {
    const x = i % 2 ? 576 : 112
    const y = 530 + Math.floor(i / 2) * 145
    text(ctx, label, x, y, 23, 590, '#ded4dd')
    text(ctx, value, x - 2, y + 62, 53, 780, '#fff4ed', 393)
  })

  text(ctx, de ? 'Top-Spiele' : 'Top games', margin, 858, 44, 780, '#fff4ed')
  line(ctx, margin, 885, end, 885, '#ffffff25')
  const games = report.games.slice(0, 3)
  games.forEach((game, i) => {
    const y = 941 + i * 87
    roundRect(ctx, margin, y - 35, 44, 44, 7, 'rgba(' + palette.rgb + ', .17)')
    ctx.textAlign = 'center'
    text(ctx, number.format(i + 1), margin + 22, y - 4, 21, 790, palette.bright)
    ctx.textAlign = 'start'
    text(ctx, game.name, margin + 65, y - 3, 32, 730, '#fff3ee', 622)
    ctx.textAlign = 'right'
    text(ctx, duration(game.playMs), end, y - 3, 25, 690, palette.rim)
    ctx.textAlign = 'start'
    roundRect(ctx, margin + 65, y + 18, 544, 4, 2, '#ffffff19')
    const share = Math.min(1, game.playMs / Math.max(1, games[0].playMs))
    roundRect(ctx, margin + 65, y + 18, 544 * share, 4, 2, palette.bright)
  })
  if (!games.length) text(ctx, de ? 'Noch keine Spielzeit erfasst' : 'No playtime recorded yet', margin, 945, 27, 530, '#dfcfda')

  const liveDays = new Set(report.days.map(entry => entry.day))
  const dayWidth = (end - margin) / dayCount
  for (let day = 1; day <= dayCount; day++) {
    roundRect(ctx, margin + (day - 1) * dayWidth, 1224, dayWidth - 5, 13, 3, liveDays.has(day) ? palette.bright : '#ffffff1a')
  }
  text(ctx, de ? 'Spieltage im Monat' : 'Days played this month', margin, 1273, 20, 600, '#cbbdcf')
  ctx.textAlign = 'right'
  text(ctx, number.format(report.activeDays) + ' / ' + number.format(dayCount), end, 1273, 20, 680, palette.bright)
  ctx.textAlign = 'start'
  return true
}
