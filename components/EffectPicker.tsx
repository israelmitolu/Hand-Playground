"use client";

import { WORLDS } from "@/lib/effects";
import { EFFECTS, useUI } from "@/lib/store";
import { EffectIcon } from "./icons";

/** The effects. The one in use opens up to show its name. Same control on the homepage and while playing. */
export function EffectPicker() {
  const effect = useUI((s) => s.effect);
  const setEffect = useUI((s) => s.setEffect);
  return (
    <div className="picker" role="group" aria-label="Effect">
      {EFFECTS.map((e, i) => (
        <button
          key={e}
          type="button"
          className="picker-item"
          data-effect={e}
          aria-pressed={effect === e}
          aria-label={WORLDS[e].name}
          title={`${WORLDS[e].name} (${i + 1})`}
          onClick={() => setEffect(e)}
        >
          <EffectIcon effect={e} />
          <span className="picker-name">{WORLDS[e].name}</span>
        </button>
      ))}
    </div>
  );
}

/** The current effect's gestures. */
export function Moves() {
  const effect = useUI((s) => s.effect);
  const reducedMotion = useUI((s) => s.reducedMotion);
  return (
    <dl className="moves">
      {WORLDS[effect].moves.map(({ gesture, does, calm }) => (
        <div key={gesture}>
          <dt>{gesture}</dt>
          <dd>{reducedMotion && calm ? calm : does}</dd>
        </div>
      ))}
    </dl>
  );
}
