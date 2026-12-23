import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_MODE, pairFor, pickModelKnob, toggleAxis, toggleGroup, createWheel, createPadReader, stickResponse, STICK,
} from '../src/input/mapping.js';
import { createSim, matchOptics, DEFAULT_OPTICS, KNOBS } from '../src/sim/optics.js';
import { goodZones } from '../src/ui/hud.js';

const pad = ({ axes = [0, 0, 0, 0], a = false, b = false, index = 0 } = {}) =>
  ({ index, axes, buttons: [{ pressed: a }, { pressed: b }] });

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

test('stick: deadzone 0.12, rescaled, cubic, signed', () => {
  assert.equal(stickResponse(0.12), 0);
  assert.equal(stickResponse(-0.1), 0);
  assert.equal(stickResponse(1), 1);
  assert.equal(stickResponse(-1), -1);
  assert.equal(stickResponse(1.2), 1);
  assert.ok(Math.abs(stickResponse(0.56) - 0.125) < 1e-9);
});

test('both sticks drive both knobs in the same frame; frame time is clamped', () => {
  const read = createPadReader();
  read(pad(), 0.016);
  const frame = read(pad({ axes: [1, 0, -1, 0] }), 0.016);
  assert.ok(Math.abs(frame.left - STICK.degPerSec * 0.016) < 1e-9);
  assert.ok(Math.abs(frame.right + STICK.degPerSec * 0.016) < 1e-9);
  assert.equal(read(pad({ axes: [1, 0, 0, 0] }), 5).left, STICK.degPerSec * STICK.maxDt);

  const sim = createSim({ seed: 3 });
  const before = sim.snapshot().knobs;
  sim.nudge('m1.yaw', frame.left);
  sim.nudge('m2.yaw', frame.right);
  const after = sim.snapshot().knobs;
  assert.ok(after['m1.yaw'] > before['m1.yaw'] && after['m2.yaw'] < before['m2.yaw']);
});

test('buttons act on press edges only', () => {
  const read = createPadReader();
  assert.equal(read(pad({ a: true }), 0.016).a, false, 'held while connecting');
  read(pad(), 0.016);
  assert.equal(read(pad({ a: true }), 0.016).a, true);
  assert.equal(read(pad({ a: true }), 0.016).a, false, 'still held');
  assert.equal(read(pad({ b: true }), 0.016).b, true);
});

test('nothing moves while unfocused, and a button held on return does not toggle', () => {
  const read = createPadReader();
  read(pad(), 0.016);
  assert.deepEqual(read(pad({ axes: [1, 0, 1, 0], a: true }), 0.016, false), { left: 0, right: 0, a: false, b: false });
  assert.equal(read(pad({ a: true }), 0.016).a, false);
  assert.equal(read(null, 0.016).left, 0);
  assert.equal(read(pad({ a: true }), 0.016).a, false, 'reconnect primes again');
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
