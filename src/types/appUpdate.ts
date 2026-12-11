export type AppUpdateState =
  | { status: 'idle' | 'checking' | 'current' }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'ready'; version: string; issue?: 'busy' | 'install' }
  | { status: 'installing'; version: string }
  | { status: 'error'; step: 'check' | 'download' }

export type AppUpdateResult =
  | { success: true }
  | { success: false; reason: 'unsupported' | 'unavailable' | 'busy' | 'check' | 'download' | 'install' }
