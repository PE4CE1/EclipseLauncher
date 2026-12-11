const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./download-loader.cjs')()
const { petIntent, findPetGame } = load('src/services/desktopPetIntent.ts')
const { fitPet, planPetRoute, petDock, petSize, layoutPetSurface, petHitTest, petLookAt, nextPortalDestination } = load('electron/petMotion.ts')

test('Orbit supports German and English commands while questions and executable paths cannot launch games', () => {
  assert.deepEqual(petIntent('Öffne mein Browser', 'de'), { type: 'browser' })
  assert.deepEqual(petIntent('Could you please open my browser?', 'en'), { type: 'browser' })
  assert.deepEqual(petIntent('Start my browser', 'en'), { type: 'browser' })
  assert.deepEqual(petIntent('Kannst du Rocket League starten?', 'de'), { type: 'game', title: 'rocket league' })
  assert.deepEqual(petIntent('Zeig mir die Bibliothek', 'de'), { type: 'view', view: 'library' })
  assert.deepEqual(petIntent('Starte C:\\Windows\\test.exe', 'de'), { type: 'question' })
  assert.deepEqual(petIntent('How do I start Rocket League?', 'en'), { type: 'question' })
  assert.deepEqual(petIntent('How do I update Windows?', 'en'), { type: 'question' })
  assert.match(petIntent('Wie speichere ich einen Clip?', 'de').reply.text, /Replay-Buffer/)
  assert.match(petIntent('Wie kann ich Speicherplatz freigeben?', 'de').reply.text, /Aufräumen/)
  assert.match(petIntent('How can I use the noise gate?', 'en').reply.text, /Audio/)
  assert.deepEqual(petIntent('Gute Nacht Orbit', 'de'), { type: 'sleep' })
  assert.deepEqual(petIntent('Wake up', 'en'), { type: 'wake' })
  assert.deepEqual(petIntent('Öffne ein Portal', 'de'), { type: 'portal' })
})

test('Orbit recognizes natural browser close requests, follow-up names and other local actions', () => {
  for (const request of ['close my browser', 'close browser', 'Could you close the browser window for me please?', 'Schließ meinen Browser', 'Kannst du bitte den Browser schließen?', 'Mach den Browser bitte zu', 'Browser zumachen bitte']) {
    assert.deepEqual(petIntent(request, 'en'), { type: 'close-browser' }, request)
  }
  assert.deepEqual(petIntent('Please close Firefox', 'en'), { type: 'close-browser', browser: 'firefox' })
  assert.deepEqual(petIntent('Beende Google Chrome bitte', 'de'), { type: 'close-browser', browser: 'chrome' })
  for (const request of ['Don’t close browser', 'How do I close my browser?', 'Browser nicht schließen', 'close browser && explorer', 'close C:\\chrome.exe', 'close all apps']) {
    assert.notEqual(petIntent(request, 'en').type, 'close-browser', request)
  }
  const { petBrowserName } = load('src/services/desktopPetIntent.ts')
  assert.equal(petBrowserName('Microsoft Edge, bitte'), 'msedge')
  assert.equal(petBrowserName('also Firefox but not Chrome'), undefined)
  assert.deepEqual(petIntent('Öffne meinen Download-Ordner', 'de'), { type: 'folder', folder: 'downloads' })
  assert.deepEqual(petIntent('What game is running?', 'en'), { type: 'active-game' })
  assert.deepEqual(petIntent('What time is it?', 'en'), { type: 'clock' })
  assert.deepEqual(petIntent('Welches Datum ist heute?', 'de'), { type: 'date' })
  assert.deepEqual(petIntent('Google nach Tom & Jerry bitte', 'de'), { type: 'web-search', query: 'Tom & Jerry' })
  assert.deepEqual(petIntent('Show me a trick', 'en'), { type: 'trick' })
})

