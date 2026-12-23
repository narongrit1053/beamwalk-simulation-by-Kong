import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KNOBS, OPTICS, LAYOUT, createSim, formatPower, reflect, mirrorNormal,
  couplingEfficiency, claddingLeak, matchOptics, modeMatch, DEFAULT_OPTICS, OPTICS_LIMITS, wavelengthToRgb,
} from '../src/sim/optics.js';

const MIRRORS = ['m1.yaw', 'm1.pitch', 'm2.yaw', 'm2.pitch'];
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const unit = (a) => a.map((v) => v / Math.hypot(...a));
const near = (a, b, tol, label = '') => assert.ok(Math.abs(a - b) <= tol, `${label} ${a} != ${b}`);

// Newton solve through the public API only: knobs that zero offset and angle at the coupler.
function solve(sim) {
  const read = () => {
    const s = sim.snapshot();
    return s.offsetMm && [...s.offsetMm, ...s.angleMrad];
  };
  for (const id of MIRRORS) sim.set(id, 0);
  sim.set('col.focus', 0);
  for (let it = 0; it < 20; it++) {
    const r = read();
    assert.ok(r, 'solver left the mirrors');
    if (Math.max(...r.map(Math.abs)) < 1e-6) return sim.snapshot();
    const base = MIRRORS.map((id) => sim.snapshot().knobs[id]);
    const m = [0, 1, 2, 3].map((i) => [0, 0, 0, 0, r[i]]);
    MIRRORS.forEach((id, j) => {
      sim.set(id, base[j] + 1);
      const rp = read();
      for (let i = 0; i < 4; i++) m[i][j] = rp[i] - r[i];
      sim.set(id, base[j]);
    });
    for (let c = 0; c < 4; c++) {
      let p = c;
      for (let i = c + 1; i < 4; i++) if (Math.abs(m[i][c]) > Math.abs(m[p][c])) p = i;
      [m[c], m[p]] = [m[p], m[c]];
      for (let i = 0; i < 4; i++) {
        if (i === c) continue;
        const f = m[i][c] / m[c][c];
        for (let j = c; j < 5; j++) m[i][j] -= f * m[c][j];
      }
    }
    MIRRORS.forEach((id, i) => sim.set(id, base[i] - m[i][4] / m[i][i]));
  }
  return sim.snapshot();
}

test('API surface matches the contract', () => {
  assert.deepEqual([...KNOBS], ['m1.yaw', 'm1.pitch', 'm2.yaw', 'm2.pitch', 'col.focus']);
  const sim = createSim({ seed: 7 });
  for (const fn of ['nudge', 'set', 'setOptics', 'reset', 'snapshot', 'subscribe']) assert.equal(typeof sim[fn], 'function');
  const snap = sim.snapshot();
  assert.deepEqual(Object.keys(snap), ['seed', 'knobs', 'segments', 'hit', 'offsetMm', 'angleMrad', 'focusMm', 'eta', 'powerW', 'optics', 'matchEta']);
  assert.deepEqual(Object.keys(snap.knobs).sort(), [...KNOBS].sort());
  assert.deepEqual(structuredClone(snap), snap); // plain data
});

test('law of reflection: equal angles, coplanar, unit length', () => {
  let x = 1;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < 500; i++) {
    const d = unit([rnd(), rnd(), rnd()]);
    const n = unit([rnd(), rnd(), rnd()]);
    const r = reflect(d, n);
    near(Math.hypot(...r), 1, 1e-12);
    near(dot(r, n), -dot(d, n), 1e-12);
    const perp = unit([d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]]);
    near(dot(r, perp), 0, 1e-9);
  }
});

test('nominal Z fold, and the trace obeys reflection at both mirrors', () => {
  near(dot(reflect([1, 0, 0], LAYOUT.m1.n0), [0, 0, -1]), 1, 1e-12);
  near(dot(reflect([0, 0, -1], LAYOUT.m2.n0), [1, 0, 0]), 1, 1e-12);
  const sim = createSim({ seed: 3 });
  sim.set('m1.yaw', 90);
  sim.set('m1.pitch', -130);
  sim.set('m2.yaw', 40);
  sim.set('m2.pitch', 75);
  const { segments, knobs } = sim.snapshot();
  assert.equal(segments.length, 3);
  ['m1', 'm2'].forEach((m, i) => {
    const n = mirrorNormal(LAYOUT[m].n0, knobs[`${m}.yaw`] * OPTICS.mirrorRadPerDeg, knobs[`${m}.pitch`] * OPTICS.mirrorRadPerDeg);
    const din = unit(sub(segments[i].to, segments[i].from));
    const dout = unit(sub(segments[i + 1].to, segments[i + 1].from));
    near(dot(sub(reflect(din, n), dout), sub(reflect(din, n), dout)), 0, 1e-18);
    near(dot(sub(segments[i].to, LAYOUT[m].centre), n), 0, 1e-9); // hit lies on the mirror plane
  });
});

