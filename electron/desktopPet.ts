import { app, BrowserWindow, ipcMain, screen, type IpcMainEvent, type IpcMainInvokeEvent, type Point, type Rectangle } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { petIntent, findPetGame, petBrowserName } from '../src/services/desktopPetIntent'
import { petDances, petTricks } from '../src/services/desktopPetPerformances'
import { createPetTimer } from '../src/services/desktopPetTimer'
import { PET_BROWSER_NAMES, type PetBrowser, type PetFolder, type PetGame, type PetLayout, type PetLook, type PetMotion, type PetPreferences, type PetReply, type PetSurface, type PetUtility, type PetView } from '../src/types/desktopPet'
import type { PetBrowserClose } from './petBrowser'
import type { PetGameClose } from './petGameWindow'
import { layoutPetSurface, nextPortalDestination, petDock, petHitTest, petLookAt, petSize, planPetRoute } from './petMotion'
import { askLocalPetModel } from './petLocalAnswers'
import { isTrustedIpcSender } from './ipcSecurity'

const ambientPoses = ['scan', 'stretch', 'sit', 'juggle', 'firefly', 'eclipse', 'recharge', 'dance'] as const
const PORTAL_OUT_MS = 510
const PORTAL_IN_MS = 650

interface Options {
  devUrl?: string
  mainWindow: () => BrowserWindow | null
  launchGame: (target: string) => Promise<{ success: boolean }>
  closeGame: (title: string) => Promise<PetGameClose>
  openBrowser: (url: string) => Promise<void>
  closeBrowser: (browser?: PetBrowser) => Promise<PetBrowserClose>
  openFolder: (folder: PetFolder) => Promise<boolean>
  openUtility: (utility: PetUtility) => Promise<boolean>
  getActiveGameName: () => string | undefined
  openView: (view: PetView) => boolean
}

function gameTarget(value: string): boolean {
  return /^(?:steam:\/\/(?:run|rungameid)\/\d+|eclipse-game:\/\/riot\/(?:valorant|league_of_legends))$/i.test(value)
    || /^(?:com\.epicgames\.launcher|roblox|roblox-player|rockstar|rockstar-games-launcher):\/\/[^\x00-\x20]+$/i.test(value)
    || (path.isAbsolute(value) && !/[\x00-\x1f]/.test(value) && /\.exe$/i.test(value))
}

