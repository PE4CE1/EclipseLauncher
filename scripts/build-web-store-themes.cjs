const fs = require('node:fs')
const path = require('node:path')

const directory = path.resolve(__dirname, '../themes')
const manifest = path.join(directory, 'index.json')
const base = fs.readFileSync(path.join(__dirname, 'web-store-theme.css'), 'utf8').trim()
const check = process.argv.includes('--check')

const palettes = {
  'liquid-glass': {
    accent: '#97ddf5', secondary: '#517ccf', base: '#09121d', surface: '#1a2938', muted: '#afbdcd', hue: 175,
    description: 'Cool glass with soft blue refractions and clear, frosted panels.',
    scene: [
      'radial-gradient(ellipse at 83% -16%, #4e84af70, transparent 53%)',
      'linear-gradient(145deg, transparent 24%, #7bc7e010 39%, #a9eaff29 49%, transparent 57%)',
      'radial-gradient(ellipse at 15% 100%, #263f7866, transparent 65%)',
    ],
  },
  radiant: {
    accent: '#ff8990', secondary: '#914852', base: '#151418', surface: '#232129', muted: '#bcb4bf', hue: 329,
    description: 'Charcoal and coral with restrained diagonal highlights.',
    scene: [
      'linear-gradient(128deg, transparent 55%, #e7555d23 55%, transparent 78%)',
      'linear-gradient(128deg, transparent 59%, #fa818b2b 59.15%, transparent 59.3%)',
      'radial-gradient(ellipse at 100% 0%, #5e283c89, transparent 58%)',
    ],
  },
  miami: {
    accent: '#fda1e3', secondary: '#43839d', base: '#171229', surface: '#241d37', muted: '#c3b4cc', hue: 291,
    description: 'A violet dusk with neon pink and sea-blue reflections.',
    scene: [
      'radial-gradient(ellipse at 77% 100%, #b848995e, transparent 58%)',
      'radial-gradient(ellipse at 0% 39%, #25758461, transparent 48%)',
      'linear-gradient(0deg, #f7898729, transparent 33%)',
    ],
  },
  frost: {
    accent: '#b0dbff', secondary: '#536d9b', base: '#101725', surface: '#202c3f', muted: '#b8c6db', hue: 187,
    description: 'Icy blue and soft slate with a crisp, faceted background.',
    scene: [
      'conic-gradient(from 226deg at 94% 1%, #618eb052, #718db413 17%, transparent 30%)',
      'linear-gradient(156deg, #6091bf29 0%, transparent 56%)',
      'radial-gradient(ellipse at 81% 94%, #38476b56, transparent 49%)',
    ],
  },
  biohazard: {
    accent: '#d5f282', secondary: '#758a33', base: '#14190e', surface: '#232b19', muted: '#bac3aa', hue: 54,
    description: 'Chartreuse accents, dark olive panels and subtle hazard stripes.',
    scene: [
      'linear-gradient(118deg, #a8cf412e 0%, transparent 33%)',
      'repeating-linear-gradient(132deg, #b8d6470a 0 1px, transparent 1px 12px)',
      'radial-gradient(ellipse at 101% 100%, #6e891f45, transparent 52%)',
    ],
  },
  solar: {
    accent: '#ffb373', secondary: '#b55531', base: '#1c110e', surface: '#302019', muted: '#c9b5a8', hue: 2,
    description: 'Warm copper panels with a soft amber glow at the edges.',
    scene: [
      'radial-gradient(ellipse at 79% -25%, #ff87335f, transparent 59%)',
      'radial-gradient(ellipse at 4% 105%, #b542305c, transparent 49%)',
      'linear-gradient(126deg, #77381f28, transparent 57%)',
    ],
  },
  gold: {
    accent: '#f2d690', secondary: '#967346', base: '#17150f', surface: '#28251d', muted: '#c9bfa9', hue: 26,
    description: 'Brushed gold over onyx, with fine diagonal detailing.',
    scene: [
      'linear-gradient(132deg, transparent 57%, #ffe4a61b 65%, transparent 74%)',
      'linear-gradient(132deg, transparent 66%, #e8ba743f 66.15%, transparent 66.35%)',
      'radial-gradient(ellipse at 82% 97%, #97754654, transparent 52%)',
    ],
  },
  cyberpunk: {
    accent: '#ff91c4', secondary: '#397f99', base: '#141020', surface: '#251a2d', muted: '#c5b6ca', hue: 301,
    description: 'Magenta and cyan lighting over deep violet panels.',
    scene: [
      'linear-gradient(115deg, transparent 60%, #e74d9338 68%, transparent 82%)',
      'radial-gradient(ellipse at 11% 5%, #267d975d, transparent 50%)',
      'radial-gradient(ellipse at 88% 100%, #b0296756, transparent 50%)',
    ],
  },
  oled: {
    accent: '#edeef1', secondary: '#5c606c', base: '#000000', surface: '#101114', muted: '#ababb4', logo: 'grayscale(1)',
    description: 'Pure black with silver accents and clean monochrome panels.',
    scene: [],
  },
  crimson: {
    accent: '#f28c9c', secondary: '#793f4d', base: '#171319', surface: '#27212a', muted: '#c4b4c0', hue: 329,
    description: 'Deep burgundy over gunmetal, with muted crimson accents.',
    scene: [
      'linear-gradient(155deg, #3d3d4a47, transparent 50%)',
      'radial-gradient(ellipse at 89% 101%, #8d293e65, transparent 57%)',
      'linear-gradient(148deg, transparent 66%, #db666d24 66.2%, transparent 66.4%)',
    ],
  },
  emerald: {
    accent: '#7fe5ae', secondary: '#358366', base: '#0d1918', surface: '#1a2a26', muted: '#acc6be', hue: 114,
    description: 'Emerald phosphor over dark teal, with a quiet terminal grid.',
    scene: [
      'repeating-linear-gradient(90deg, #70e4a00a 0 1px, transparent 1px 17px)',
      'radial-gradient(ellipse at 91% -15%, #288e7159, transparent 58%)',
      'radial-gradient(ellipse at 0% 110%, #2873514d, transparent 51%)',
    ],
  },
  sakura: {
    accent: '#f7b8d7', secondary: '#84629b', base: '#201522', surface: '#302338', muted: '#cfbdce', hue: 293,
    description: 'Soft blossom pink and lavender on a dark twilight canvas.',
    scene: [
      'radial-gradient(ellipse at 76% 2%, #bf6c9e60, transparent 56%)',
      'radial-gradient(ellipse at 18% 100%, #7665a451, transparent 61%)',
      'linear-gradient(157deg, transparent 35%, #ebc4e31a 57%, transparent 72%)',
    ],
  },
  nebula: {
    accent: '#c6a8ff', secondary: '#586cb0', base: '#141127', surface: '#241e3a', muted: '#c4bcda', hue: 247,
    description: 'Indigo space, soft starlight and violet accents.',
    scene: [
      'radial-gradient(circle at 82% 15%, #e5d5ff9e 0 1px, transparent 2px)',
      'radial-gradient(circle at 70% 23%, #c6d9ff83 0 1px, transparent 2px)',
      'radial-gradient(ellipse at 81% 5%, #7951c863, transparent 59%)',
      'radial-gradient(ellipse at 4% 97%, #394eaf58, transparent 49%)',
    ],
  },
  'eclipse-core': {
    accent: '#f8aa79', secondary: '#9a5530', base: '#151110', surface: '#26201e', muted: '#c4b3a8', hue: 0,
    description: 'The Eclipse signature in ember orange and warm charcoal.',
    scene: [
      'radial-gradient(ellipse at 20% 4%, #ae542d59, transparent 55%)',
      'linear-gradient(128deg, transparent 56%, #a2543a1e 71%, transparent 90%)',
      'radial-gradient(ellipse at 100% 95%, #9a3e2c42, transparent 46%)',
    ],
  },
  'steam-classic': {
    accent: '#9ed4f5', secondary: '#4a6d90', base: '#131b27', surface: '#223345', muted: '#b6c8d9', hue: 174,
    description: 'Deep navy and steel blue with understated, classic desktop styling.',
    scene: [
      'linear-gradient(155deg, #355c7e53 0%, transparent 56%)',
      'linear-gradient(0deg, #1c3b6746 0%, transparent 40%)',
      'radial-gradient(ellipse at 100% 50%, #29476f5c, transparent 68%)',
    ],
  },
  'steam-desktop': {
    accent: '#66c0f4', secondary: '#1a9fff', base: '#1b1e24', surface: '#292f39', muted: '#b0bdcd', hue: 178,
    description: 'Steam-inspired desktop library with compact game rows, blue shelves and green play buttons. Unofficial theme.',
    scene: ['linear-gradient(145deg, #343d4a 0%, #232832 50%, #1b1e24 100%)'],
    extra: fs.readFileSync(path.join(__dirname, 'steam-desktop.css'), 'utf8').replace(/\r\n/g, '\n').trim(),
  },
  'night-city': {
    accent: '#ffe36f', secondary: '#593c77', base: '#191521', surface: '#282335', muted: '#c4b8d1', hue: 32,
    description: 'Asphalt violet, cyan reflections and sharp yellow highlights.',
    scene: [
      'linear-gradient(118deg, transparent 72%, #ffe36f24 72.2%, transparent 72.45%)',
      'radial-gradient(ellipse at 97% 100%, #325e805e, transparent 49%)',
      'radial-gradient(ellipse at 0% 0%, #75438f5e, transparent 52%)',
    ],
  },
}

