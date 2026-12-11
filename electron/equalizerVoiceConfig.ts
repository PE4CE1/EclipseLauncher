import { TextDecoder } from 'node:util'
import { voiceEffectPresets, type VoiceEffect } from '../src/types/voiceEffects'

const begin = '# Begin Eclipse Voice Changer'
const end = '# End Eclipse Voice Changer'
const guid = '\\{[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\\}'
const capturePrefix = '{0.0.1.00000000}.'
const captureId = new RegExp(`^wasapi:${capturePrefix.replace(/[.{}]/g, '\\$&')}(${guid})$`, 'i')
const managedBlock = new RegExp(`\\r?\\n${begin}\\r?\\nDevice: (${guid})\\r?\\nStage: capture\\r?\\nChannel: ALL\\r?\\nVSTPlugin: Library "([^"\\r\\n]+)" Preset (0(?:\\.25|\\.5)?|1)\\r?\\n${end}\\r?\\n`, 'i')
const effectsByParameter = new Map<number, VoiceEffect>(Object.entries(voiceEffectPresets).map(([effect, parameter]) => [parameter, effect as VoiceEffect]))

export function captureEndpointGuid(deviceId: string) {
  return captureId.exec(deviceId)?.[1].toLowerCase()
}

export class VoiceConfigConflict extends Error {}

function findManagedBlock(config: string) {
  const match = managedBlock.exec(config)
  const before = match ? config.slice(0, match.index) : config
  const after = match ? config.slice(match.index + match[0].length) : ''
  if ([before, after].some(part => part.includes(begin) || part.includes(end))) throw new VoiceConfigConflict()
  return { match, before, after }
}

export function readVoiceConfig(config: string): { effect: VoiceEffect; deviceId?: string; library?: string } {
  const { match } = findManagedBlock(config)
  if (!match) return { effect: 'original', deviceId: undefined }
  const effect = effectsByParameter.get(Number(match[3]))
  if (!effect) throw new VoiceConfigConflict()
  return { effect, deviceId: `wasapi:${capturePrefix}${match[1].toLowerCase()}`, library: match[2] }
}

export function updateVoiceConfig(config: string, effect: VoiceEffect, deviceId: string, library: string) {
  const { before, after } = findManagedBlock(config)
  if (effect === 'original') return before + after
  const endpoint = captureEndpointGuid(deviceId)
  if (!endpoint || !library || /["\r\n\0]/.test(library) || after.trim()) throw new VoiceConfigConflict()
  const eol = config.includes('\r\n') ? '\r\n' : '\n'
  const block = [begin, `Device: ${endpoint}`, 'Stage: capture', 'Channel: ALL',
    `VSTPlugin: Library "${library}" Preset ${voiceEffectPresets[effect]}`, end, '']
  return before + eol + block.join(eol) + after
}

export function decodeEqualizerConfig(bytes: Buffer) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  try {
    const config = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes)
    if (config.includes('\0')) throw new VoiceConfigConflict()
    return { config, encode: (text: string) => {
      const output = Buffer.from(text, encoding === 'utf-8' ? 'utf8' : 'utf16le')
      return encoding === 'utf-16be' ? output.swap16() : output
    } }
  } catch {
    throw new VoiceConfigConflict()
  }
}
