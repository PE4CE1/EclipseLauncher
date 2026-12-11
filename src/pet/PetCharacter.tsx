import type { PetPose } from '../types/desktopPet'
import './pet-character.css'

export function PetCharacter({ pose = 'idle', direction = 1 }: { pose?: PetPose; direction?: -1 | 1 }) {
  return <span className="orbit-character" data-pose={pose} data-facing={direction < 0 ? 'left' : 'right'} aria-hidden="true">
    <span className="orbit-portal"><i /><i /><i /></span>
    <span className="orbit-figure">
    <span className="orbit-shadow" />
    <span className="orbit-tail"><i /></span>
    <span className="orbit-limbs"><i /><i /></span>
    <span className="orbit-body"><i /></span>
    <span className="orbit-arms"><i /><i /></span>
    <span className="orbit-head">
      <span className="orbit-ear orbit-ear--left" /><span className="orbit-ear orbit-ear--right" />
      <span className="orbit-shell">
        <span className="orbit-visor"><span className="orbit-gaze"><i className="orbit-eye" /><i className="orbit-eye" /></span><i className="orbit-mouth" /></span>
      </span>
    </span>
    <span className="orbit-toy" />
    <span className="orbit-firefly" />
    <span className="orbit-mini-eclipse"><i /></span>
    <span className="orbit-charge"><i /><i /><i /></span>
    <span className="orbit-heart" />
    {(pose === 'star-trick' || pose === 'ring-trick' || pose === 'comet-trick') && <span className="orbit-stage-effect">
      <i /><i /><i /><i /><i /><i />
    </span>}
    {pose === 'hollow-purple' && <span className="orbit-stage-effect orbit-purple">
      <i className="orbit-purple-charge orbit-purple-charge--red" />
      <i className="orbit-purple-charge orbit-purple-charge--blue" />
      <span className="orbit-purple-core"><i /><i /></span>
      <i className="orbit-purple-ripple" />
      <i className="orbit-purple-beam" />
      <span className="orbit-purple-sparks"><i /><i /><i /><i /><i /></span>
    </span>}
    <span className="orbit-stars"><i /><i /><i /></span>
    <span className="orbit-snooze">z<span>z</span></span>
    </span>
  </span>
}
