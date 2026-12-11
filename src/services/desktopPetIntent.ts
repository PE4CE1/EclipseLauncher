import { PET_BROWSER_NAMES, type PetBrowser, type PetFolder, type PetGame, type PetLanguage, type PetReply, type PetUtility, type PetView } from '../types/desktopPet'
import { petCalculation, petConversion } from './desktopPetMath'
import { petTimerDuration } from './desktopPetTimer'

export type PetIntent =
  | { type: 'browser' | 'sleep' | 'wake' | 'dock' | 'dance' | 'encore' | 'portal' | 'clock' | 'date' | 'active-game' | 'trick' | 'recharge' | 'hollow-purple' | 'game-choice' | 'game-start-status' | 'game-start-cancel' | 'timer-status' | 'timer-cancel' | 'timer-invalid' }
  | { type: 'folder'; folder: PetFolder }
  | { type: 'utility'; utility: PetUtility }
  | { type: 'timer-start'; milliseconds: number }
  | { type: 'close-browser'; browser?: PetBrowser }
  | { type: 'web-search'; query: string }
  | { type: 'view'; view: PetView }
  | { type: 'game'; title: string }
  | { type: 'game-delay'; title: string; milliseconds: number | undefined }
  | { type: 'close-game'; title: string }
  | { type: 'reply'; reply: PetReply }
  | { type: 'question' }

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const key = (text: string) => normalize(text).replace(/\s/g, '')
const aliases: Record<string, string> = { rocketedleague: 'rocketleague', cs2: 'counterstrike2', counterstrike: 'counterstrike2', lol: 'leagueoflegends', gta5: 'grandtheftautov', gtaonline: 'grandtheftautov' }
const canonical = (value: string) => aliases[key(value)] ?? key(value)

export function samePetGame(left: string, right: string): boolean {
  return canonical(left) === canonical(right)
}

export function findPetGame(title: string, games: readonly PetGame[]): PetGame | undefined {
  const store = /\s(?:on|via|auf|uber) (steam|epic(?: games)?)$/.exec(normalize(title))
  const wanted = canonical(store ? normalize(title).slice(0, store.index) : title)
  if (!wanted) return
  const matches = games.filter(game => canonical(game.name) === wanted && (!store
    || game.target.startsWith(store[1] === 'steam' ? 'steam://' : 'com.epicgames.launcher://')))
  if (matches.length && matches.every(game => game.target === matches[0].target)) return matches[0]
}

const views: Readonly<Record<string, PetView>> = {
  home: 'home', startseite: 'home', eclipse: 'home', launcher: 'home', library: 'library', bibliothek: 'library',
  clips: 'clips', clipsstudio: 'clips', clipstudio: 'clips', settings: 'settings', einstellungen: 'settings',
  profile: 'profile', profil: 'profile', downloads: 'downloads', friends: 'friends', freunde: 'friends',
}
const browserNames = new Set(['browser', 'browser window', 'web browser', 'webbrowser', 'default browser', 'standard browser', 'standardbrowser', 'browserfenster', 'internet browser', 'internet'])
const knownBrowsers = new Map<string, PetBrowser>(Object.entries(PET_BROWSER_NAMES).map(([value, name]) => [key(name), value as PetBrowser]))
knownBrowsers.set('googlechrome', 'chrome')
knownBrowsers.set('microsoftedge', 'msedge')
knownBrowsers.set('mozillafirefox', 'firefox')
knownBrowsers.set('bravebrowser', 'brave')
const stripArticle = (value: string) => value.replace(/^(?:(?:the|my|a|mein|meine|meinen|meinem|den|die|das|dem|einen|ein) )+/, '')

export function petBrowserName(input: string): PetBrowser | undefined {
  const target = stripArticle(normalize(input)).replace(/ (?:bitte|please)$/, '')
  return knownBrowsers.get(key(target.replace(/ (?:window|fenster|browser)$/, '')))
}

