const path = require('node:path')
const { spawnSync } = require('node:child_process')

function buildUpdateInstaller() {
  if (process.platform !== 'win32') throw new Error('The Eclipse update window must be built on Windows.')
  const root = path.resolve(__dirname, '..', 'electron', 'native')
  const compiler = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const result = spawnSync(compiler, [
    '/nologo', '/optimize+', '/target:winexe', '/platform:anycpu', '/codepage:65001',
    '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll',
    `/out:${path.join(root, 'EclipseUpdate.exe')}`, path.join(root, 'EclipseUpdate.cs'),
  ], { windowsHide: true, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('Failed to build the Eclipse update window.')
}

module.exports = context => { if (context.electronPlatformName === 'win32') buildUpdateInstaller() }
if (require.main === module) buildUpdateInstaller()
