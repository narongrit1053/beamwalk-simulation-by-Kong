// Input rules as pure functions (no DOM), so node --test can cover them. SPEC section 6.

export const PAIRS = {
  h: {
    left: { id: 'm1.yaw', gain: 1, name: 'Mirror 1', role: 'horizontal' },
    right: { id: 'm2.yaw', gain: 1, name: 'Mirror 2', role: 'horizontal' },
  },
  v: {
    left: { id: 'm1.pitch', gain: 1, name: 'Mirror 1', role: 'vertical' },
    right: { id: 'm2.pitch', gain: 1, name: 'Mirror 2', role: 'vertical' },
  },
  col: {
    left: { id: 'col.focus', gain: 1, name: 'Focus', role: 'coarse' },
    right: { id: 'col.focus', gain: 0.1, name: 'Focus', role: 'fine' },
  },
};

// pick: the knobs chosen by clicking the 3D model, or null for the standard pairs.
// next: the control that the next model click goes to.
export const INITIAL_MODE = { group: 'mirrors', axis: 'h', pick: null, next: 'left' };

const describe = (id, side, pick) => {
  if (id === 'col.focus') {
    // Coarse and fine only make sense when both controls hold the lens.
    const fine = side === 'right' && pick.left === 'col.focus';
    return PAIRS.col[fine ? 'right' : 'left'];
  }
  return [PAIRS.h.left, PAIRS.h.right, PAIRS.v.left, PAIRS.v.right].find((knob) => knob.id === id);
};

export const pairFor = ({ group, axis, pick }) => {
  if (pick) return { left: describe(pick.left, 'left', pick), right: describe(pick.right, 'right', pick) };
  return PAIRS[group === 'col' ? 'col' : axis];
};

const otherAxis = (id) => (id.endsWith('.yaw') ? id.replace('.yaw', '.pitch') : id.replace('.pitch', '.yaw'));

// A: horizontal/vertical. No effect on the collimator. Keeps the mirrors picked on the model.
export const toggleAxis = (mode) => {
  if (mode.group === 'col') return mode;
  const pick = mode.pick && { left: otherAxis(mode.pick.left), right: otherAxis(mode.pick.right) };
  return { ...mode, axis: mode.axis === 'h' ? 'v' : 'h', pick };
};
// B: mirrors/collimator, back on the standard pairs. The axis is remembered.
export const toggleGroup = (mode) => ({ ...INITIAL_MODE, axis: mode.axis, group: mode.group === 'col' ? 'mirrors' : 'col' });

/**
 * A knob clicked on the 3D model: the first goes to the left control, the second to the right,
 * and so on in turn. Returns the new mode and the control that should be selected.
 */
export function pickModelKnob(mode, id) {
  const side = mode.next;
  const pair = pairFor(mode);
  // The same mirror screw on both controls would be pointless; the lens twice means coarse and fine.
  if (side === 'right' && id !== 'col.focus' && pair.left.id === id) return { mode, side: 'left' };
  const pick = { left: pair.left.id, right: pair.right.id, [side]: id };
  // A new left knob that the right control already holds swaps with it.
  if (side === 'left' && id !== 'col.focus' && pick.right === id) pick.right = pair.left.id;
  return {
    side,
    mode: {
      group: pick.left === 'col.focus' && pick.right === 'col.focus' ? 'col' : 'mirrors',
      axis: id === 'col.focus' ? mode.axis : id.endsWith('.yaw') ? 'h' : 'v',
      pick,
      next: side === 'left' ? 'right' : 'left',
    },
  };
}

export const WHEEL = { step: 5, fineStep: 1, notchPx: 100, discretePx: 40 };

/**
 * Returns a function that turns wheel events into knob degrees (positive = clockwise = wheel up).
 * A mouse notch counts at once; small trackpad deltas add up to one notch per 100 px.
 */
export function createWheel() {
  let rest = 0;
  return ({ deltaX = 0, deltaY = 0, deltaMode = 0, shiftKey = false }) => {
    // Some browsers move Shift+wheel onto the X axis.
    const raw = shiftKey ? deltaY || deltaX : deltaY;
    const px = raw * (deltaMode === 1 ? WHEEL.notchPx / 3 : deltaMode === 2 ? WHEEL.notchPx * 8 : 1);
    let notches;
    if (Math.abs(px) >= WHEEL.discretePx) {
      notches = Math.sign(px) * Math.max(1, Math.round(Math.abs(px) / WHEEL.notchPx));
      rest = 0;
    } else {
      if (rest * px < 0) rest = 0;
      rest += px;
      notches = Math.trunc(rest / WHEEL.notchPx);
      rest -= notches * WHEEL.notchPx;
    }
    return notches ? -notches * (shiftKey ? WHEEL.fineStep : WHEEL.step) : 0;
  };
}

// A stick turns a knob by being circled: it counts once pushed out to the ring.
export const STICK = { ring: 0.5, maxStepDeg: 150 };

/** Degrees from one angle to another, the short way round. */
export const swept = (from, to) => ((to - from + 540) % 360) - 180;

/** Screen angle of a stick (clockwise positive, like the knobs), or null near the middle. */
export const stickAngle = (x = 0, y = 0) => (Math.hypot(x, y) >= STICK.ring ? (Math.atan2(y, x) * 180) / Math.PI : null);

/**
 * Reads one standard-mapping gamepad per frame. Sticks give the degrees circled since the last frame;
 * A and B report press edges only. A pad's first frame, and frames while inactive, only
 * record button state, so a button held during connect or refocus does not toggle.
 */
export function createPadReader() {
  let index = null;
  let held = [false, false];
  let last = [null, null]; // stick angles of the previous frame
  const idle = { left: 0, right: 0, a: false, b: false };
  return (pad, active = true) => {
    if (!pad) {
      index = null;
      last = [null, null];
      return idle;
    }
    const now = [0, 1].map((i) => Boolean(pad.buttons[i]?.pressed));
    const fresh = index !== pad.index;
    const edge = now.map((down, i) => !fresh && down && !held[i]);
    index = pad.index;
    held = now;
    const angles = [0, 2].map((i) => (active ? stickAngle(pad.axes[i], pad.axes[i + 1]) : null));
    const [left, right] = angles.map((angle, i) => {
      if (fresh || angle === null || last[i] === null) return 0;
      const delta = swept(last[i], angle);
      return Math.abs(delta) > STICK.maxStepDeg ? 0 : delta; // a flick across the middle is not a circle
    });
    last = angles;
    return active ? { left, right, a: edge[0], b: edge[1] } : idle;
  };
}
