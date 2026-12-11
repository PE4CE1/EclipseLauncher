const numberPattern = '[+-]?\\d+(?:[.,]\\d+)?'
const numberValue = (value: string) => Number(value.replace(',', '.'))

export function petCalculation(input: string): number | null | undefined {
  const statement = input.trim().replace(/^(?:calculate|compute|rechn?e|berechne|what is|was ist|was ergibt|wie viel ist)\s+/i, '')
    .replace(/(?:\s+(?:please|bitte))?[?=]\s*$/, '').replace(/\s+(?:please|bitte)$/i, '').trim()
  const percent = new RegExp(`^(${numberPattern})\\s*(?:%|percent|prozent)\\s*(?:of|von)\\s*(${numberPattern})$`, 'i').exec(statement)
  if (percent) {
    const result = numberValue(percent[1]) * numberValue(percent[2]) / 100
    return Number.isFinite(result) ? result : null
  }
  if (!statement || statement.length > 150 || !/[-+−–/*×÷:^]/.test(statement) || /\d\s+\d/.test(statement)) return
  const expression = statement.replace(/\s+/g, '').replace(/[−–]/g, '-').replace(/×/g, '*').replace(/[÷:]/g, '/')
  if (!/^[\d.,+*/^()-]+$/.test(expression)) return
  const tokens = expression.match(/\d+(?:[.,]\d+)?|[+*/^()-]/g) ?? []
  if (tokens.length > 90 || tokens.join('') !== expression || !tokens.some(token => /^[+*/^-]$/.test(token))) return null
  let offset = 0
  const factor = (): number => {
    const token = tokens[offset++]
    if (token === '+' || token === '-') return (token === '-' ? -1 : 1) * factor()
    let value: number
    if (token === '(') {
      value = sum()
      if (tokens[offset++] !== ')') return NaN
    } else value = token && /^\d/.test(token) ? numberValue(token) : NaN
    if (tokens[offset] === '^') { offset++; value **= factor() }
    return Number.isFinite(value) ? value : NaN
  }
  const product = (): number => {
    let value = factor()
    while (tokens[offset] === '*' || tokens[offset] === '/') {
      const operation = tokens[offset++]
      const right = factor()
      value = operation === '*' ? value * right : right === 0 ? NaN : value / right
    }
    return value
  }
  const sum = (): number => {
    let value = product()
    while (tokens[offset] === '+' || tokens[offset] === '-') {
      const operation = tokens[offset++]
      const right = product()
      value += operation === '+' ? right : -right
    }
    return value
  }
  const value = sum()
  return offset === tokens.length && Number.isFinite(value) ? value : null
}

const units = {
  mm: ['length', .001, 'mm'], cm: ['length', .01, 'cm'], m: ['length', 1, 'm'], km: ['length', 1000, 'km'],
  in: ['length', .0254, 'in'], ft: ['length', .3048, 'ft'], mi: ['length', 1609.344, 'mi'],
  g: ['mass', .001, 'g'], kg: ['mass', 1, 'kg'], lb: ['mass', .45359237, 'lb'], oz: ['mass', .028349523125, 'oz'],
  ml: ['volume', .001, 'ml'], l: ['volume', 1, 'l'],
  c: ['temperature', 1, '°C'], f: ['temperature', 1, '°F'],
} as const
type Unit = keyof typeof units
const names: Record<string, Unit> = {
  millimeter: 'mm', centimeter: 'cm', zentimeter: 'cm', meter: 'm', kilometer: 'km',
  inch: 'in', inches: 'in', zoll: 'in', foot: 'ft', feet: 'ft', fuss: 'ft', mile: 'mi', meile: 'mi', meilen: 'mi',
  gram: 'g', gramm: 'g', kilogram: 'kg', kilogramm: 'kg', pound: 'lb', pfund: 'lb', ounce: 'oz', unze: 'oz',
  milliliter: 'ml', liter: 'l', litre: 'l', celsius: 'c', fahrenheit: 'f',
}

function findUnit(value: string): Unit | undefined {
  const normalized = value.toLowerCase().replace(/^grad\s+/, '').replace(/°\s*/, '').replace(/ß/g, 'ss').trim()
  if (Object.prototype.hasOwnProperty.call(units, normalized)) return normalized as Unit
  return names[normalized] ?? names[normalized.replace(/s$/, '')]
}

export function petConversion(input: string): { from: number; fromUnit: string; to: number; toUnit: string } | undefined {
  const statement = input.trim().replace(/[?.!]$/, '').replace(/\s+um$/i, '')
  const match = new RegExp(`^(?:(?:convert|rechne|how much is|how many|wie viel sind|wandle)\\s+)?(${numberPattern})\\s*(°?\\s*[a-zß]+(?:\\s+[a-z]+)?)\\s+(?:to|in|into)\\s*(°?\\s*[a-zß]+(?:\\s+[a-z]+)?)$`, 'i').exec(statement)
  if (!match) return
  const from = findUnit(match[2]), to = findUnit(match[3])
  if (!from || !to || units[from][0] !== units[to][0]) return
  const amount = numberValue(match[1])
  const converted = from === to ? amount : units[from][0] !== 'temperature' ? amount * units[from][1] / units[to][1]
    : from === 'c' ? amount * 9 / 5 + 32 : (amount - 32) * 5 / 9
  if (Number.isFinite(amount) && Number.isFinite(converted)) return { from: amount, fromUnit: units[from][2], to: converted, toUnit: units[to][2] }
}
