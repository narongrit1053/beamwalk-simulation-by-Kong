// One large on-screen adjuster knob: static tick ring, rotating knurled cap, readout.
import { OPTICS } from '../sim/optics.js';

const signed = (value, digits) => `${value < 0 && Number(value.toFixed(digits)) !== 0 ? '−' : '+'}${Math.abs(value).toFixed(digits)}`;

// Radial tick marks as one path.
function ticks(count, inner, outer, every = 1) {
  let d = '';
  for (let i = 0; i < count; i += every) {
    const a = (i / count) * Math.PI * 2;
    const [c, s] = [Math.sin(a), -Math.cos(a)];
    d += `M${(c * inner).toFixed(2)} ${(s * inner).toFixed(2)}L${(c * outer).toFixed(2)} ${(s * outer).toFixed(2)}`;
  }
  return d;
}

export function createKnob(root, side) {
  root.innerHTML = `
    <p class="knob-name"><b data-name></b><span data-role></span></p>
    <div class="dial" role="slider" tabindex="0">
      <svg class="dial-scale" viewBox="-100 -100 200 200" aria-hidden="true">
        <path class="tick" d="${ticks(72, 86, 92)}"/>
        <path class="tick major" d="${ticks(12, 82, 96)}"/>
        <path class="index" d="M0 -99l-4 -0M0 -96L0 -80"/>
      </svg>
      <svg class="dial-cap" viewBox="-100 -100 200 200" aria-hidden="true">
        <circle class="cap-body" r="72"/>
        <path class="knurl" d="${ticks(90, 65, 72)}"/>
        <circle class="cap-face" r="56"/>
        <circle class="cap-hub" r="10"/>
        <path class="pointer" d="M0 -56L0 -26"/>
        <circle class="pointer-dot" cy="-47" r="4.5"/>
      </svg>
      <svg class="dial-brackets" viewBox="-100 -100 200 200" aria-hidden="true">
        <path d="M-98 -74v-24h24M74 -98h24v24M98 74v24h-24M-74 98h-24v-24"/>
      </svg>
    </div>
    <p class="knob-value"><span data-turns></span><span data-deg></span></p>
    <p class="knob-extra" data-extra></p>
    <p class="knob-hint" data-hint></p>
    <p class="knob-next">Next bench click</p>`;
  const $ = (name) => root.querySelector(`[data-${name}]`);
  const dial = root.querySelector('.dial');
  const cap = root.querySelector('.dial-cap');
  const stick = side === 'left' ? 'L stick' : 'R stick';
  const touch = matchMedia('(pointer: coarse)').matches;
  let shownId = '';

  return {
    dial,
    render({ spec, deg, focusMm, percent, selected, next }) {
      const limit = spec.id === 'col.focus' ? OPTICS.focusLimitMm / OPTICS.focusMmPerDeg : OPTICS.mirrorKnobLimitDeg;
      const atEnd = Math.abs(deg) >= limit - 0.001;
      // A mode switch jumps to the new angle without spinning; turning springs into place.
      const key = `${spec.id}@${spec.gain}`;
      cap.classList.toggle('jump', key !== shownId);
      shownId = key;
      // The fine knob spins ten times further than the focus it moves, like a geared screw.
      cap.style.transform = `rotate(${deg / spec.gain}deg)`;
      $('name').textContent = spec.name;
      $('role').textContent = spec.role;
      $('turns').textContent = `${signed(deg / 360, 2)} turns`;
      $('deg').textContent = `${signed(deg, spec.gain < 1 ? 1 : 0)}°`;
      $('extra').innerHTML = spec.id === 'col.focus' ? `lens ${signed(focusMm, 3)} <i class="unit">mm</i>` : '';
      $('hint').textContent = atEnd ? 'End stop' : touch ? 'Drag in a circle' : selected ? 'Selected · scroll' : `Scroll or circle ${stick}`;
      root.classList.toggle('selected', selected);
      root.classList.toggle('next', next);
      root.classList.toggle('at-end', atEnd);
      dial.setAttribute('aria-label', `${side} knob: ${spec.name} ${spec.role}`);
      dial.setAttribute('aria-valuemin', String(-limit));
      dial.setAttribute('aria-valuemax', String(limit));
      dial.setAttribute('aria-valuenow', String(Math.round(deg * 10) / 10));
      dial.setAttribute('aria-valuetext', `${Math.round(deg)} degrees, coupling ${percent.toFixed(percent < 10 ? 2 : 1)} percent`);
    },
  };
}
