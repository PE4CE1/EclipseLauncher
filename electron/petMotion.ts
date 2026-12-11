import type { Point, Rectangle, Size } from 'electron'
import type { PetLayout, PetLook, PetSurface } from '../src/types/desktopPet'

export interface PetDisplay { id: number; bounds: Rectangle; workArea: Rectangle }
export interface PetRoute { points: Point[]; jump: boolean }
const clamp = (value: number, low: number, high: number) => Math.round(Math.max(low, Math.min(high, value)))
export const petSize = { width: 128, height: 138 }
const inlineWidth = 258, composerHeight = 42, replyHeightLimit = 116, gap = 3

export function petHitTest(point: Point, bounds: Rectangle, layout: PetLayout, surface: PetSurface) {
  const x = point.x - bounds.x, y = point.y - bounds.y
  const pet = x >= layout.petX + 12 && x < layout.petX + 116 && y >= layout.petY + 24 && y < layout.petY + 130
  const chat = surface === 'compose' || surface === 'reply'
  const composer = chat && y >= layout.composerY + 1 && y < layout.composerY + 40
  const reply = surface === 'reply' && y >= layout.replyY && y < layout.replyY + layout.replyHeight
  const insideControls = x >= 4 && x < bounds.width - 4 && (composer || reply)
  const bridge = chat && y >= Math.min(layout.petY + 24, layout.composerY, surface === 'reply' ? layout.replyY : Infinity)
    && y < Math.max(layout.petY + 130, layout.composerY + 42, surface === 'reply' ? layout.replyY + layout.replyHeight : 0)
    && x >= 4 && x < bounds.width - 4
  return { pet, interactive: pet || insideControls, nearby: pet || insideControls || bridge }
}

export function fitPet(point: Point, area: Rectangle, size: Size): Point {
  return {
    x: clamp(point.x, area.x, area.x + area.width - size.width),
    y: clamp(point.y, area.y, area.y + area.height - size.height),
  }
}

export function petDock(area: Rectangle, size: Size): Point {
  return fitPet({ x: area.x + area.width - size.width - 24, y: area.y + area.height - size.height - composerHeight - 8 }, area, size)
}

export function layoutPetSurface(point: Point, area: Rectangle, surface: PetSurface): { bounds: Rectangle; layout: PetLayout } {
  const pet = fitPet(point, area, petSize)
  if (surface === 'pet') return { bounds: { ...pet, ...petSize }, layout: { petX: 0, petY: 0, composerY: 0, replyY: 0, replyHeight: 0 } }
  const width = Math.min(inlineWidth, area.width)
  const x = clamp(pet.x + (petSize.width - width) / 2, area.x, area.x + area.width - width)
  const above = pet.y - area.y, below = area.y + area.height - (pet.y + petSize.height)
  const composeBelow = below >= composerHeight || below >= above
  const compose = composeBelow ? pet.y + petSize.height : pet.y - composerHeight
  const replyBelow = composeBelow ? above < 50 && below > composerHeight + above : below >= 50 || above < composerHeight + below
  const remaining = replyBelow ? below - (composeBelow ? composerHeight : 0) : above - (composeBelow ? 0 : composerHeight)
  const replyHeight = surface === 'reply' ? Math.max(0, Math.min(replyHeightLimit, remaining - gap)) : 0
  const reply = replyHeight ? replyBelow
    ? pet.y + petSize.height + (composeBelow ? composerHeight : 0) + gap
    : pet.y - (composeBelow ? 0 : composerHeight) - gap - replyHeight : pet.y
  const y = Math.min(pet.y, compose, reply)
  const bottom = Math.max(pet.y + petSize.height, compose + composerHeight, reply + replyHeight)
  return { bounds: { x, y, width, height: bottom - y }, layout: { petX: pet.x - x, petY: pet.y - y, composerY: compose - y, replyY: reply - y, replyHeight } }
}

export function petLookAt(pointer: Point, pet: Point): PetLook {
  const dx = pointer.x - pet.x - petSize.width / 2, dy = pointer.y - pet.y - 58
  const distance = Math.max(40, Math.hypot(dx, dy))
  return { x: Math.round(dx / distance * 10) / 10, y: Math.round(dy / distance * 10) / 10 }
}

export function nextPortalDestination(displays: PetDisplay[], current: PetDisplay, origin: Point, random = Math.random): Point {
  const available = displays.filter(display => display.id !== current.id)
  const target = available.length && random() < .65 ? available[Math.floor(random() * available.length)] : current
  const area = target.workArea
  const point = fitPet({ x: area.x + 24 + random() * Math.max(0, area.width - petSize.width - 48), y: area.y + 26 + random() * Math.max(0, area.height - petSize.height - 100) }, area, petSize)
  if (Math.hypot(point.x - origin.x, point.y - origin.y) < 155) {
    return fitPet({ x: origin.x < area.x + area.width / 2 ? area.x + area.width - petSize.width - 24 : area.x + 24, y: point.y }, area, petSize)
  }
  return point
}

export function planPetRoute(current: PetDisplay, destination: PetDisplay, start: Point, size: Size, random = Math.random): PetRoute {
  const a = current.workArea, b = destination.workArea
  const stride = (random() < .5 ? -1 : 1) * (125 + random() * 155)
  if (current.id === destination.id) {
    let end = fitPet({ x: start.x + stride, y: start.y + (random() - .5) * 90 }, a, size)
    if (Math.abs(end.x - start.x) < 45) end = fitPet({ x: start.x - stride, y: end.y }, a, size)
    return { points: [end], jump: false }
  }

  const aa = current.bounds, bb = destination.bounds, sizeX = size.width, sizeY = size.height
  const forwardX = aa.x + aa.width === bb.x, backwardX = bb.x + bb.width === aa.x
  const minY = Math.max(a.y, b.y), maxY = Math.min(a.y + a.height, b.y + b.height) - sizeY
  if ((forwardX || backwardX) && maxY >= minY) {
    const y = clamp(start.y, minY, maxY)
    const exit = { x: forwardX ? a.x + a.width - sizeX : a.x, y }
    const entry = { x: forwardX ? b.x : b.x + b.width - sizeX, y }
    const end = fitPet({ x: entry.x + (forwardX ? 1 : -1) * 85, y }, b, size)
    return { points: [exit, entry, end], jump: false }
  }
  const forwardY = aa.y + aa.height === bb.y, backwardY = bb.y + bb.height === aa.y
  const minX = Math.max(a.x, b.x), maxX = Math.min(a.x + a.width, b.x + b.width) - sizeX
  if ((forwardY || backwardY) && maxX >= minX) {
    const x = clamp(start.x, minX, maxX)
    const exit = { x, y: forwardY ? a.y + a.height - sizeY : a.y }
    const entry = { x, y: forwardY ? b.y : b.y + b.height - sizeY }
    const end = fitPet({ x: x + 65, y: entry.y + (forwardY ? 1 : -1) * 85 }, b, size)
    return { points: [exit, entry, end], jump: false }
  }

  return { points: [petDock(b, size)], jump: true }
}
