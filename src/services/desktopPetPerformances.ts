import type { PetPose } from '../types/desktopPet'

interface Performance { pose: PetPose; duration: number; en: string; de: string }

export const petTricks = [
  { pose: 'star-trick', duration: 4200, en: 'A constellation, drawn by hand.', de: 'Ein Sternbild, handgezeichnet.' },
  { pose: 'ring-trick', duration: 4050, en: 'Watch the little ring split in two.', de: 'Schau, wie sich der kleine Ring teilt.' },
  { pose: 'comet-trick', duration: 4300, en: 'I caught a comet. Now it’s my turn to let it go.', de: 'Ich hab einen Kometen gefangen. Jetzt darf er weiter.' },
  { pose: 'eclipse', duration: 3300, en: 'A solar eclipse, right here.', de: 'Eine Sonnenfinsternis, direkt hier.' },
] as const satisfies readonly Performance[]

export const petDances = [
  { pose: 'dance', duration: 3800, en: 'A little two-step.', de: 'Ein kleiner Two-Step.' },
  { pose: 'shuffle-dance', duration: 3850, en: 'Watch the footwork.', de: 'Achte auf meine Füße.' },
  { pose: 'wave-dance', duration: 3890, en: 'Left to right, then hit the beat.', de: 'Von links nach rechts und dann genau auf den Beat.' },
] as const satisfies readonly Performance[]