test('Orbit recognizes delayed starts, targeted game closes and the Hollow Purple Easter egg', () => {
  for (const text of ['start rocket league in 5 min', 'start Rocket League in 5 minutes', 'Starte Rocket League in fünf Minuten!', 'Kannst du Rocket League in 5 Minuten starten?']) {
    assert.deepEqual(petIntent(text, 'de'), { type: 'game-delay', title: 'rocket league', milliseconds: 300_000 }, text)
  }
  assert.deepEqual(petIntent('Hey Orbit, start Rocket League on Epic in 2:30 please.', 'en'), { type: 'game-delay', title: 'rocket league on epic', milliseconds: 150_000 })
  assert.deepEqual(petIntent('Starte Rocket League in 0,5 Minuten', 'de'), { type: 'game-delay', title: 'rocket league', milliseconds: 30_000 })
  assert.deepEqual(petIntent('Start Rocket League in -5 minutes', 'en'), { type: 'game-delay', title: 'rocket league', milliseconds: undefined })
  assert.deepEqual(petIntent('Start Around the World in 80 Days', 'en'), { type: 'game', title: 'around the world in 80 days' })
  assert.deepEqual(petIntent('Geplanter Spielstart', 'de'), { type: 'game-start-status' })
  assert.deepEqual(petIntent('Cancel scheduled game launch', 'en'), { type: 'game-start-cancel' })
  assert.deepEqual(petIntent('close Rocket League', 'en'), { type: 'close-game', title: 'rocket league' })
  assert.deepEqual(petIntent('Mach Rocket League bitte zu', 'de'), { type: 'close-game', title: 'rocket league' })
  for (const text of ['Don’t close Rocket League', 'close C:\\Games\\RocketLeague.exe', 'close Rocket League & Firefox', 'start Rocket League in 5 min && calc']) {
    assert.equal(petIntent(text, 'en').type, 'question', text)
  }
  for (const text of ['Hollow Purple!', 'Mach Hollow Purple', 'Gojo', 'easteregg']) assert.deepEqual(petIntent(text, 'de'), { type: 'hollow-purple' })
})

test('Orbit handles real local calculations, unit conversion and ordinary Windows tasks', () => {
  assert.equal(petIntent('Berechne 15 % von 80', 'de').reply.text, '12')
  assert.equal(petIntent('What is 5 * (3 + 4) / 2?', 'en').reply.text, '17.5')
  assert.equal(petIntent('Was ist 2,5 × 4?', 'de').reply.text, '10')
  assert.equal(petIntent('Calculate 2^3^2', 'en').reply.text, '512')
  assert.equal(petIntent('1/(1/0)', 'en').reply.pose, 'curious')
  assert.equal(petIntent('Wandle 32 Grad Fahrenheit in Celsius um', 'de').reply.text, '32 °F ≈ 0 °C')
  assert.match(petIntent('Convert 5 km to miles', 'en').reply.text, /5 km ≈ 3\.1068\d+ mi/)
  assert.deepEqual(petIntent('Öffne meine Dokumente', 'de'), { type: 'folder', folder: 'documents' })
  assert.deepEqual(petIntent('Start Notepad', 'en'), { type: 'utility', utility: 'notepad' })
  assert.deepEqual(petIntent('Zeig mir den Taschenrechner', 'de'), { type: 'utility', utility: 'calculator' })
  assert.deepEqual(petIntent('Start a game', 'en'), { type: 'game-choice' })
  assert.deepEqual(petIntent('Another one', 'en'), { type: 'encore' })
})

test('timers understand both languages, replacing a timer prevents its old callback and cancel disarms it', t => {
  const { createPetTimer, petTimerDuration } = load('src/services/desktopPetTimer.ts')
  assert.deepEqual(petIntent('Könntest du einen Timer stellen?', 'de'), { type: 'timer-invalid' })
  assert.deepEqual(petIntent('Stell einen Timer auf 1 Minute und 10 Sekunden', 'de'), { type: 'timer-start', milliseconds: 70000 })
  assert.deepEqual(petIntent('Can you set a 5-minute timer?', 'en'), { type: 'timer-start', milliseconds: 300000 })
  assert.deepEqual(petIntent('Könntest du einen Timer für fünf Minuten stellen?', 'de'), { type: 'timer-start', milliseconds: 300000 })
  assert.deepEqual(petIntent('Timer for 2:30', 'en'), { type: 'timer-start', milliseconds: 150000 })
  assert.deepEqual(petIntent('How much time left?', 'en'), { type: 'timer-status' })
  assert.deepEqual(petIntent('Timer für 25 Stunden', 'de'), { type: 'timer-invalid' })
  assert.equal(petTimerDuration('1 hour and 30 min'), 5400000)
  assert.equal(petTimerDuration('-2 sec'), undefined)
  assert.equal(petTimerDuration('5 min delete files'), undefined)
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let notices = 0
  const timer = createPetTimer(() => notices++)
  assert.equal(timer.start(5000), false)
  t.mock.timers.tick(3000)
  assert.equal(timer.remaining(), 2000)
  assert.equal(timer.start(4000), true)
  t.mock.timers.tick(2000)
  assert.equal(notices, 0)
  t.mock.timers.tick(2000)
  assert.equal(notices, 1)
  timer.start(1000)
  assert.equal(timer.cancel(), true)
  t.mock.timers.tick(5000)
  assert.equal(notices, 1)
})

