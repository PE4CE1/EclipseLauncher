import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useClipStore } from '../store/clipStore'
import { useGameStore } from '../store/gameStore'
import { sendAppNotification } from './notificationService'

const screenshotKey = ['eclipse-screenshots'] as const

export function useScreenshots(enabled = true) {
  const savePath = useClipStore(state => state.settings.savePath)
  return useQuery({ queryKey: [...screenshotKey, savePath], queryFn: () => window.electronAPI?.listScreenshots?.() ?? [], enabled, staleTime: 0, retry: false })
}

export function useScreenshotNotifications() {
  const queryClient = useQueryClient()
  useEffect(() => window.electronAPI?.onScreenshotResult?.(result => {
    if (result.success) void queryClient.invalidateQueries({ queryKey: screenshotKey })
    if (!document.hasFocus() || (!result.success && result.error === 'busy')) return
    const de = useGameStore.getState().settings.language === 'de'
    const title = result.success ? (de ? 'Screenshot gespeichert' : 'Screenshot saved') : (de ? 'Screenshot fehlgeschlagen' : 'Screenshot failed')
    let body = ''
    if (!result.success) body = result.error === 'storage-failed'
      ? (de ? 'Prüfe den Speicherordner in den Clip-Einstellungen.' : 'Check the save folder in Clip settings.')
      : (de ? 'Die Aufnahmequelle ist momentan nicht verfügbar.' : 'The capture source is currently unavailable.')
    void sendAppNotification({ title, body, type: result.success ? 'success' : 'error', playSound: false })
  }), [queryClient])
}
