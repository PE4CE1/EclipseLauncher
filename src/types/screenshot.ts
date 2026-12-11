export const DEFAULT_SCREENSHOT_HOTKEY = 'Ctrl+Shift+F12'

export interface EclipseScreenshot {
  id: string
  createdAt: number
  imageUrl: string
}

export type ScreenshotFailure = 'busy' | 'source-unavailable' | 'capture-failed' | 'storage-failed'
export type ScreenshotResult = { success: true; screenshot: EclipseScreenshot } | { success: false; error: ScreenshotFailure }
