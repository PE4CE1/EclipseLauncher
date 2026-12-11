let active = 0, switching = false, discordModBusy = false
const discordModChannels = new Set([
  'equicord:install', 'equicord:repair', 'equicord:uninstall',
  'vencord:install', 'vencord:repair', 'vencord:uninstall',
  'openasar:install', 'openasar:uninstall',
])
const protectedChannels = new Set([
  'clips:save', 'clips:export', 'clips:optimize', 'clips:save-draft', 'clips:update-meta', 'clips:set-protected', 'clips:delete', 'clips:copy-file', 'clips:save-settings', 'settings:set',
  'http-download:start', 'http-download:resume', 'torrent:start', 'torrent:resume',
  'wrapped:export-card',
  'wallpaper:import', 'wallpaper:apply', 'wallpaper:apply-live', 'wallpaper:live-favorite', 'wallpaper:stop',
  'wallpaper:live-download', 'wallpaper:delete-live-download',
  'wallpaper:performance',
  ...discordModChannels,
])

export function runProtectedOperation(channel: string, operation: () => unknown): unknown {
  if (!protectedChannels.has(channel)) return operation()
  if (switching) throw new Error('Eclipse is restarting. Please wait.')
  const changesDiscord = discordModChannels.has(channel)
  if (changesDiscord && discordModBusy) return { success: false, error: 'busy' }
  if (changesDiscord) discordModBusy = true
  active++
  const release = () => {
    active--
    if (changesDiscord) discordModBusy = false
  }
  try { return Promise.resolve(operation()).finally(release) }
  catch (error) { release(); throw error }
}
export function beginModeSwitch(): boolean {
  if (switching || active) return false
  switching = true
  return true
}
export function cancelModeSwitch(): void { switching = false }
