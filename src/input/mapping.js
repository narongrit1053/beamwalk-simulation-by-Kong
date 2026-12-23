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
export const RATIOS = [1, 2, 5]; // stick circles per knob turn

/** Degrees from one angle to another, the short way round. */
export const swept = (from, to) => ((to - from + 540) % 360) - 180;

/** Screen angle of a stick (clockwise positive, like the knobs), or null near the middle. */
export const stickAngle = (x = 0, y = 0) => (Math.hypot(x, y) >= STICK.ring ? (Math.atan2(y, x) * 180) / Math.PI : null);

// Standard-mapping button numbers. RB and RT change the circle ratio; Start and Back open and leave the menu.
export const PAD = { a: 0, b: 1, faster: 5, finer: 7, back: 8, start: 9 };
const DPAD = { up: 12, down: 13, left: 14, right: 15 };
// A held direction repeats, and after `fastAfter` repeats says so, for long sliders.
export const REPEAT = { delayMs: 400, everyMs: 90, fastAfter: 8, tilt: 0.7 };

/** The menu direction held: the D-pad, or else the left stick pushed well over. */
function direction(pad, down) {
  const key = Object.keys(DPAD).find((name) => down(DPAD[name]));
  if (key) return key;
  const [x = 0, y = 0] = pad.axes;
  if (Math.hypot(x, y) < REPEAT.tilt) return null;
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'down' : 'up';
}

/**
 * The next control for the menu: the nearest box that way from boxes[from]. With nothing that
 * way, the previous or next one in page order, so that no control is a dead end.
 */
export function nextBox(boxes, from, dir) {
  const centre = (box) => [box.left + box.width / 2, box.top + box.height / 2];
  const start = centre(boxes[from]);
  const axis = dir === 'left' || dir === 'right' ? 0 : 1;
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;
  const astray = axis === 0 ? 4 : 2; // sideways moves hold to their row more than up and down to a column
  let best = -1;
  let score = Infinity;
  boxes.forEach((box, i) => {
    const point = centre(box);
    const along = (point[axis] - start[axis]) * sign;
    const total = along + astray * Math.abs(point[1 - axis] - start[1 - axis]);
    if (i !== from && along > 4 && total < score) [best, score] = [i, total];
  });
  return best >= 0 ? best : (from + sign + boxes.length) % boxes.length;
}

/**
 * Reads one standard-mapping gamepad per frame. Sticks give the degrees circled since the last frame;
 * buttons report press edges only; nav is a menu direction, repeated while held. A pad's first frame,
 * and frames while inactive, only record what is held, so it does not act on connect or refocus.
 */
export function createPadReader() {
  let index = null;
  let held = {};
  let last = [null, null]; // stick angles of the previous frame
  let heading = null;
  let repeatAt = Infinity;
  let repeats = 0;
  const off = Object.fromEntries(Object.keys(PAD).map((name) => [name, false]));
  const idle = { left: 0, right: 0, ...off, nav: null, fast: false };
  return (pad, active = true, now = 0) => {
    if (!pad) {
      index = null;
      last = [null, null];
      return idle;
    }
    const down = (i) => Boolean(pad.buttons[i]?.pressed || pad.buttons[i]?.value > 0.5); // RT is analog
    const fresh = index !== pad.index;
    index = pad.index;
    const pressed = {};
    for (const [name, i] of Object.entries(PAD)) {
      const is = down(i);
      pressed[name] = !fresh && is && !held[name];
      held[name] = is;
    }
    const dir = direction(pad, down);
    let nav = null;
    if (dir !== heading || !active) {
      nav = !fresh && active ? dir : null;
      heading = dir;
      repeatAt = nav ? now + REPEAT.delayMs : Infinity;
      repeats = 0;
    } else if (now >= repeatAt) {
      nav = dir;
      repeatAt = now + REPEAT.everyMs;
      repeats++;
    }
    const angles = [0, 2].map((i) => (active ? stickAngle(pad.axes[i], pad.axes[i + 1]) : null));
    const [left, right] = angles.map((angle, i) => {
      if (fresh || angle === null || last[i] === null) return 0;
      const delta = swept(last[i], angle);
      return Math.abs(delta) > STICK.maxStepDeg ? 0 : delta; // a flick across the middle is not a circle
    });
    last = angles;
    return active ? { left, right, ...pressed, nav, fast: repeats > REPEAT.fastAfter } : idle;
  };
}