const rgb = hex => hex.slice(1).match(/../g).map(channel => Number.parseInt(channel, 16)).join(' ')

function createStylesheet(entry, palette) {
  const styles = {
    '--theme-accent': palette.accent,
    '--theme-accent-rgb': rgb(palette.accent),
    '--theme-secondary-rgb': rgb(palette.secondary),
    '--theme-base': palette.base,
    '--theme-surface': palette.surface,
    '--theme-muted': palette.muted,
    '--theme-text': '#f1eff3',
    '--theme-on-accent': '#131018',
    '--theme-highlight': 'color-mix(in srgb, var(--theme-accent) 60%, var(--theme-text))',
    '--theme-rail': 'color-mix(in srgb, var(--theme-base) 76%, var(--theme-surface))',
    '--theme-raised': 'color-mix(in srgb, var(--theme-surface) 94%, var(--theme-accent))',
    '--theme-logo-filter': palette.logo ?? `hue-rotate(${palette.hue}deg)`,
    '--theme-scene': palette.scene.join(',\n    ') || 'none',
  }
  const declarations = Object.entries(styles).map(([name, value]) => `  ${name}: ${value};`).join('\n')
  return `/* Eclipse Web Store Theme v2: ${entry.id} */\n/* Generated by scripts/build-web-store-themes.cjs. */\n:root {\n${declarations}\n}\n\n${base}\n` +
    (palette.extra ? '\n' + palette.extra + '\n' : '')
}

function write(file, contents) {
  if (!check) {
    fs.writeFileSync(file, contents)
  } else {
    const current = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
    if (current !== contents) throw new Error(`${path.basename(file)} differs. Run node scripts/build-web-store-themes.cjs.`)
  }
}

const entries = JSON.parse(fs.readFileSync(manifest, 'utf8'))
if (new Set(entries.map(entry => entry.id)).size !== Object.keys(palettes).length || entries.length !== Object.keys(palettes).length) {
  throw new Error('The Web Store catalog and the palette definitions must have the same IDs.')
}

for (const entry of entries) {
  const palette = palettes[entry.id]
  if (!palette || entry.file !== `${entry.id}.css`) throw new Error(`Invalid catalog entry: ${entry.id}`)
  entry.accentColor = palette.accent
  entry.description = palette.description
  write(path.join(directory, entry.file), createStylesheet(entry, palette))
}

write(manifest, JSON.stringify(entries, null, 2) + '\n')