export function initDesktopPet(options: Options) {
  const file = path.join(__dirname, '../dist/pet.html')
  const url = options.devUrl ? new URL('pet.html', options.devUrl).href : pathToFileURL(file).href
  let window: BrowserWindow | undefined
  let windowReady = false
  let alwaysOnTop = true
  let hideWhileGaming = false, gameRunning = false, hiddenForGame = false
  let gameTransition: ReturnType<typeof setTimeout> | undefined
  let deferredNotice: string | undefined
  let preferences: PetPreferences = { language: 'en', roaming: false, localAnswers: false }
  let games: PetGame[] = []
  let layout: PetLayout | undefined, viewport: Rectangle | undefined, surface: PetSurface = 'pet'
  let hovered = false, hoverSuppressed = false, mouseIgnored: boolean | undefined
  let sleeping = false, reduced = false, portalQueued = false, inPortal = false
  let direction: PetMotion['direction'] = 1, trips = 0
  let motion: ReturnType<typeof setInterval> | undefined, next: ReturnType<typeof setTimeout> | undefined
  let cursorTimer: ReturnType<typeof setInterval> | undefined, previousLook: PetLook | undefined
  let lastPointer: Point | undefined
  let leaveAt = 0, nextLookAt = 0, lookPending = false
  let grab: { cursor: Point; origin: Point; active: boolean } | undefined
  let lastAmbient = -1
  let answerRequest: AbortController | undefined, lastCommand = 0
  let browserChoice: { browsers: PetBrowser[]; expires: number } | undefined
  let gameChoiceUntil = 0
  let scheduledGame: PetGame | undefined
  let trick = 0, dance = 0, lastPerformance: 'trick' | 'dance' = 'trick'
  const timer = createPetTimer(() => {
    if (!window || window.isDestroyed()) return
    sleeping = false
    stopMoving()
    notifyPet(preferences.language === 'de' ? 'Dein Timer ist abgelaufen.' : 'Your timer is up.')
  })
  const gameTimer = createPetTimer(() => { void launchScheduledGame() })

  function gameSuspended() {
    return hiddenForGame || gameTransition !== undefined
  }

  function notifyPet(text: string) {
    if (gameSuspended()) deferredNotice = text
    else window?.webContents.send('pet:notice', text)
  }

  function publishPose(pose: PetMotion['pose'], gameTransition?: true) {
    window?.webContents.send('pet:motion', { pose, direction, gameTransition } satisfies PetMotion)
  }

  function stopMoving(announce = true) {
    clearInterval(motion)
    clearTimeout(next)
    motion = next = undefined
    inPortal = false
    if (announce && !gameSuspended() && window && !window.isDestroyed()) publishPose('idle')
  }

  function schedule(delay = portalQueued ? 250 : 5500 + Math.random() * 7500) {
    if (gameSuspended() || inPortal) return
    clearTimeout(next)
    if (!window?.isVisible() || surface !== 'pet' || hovered || sleeping || grab || motion) return
    next = setTimeout(activity, delay)
  }

  function activity() {
    if (!window?.isVisible() || surface !== 'pet' || hovered || sleeping || grab) return
    const roll = Math.random()
    if (preferences.roaming && (portalQueued || roll < .18)) {
      const current = { ...petOrigin(), ...petSize }
      portalQueued = false
      teleport(nextPortalDestination(screen.getAllDisplays(), screen.getDisplayMatching(current), current))
    } else if (preferences.roaming && roll < .65) {
      move()
    } else {
      const offset = 1 + Math.floor(Math.random() * (ambientPoses.length - 1))
      lastAmbient = (lastAmbient + offset) % ambientPoses.length
      publishPose(ambientPoses[lastAmbient])
      next = setTimeout(() => { publishPose('idle'); schedule() }, 3300)
    }
  }

  function teleport(point: Point) {
    const current = window
    if (!current || current.isDestroyed()) return
    inPortal = true
    ignoreTransparent(true)
    if (!reduced) publishPose('portal-out')
    next = setTimeout(() => {
      positionSurface(point)
      if (!reduced) publishPose('portal-in')
      next = setTimeout(() => { inPortal = false; lastPointer = undefined; publishPose('idle'); schedule() }, reduced ? 0 : PORTAL_IN_MS)
    }, reduced ? 0 : PORTAL_OUT_MS)
  }

  function move() {
    const current = window
    if (!current?.isVisible() || !preferences.roaming || surface !== 'pet' || hovered || sleeping || grab) return
    const bounds = { ...petOrigin(), ...petSize }
    const displays = screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
    const display = screen.getDisplayMatching(bounds)
    const index = displays.findIndex(candidate => candidate.id === display.id)
    const destination = displays.length > 1 && ++trips % 3 === 0 ? displays[(index + 1) % displays.length] : display
    const route = planPetRoute(display, destination, bounds, petSize)
    if (reduced || route.jump) { teleport(route.points[route.points.length - 1]); return }
    let origin: Point = bounds, part = 0, began = Date.now()
    direction = route.points[0].x < origin.x ? -1 : 1
    publishPose('walk')
    motion = setInterval(() => {
      if (window !== current || current.isDestroyed()) { stopMoving(); return }
      const goal = route.points[part]
      const dx = goal.x - origin.x, dy = goal.y - origin.y
      const duration = Math.max(80, Math.hypot(dx, dy) / 360 * 1000)
      const progress = Math.min(1, (Date.now() - began) / duration)
      movePetTo({ x: Math.round(origin.x + dx * progress), y: Math.round(origin.y + dy * progress) })
      if (progress < 1) return
      origin = goal
      began = Date.now()
      const following = route.points[++part]
      if (!following) { positionSurface(goal); stopMoving(); schedule(); return }
      if (following.x !== origin.x) direction = following.x < origin.x ? -1 : 1
      publishPose('walk')
    }, 1000 / 24)
  }

  function petOrigin(bounds = viewport ?? window?.getBounds()): Point {
    return { x: (bounds?.x ?? 0) + (layout?.petX ?? 0), y: (bounds?.y ?? 0) + (layout?.petY ?? 0) }
  }

  function movePetTo(point: Point) {
    const x = point.x - (layout?.petX ?? 0), y = point.y - (layout?.petY ?? 0)
    if (!window || !viewport || (x === viewport.x && y === viewport.y)) return
    viewport = { ...viewport, x, y }
    window.setPosition(x, y)
  }

  function positionSurface(point: Point, area = screen.getDisplayNearestPoint({ x: point.x + petSize.width / 2, y: point.y + petSize.height / 2 }).workArea) {
    if (!window || window.isDestroyed()) return
    // Keep the transparent viewport in place when the composer appears and keep
    // the pointer capture alive while dragging the same renderer element.
    const placement = layoutPetSurface(point, area, 'reply')
    const { bounds } = placement
    layout = placement.layout
    viewport = bounds
    lastPointer = undefined
    window.setBounds(bounds)
    window.webContents.send('pet:layout', layout)
    return layout
  }

  function dock() {
    if (!window || window.isDestroyed()) return
    stopMoving()
    portalQueued = false
    const area = screen.getPrimaryDisplay().workArea
    positionSurface(petDock(area, petSize), area)
    schedule(20000)
  }

  function setSurface(value: PetSurface) {
    if (!window || window.isDestroyed() || grab?.active && value !== 'pet') return
    if (gameSuspended()) return layout
    if (surface === value) return layout
    if (surface === 'pet' && value !== 'pet') stopMoving()
    surface = value
    lastPointer = undefined
    if (value === 'pet' || value === 'notice') answerRequest?.abort()
    if (value === 'pet') schedule()
    return layout
  }

  function ignoreTransparent(ignore: boolean) {
    if (mouseIgnored === ignore || !window || window.isDestroyed()) return
    mouseIgnored = ignore
    if (process.platform === 'win32') window.setIgnoreMouseEvents(ignore)
  }

  function raisePet() {
    if (alwaysOnTop && window?.isVisible()) window.moveTop()
  }

  function publishHover(value: boolean) {
    if (hovered === value) return
    hovered = value
    if (value) stopMoving(); else schedule()
    window?.webContents.send('pet:hover-changed', value)
  }

  function dismissHover() {
    hoverSuppressed = true
    lastPointer = undefined
    publishHover(false)
  }

  function dragTo(pointer: Point) {
    if (!grab) return
    const dx = pointer.x - grab.cursor.x, dy = pointer.y - grab.cursor.y
    if (!grab.active && Math.hypot(dx, dy) >= 5) {
      grab.active = true
      dismissHover()
      setSurface('pet')
      publishPose('held')
    }
    if (grab.active) movePetTo({ x: grab.origin.x + dx, y: grab.origin.y + dy })
  }

  function updateCursor() {
    if (!window || !viewport || !layout || window.isDestroyed() || gameSuspended()) return
    const now = Date.now(), pointer = screen.getCursorScreenPoint()
    if (grab) { dragTo(pointer); return }
    if (inPortal) return
    if (lastPointer?.x === pointer.x && lastPointer.y === pointer.y && !leaveAt && !lookPending) return
    lastPointer = pointer
    const hit = petHitTest(pointer, viewport, layout, surface)
    ignoreTransparent(!hit.interactive)
    if (!hit.nearby) {
      hoverSuppressed = false
      if (hovered) {
        leaveAt ||= now + 240
        if (now >= leaveAt) { leaveAt = 0; publishHover(false) }
      }
    } else {
      leaveAt = 0
      if (!hoverSuppressed && hit.pet) publishHover(true)
    }
    lookPending = !sleeping && now < nextLookAt
    if (lookPending || sleeping) return
    const look = petLookAt(pointer, petOrigin())
    if (previousLook?.x === look.x && previousLook?.y === look.y) return
    previousLook = look
    nextLookAt = now + 65
    window.webContents.send('pet:look', look)
  }

  function releaseGrab(): boolean {
    if (!grab) return false
    dragTo(screen.getCursorScreenPoint())
    const dragged = grab.active
    grab = undefined
    if (dragged) {
      positionSurface(petOrigin())
      raisePet()
      publishPose('land')
    }
    lastPointer = undefined
    updateCursor()
    schedule()
    return dragged
  }

  function fitToDisplays() {
    const current = window
    if (!current || current.isDestroyed()) return
    stopMoving()
    positionSurface(petOrigin())
    schedule()
  }

  function resumeDesktopActivity() {
    clearInterval(cursorTimer)
    cursorTimer = setInterval(updateCursor, 1000 / 45)
    schedule()
    if (deferredNotice) {
      const text = deferredNotice
      deferredNotice = undefined
      notifyPet(text)
    }
  }

  function syncGameVisibility() {
    const current = window
    if (!windowReady || !current || current.isDestroyed()) return
    const hide = hideWhileGaming && gameRunning
    if (hide === hiddenForGame) return
    hiddenForGame = hide
    clearTimeout(gameTransition)
    gameTransition = undefined
    clearInterval(cursorTimer)
    stopMoving(false)
    portalQueued = sleeping = hovered = false
    grab = lastPointer = previousLook = undefined
    leaveAt = 0
    surface = 'pet'
    hoverSuppressed = true
    answerRequest?.abort()
    ignoreTransparent(true)

    if (hide) {
      publishPose('portal-out', true)
      if (reduced) current.hide()
      else if (current.isVisible()) gameTransition = setTimeout(() => {
        gameTransition = undefined
        if (!current.isDestroyed()) current.hide()
      }, PORTAL_OUT_MS)
      return
    }

    if (reduced) publishPose('idle', true)
    else {
      publishPose('portal-in', true)
      gameTransition = setTimeout(() => {
        gameTransition = undefined
        if (current.isDestroyed()) return
        publishPose('idle', true)
        resumeDesktopActivity()
      }, PORTAL_IN_MS)
    }
    current.showInactive()
    raisePet()
    if (reduced) resumeDesktopActivity()
  }

  function create() {
    const area = screen.getPrimaryDisplay().workArea
    const placement = layoutPetSurface(petDock(area, petSize), area, 'reply')
    layout = placement.layout
    viewport = placement.bounds
    const current = new BrowserWindow({ ...viewport,
      title: 'Orbit · Eclipse', show: false, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
      skipTaskbar: true, hasShadow: false, fullscreenable: false, roundedCorners: false,
      webPreferences: { preload: path.join(__dirname, 'petPreload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    window = current
    // Electron's default floating level can restack Orbit behind the taskbar on click.
    current.setAlwaysOnTop(alwaysOnTop, 'screen-saver')
    // This surface has a dedicated preload and is deliberately outside the launcher's IPC trust set.
    current.webContents.on('will-navigate', event => event.preventDefault())
    current.webContents.on('will-redirect', event => event.preventDefault())
    current.webContents.on('will-attach-webview', event => event.preventDefault())
    current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    const trackPosition = () => { viewport = current.getBounds(); lastPointer = undefined }
    current.on('move', trackPosition)
    current.on('resize', trackPosition)
    ignoreTransparent(true)
    current.once('ready-to-show', () => {
      if (window !== current || current.isDestroyed()) return
      windowReady = true
      if (hideWhileGaming && gameRunning) { syncGameVisibility(); return }
      current.showInactive()
      raisePet()
      resumeDesktopActivity()
    })
    current.on('blur', () => { if (grab) releaseGrab() })
    current.on('closed', () => {
      if (window !== current) return
      window = undefined
      windowReady = hiddenForGame = false
      clearTimeout(gameTransition)
      gameTransition = deferredNotice = undefined
      stopMoving()
      clearInterval(cursorTimer)
      hovered = sleeping = reduced = portalQueued = inPortal = hoverSuppressed = false
      leaveAt = 0
      surface = 'pet'
      layout = viewport = grab = previousLook = mouseIgnored = lastPointer = undefined
      browserChoice = undefined
      gameChoiceUntil = 0
      timer.cancel()
      gameTimer.cancel()
      scheduledGame = undefined
      answerRequest?.abort()
    })
    void current.loadURL(url).catch(error => {
      if (current.isDestroyed()) return
      console.warn('[Orbit] Could not load desktop companion:', error)
      current.destroy()
    })
  }

  function allowed(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
    return !!window && !window.isDestroyed() && event.sender === window.webContents && event.senderFrame === event.sender.mainFrame && event.senderFrame?.url === url
  }

  function reply(en: string, de: string, pose: PetReply['pose'] = 'happy'): PetReply {
    return { text: preferences.language === 'de' ? de : en, pose }
  }

  async function closeBrowser(browser?: PetBrowser): Promise<PetReply> {
    const result = await options.closeBrowser(browser)
    switch (result.state) {
      case 'sent': {
        const name = PET_BROWSER_NAMES[result.browser]
        return reply(`Closing a window in ${name}.`, `Ich schließe ein Fenster in ${name}.`, 'salute')
      }
      case 'choose': {
        browserChoice = { browsers: result.browsers, expires: Date.now() + 45_000 }
        const labels = result.browsers.map(id => PET_BROWSER_NAMES[id])
        const names = `${labels.slice(0, -1).join(', ')} ${preferences.language === 'de' ? 'oder' : 'or'} ${labels[labels.length - 1]}`
        return reply(`Which browser should I close? ${names}?`, `Welchen Browser soll ich schließen? ${names}?`, 'curious')
      }
      case 'missing': return browser ? reply(`I couldn’t find an open ${PET_BROWSER_NAMES[browser]} window.`, `Ich finde kein offenes Fenster in ${PET_BROWSER_NAMES[browser]}.`, 'sad')
        : reply('I couldn’t find a supported browser window.', 'Ich finde kein offenes Fenster eines unterstützten Browsers.', 'sad')
      case 'unavailable': return reply('I couldn’t close that browser window.', 'Ich konnte das Browserfenster nicht schließen.', 'sad')
    }
  }

  async function startGame(game: PetGame): Promise<PetReply> {
    if (!(await options.launchGame(game.target)).success) return reply(`${game.name} couldn’t start. Try opening it from your library.`, `${game.name} konnte nicht gestartet werden. Versuch es aus deiner Bibliothek.`, 'sad')
    return reply(`Launching ${game.name}.`, `${game.name} wird gestartet.`, 'jump')
  }

  async function launchScheduledGame() {
    const game = scheduledGame, current = window
    scheduledGame = undefined
    if (!game || !current || current.isDestroyed()) return
    const removed = reply(`${game.name} is no longer available in your library.`, `${game.name} ist nicht mehr in deiner Bibliothek verfügbar.`, 'sad')
    const result = games.some(entry => entry.name === game.name && entry.target === game.target)
      ? await startGame(game).catch(() => reply(`${game.name} couldn’t start.`, `${game.name} konnte nicht gestartet werden.`, 'sad'))
      : removed
    if (window === current && !current.isDestroyed()) notifyPet(result.text)
  }

  async function closeGame(title: string): Promise<PetReply> {
    const result = await options.closeGame(title)
    switch (result.state) {
      case 'sent': return reply(`I asked ${result.name} to close.`, `Ich schließe das Fenster von ${result.name}.`, 'salute')
      case 'missing': return reply('I couldn’t find an open window for that game.', 'Ich finde kein offenes Fenster für dieses Spiel.', 'curious')
      case 'ambiguous': return reply('Several windows match that game. Close the one you want directly.', 'Mehrere Fenster gehören zu diesem Spiel. Schließe das gewünschte Fenster direkt.', 'curious')
      case 'unavailable': return reply('Windows couldn’t close that game window.', 'Windows konnte das Spielfenster nicht schließen.', 'sad')
    }
  }

  function perform(kind: 'trick' | 'dance'): PetReply {
    lastPerformance = kind
    const performance = kind === 'trick' ? petTricks[trick++ % petTricks.length] : petDances[dance++ % petDances.length]
    return { ...reply(performance.en, performance.de, performance.pose), duration: performance.duration }
  }

  function formatDuration(milliseconds: number) {
    const seconds = Math.ceil(milliseconds / 1000)
    const minutes = Math.floor(seconds / 60)
    const tail = String(seconds % 60).padStart(2, '0')
    return minutes < 60 ? `${minutes}:${tail}` : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${tail}`
  }

  async function ask(input: string): Promise<PetReply> {
    const context = browserChoice
    browserChoice = undefined
    if (context && context.expires > Date.now()) {
      const name = petBrowserName(input)
      if (name && context.browsers.includes(name)) return closeBrowser(name)
    }
    const command = petIntent(input, preferences.language)
    const requestedGame = gameChoiceUntil > Date.now()
    gameChoiceUntil = 0
    if (requestedGame && command.type === 'question') {
      const game = findPetGame(input.replace(/\s+(?:please|bitte)[?.!]?$/i, ''), games)
      if (game) return startGame(game)
    }
    switch (command.type) {
      case 'reply': return command.reply
      case 'browser':
        await options.openBrowser('https://www.google.com/')
        return reply('Browser opened.', 'Browser geöffnet.', 'wave')
      case 'close-browser': return closeBrowser(command.browser)
      case 'close-game': return closeGame(command.title)
      case 'folder': return await options.openFolder(command.folder)
        ? (command.folder === 'downloads' ? reply('Downloads folder opened.', 'Download-Ordner geöffnet.', 'salute') : reply('Folder opened.', 'Ordner geöffnet.', 'salute'))
        : reply('I couldn’t open that folder.', 'Ich konnte den Ordner nicht öffnen.', 'sad')
      case 'utility': return await options.openUtility(command.utility) ? reply('Opened.', 'Geöffnet.', 'salute')
        : reply('I couldn’t open that Windows app.', 'Ich konnte die Windows-App nicht öffnen.', 'sad')
      case 'timer-start': {
        const replaced = timer.start(command.milliseconds), duration = formatDuration(command.milliseconds)
        return replaced ? reply(`Timer reset to ${duration}.`, `Timer auf ${duration} zurückgesetzt.`, 'salute')
          : reply(`Timer set for ${duration}.`, `Timer auf ${duration} gestellt.`, 'salute')
      }
      case 'timer-status': {
        const remaining = timer.remaining(), duration = formatDuration(remaining)
        return remaining > 0 ? reply(`Time remaining ${duration}.`, `Noch ${duration} übrig.`) : reply('There’s no timer running.', 'Es läuft gerade kein Timer.', 'curious')
      }
      case 'timer-cancel': return timer.cancel() ? reply('Timer cancelled.', 'Timer abgebrochen.', 'salute')
        : reply('There’s no timer running.', 'Es läuft gerade kein Timer.', 'curious')
      case 'timer-invalid': return reply('Give me a time between one second and 24 hours. For example, “Timer for 5 minutes”.', 'Nenne eine Dauer zwischen einer Sekunde und 24 Stunden, etwa „Timer für 5 Minuten“.', 'curious')
      case 'active-game': {
        const game = options.getActiveGameName()
        return game ? reply(`Eclipse sees ${game} running.`, `Eclipse erkennt ${game} als laufendes Spiel.`)
          : reply('Eclipse hasn’t detected a running game.', 'Eclipse hat gerade kein laufendes Spiel erkannt.', 'curious')
      }
      case 'clock': {
        const time = new Intl.DateTimeFormat(preferences.language, { timeStyle: 'short' }).format(new Date())
        return reply(`It’s ${time}.`, `Es ist ${time} Uhr.`)
      }
      case 'date': {
        const date = new Intl.DateTimeFormat(preferences.language, { dateStyle: 'full' }).format(new Date())
        return reply(`Today is ${date}.`, `Heute ist ${date}.`)
      }
      case 'web-search':
        await options.openBrowser(`https://www.google.com/search?${new URLSearchParams({ q: command.query })}`)
        return reply('I opened the search in your browser.', 'Ich habe die Suche in deinem Browser geöffnet.', 'wave')
      case 'view':
        return options.openView(command.view) ? reply('Here you go.', 'Hier, bitte.', 'wave')
          : reply('This page is available in launcher mode.', 'Diese Seite ist im Launcher-Modus verfügbar.', 'sad')
      case 'game':
      case 'game-delay': {
        const game = findPetGame(command.title, games)
        if (!game) return reply('I couldn’t match that to a single installed game. Try the exact title, or add “on Steam” or “on Epic”.', 'Dazu habe ich kein eindeutiges installiertes Spiel gefunden. Nenne den genauen Titel oder ergänze „auf Steam“ oder „auf Epic“.', 'sad')
        if (command.type === 'game') return startGame(game)
        if (command.milliseconds === undefined) return reply('Choose a delay between one second and 24 hours.', 'Wähle eine Wartezeit zwischen einer Sekunde und 24 Stunden.', 'curious')
        scheduledGame = game
        const replaced = gameTimer.start(command.milliseconds), duration = formatDuration(command.milliseconds)
        return replaced ? reply(`Schedule changed. ${game.name} starts in ${duration}.`, `Spielstart geändert. ${game.name} startet in ${duration}.`, 'salute')
          : reply(`${game.name} starts in ${duration}.`, `${game.name} startet in ${duration}.`, 'salute')
      }
      case 'game-start-status': {
        const duration = formatDuration(gameTimer.remaining())
        return scheduledGame ? reply(`${scheduledGame.name} starts in ${duration}.`, `${scheduledGame.name} startet in ${duration}.`, 'salute')
          : reply('No game launch is scheduled.', 'Es ist kein Spielstart geplant.', 'curious')
      }
      case 'game-start-cancel': {
        if (!gameTimer.cancel()) return reply('No game launch is scheduled.', 'Es ist kein Spielstart geplant.', 'curious')
        scheduledGame = undefined
        return reply('Scheduled game launch cancelled.', 'Geplanter Spielstart abgebrochen.', 'salute')
      }
      case 'game-choice':
        gameChoiceUntil = Date.now() + 45_000
        return reply('Which installed game should I start? You can reply with its name.', 'Welches installierte Spiel soll ich starten? Antworte einfach mit dem Titel.', 'curious')
      case 'sleep': sleeping = true; stopMoving(); return { ...reply('See you after my nap.', 'Bis nach meinem Nickerchen.', 'sleep'), dismiss: true }
      case 'wake': sleeping = false; lastPointer = undefined; schedule(); return reply('I’m awake!', 'Ich bin wach!', 'stretch')
      case 'dance': return perform('dance')
      case 'trick': return perform('trick')
      case 'hollow-purple': return { text: 'Hollow Purple.', pose: 'hollow-purple', duration: 4350 }
      case 'encore': return perform(lastPerformance)
      case 'recharge': return reply('A little starlight to top up.', 'Ein bisschen Sternenlicht zum Aufladen.', 'recharge')
      case 'dock': dock(); return reply('Back on the main monitor.', 'Zurück auf dem Hauptmonitor.', 'wave')
      case 'portal':
        if (!preferences.roaming) return reply('Turn on “Roam freely” first.', 'Schalte zuerst „Frei bewegen“ ein.', 'curious')
        portalQueued = true
        return { ...reply('See you on the other side!', 'Bis gleich auf der anderen Seite!', 'wave'), dismiss: true }
      case 'question': {
        if (preferences.localAnswers) {
          const controller = new AbortController()
          answerRequest = controller
          try {
            const text = await askLocalPetModel(input, preferences.language, controller.signal)
            if (text) return { text, pose: 'happy' }
          } finally { if (answerRequest === controller) answerRequest = undefined }
          return { ...reply('I couldn’t get a local answer. Check that Ollama is running with an installed chat model, or search the web.', 'Ich habe keine lokale Antwort bekommen. Prüfe, ob Ollama mit einem installierten Chatmodell läuft, oder suche im Web.', 'sad'), search: input }
        }
        return { ...reply('I don’t know that one. I can help with Eclipse, or you can look this up in your browser.', 'Das weiß ich gerade nicht. Ich kann dir bei Eclipse helfen, oder du kannst die Frage im Browser nachschlagen.', 'curious'), search: input }
      }
    }
  }

  const cleanInput = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 400) : ''
  ipcMain.handle('pet:preferences', event => allowed(event) ? preferences : undefined)
  ipcMain.handle('pet:surface', (event, value: unknown) => {
    if (allowed(event) && (value === 'pet' || value === 'compose' || value === 'reply' || value === 'notice')) return setSurface(value)
  })
  ipcMain.handle('pet:dock', event => { if (allowed(event)) dock() })
  ipcMain.handle('pet:ask', async (event, value: unknown) => {
    const input = cleanInput(value)
    if (!allowed(event) || (surface !== 'compose' && surface !== 'reply') || !input || answerRequest || Date.now() - lastCommand < 500) return reply('Give me a moment.', 'Gib mir einen Moment.', 'thinking')
    lastCommand = Date.now()
    try { return await ask(input) }
    catch { return reply('I couldn’t complete that action.', 'Ich konnte die Aktion nicht ausführen.', 'sad') }
  })
  ipcMain.handle('pet:search', async (event, value: unknown) => {
    const query = cleanInput(value)
    if (!allowed(event) || (surface !== 'compose' && surface !== 'reply') || !query) return false
    try { await options.openBrowser(`https://www.google.com/search?${new URLSearchParams({ q: query })}`); return true }
    catch { return false }
  })
  ipcMain.on('pet:dismiss-hover', event => { if (allowed(event)) dismissHover() })
  ipcMain.on('pet:rest', (event, value: unknown) => {
    if (!allowed(event) || gameSuspended() || typeof value !== 'boolean') return
    sleeping = value
    lastPointer = undefined
    if (value) stopMoving(); else schedule()
  })
  ipcMain.on('pet:grab-start', event => {
    if (!allowed(event) || !viewport || !layout || inPortal || gameSuspended() || grab) return
    const cursor = screen.getCursorScreenPoint()
    if (!petHitTest(cursor, viewport, layout, surface).pet) return
    stopMoving()
    grab = { cursor, origin: petOrigin(), active: false }
    ignoreTransparent(false)
    raisePet()
  })
  ipcMain.handle('pet:grab-end', event => allowed(event) && releaseGrab())
  ipcMain.on('pet:reduce-motion', (event, value: unknown) => { if (allowed(event) && typeof value === 'boolean' && value !== reduced) { reduced = value; stopMoving(); schedule() } })
  ipcMain.handle('pet:library', (event, payload: unknown) => {
    if (!isTrustedIpcSender(event) || event.sender !== options.mainWindow()?.webContents || !Array.isArray(payload)) return
    games = payload.slice(0, 2048).flatMap(game => game && typeof game.name === 'string' && game.name.trim() && game.name.length <= 240
      && typeof game.target === 'string' && game.target.length <= 2048 && gameTarget(game.target) ? [{ name: game.name, target: game.target }] : [])
  })
  ipcMain.handle('pet:dock-from-settings', event => { if (isTrustedIpcSender(event) && event.sender === options.mainWindow()?.webContents) dock() })
  screen.on('display-removed', fitToDisplays)
  screen.on('display-metrics-changed', fitToDisplays)
  app.once('will-quit', () => {
    screen.removeListener('display-removed', fitToDisplays)
    screen.removeListener('display-metrics-changed', fitToDisplays)
    stopMoving()
    clearInterval(cursorTimer)
    clearTimeout(gameTransition)
    timer.cancel()
    gameTimer.cancel()
    scheduledGame = undefined
    answerRequest?.abort()
  })

  return {
    setGameRunning(running: boolean) {
      gameRunning = running
      syncGameVisibility()
    },
    apply(settings: Record<string, unknown>) {
      const previous = preferences
      const wasAlwaysOnTop = alwaysOnTop
      alwaysOnTop = settings.petAlwaysOnTop !== false
      hideWhileGaming = settings.petHideWhileGaming === true
      preferences = { language: settings.language === 'de' ? 'de' : 'en', roaming: settings.petRoam === true, localAnswers: settings.petLocalAnswers === true }
      if (!preferences.localAnswers) answerRequest?.abort()
      if (settings.petEnabled !== true) {
        games = []
        if (window && !window.isDestroyed()) window.destroy()
        return
      }
      if (!window || window.isDestroyed()) {
        try { create() }
        catch (error) { console.warn('[Orbit] Could not create desktop companion:', error); window?.destroy() }
        return
      }
      if (wasAlwaysOnTop !== alwaysOnTop) {
        window.setAlwaysOnTop(alwaysOnTop, 'screen-saver')
        raisePet()
      }
      syncGameVisibility()
      if (previous.language !== preferences.language || previous.roaming !== preferences.roaming || previous.localAnswers !== preferences.localAnswers) {
        window.webContents.send('pet:preferences-changed', preferences)
        if (!preferences.roaming) { portalQueued = false; stopMoving() }
        schedule()
      }
    },
  }
}
