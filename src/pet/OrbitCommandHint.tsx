import { useEffect, useState } from 'react'

export function OrbitCommandHint({ examples }: { examples: readonly string[] }) {
  const [text, setText] = useState('')
  const [animated, setAnimated] = useState(false)

  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let timer: ReturnType<typeof setTimeout>
    let index = 0, length = 0, deleting = false

    const tick = () => {
      const example = examples[index]
      length += deleting ? -1 : 1
      setText(example.slice(0, length))
      if (length === example.length) {
        deleting = true
        timer = setTimeout(tick, 1900)
      } else if (deleting && length === 0) {
        deleting = false
        index = (index + 1) % examples.length
        timer = setTimeout(tick, 245)
      } else {
        timer = setTimeout(tick, deleting ? 21 : example[length - 1] === ' ' ? 72 : 44)
      }
    }

    const start = () => {
      clearTimeout(timer)
      index = 0; length = 0; deleting = false
      setAnimated(!motion.matches)
      setText(motion.matches ? examples[0] : '')
      if (!motion.matches) timer = setTimeout(tick, 190)
    }
    start()
    motion.addEventListener('change', start)
    return () => { clearTimeout(timer); motion.removeEventListener('change', start) }
  }, [examples])

  return <span className="orbit-command-hint" aria-hidden="true" data-typing={animated || undefined}>
    <span>{text}</span>
  </span>
}