const commandPrefix = '(?:(?:orbit|hey orbit|bitte|please|could you|can you|would you|kannst du|k[öo]nntest du|w[üu]rdest du) )*'
const closeFirst = new RegExp(`^${commandPrefix}(?:close|quit|exit|shut down|schlie(?:ss|ß)(?:e|en)?|beende(?:n)?) (.+)$`)
const closeLast = new RegExp(`^${commandPrefix}(.+) (?:schlie(?:ss|ß)en|beenden|zumachen)$`)
const closeGerman = new RegExp(`^${commandPrefix}(?:mach(?:e)?|mach(?:st)? du) (.+) zu$`)
const open = new RegExp(`^${commandPrefix}(?:offne|offnen|open|show(?: me)?|zeig(?:e)?(?: mir)?) (.+)$`)
const launch = new RegExp(`^${commandPrefix}(?:starte|start|launch|play|spiel(?:e)?) (.+)$`, 'i')
const launchLater = /^(.+) (?:in|after|nach) (.+?)(?: starten| offnen)?[?.!]?$/i
const durationLike = /^[+-]?\d+(?:[.,]\d+)?(?:\s*(?:m(?:in(?:ute)?s?)?|minuten|s(?:ec(?:ond)?s?)?|sek(?:unden?)?|h(?:rs?|ours?)?|std|stunden?)\b|:|$)/i
const folders: ReadonlyMap<string, PetFolder> = new Map([
  ['download', 'downloads'], ['downloads', 'downloads'], ['desktop', 'desktop'], ['schreibtisch', 'desktop'],
  ['documents', 'documents'], ['dokumente', 'documents'], ['pictures', 'pictures'], ['photos', 'pictures'], ['bilder', 'pictures'],
  ['music', 'music'], ['musik', 'music'], ['videos', 'videos'],
])
const help: Array<{ match: RegExp; en: string; de: string }> = [
  { match: /discord.*(?:20|kompri|upload|size|limit)|(?:20mb|kompri).*discord|copy for discord/, en: 'Open a clip and choose Copy for Discord. Eclipse copies compatible clips under 20 MB as they are and compresses larger exports to fit. Paste the result into Discord.', de: 'Öffne einen Clip und wähle „Für Discord kopieren“. Passende Clips unter 20 MB werden direkt kopiert, größere Exporte komprimiert. Füge das Ergebnis in Discord ein.' },
  { match: /clean ?up|speicher(?:platz)?.*frei|(?:delete|losch|aufraum|storage|platz).*clips?|clips?.*(?:delete|losch|aufraum|storage|platz)/, en: 'Open Clips and use Clean up to find old or large clips. Mark anything you want to keep as a favorite before cleaning up.', de: 'Öffne „Clips“ und nutze „Aufräumen“, um alte oder große Clips zu finden. Markiere Clips, die du behalten möchtest, vorher als Favoriten.' },
  { match: /noise gate|microphone|mikrofon|mic audio|audio tracks?|tonspur/, en: 'In Clip settings → Audio, pick your microphone and start the microphone test. Speak normally and set the noise gate just above the idle level. Open a clip in the editor to adjust its separate audio tracks.', de: 'Wähle dein Mikrofon unter „Clip-Einstellungen → Audio“ und starte den Mikrofontest. Sprich normal und setze das Noise Gate knapp über den Ruhepegel. Einzelne Tonspuren kannst du im Clip-Editor anpassen.' },
  { match: /crosshair|fadenkreuz/, en: 'Look for Custom Crosshair in the overlay settings. You can preview a design before enabling it and create separate profiles for VALORANT, Fortnite and Counter-Strike 2.', de: 'Unter den Overlay-Einstellungen findest du „Custom Crosshair“. Dort kannst du Designs vor dem Einschalten ansehen und eigene Profile für VALORANT, Fortnite und Counter-Strike 2 wählen.' },
  { match: /freundescode|freundschaftsanfrag|freund(?:e|en).*(?:add|hinzufug)|friend code|add .*friend|friend request/, en: 'Open Friends from your profile. Enter your friend’s code to view their profile and send a request. Incoming requests and messages have their own tabs.', de: 'Öffne „Freunde“ über dein Profil. Gib den Freundescode ein, um das Profil zu öffnen und eine Anfrage zu senden. Anfragen und Nachrichten haben eigene Tabs.' },
  { match: /eclipse.*(?:update|aktualisier)|(?:update|aktualisier).*eclipse|^updates?$|^how do i update$/, en: 'Eclipse can download available updates in the background. When the download icon appears next to the Eclipse logo, click it to install and restart.', de: 'Eclipse kann Updates im Hintergrund laden. Sobald neben dem Eclipse-Logo das Download-Symbol erscheint, kannst du damit die Installation und den Neustart starten.' },
  { match: /replay|(?:record|save|make|capture|aufnehm|speicher|erstell|machen).*clip|clip.*(?:record|save|make|capture|aufnehm|speicher|erstell|machen)/, en: 'Enable the replay buffer in Clip settings and check the Save clip hotkey. Press it after a moment you want to keep. Your clip appears in Clips as soon as saving starts.', de: 'Aktiviere den Replay-Buffer in den Clip-Einstellungen und prüfe den Hotkey für „Clip speichern“. Drücke ihn nach einem Moment, den du behalten willst. Der Clip erscheint direkt beim Speichern in „Clips“.' },
  { match: /clips mode|clip mode|clips modus|clip modus/, en: 'Switch to Clips mode in Eclipse settings to keep capture, overlays and friends in a smaller launcher.', de: 'Wechsle in den Eclipse-Einstellungen zum Clips-Modus. Dort stehen Aufnahme, Overlays und Freunde in einer schlankeren Oberfläche bereit.' },
  { match: /was kannst du|what can you|wer bist du|who are you|^help$|^hilfe$/, en: 'I can set timers, do maths, convert units, open Windows folders and apps, and start installed games. Try “Timer for 5 minutes”, “15% of 80” or “Show me a trick”.', de: 'Ich kann Timer stellen, rechnen, Einheiten umrechnen, Windows-Ordner und Apps öffnen oder installierte Spiele starten. Probier „Timer für 5 Minuten“, „15 % von 80“ oder „Zeig mir einen Trick“.' },
]

