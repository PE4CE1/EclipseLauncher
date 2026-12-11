export type EquicordAction = 'install' | 'repair' | 'uninstall'

export interface EquicordStatus {
  state: 'unsupported' | 'discord-missing' | 'available' | 'installed' | 'conflict'
  branch?: 'stable' | 'canary' | 'ptb'
  conflict?: 'vencord' | 'openasar' | 'other'
}

export type EquicordError = 'busy' | 'invalid-state' | 'installer-download' | 'installer-failed' | 'discord-changed'
export type EquicordResult = { success: true } | { success: false; error: EquicordError }