test('yaw turns the beam by twice the tilt, pitch by sqrt(2) times at 45 degrees', () => {
  const tilt = 100 * OPTICS.mirrorRadPerDeg;
  const out = (yaw, pitch) => reflect([1, 0, 0], mirrorNormal(LAYOUT.m1.n0, yaw, pitch));
  near(Math.acos(dot(out(tilt, 0), [0, 0, -1])), 2 * tilt, 1e-9);
  near(Math.acos(dot(out(0, tilt), [0, 0, -1])), Math.SQRT2 * tilt, 1e-6);
});

// Brute-force overlap of two Gaussian modes on a grid.
function numericEta([dx, dy], [tx, ty], focus, parts = DEFAULT_OPTICS) {
  const { beamDiameterMm, focalMm: f, mfdUm, wavelengthNm = 633 } = parts;
  const l = wavelengthNm * 1e-6;
  const w = beamDiameterMm / 2; // laser beam radius
  const wf = (2 * l * f) / (Math.PI * (mfdUm / 1000)); // fiber mode radius seen at the lens
  const k = (2 * Math.PI) / l;
  const c = (k * focus) / (2 * f * f);
  const step = 0.008;
  const half = 2.4;
  let re = 0, im = 0, n1 = 0, n2 = 0;
  for (let x = -half; x <= half; x += step) {
    for (let y = -half; y <= half; y += step) {
      const a1 = Math.exp(-(x * x + y * y) / (wf * wf)); // fiber mode, curvature phase +c r^2
      const a2 = Math.exp(-((x - dx) ** 2 + (y - dy) ** 2) / (w * w)); // beam, tilted wavefront
      const phase = k * (tx * x + ty * y) - c * (x * x + y * y);
      re += a1 * a2 * Math.cos(phase);
      im += a1 * a2 * Math.sin(phase);
      n1 += a1 * a1;
      n2 += a2 * a2;
    }
  }
  return (re * re + im * im) / (n1 * n2);
}

test('closed-form coupling equals the numeric overlap integral (offset, tilt, defocus together)', () => {
  const cases = [
    [[0, 0], [0, 0], 0],
    [[0.3, -0.2], [0, 0], 0],
    [[0, 0], [1.5e-4, 2e-4], 0],
    [[0, 0], [0, 0], 0.2],
    [[0.3, 0.1], [2e-4, -1e-4], 0.15],
    [[0.3, 0.1], [2e-4, -1e-4], -0.15], // sign of the offset-tilt-defocus cross term
    [[-0.25, 0.4], [3e-4, 1e-4], 0.3],
    [[0.5, 0.5], [-4e-4, -3e-4], -0.4],
  ];
  for (const [d, t, f] of cases) {
    const exact = couplingEfficiency(d, t, f);
    const numeric = numericEta(d, t, f);
    near(exact, numeric, 1e-6 + 1e-4 * numeric, `D=${d} T=${t} d=${f}`);
  }
  // d = 0 reduces to the textbook product.
  const d = [0.21, -0.13], t = [1.2e-4, 3.1e-4];
  const { waistMm: w, wavelengthMm: l } = OPTICS;
  near(couplingEfficiency(d, t, 0), Math.exp(-dot(d, d) / w ** 2) * Math.exp(-(((Math.PI * w) / l) ** 2) * dot(t, t)), 1e-12);
});

test('eta is 1 and power is 4.6 mW when aligned', () => {
  near(couplingEfficiency([0, 0], [0, 0], 0), 1, 1e-15);
  const snap = solve(createSim({ seed: 42 }));
  assert.equal(snap.hit, 'coupler');
  near(snap.eta, 1, 1e-6);
  near(snap.powerW, 4.6e-3, 1e-7);
});