test('the Windows browser adapter requests a graceful close and never accepts arbitrary process identifiers', { skip: process.platform !== 'win32' }, async () => {
  const calls = []
  const loader = require('./download-loader.cjs')({
    child_process: { execFile(exe, args, options, callback) {
      calls.push({ exe, args, options })
      callback(null, options.env.ECLIPSE_ORBIT_BROWSER ? 'sent:firefox\n' : 'choose:chrome,firefox\n')
    } },
  })
  const { closePetBrowserWindow } = loader('electron/petBrowser.ts')
  assert.deepEqual(await closePetBrowserWindow(), { state: 'choose', browsers: ['chrome', 'firefox'] })
  assert.deepEqual(await closePetBrowserWindow('firefox'), { state: 'sent', browser: 'firefox' })
  assert.deepEqual(await closePetBrowserWindow('explorer'), { state: 'unavailable' })
  assert.equal(calls.length, 2)
  assert.ok(calls[0].exe.toLowerCase().endsWith('powershell.exe'))
  assert.match(calls[0].args.at(-1), /CloseMainWindow\(\)/)
  assert.doesNotMatch(calls[0].args.at(-1), /Stop-Process|\.Kill\(|taskkill/i)
  assert.match(calls[0].args.at(-1), /SessionId/)
})

test('a game close requests only verified candidates for the named title', { skip: process.platform !== 'win32' }, async () => {
  const calls = []
  const loader = require('./download-loader.cjs')({
    child_process: { execFile(exe, args, options, callback) {
      calls.push({ exe, args, options })
      callback(null, 'sent\n')
    } },
  })
  const { closePetGameWindow } = loader('electron/petGameWindow.ts')
  const snapshot = { scannedAt: Date.now(), games: [
    { name: 'Rocket League®', exe: 'RocketLeague.exe', pids: [205, 305] },
    { name: 'Counter-Strike 2', exe: 'cs2.exe', pids: [410] },
  ] }
  assert.deepEqual(await closePetGameWindow('rocket league', snapshot), { state: 'sent', name: 'Rocket League®' })
  assert.deepEqual(await closePetGameWindow('fortnite', snapshot), { state: 'missing' })
  assert.equal(calls.length, 1)
  const { args, options } = calls[0]
  assert.deepEqual(JSON.parse(options.env.ECLIPSE_ORBIT_GAME_WINDOWS), [{ processName: 'RocketLeague', pids: [205, 305] }])
  assert.equal(options.env.ECLIPSE_ORBIT_GAME_SCAN, String(snapshot.scannedAt))
  assert.match(args.at(-1), /SessionId[\s\S]+StartTime[\s\S]+CloseMainWindow\(\)/)
  assert.doesNotMatch(args.at(-1), /Stop-Process|\.Kill\(|taskkill/i)
})

test('native hover stays engaged across the gap while transparent space stays click-through', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 }
  const pet = petDock(area, petSize)
  const { bounds, layout } = layoutPetSurface(pet, area, 'reply')
  const body = { x: pet.x + 55, y: pet.y + 60 }
  const gap = { x: body.x, y: pet.y + 135 }
  const composer = { x: body.x, y: bounds.y + layout.composerY + 12 }
  assert.deepEqual(petHitTest(body, bounds, layout, 'pet'), { pet: true, interactive: true, nearby: true })
  assert.deepEqual(petHitTest(gap, bounds, layout, 'compose'), { pet: false, interactive: false, nearby: true })
  assert.deepEqual(petHitTest(composer, bounds, layout, 'compose'), { pet: false, interactive: true, nearby: true })
  assert.deepEqual(petHitTest(composer, bounds, layout, 'pet'), { pet: false, interactive: false, nearby: false })
})

test('inline chat preserves the pet location, places the compose row underneath when it fits and stays on-screen', () => {
  const area = { x: -1440, y: -160, width: 1440, height: 890 }
  const dock = petDock(area, petSize)
  for (const point of [dock, { x: area.x, y: area.y }, { x: area.x + 50, y: area.y + area.height - petSize.height }]) {
    for (const kind of ['compose', 'reply']) {
      const { bounds, layout } = layoutPetSurface(point, area, kind)
      assert.deepEqual({ x: bounds.x + layout.petX, y: bounds.y + layout.petY }, point)
      assert.ok(bounds.x >= area.x && bounds.y >= area.y)
      assert.ok(bounds.x + bounds.width <= area.x + area.width)
      assert.ok(bounds.y + bounds.height <= area.y + area.height)
      const below = layout.composerY >= layout.petY + petSize.height
      assert.equal(below, point.y + petSize.height + 42 <= area.y + area.height)
    }
  }
})

