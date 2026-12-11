import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { DesktopPetAPI, PetLayout, PetLook, PetMotion, PetPreferences } from '../src/types/desktopPet'

function on<T>(channel: string, listener: (value: T) => void) {
  const callback = (_event: IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, callback)
  return () => ipcRenderer.removeListener(channel, callback)
}

contextBridge.exposeInMainWorld('orbit', {
  preferences: () => ipcRenderer.invoke('pet:preferences'),
  ask: text => ipcRenderer.invoke('pet:ask', text),
  search: text => ipcRenderer.invoke('pet:search', text),
  surface: surface => ipcRenderer.invoke('pet:surface', surface),
  beginGrab: () => ipcRenderer.send('pet:grab-start'),
  endGrab: () => ipcRenderer.invoke('pet:grab-end'),
  dock: () => ipcRenderer.invoke('pet:dock'),
  rest: sleeping => ipcRenderer.send('pet:rest', sleeping),
  dismissHover: () => ipcRenderer.send('pet:dismiss-hover'),
  reduceMotion: reduced => ipcRenderer.send('pet:reduce-motion', reduced),
  onPreferences: listener => on<PetPreferences>('pet:preferences-changed', listener),
  onMotion: listener => on<PetMotion>('pet:motion', listener),
  onNotice: listener => on<string>('pet:notice', listener),
  onLook: listener => on<PetLook>('pet:look', listener),
  onLayout: listener => on<PetLayout>('pet:layout', listener),
  onHover: listener => on<boolean>('pet:hover-changed', listener),
} satisfies DesktopPetAPI)