test('200 seeds: solvable within range, start as specified, all-zero is not the answer', () => {
  const sim = createSim({ seed: 0 });
  let zeroBest = 0;
  let worst = 0;
  for (let seed = 1; seed <= 200; seed++) {
    sim.reset(seed);
    const start = sim.snapshot();
    assert.equal(start.seed, seed);
    assert.equal(start.hit, 'coupler', `seed ${seed} start`);
    assert.ok(Math.hypot(...start.offsetMm) <= OPTICS.lensClearRadiusMm);
    assert.ok(start.eta < 0.01, `seed ${seed} eta ${start.eta}`);
    assert.ok(start.powerW > OPTICS.meterFloorW, `seed ${seed} power ${start.powerW}`);

    for (const id of KNOBS) sim.set(id, 0);
    zeroBest = Math.max(zeroBest, sim.snapshot().eta);

    const done = solve(sim);
    assert.ok(done.eta > 0.999, `seed ${seed} solved eta ${done.eta}`);
    for (const id of MIRRORS) worst = Math.max(worst, Math.abs(done.knobs[id]));
  }
  assert.ok(worst < 800, `largest knob needed ${worst}`);
  assert.ok(zeroBest < 0.99);
});

test('same seed gives the same start; a new reset gives a new one', () => {
  const a = createSim({ seed: 99 }).snapshot();
  assert.deepEqual(createSim({ seed: 99 }).snapshot(), a);
  const sim = createSim({ seed: 99 });
  sim.reset();
  assert.notEqual(sim.snapshot().seed, 99);
});

test('knobs clamp, subscribers fire only on change, unknown ids throw', () => {
  const sim = createSim({ seed: 5 });
  let calls = 0;
  const off = sim.subscribe((s) => {
    calls++;
    assert.ok(s.segments.length);
  });
  sim.set('m1.yaw', 99999);
  assert.equal(sim.snapshot().knobs['m1.yaw'], 3000);
  sim.nudge('m1.yaw', 10); // already at the limit
  sim.nudge('m1.yaw', NaN);
  assert.equal(calls, 1);
  sim.set('col.focus', -99999);
  near(sim.snapshot().focusMm, -0.5, 1e-12);
  off();
  sim.set('m1.yaw', 0);
  assert.equal(calls, 2);
  assert.throws(() => sim.nudge('m3.yaw', 1));
});

test('missed mirrors and lens: no power, errors reported as specified', () => {
  const sim = createSim({ seed: 11 });
  sim.set('m1.yaw', 3000);
  let s = sim.snapshot();
  assert.equal(s.hit, 'm2-miss');
  assert.equal(s.powerW, 0);
  assert.equal(s.offsetMm, null);
  assert.equal(s.angleMrad, null);
  assert.equal(s.segments.length, 2);
  sim.reset(11);
  sim.nudge('m2.yaw', 700);
  s = sim.snapshot();
  assert.equal(s.hit, 'lens-miss');
  assert.equal(s.powerW, 0);
  assert.equal(s.offsetMm.length, 2);
});

test('defocus lowers coupling and the leak stays tiny', () => {
  assert.ok(couplingEfficiency([0, 0], [0, 0], 0.25) < 0.4);
  assert.ok(claddingLeak([0, 0], [0, 0]) === 2e-4);
  const sim = createSim({ seed: 8 });
  solve(sim);
  sim.set('col.focus', 360);
  assert.ok(sim.snapshot().eta < 0.4);
});

test('formatPower auto-ranges and floors', () => {
  assert.deepEqual(formatPower(1.234e-3), { value: '1.234', unit: 'mW' });
  assert.deepEqual(formatPower(4.6e-3), { value: '4.600', unit: 'mW' });
  assert.deepEqual(formatPower(12.34e-6), { value: '12.34', unit: 'uW' });
  assert.deepEqual(formatPower(920e-9), { value: '920.0', unit: 'nW' });
  assert.deepEqual(formatPower(999.99e-9), { value: '1.000', unit: 'uW' });
  assert.deepEqual(formatPower(1e-9), { value: '1.000', unit: 'nW' });
  assert.deepEqual(formatPower(0.5e-9), { value: '0.0', unit: 'nW' });
  assert.deepEqual(formatPower(0), { value: '0.0', unit: 'nW' });
});

test('calculator: any two of beam diameter, focal length and MFD give the third', () => {
  const d = matchOptics({ focalMm: 11, mfdUm: 4.3 });
  near(d.beamDiameterMm, (4 * 633e-6 * 11) / (Math.PI * 4.3e-3), 1e-12);
  near(d.beamDiameterMm, 2.0617, 1e-4);
  near(matchOptics({ focalMm: 11, beamDiameterMm: d.beamDiameterMm }).mfdUm, 4.3, 1e-9);
  near(matchOptics({ beamDiameterMm: d.beamDiameterMm, mfdUm: 4.3 }).focalMm, 11, 1e-9);
  near(modeMatch(d), 1, 1e-12);
  near(modeMatch(DEFAULT_OPTICS), 1, 1e-12);
  assert.throws(() => matchOptics({ focalMm: 11 }));
  assert.throws(() => matchOptics({ focalMm: 11, mfdUm: 4, beamDiameterMm: 1 }));
  assert.throws(() => matchOptics({ focalMm: -1, mfdUm: 4 }));
});