test('Orbit tracks the cursor in screen coordinates and a portal lands in a valid work area', () => {
  assert.deepEqual(petLookAt({ x: -500, y: 58 }, { x: 0, y: 0 }), { x: -1, y: 0 })
  assert.deepEqual(petLookAt({ x: 64, y: -200 }, { x: 0, y: 0 }), { x: 0, y: -1 })
  assert.deepEqual(petLookAt({ x: 64, y: 58 }, { x: 0, y: 0 }), { x: 0, y: 0 })
  const left = { x: -1920, y: 0, width: 1920, height: 1040 }
  const right = { x: 0, y: 0, width: 1920, height: 1040 }
  const current = { id: 1, bounds: right, workArea: right }
  const second = { id: 2, bounds: left, workArea: left }
  const origin = { x: 200, y: 300 }
  const destination = nextPortalDestination([current, second], current, origin, () => .2)
  assert.deepEqual(fitPet(destination, left, petSize), destination)
  const only = nextPortalDestination([current], current, { x: 24, y: 26 }, () => 0)
  assert.ok(Math.hypot(only.x - 24, only.y - 26) >= 155)
})

test('Orbit resolves the requested game by title and requires disambiguation for conflicting shortcuts', () => {
  const rocket = { name: 'Rocket League®', target: 'steam://rungameid/252950' }
  const epic = { name: 'Rocket League', target: 'com.epicgames.launcher://apps/Sugar?action=launch' }
  const command = petIntent('starte rocketed league', 'de')
  assert.deepEqual(findPetGame(command.title, [rocket]), rocket)
  assert.deepEqual(findPetGame('Rocket League', [rocket, rocket]), rocket)
  assert.equal(findPetGame('rocket', [rocket]), undefined)
  assert.equal(findPetGame('rocket league', [rocket, epic]), undefined)
  assert.deepEqual(findPetGame('rocket league über steam', [rocket, epic]), rocket)
})

test('walking uses a real shared monitor edge and disconnected display geometry gets a safe arrival', () => {
  const size = { width: 128, height: 138 }
  const a = { id: 1, bounds: { x: 0, y: 0, width: 1600, height: 900 }, workArea: { x: 0, y: 0, width: 1600, height: 860 } }
  const b = { id: 2, bounds: { x: -1280, y: -160, width: 1280, height: 900 }, workArea: { x: -1280, y: -160, width: 1280, height: 860 } }
  const route = planPetRoute(a, b, { x: 530, y: 700 }, size, () => .5)
  assert.equal(route.jump, false)
  assert.deepEqual(route.points, [{ x: 0, y: 562 }, { x: -128, y: 562 }, { x: -213, y: 562 }])
  const above = { ...b, bounds: { ...b.bounds, x: 0, y: -900 }, workArea: { ...b.workArea, x: 0, y: -900 } }
  assert.equal(planPetRoute(a, above, { x: 530, y: 700 }, size, () => .5).jump, false)
  const separated = { ...above, bounds: { ...above.bounds, y: -1040 }, workArea: { ...above.workArea, y: -1040 } }
  const jump = planPetRoute(a, separated, { x: 530, y: 700 }, size, () => .5)
  assert.equal(jump.jump, true)
  assert.deepEqual(fitPet(jump.points[0], separated.workArea, size), jump.points[0])
})

test('general answers stay on localhost, exclude cloud models and unload the chosen local model afterwards', async t => {
  const calls = []
  t.mock.method(global, 'fetch', async (url, options) => {
    calls.push({ url, options })
    if (url.endsWith('/api/tags')) return Response.json({ models: [
      { name: 'remote:cloud', size: 10 }, { name: 'embedding', size: 20 }, { name: 'local-large', size: 4500 }, { name: 'local-small', size: 1500 },
    ] })
    return Response.json({ response: 'Eine lokale Antwort.', thinking: 'private intermediate text' })
  })
  const { askLocalPetModel } = load('electron/petLocalAnswers.ts')
  assert.equal(await askLocalPetModel('Eine Frage', 'de', new AbortController().signal), 'Eine lokale Antwort.')
  assert.deepEqual(calls.map(item => item.url), ['http://127.0.0.1:11434/api/tags', 'http://127.0.0.1:11434/api/generate'])
  assert.equal(calls[1].options.redirect, 'error')
  assert.equal(JSON.parse(calls[1].options.body).model, 'local-small')
  assert.equal(JSON.parse(calls[1].options.body).keep_alive, 0)
})
