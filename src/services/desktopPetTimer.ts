const units: Record<string, number> = {
  h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, stunde: 3600, stunden: 3600, std: 3600,
  m: 60, min: 60, mins: 60, minute: 60, minutes: 60, minuten: 60,
  s: 1, sec: 1, secs: 1, second: 1, seconds: 1, sek: 1, sekunde: 1, sekunden: 1,
}
const quantities: Record<string, number> = {
  a: 1, an: 1, one: 1, ein: 1, eine: 1, einer: 1, eins: 1, two: 2, zwei: 2, three: 3, drei: 3,
  four: 4, vier: 4, five: 5, fünf: 5, funf: 5, six: 6, sechs: 6, seven: 7, sieben: 7, eight: 8, acht: 8,
  nine: 9, neun: 9, ten: 10, zehn: 10, fifteen: 15, fünfzehn: 15, funfzehn: 15, twenty: 20, zwanzig: 20, thirty: 30, dreißig: 30,
}

export function petTimerDuration(value: string): number | undefined {
  const valid = (seconds: number) => seconds >= 1 && seconds <= 86400 ? Math.round(seconds * 1000) : undefined
  const duration = value.trim().toLowerCase().replace(/[.?!]$/, '').replace(/\s+(?:bitte|please)$/, '').trim()
    .replace(/\p{L}+/gu, word => Object.prototype.hasOwnProperty.call(quantities, word) ? String(quantities[word]) : word)
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(duration)
  if (clock) return valid(Number(clock[1]) * 60 + Number(clock[2]))
  const matches = [...duration.matchAll(/(\d+(?:[.,]\d+)?)\s*([a-z]+)/g)]
  if (!matches.length || duration.replace(/\d+(?:[.,]\d+)?\s*[a-z]+/g, '').replace(/\b(?:and|und)\b|[\s,]/g, '')) return
  let seconds = 0
  for (const match of matches) {
    if (!Object.prototype.hasOwnProperty.call(units, match[2])) return
    seconds += Number(match[1].replace(',', '.')) * units[match[2]]
  }
  return valid(seconds)
}

export function createPetTimer(onFinish: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let until = 0
  function cancel() {
    const wasRunning = timer !== undefined
    clearTimeout(timer)
    timer = undefined
    until = 0
    return wasRunning
  }
  return {
    start(milliseconds: number) {
      const replaced = cancel()
      until = Date.now() + milliseconds
      timer = setTimeout(() => { cancel(); onFinish() }, milliseconds)
      return replaced
    },
    cancel,
    remaining: () => Math.max(0, until - Date.now()),
  }
}
