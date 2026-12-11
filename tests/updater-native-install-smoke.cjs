const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

const root = path.resolve(__dirname, '..')
const { version } = require('../package.json')
const targetName = 'EclipseUpdateFixture.exe'
const compiler = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')

async function handoff(folder, installer, sha512) {
  process.resourcesPath = path.join(folder, 'installer-resources')
  const launcher = path.join(folder, 'installed', targetName)
  const app = { getPath: name => name === 'exe' ? launcher : path.join(folder, 'profile') }
  const { launchWindowsUpdate, InvalidUpdateInstallerError } = require('./download-loader.cjs')({ electron: { app } })('electron/windowsUpdateInstaller.ts')
  try {
    await launchWindowsUpdate({ file: installer, version, sha512, requiresElevation: false }, 'de')
    // A successful handoff alone must never replace an in-use application.
    await delay(350)
    assert.equal(fs.existsSync(path.join(folder, 'installed', 'resources', 'app.asar')), false)
    process.stdout.write('committed')
  } catch (error) {
    if (!(error instanceof InvalidUpdateInstallerError)) throw error
    process.stdout.write('invalid')
  }
}

async function smoke(nsis) {
  assert.ok(nsis && fs.existsSync(nsis), 'Pass the local path to makensis.exe')
  const output = path.join(root, '.cache', 'update-design')
  fs.mkdirSync(output, { recursive: true })
  const folder = fs.mkdtempSync(path.join(output, 'native-fixture-'))
  const native = path.join(root, 'electron', 'native', 'EclipseUpdate.cs')
  const helper = path.join(folder, 'installer-resources', 'app.asar.unpacked', 'electron', 'native', 'EclipseUpdate.exe')
  const installer = path.join(folder, 'fixture-setup.exe')
  const setup = path.join(folder, 'fixture.nsi')
  const installed = path.join(folder, 'installed')
  const updated = path.join(folder, 'updated')
  for (const directory of [path.dirname(helper), installed, updated]) fs.mkdirSync(directory, { recursive: true })

  const run = (file, args) => execFileSync(file, args, { cwd: folder, windowsHide: true, encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] })
  const launcher = (directory, number) => {
    const source = path.join(directory, 'app.cs')
    fs.writeFileSync(source, `using System; using System.IO; using System.Reflection;
[assembly: AssemblyFileVersion("${number}.0")]
class Fixture { static void Main(string[] args) {
  File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "restart.txt"), String.Join(" ", args));
} }`)
    run(compiler, ['/nologo', '/target:winexe', `/out:${path.join(directory, targetName)}`, source])
  }
  launcher(installed, '2.0.3')
  launcher(updated, version)
  fs.writeFileSync(path.join(updated, 'app.asar'), 'update smoke test')
  fs.writeFileSync(setup, `Unicode true
Name "Eclipse Updater Smoke Test"
OutFile "fixture-setup.exe"
RequestExecutionLevel user
InstallDir "${installed}"
!include "FileFunc.nsh"
Section
  IfSilent silent
    SetErrorLevel 4
    Quit
  silent:
  \${GetParameters} $0
  \${GetOptions} $0 "--updated" $1
  IfErrors 0 +3
    SetErrorLevel 5
    Quit
  SetOutPath "$INSTDIR"
  File "updated\\${targetName}"
  SetOutPath "$INSTDIR\\resources"
  File "updated\\app.asar"
SectionEnd
`)
  run(nsis, ['/V2', setup])

  // The same native install code runs without showing a window on the desktop.
  const harness = path.join(folder, 'harness.cs')
  fs.writeFileSync(harness, `using System; using System.Drawing; using System.Windows.Forms;
class Harness { [STAThread] static void Main(string[] a) {
  var update = new UpdateInstall(a[0], Int32.Parse(a[1]), a[2], a[3], a[4], new Version(a[5]), false);
  if (a[7] == "preview") {
    Application.EnableVisualStyles();
    using (var window = new UpdateWindow(update, a[6] == "de"))
    using (var bitmap = new Bitmap(window.Width, window.Height)) {
      window.DrawToBitmap(bitmap, window.ClientRectangle);
      var expectedHeading = a[6] == "de" ? "Eclipse wird aktualisiert" : "Updating Eclipse";
      var expectedStage = a[6] == "de" ? "Wird vorbereitet …" : "Preparing…";
      bool hasHeading = false, hasStage = false;
      foreach (Control child in window.Controls)
        if (child is Label || child is UpdateBar) {
          if (child.Text == expectedHeading) hasHeading = true;
          if (child.Text == expectedStage) hasStage = true;
          child.DrawToBitmap(bitmap, child.Bounds);
        }
      if (!hasHeading || !hasStage) throw new InvalidOperationException("Missing localized update text");
      using (var rounded = new Bitmap(bitmap.Width, bitmap.Height))
      using (var graphics = Graphics.FromImage(rounded))
      using (var texture = new TextureBrush(bitmap))
      using (var outline = UpdateBar.Round(window.ClientRectangle, window.CornerRadius)) {
        graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        graphics.FillPath(texture, outline);
        rounded.Save(a[0]);
      }
    }
  } else if (update.Run(() => {})) update.Restart(true);
} }`)
  run(compiler, ['/nologo', '/target:winexe', '/main:Harness', '/codepage:65001', '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll', `/out:${helper}`, native, harness])
  const invalidHash = Buffer.alloc(64).toString('base64')
  const verify = digest => run(process.execPath, [__filename, 'handoff', folder, installer, digest]).trim()
  assert.equal(verify(invalidHash), 'invalid')
  assert.equal(fs.existsSync(path.join(installed, 'restart.txt')), false)
  assert.equal(fs.existsSync(path.join(installed, 'resources', 'app.asar')), false)

  const digest = createHash('sha512').update(fs.readFileSync(installer)).digest('base64')
  const restarted = path.join(installed, 'restart.txt')
  const archive = path.join(installed, 'resources', 'app.asar')
  assert.equal(verify(digest), 'committed')
  const deadline = Date.now() + 12000
  while (!fs.existsSync(restarted) && Date.now() < deadline) await delay(100)
  assert.equal(fs.readFileSync(restarted, 'utf8'), '--updated')
  assert.equal(fs.readFileSync(archive, 'utf8'), 'update smoke test')
  for (const language of ['de', 'en']) {
    run(helper, [path.join(output, `update-installing-${language}.png`), String(process.pid), path.join(installed, targetName), installer, digest, version, language, 'preview'])
  }
  console.log('Verified checksum rejection, install after process exit, silent NSIS flags and restart of the updated installation')
}

const action = process.argv[2] === 'handoff' ? handoff(...process.argv.slice(3)) : smoke(process.argv[2])
action.catch(error => { console.error(error); process.exitCode = 1 })
