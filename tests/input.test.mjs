import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_MODE, pairFor, pickModelKnob, toggleAxis, toggleGroup, createWheel, createPadReader, nextBox, REPEAT, STICK,
} from '../src/input/mapping.js';
import { createSim, matchOptics, DEFAULT_OPTICS, KNOBS } from '../src/sim/optics.js';
import { goodZones } from '../src/ui/hud.js';

const pad = ({ axes = [0, 0, 0, 0], a = false, b = false, down = [], index = 0 } = {}) => {
  const buttons = Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i) }));
  buttons[0].pressed ||= a;
  buttons[1].pressed ||= b;
  return { index, axes, buttons };
};

test('A switches the axis, B switches to the collimator and back, A is inert there', () => {
  assert.equal(pairFor(INITIAL_MODE).left.id, 'm1.yaw');
  const vertical = toggleAxis(INITIAL_MODE);
  assert.deepEqual([pairFor(vertical).left.id, pairFor(vertical).right.id], ['m1.pitch', 'm2.pitch']);
  const col = toggleGroup(vertical);
  assert.deepEqual([pairFor(col).left.gain, pairFor(col).right.gain], [1, 0.1]);
  assert.equal(toggleAxis(col), col);
  assert.equal(pairFor(toggleGroup(col)).left.id, 'm1.pitch');
  for (const mode of [INITIAL_MODE, vertical, col]) {
    for (const knob of Object.values(pairFor(mode))) assert.ok(KNOBS.includes(knob.id));
  }
});

test('wheel: up is clockwise, 5 deg per notch', () => {
  const wheel = createWheel();
  assert.equal(wheel({ deltaY: -100 }), 5);
  assert.equal(wheel({ deltaY: 100 }), -5);
  assert.equal(wheel({ deltaY: -300 }), 15);
  assert.equal(wheel({ deltaY: -3, deltaMode: 1 }), 5);
  assert.equal(wheel({ deltaY: -53 }), 5);
});

test('wheel: Shift is 1 deg, whether the browser reports deltaY or deltaX', () => {
  const wheel = createWheel();
  assert.equal(wheel({ deltaY: -100, shiftKey: true }), 1);
  assert.equal(wheel({ deltaX: -100, shiftKey: true }), 1);
  assert.equal(wheel({ deltaX: 100, shiftKey: true }), -1);
  assert.equal(wheel({ deltaX: -100 }), 0, 'a sideways swipe without Shift does nothing');
});

test('wheel: trackpad deltas add up, and reset when the direction flips', () => {
  const wheel = createWheel();
  let total = 0;
  for (let i = 0; i < 9; i++) total += wheel({ deltaY: -10 });
  assert.equal(total, 0);
  assert.equal(wheel({ deltaY: -10 }), 5);
  for (let i = 0; i < 9; i++) wheel({ deltaY: -10 });
  assert.equal(wheel({ deltaY: 10 }), 0);
});

// Stick axes at a screen angle (0 = right, 90 = down), as far out as `size`.
const at = (deg, size = 1) => [Math.cos((deg * Math.PI) / 180) * size, Math.sin((deg * Math.PI) / 180) * size];
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('stick: circling turns by the angle swept, clockwise positive, also across the 180 degree seam', () => {
  const read = createPadReader();
  const left = (deg) => read(pad({ axes: [...at(deg), 0, 0] })).left;
  read(pad());
  assert.equal(left(0), 0, 'reaching the ring does not turn');
  near(left(90), 90);
  near(left(170), 80);
  near(left(-170), 20);
  near(left(150), -40);
  let total = 0;
  for (let deg = 195; deg <= 510; deg += 45) total += left(deg);
  near(total, 360);
});

