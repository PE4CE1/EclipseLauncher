export const CLIP_OUTRO_ASSET = 'clip-outro.mp4'
export const CLIP_OUTRO_DURATION = 2
export const CLIP_OUTRO_BACKGROUND = '#111114'
export const CLIP_WATERMARK_ASSET = 'clip-eclipse-outline.png'
export const CLIP_WATERMARK_SIZE = .075
export const CLIP_WATERMARK_MARGIN = .025
export const CLIP_WATERMARK_OPACITY = .84

export interface ClipBranding {
  watermark?: 'left' | 'right'
  outro?: boolean
}

export function validClipBranding(options: ClipBranding) {
  return (options.watermark === undefined || options.watermark === 'left' || options.watermark === 'right')
    && (options.outro === undefined || typeof options.outro === 'boolean')
}
