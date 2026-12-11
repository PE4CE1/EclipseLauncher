const { app, desktopCapturer, nativeImage, screen, shell } = require('electron')
const { spawn } = require('node:child_process')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

app.setPath('userData', process.env.ECLIPSE_SMOKE_TEMP)
app.setPath('sessionData', process.env.ECLIPSE_SMOKE_TEMP)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

async function captureWindow() {
  // Use a separate process so Chromium can enumerate it as an external window.
  const title = `Eclipse screenshot fixture ${process.pid}`
  const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Name FixtureWindow -Namespace Screenshot -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr window, int command);'
$form = New-Object Windows.Forms.Form
$form.Text = '${title}'
$form.Width = 510
$form.Height = 320
$form.BackColor = [System.Drawing.Color]::DarkMagenta
$label = New-Object Windows.Forms.Label
$label.Text = 'Eclipse isolated screenshot test'
$label.AutoSize = $true
$label.ForeColor = [System.Drawing.Color]::White
$label.Left = 35
$label.Top = 35
$form.Controls.Add($label)
$ready = New-Object Windows.Forms.Timer
$ready.Interval = 350
$ready.Add_Tick({ $ready.Stop(); $null = [Screenshot.FixtureWindow]::ShowWindow($form.Handle, 4); [Console]::WriteLine($form.Handle.ToInt64()) })
$ready.Start()
$exitTimer = New-Object Windows.Forms.Timer
$exitTimer.Interval = 8500
$exitTimer.Add_Tick({ $form.Close() })
$exitTimer.Start()
[Windows.Forms.Application]::Run($form)
`
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const child = spawn(shell, ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true })
  let output = '', failure
  child.stdout.on('data', chunk => { output += chunk.toString() })
  child.on('error', error => { failure = error })
  try {
    for (let attempt = 0; attempt < 40 && !/^\s*\d+\s*$/.test(output); attempt++) {
      if (failure) throw failure
      await wait(100)
    }
    assert.match(output, /^\s*\d+\s*$/, 'Fixture did not expose its window handle')
    const handle = output.trim()
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
    const source = sources.find(item => item.name === title || item.id.split(':')[1] === handle)
    assert.ok(source, `The external fixture window was not enumerated (${sources.length} sources)`)
    const { createScreenshotLibrary } = require('./download-loader.cjs')({
      electron: { app: { getAppPath: () => path.resolve(__dirname, '..') }, desktopCapturer, screen, shell },
    })('electron/screenshots.ts')
    const library = createScreenshotLibrary(() => app.getPath('userData'), () => source.id)
    const result = await library.capture()
    assert.equal(result.success, true, JSON.stringify(result))
    assert.deepEqual(await library.list(), [result.screenshot])
    const png = fs.readFileSync(path.join(app.getPath('userData'), 'Screenshots', result.screenshot.id))
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
    const image = nativeImage.createFromBuffer(png)
    assert.ok(image.getSize().width > 350 && image.getSize().width < 560, 'The window screenshot was unnecessarily upscaled')
    const pixels = image.toBitmap()
    assert.ok(pixels.some((byte, index) => index % 4 === 0 && byte > 90 && pixels[index + 1] < 70 && pixels[index + 2] > 90), 'The PNG did not show the fixture background')
    console.log(`PASS Native Windows screenshot saved and listed (${image.getSize().width} × ${image.getSize().height})`)
  } finally { if (child.exitCode === null && child.pid) child.kill() }
}

app.whenReady().then(async () => { await captureWindow(); app.exit(0) }).catch(error => { console.error(error); app.exit(1) })
