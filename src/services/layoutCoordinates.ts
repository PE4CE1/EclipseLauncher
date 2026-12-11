// DOM rects and pointer events use viewport pixels even when CSS zoom scales layout.
export function layoutViewport() {
  const scale = Number(getComputedStyle(document.documentElement).zoom) || 1
  return { scale, width: window.innerWidth / scale, height: window.innerHeight / scale }
}

export function layoutRect(element: Element, scale: number) {
  const rect = element.getBoundingClientRect()
  return new DOMRect(rect.x / scale, rect.y / scale, rect.width / scale, rect.height / scale)
}