export function petIntent(input: string, lang: PetLanguage): PetIntent {
  const text = normalize(input).replace(/(?: (?:bitte|please|for me|fur mich))+$/, '')
  const conversion = petConversion(input)
  const format = new Intl.NumberFormat(lang, { maximumFractionDigits: 7 })
  if (conversion) {
    const { from, fromUnit, to, toUnit } = conversion
    return { type: 'reply', reply: { text: `${format.format(from)} ${fromUnit} ≈ ${format.format(to)} ${toUnit}`, pose: 'happy' } }
  }
  const calculation = petCalculation(input)
  if (calculation !== undefined) return { type: 'reply', reply: {
    text: calculation === null ? (lang === 'de' ? 'Daraus bekomme ich kein gültiges Ergebnis. Prüfe Klammern und Rechenzeichen.' : 'I couldn’t get a valid result. Check the parentheses and operators.') : format.format(calculation),
    pose: calculation === null ? 'curious' : 'happy',
  } }
  if (/^(?:hi|hey|hallo|hello|moin|guten tag)(?: orbit)?$/.test(text)) return { type: 'reply', reply: { text: lang === 'de' ? 'Hey! Gut, dass du da bist.' : 'Hey! Good to see you.', pose: 'wave' } }
  if (/^(?:danke(?: schon)?|thanks|thank you)(?: orbit)?$/.test(text)) return { type: 'reply', reply: { text: lang === 'de' ? 'Immer gern!' : 'Anytime!', pose: 'happy' } }
  if (/^(?:schlaf(?:en)?|geh schlafen|gute nacht|sleep|go to sleep|good night)(?: orbit)?$/.test(text)) return { type: 'sleep' }
  if (/^(?:aufwachen|wach auf|wake up|guten morgen|good morning)(?: orbit)?$/.test(text)) return { type: 'wake' }
  if (new RegExp(`^${commandPrefix}(?:tanz|tanze|tanzen|dance|do a dance|tanz noch mal|dance again)(?: orbit)?$`).test(text)) return { type: 'dance' }
  if (new RegExp(`^${commandPrefix}(?:show (?:me )?(?:a|another) trick|show me something cool|do (?:a|another) trick|zeig(?:e)? (?:mir )?(?:einen|noch einen) trick|zeig mir was cooles|mach einen trick|surprise me|uberrasch(?:e)? mich)$`).test(text)) return { type: 'trick' }
  if (new RegExp(`^${commandPrefix}(?:(?:do|show me|use|cast|mach(?:e)?|zeig(?:e)? mir) )?(?:(?:gojo(?: s)? )?hollow purple(?: von gojo)?|gojo|easter ?egg)$`).test(text)) return { type: 'hollow-purple' }
  if (/^(?:noch einen|noch mal|nochmal|another one|one more|again|encore)$/.test(text)) return { type: 'encore' }
  if (/^(?:recharge|charge up|lade dich auf|lad dich auf)$/.test(text)) return { type: 'recharge' }
  if (/^(?:teleport|teleportiere dich|offne ein portal|open a portal)(?: orbit)?$/.test(text)) return { type: 'portal' }
  if (/^(?:zuruck zum hauptmonitor|go back|dock|komm zuruck|return to the main monitor)$/.test(text)) return { type: 'dock' }
  if (/^(?:what(?: s| is) the time|what time is it(?: now)?|tell me the time|wie spat ist es|wie viel uhr ist es|uhrzeit)$/.test(text)) return { type: 'clock' }
  if (/^(?:what day is it(?: today)?|what(?: s| is) (?:today s date|the date)|today s date|welcher tag ist heute|welches datum ist heute|was ist heute fur ein tag|datum)$/.test(text)) return { type: 'date' }
  if (/^(?:what(?: game)? (?:am i playing|is running)|what game is open|what(?: s| is) playing|welches spiel (?:lauft(?: gerade)?|ist offen|spiele ich(?: gerade)?)|was spiele ich(?: gerade)?)$/.test(text)) return { type: 'active-game' }
  if (new RegExp(`^${commandPrefix}(?:cancel|stop|reset|stopp(?:e)?|losch(?:e)?) (?:the |my |den |meinen )?timer$|^timer (?:stoppen|abbrechen|aus)$`).test(text)) return { type: 'timer-cancel' }
  if (new RegExp(`^${commandPrefix}(?:timer|timer status|check (?:the |my )?timer|how much time (?:is )?left(?: on the timer)?|wie (?:viel zeit|lange) (?:ist )?(?:noch|ubrig)(?: auf dem timer)?|wie lange lauft der timer noch)$`).test(text)) return { type: 'timer-status' }
  if (new RegExp(`^${commandPrefix}(?:(?:set|start|stell(?:e)?) (?:a |einen |den )?timer|(?:einen |den )?timer (?:stellen|starten))$`).test(text)) return { type: 'timer-invalid' }
  if (new RegExp(`^${commandPrefix}(?:(?:cancel|stop) (?:the )?(?:scheduled )?game (?:start|launch)|(?:den )?(?:geplanten )?spielstart (?:abbrechen|stoppen))$`).test(text)) return { type: 'game-start-cancel' }
  if (new RegExp(`^${commandPrefix}(?:scheduled game(?: (?:start|launch))?|game (?:start|launch) status|geplanter spielstart|wann startet (?:das|mein) spiel)$`).test(text)) return { type: 'game-start-status' }

  const trimmed = input.trim().replace(/\s+(?:bitte|please)[?.!]?$/i, '')
  const timer = new RegExp(`^${commandPrefix}(?:einen |den )?timer (?:auf|f[üu]r) (.+) (?:stellen|starten)[?.!]?$`, 'i').exec(trimmed)
    ?? new RegExp(`^${commandPrefix}(?:(?:set|start|stell(?:e)?|starte) (?:a |my |einen |den )?)?timer (?:for |auf |f[üu]r )?(.+)$`, 'i').exec(trimmed)
    ?? new RegExp(`^${commandPrefix}(?:set|start) (?:a )?([0-9].*?) timer[?.!]?$`, 'i').exec(trimmed)
    ?? new RegExp(`^${commandPrefix}(?:remind me|erinnere mich) in (.+)$`, 'i').exec(trimmed)
  if (timer) {
    const milliseconds = petTimerDuration(timer[1].replace(/(\d)-(?=[a-z])/gi, '$1 '))
    return milliseconds === undefined ? { type: 'timer-invalid' } : { type: 'timer-start', milliseconds }
  }

  const search = /^(?:(?:orbit|please|bitte)\s*[, ]\s*|(?:can you|could you|kannst du)\s+)*(?:search (?:the web )?for|google(?: nach)?|suche? (?:im web )?nach)\s+(.+)$/i.exec(input)
  const query = search?.[1]?.trim().replace(/\s+(?:bitte|please)[.?!]?$/i, '')
  if (query) return { type: 'web-search', query }

  const permitsAppCommand = !/[/\\\r\n;&|<>]/.test(input) && !/\b(?:do not|don t|nicht|kein(?:en)?|never)\b/.test(text)
  if (permitsAppCommand) {
    const raw = trimmed.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[\t ]+/g, ' ')
      .replace(/^((?:hey )?orbit), /i, '$1 ')
    const subject = launch.exec(raw)?.[1] ?? new RegExp(`^${commandPrefix}(.+ starten)[?.!]?$`, 'i').exec(raw)?.[1]
    const later = subject && launchLater.exec(subject)
    if (later && !later[1].includes(':')) {
      const milliseconds = petTimerDuration(later[2])
      if (milliseconds !== undefined || durationLike.test(later[2])) {
        return { type: 'game-delay', title: normalize(later[1]), milliseconds }
      }
    }
  }

  if (permitsAppCommand && !input.includes(':')) {
    const closeTarget = (closeFirst.exec(text)?.[1] ?? closeGerman.exec(text)?.[1] ?? closeLast.exec(text)?.[1])?.replace(/ (?:bitte|please)$/, '')
    if (closeTarget) {
      const browser = petBrowserName(closeTarget)
      if (browser) return { type: 'close-browser', browser }
      if (browserNames.has(stripArticle(closeTarget))) return { type: 'close-browser' }
      return { type: 'close-game', title: closeTarget.replace(/ (?:bitte|please)(?= |$)/g, '') }
    }

    const german = /^(?:orbit )?(?:kannst du (?:bitte )?|bitte )(.+) (?:offnen|starten)$/.exec(text)
    const target = (open.exec(text)?.[1] ?? launch.exec(text)?.[1] ?? german?.[1])?.replace(/ (?:bitte|please)$/, '')
    if (target) {
      const subject = stripArticle(target)
      if (browserNames.has(subject)) return { type: 'browser' }
      if (/^(?:game|spiel|mein spiel)$/.test(subject)) return { type: 'game-choice' }
      const folder = folders.get(subject.replace(/ (?:folder|ordner)$/, ''))
      if (folder && (folder !== 'downloads' || /(?:folder|ordner)$/.test(subject))) return { type: 'folder', folder }
      if (/^(?:calculator|rechner|taschenrechner)$/.test(subject)) return { type: 'utility', utility: 'calculator' }
      if (/^(?:notepad|texteditor|text editor)$/.test(subject)) return { type: 'utility', utility: 'notepad' }
      const view = views[key(subject)]
      if (typeof view === 'string') return { type: 'view', view }
      return { type: 'game', title: target }
    }
  }
  const answer = help.find(entry => entry.match.test(text))
  if (answer) return { type: 'reply', reply: { text: answer[lang], pose: 'happy' } }
  return { type: 'question' }
}