test('stick: pushing, drift, release and flicks across the middle do not turn', () => {
  const read = createPadReader();
  const left = (axes) => read(pad({ axes: [...axes, 0, 0] })).left;
  read(pad());
  for (const axes of [at(0), at(0), [0, 0], at(120), [0, 0]]) assert.equal(left(axes), 0);
  for (const deg of [0, 90, 180]) assert.equal(left(at(deg, STICK.ring - 0.1)), 0, 'a small wobble');
  left(at(0));
  assert.equal(left(at(180)), 0, 'flicked straight across');
});

test('both sticks turn both knobs in the same frame', () => {
  const read = createPadReader();
  read(pad());
  read(pad({ axes: [...at(0), ...at(0)] }));
  const frame = read(pad({ axes: [...at(30), ...at(-30)] }));
  near(frame.left, 30);
  near(frame.right, -30);

  const sim = createSim({ seed: 3 });
  const before = sim.snapshot().knobs;
  sim.nudge('m1.yaw', frame.left);
  sim.nudge('m2.yaw', frame.right);
  const after = sim.snapshot().knobs;
  assert.ok(after['m1.yaw'] > before['m1.yaw'] && after['m2.yaw'] < before['m2.yaw']);
});

test('buttons act on press edges only', () => {
  const read = createPadReader();
  assert.equal(read(pad({ a: true })).a, false, 'held while connecting');
  read(pad());
  assert.equal(read(pad({ a: true })).a, true);
  assert.equal(read(pad({ a: true })).a, false, 'still held');
  assert.equal(read(pad({ b: true })).b, true);
});

test('nothing moves while unfocused, and a button held on return does not toggle', () => {
  const read = createPadReader();
  read(pad());
  assert.deepEqual(read(pad({ axes: [1, 0, 1, 0], a: true }), false), { left: 0, right: 0, a: false, b: false, faster: false, finer: false, back: false, start: false, nav: null, fast: false });
  assert.equal(read(pad({ a: true })).a, false);
  assert.equal(read(pad({ axes: [0, 1, 0, 0] })).left, 0, 'no jump from an angle seen before');
  assert.equal(read(null).left, 0);
  assert.equal(read(pad({ a: true })).a, false, 'reconnect primes again');
});

test('model clicks: first knob to the left control, second to the right, then in turn', () => {
  const ids = (mode) => [pairFor(mode).left.id, pairFor(mode).right.id];
  const first = pickModelKnob(INITIAL_MODE, 'm2.pitch');
  assert.equal(first.side, 'left');
  assert.deepEqual(ids(first.mode), ['m2.pitch', 'm2.yaw']);
  const second = pickModelKnob(first.mode, 'm1.yaw');
  assert.equal(second.side, 'right');
  assert.deepEqual(ids(second.mode), ['m2.pitch', 'm1.yaw']);
  assert.equal(pickModelKnob(second.mode, 'm1.pitch').side, 'left');
});

test('model clicks: the same screw is not doubled, a held screw swaps, the lens gives coarse and fine', () => {
  const ids = (mode) => [pairFor(mode).left.id, pairFor(mode).right.id];
  const first = pickModelKnob(INITIAL_MODE, 'm1.pitch').mode;
  assert.equal(pickModelKnob(first, 'm1.pitch').mode, first);
  assert.deepEqual(ids(pickModelKnob(INITIAL_MODE, 'm2.yaw').mode), ['m2.yaw', 'm1.yaw']);
  const lens = pickModelKnob(pickModelKnob(INITIAL_MODE, 'col.focus').mode, 'col.focus').mode;
  assert.equal(lens.group, 'col');
  assert.deepEqual([pairFor(lens).left.gain, pairFor(lens).right.gain], [1, 0.1]);
  const mixed = pickModelKnob(pickModelKnob(INITIAL_MODE, 'm1.yaw').mode, 'col.focus').mode;
  assert.equal(pairFor(mixed).right.gain, 1);
});