test('unmatched beam, lens and fiber: closed form still equals the numeric overlap', () => {
  for (const parts of [
    { beamDiameterMm: 1, focalMm: 11, mfdUm: 4.3 },
    { beamDiameterMm: 2, focalMm: 8, mfdUm: 6 },
    { beamDiameterMm: 0.6, focalMm: 15, mfdUm: 12 },
  ]) {
    for (const [d, t, f] of [[[0, 0], [0, 0], 0], [[0.2, -0.1], [1.5e-4, 1e-4], 0.1], [[-0.15, 0.25], [-2e-4, 1e-4], -0.2]]) {
      const numeric = numericEta(d, t, f, parts);
      near(couplingEfficiency(d, t, f, parts), numeric, 1e-6 + 1e-3 * numeric, JSON.stringify(parts));
    }
    near(couplingEfficiency([0, 0], [0, 0], 0, parts), modeMatch(parts), 1e-12);
  }
});

test('setOptics changes the coupling, clamps, notifies, and survives a new target', () => {
  const sim = createSim({ seed: 42 });
  solve(sim);
  let calls = 0;
  sim.subscribe(() => calls++);
  sim.setOptics({ mfdUm: 4.3 });
  let s = sim.snapshot();
  near(s.eta, s.matchEta, 1e-6);
  assert.ok(s.eta < 0.65);
  sim.setOptics(matchOptics({ focalMm: 11, mfdUm: 4.3 })); // bigger beam: matched again
  near(sim.snapshot().eta, 1, 1e-6);
  sim.setOptics({ beamDiameterMm: 99, focalMm: 0.1 });
  s = sim.snapshot();
  assert.equal(s.optics.beamDiameterMm, OPTICS_LIMITS.beamDiameterMm[1]);
  assert.equal(s.optics.focalMm, OPTICS_LIMITS.focalMm[0]);
  assert.equal(calls, 3);
  sim.setOptics({ mfdUm: NaN, focalMm: 0.1 }); // nothing new
  assert.equal(calls, 3);
  assert.throws(() => sim.setOptics({ colour: 1 }));
  sim.reset(5);
  assert.equal(sim.snapshot().optics.focalMm, OPTICS_LIMITS.focalMm[0]);
  assert.deepEqual(sim.snapshot().knobs, createSim({ seed: 5 }).snapshot().knobs); // same start positions
});

test('wavelength: changes the coupling, the calculator and the color', () => {
  const green = matchOptics({ focalMm: 11, mfdUm: 4.3, wavelengthNm: 532 });
  near(green.beamDiameterMm, (4 * 532e-6 * 11) / (Math.PI * 4.3e-3), 1e-12);
  assert.equal(green.wavelengthNm, 532);
  assert.equal('wavelengthNm' in matchOptics({ focalMm: 11, mfdUm: 4.3 }), false);
  near(matchOptics({ beamDiameterMm: green.beamDiameterMm, mfdUm: 4.3, wavelengthNm: 532 }).focalMm, 11, 1e-9);
  near(modeMatch(green), 1, 1e-12);
  for (const [d, t, f] of [[[0.2, -0.1], [1.5e-4, 1e-4], 0.1], [[-0.15, 0.25], [-2e-4, 1e-4], -0.2]]) {
    const parts = { beamDiameterMm: 1.2, focalMm: 11, mfdUm: 6, wavelengthNm: 450 };
    const numeric = numericEta(d, t, f, parts);
    near(couplingEfficiency(d, t, f, parts), numeric, 1e-6 + 1e-3 * numeric);
  }
  const sim = createSim({ seed: 42 });
  solve(sim);
  sim.setOptics({ wavelengthNm: 450 });
  near(sim.snapshot().eta, sim.snapshot().matchEta, 1e-6);
  assert.ok(sim.snapshot().eta < 0.95);
  sim.setOptics({ wavelengthNm: 100 });
  assert.equal(sim.snapshot().optics.wavelengthNm, OPTICS_LIMITS.wavelengthNm[0]);
  sim.setOptics(DEFAULT_OPTICS);
  near(sim.snapshot().eta, 1, 1e-6);

  const [r, g, b] = wavelengthToRgb(633);
  assert.ok(r === 1 && g < 0.2 && b === 0);
  assert.ok(wavelengthToRgb(532)[1] === 1 && wavelengthToRgb(450)[2] === 1);
});
