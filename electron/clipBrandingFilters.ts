import { CLIP_OUTRO_BACKGROUND, CLIP_OUTRO_DURATION, CLIP_WATERMARK_MARGIN, CLIP_WATERMARK_OPACITY, CLIP_WATERMARK_SIZE } from '../src/services/clipBranding'

export interface ClipBrandingFiles {
  watermark?: { file: string; position: 'left' | 'right' }
  outro?: string
}

export function clipBrandingFilters(branding: ClipBrandingFiles | undefined, width: number, height: number, fps: number, duration: number) {
  const inputs: string[] = [], filters: string[] = []
  const edge = Math.min(width, height)
  let video = 'picture', index = 1
  if (branding?.watermark) {
    const size = Math.max(2, Math.round(edge * CLIP_WATERMARK_SIZE / 2) * 2)
    const margin = Math.round(edge * CLIP_WATERMARK_MARGIN)
    const x = branding.watermark.position === 'left' ? margin : width - size - margin
    inputs.push('-i', branding.watermark.file)
    filters.push(`[${index++}:v:0]scale=${size}:${size},format=rgba,colorchannelmixer=aa=${CLIP_WATERMARK_OPACITY}[mark]`,
      `[${video}][mark]overlay=x=${x}:y=${height-size-margin}:eof_action=repeat:repeatlast=1[marked]`)
    video = 'marked'
  }
  if (branding?.outro) {
    inputs.push('-i', branding.outro)
    const background = CLIP_OUTRO_BACKGROUND.replace('#', '0x')
    filters.push(
      `[${video}]fps=${fps},tpad=stop_mode=clone:stop_duration=${duration},trim=duration=${duration},format=yuv420p,setsar=1[content]`,
      `[${index}:v:0]trim=duration=${CLIP_OUTRO_DURATION},setpts=PTS-STARTPTS,fps=${fps},scale=${edge}:${edge},pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:${background},format=yuv420p,setsar=1[endcard]`,
      '[content][endcard]concat=n=2:v=1:a=0[branded]',
    )
    video = 'branded'
  }
  return { inputs, filters, video }
}