test('after picking, A keeps the mirrors and flips the axis; B returns to the standard pairs', () => {
  const picked = pickModelKnob(pickModelKnob(INITIAL_MODE, 'm2.yaw').mode, 'm1.yaw').mode;
  const flipped = toggleAxis(picked);
  assert.deepEqual([pairFor(flipped).left.id, pairFor(flipped).right.id], ['m2.pitch', 'm1.pitch']);
  const back = toggleGroup(flipped);
  assert.equal(back.pick, null);
  assert.equal(back.next, 'left');
  assert.equal(pairFor(back).left.id, 'col.focus');
});

test('aiming zones follow the chosen parts', () => {
  const base = goodZones(DEFAULT_OPTICS);
  assert.ok(Math.abs(base.offsetMm - 0.236) < 0.001 && Math.abs(base.angleMrad - 0.19) < 0.001);
  const wide = goodZones(matchOptics({ focalMm: 11, beamDiameterMm: 2 }));
  assert.ok(Math.abs(wide.offsetMm / base.offsetMm - 2) < 1e-9, 'a wider beam forgives more offset');
  assert.ok(Math.abs(wide.angleMrad / base.angleMrad - 0.5) < 1e-9, 'and less angle');
});

test('aiming zones follow the laser wavelength', () => {
  const red = goodZones(DEFAULT_OPTICS);
  const blue = goodZones(matchOptics({ beamDiameterMm: 1, focalMm: 11, wavelengthNm: 450 }));
  assert.ok(Math.abs(blue.offsetMm - red.offsetMm) < 1e-9);
  assert.ok(Math.abs(blue.angleMrad - (red.angleMrad * 450) / 633) < 1e-9);
});

test('LB, RB, Start and Back report one press each; the triggers do nothing', () => {
  const read = createPadReader();
  read(pad());
  const frame = read(pad({ down: [4, 8, 9] }));
  assert.ok(frame.faster && frame.start && frame.back && !frame.finer, 'LB is button 4');
  assert.equal(read(pad({ down: [4] })).faster, false, 'still held');
  assert.equal(read(pad({ down: [5] })).finer, true, 'RB is button 5');
  const triggers = read(pad({ down: [6, 7] }));
  assert.ok(!triggers.faster && !triggers.finer);
});

test('menu directions: D-pad or left stick, repeating while held, faster after a while', () => {
  const read = createPadReader();
  const at = (now, input) => read(pad(input), true, now);
  at(0);
  assert.equal(at(10, { down: [13] }).nav, 'down');
  assert.equal(at(100, { down: [13] }).nav, null, 'waits before repeating');
  assert.equal(at(10 + REPEAT.delayMs, { down: [13] }).nav, 'down');
  let now = 10 + REPEAT.delayMs;
  let frame;
  for (let i = 0; i < REPEAT.fastAfter; i++) frame = at((now += REPEAT.everyMs), { down: [13] });
  assert.equal(frame.fast, true);
  assert.equal(at(now + 1).nav, null);
  assert.equal(at(now + 2, { axes: [-0.9, 0.1, 0, 0] }).nav, 'left');
  assert.equal(at(now + 3, { axes: [0.3, 0.3, 0, 0] }).nav, null, 'a small tilt is not a direction');
});

test('menu: moves to the nearest control that way, and never gets stuck', () => {
  const box = (left, top) => ({ left, top, width: 80, height: 30 });
  const boxes = [box(0, 0), box(100, 0), box(0, 40), box(100, 40), box(-600, 400)];
  assert.equal(nextBox(boxes, 0, 'right'), 1);
  assert.equal(nextBox(boxes, 0, 'down'), 2);
  assert.equal(nextBox(boxes, 3, 'up'), 1);
  assert.equal(nextBox(boxes, 2, 'left'), 4);
  assert.equal(nextBox(boxes, 4, 'left'), 3, 'nothing further left: the one before');
  // two columns as on screen: a narrow label one row up must not win over the neighbour in the row
  const views = [{ left: 1070, top: 165, width: 60, height: 32 }, { left: 990, top: 197, width: 100, height: 32 }, { left: 1105, top: 197, width: 120, height: 32 }];
  assert.equal(nextBox(views, 1, 'right'), 2);
});
