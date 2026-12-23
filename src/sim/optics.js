// Beam-walking optics. Pure maths: no DOM, no Three.js. Units: mm, rad unless the name says otherwise.

export const KNOBS = Object.freeze(['m1.yaw', 'm1.pitch', 'm2.yaw', 'm2.pitch', 'col.focus']);

export const OPTICS = Object.freeze({
  wavelengthMm: 633e-6,
  p0W: 5e-3,
  waistMm: 0.5,
  focalMm: 11,
  peakTransmission: 0.92,
  lensClearRadiusMm: 2.5,
  mirrorClearRadiusMm: 11.4,
  meterFloorW: 1e-9,
  mirrorRadPerDeg: 8e-3 / 360,
  mirrorKnobLimitDeg: 3000,
  focusMmPerDeg: 0.25 / 360,
  focusLimitMm: 0.5,
});

const S = Math.SQRT1_2;
export const LAYOUT = Object.freeze({
  beamHeight: 100,
  laser: Object.freeze([-250, 100, 150]),
  laserDir: Object.freeze([1, 0, 0]),
  m1: Object.freeze({ centre: Object.freeze([0, 100, 150]), n0: Object.freeze([-S, 0, -S]) }),
  m2: Object.freeze({ centre: Object.freeze([0, 100, -150]), n0: Object.freeze([S, 0, S]) }),
  coupler: Object.freeze([250, 100, -150]),
  // Plain bounding box that catches a beam which has left the optics.
  bounds: Object.freeze({ min: Object.freeze([-600, 0, -500]), max: Object.freeze([600, 500, 500]) }),
});

const KNOB_LIMIT = {
  'm1.yaw': OPTICS.mirrorKnobLimitDeg,
  'm1.pitch': OPTICS.mirrorKnobLimitDeg,
  'm2.yaw': OPTICS.mirrorKnobLimitDeg,
  'm2.pitch': OPTICS.mirrorKnobLimitDeg,
  'col.focus': OPTICS.focusLimitMm / OPTICS.focusMmPerDeg, // 720 deg
};
const MOUNT_HALF_SIZE = 25; // a miss beyond this passes the mount and flies on
const COUPLER_BODY_RADIUS = 14;

// ---------- small vector helpers ----------
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};
// Rodrigues rotation of v about the unit axis k.
const rotate = (v, k, angle) => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const kv = cross(k, v);
  const kd = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
};

export const reflect = (d, n) => add(d, n, -2 * dot(d, n));

/** Mirror normal: n0 turned about +Y by yaw, then about r = normalize(Y x n0) by pitch. */
export function mirrorNormal(n0, yawRad, pitchRad) {
  const r = norm(cross([0, 1, 0], n0));
  return rotate(rotate(n0, [0, 1, 0], yawRad), r, pitchRad);
}

// ---------- lens and fiber matching ----------
// A collimated beam of 1/e^2 diameter D, focused by a lens f, fills a fiber of mode-field diameter MFD
// exactly when D * MFD = 4 * wavelength * f / pi.
const DEFAULT_NM = 633;
const matchProduct = (focalMm, wavelengthNm = DEFAULT_NM) => (4 * wavelengthNm * 1e-6 * focalMm) / Math.PI; // mm^2

/**
 * The calculator: give any two of { beamDiameterMm, focalMm, mfdUm } and get all three back.
 * Add wavelengthNm for any other color than 633 nm; it is returned too when given.
 *   f, MFD -> D = 4 lambda f / (pi MFD)
 *   f, D   -> MFD = 4 lambda f / (pi D)
 *   D, MFD -> f = pi D MFD / (4 lambda)
 */
export function matchOptics({ beamDiameterMm, focalMm, mfdUm, wavelengthNm } = {}) {
  const given = (v) => Number.isFinite(v) && v > 0;
  if ([beamDiameterMm, focalMm, mfdUm].filter(given).length !== 2) {
    throw new Error('optics: give exactly two of beamDiameterMm, focalMm and mfdUm, each above zero');
  }
  const nm = given(wavelengthNm) ? wavelengthNm : DEFAULT_NM;
  const out = { beamDiameterMm, focalMm, mfdUm };
  if (!given(beamDiameterMm)) out.beamDiameterMm = matchProduct(focalMm, nm) / (mfdUm / 1000);
  else if (!given(mfdUm)) out.mfdUm = (matchProduct(focalMm, nm) / beamDiameterMm) * 1000;
  else out.focalMm = (beamDiameterMm * (mfdUm / 1000)) / matchProduct(1, nm);
  if (given(wavelengthNm)) out.wavelengthNm = wavelengthNm;
  return out;
}

/** The adjustable parts. The default fiber is the one that matches the default beam and lens. */
export const DEFAULT_OPTICS = Object.freeze(
  matchOptics({ beamDiameterMm: 2 * OPTICS.waistMm, focalMm: OPTICS.focalMm, wavelengthNm: DEFAULT_NM }),
);
export const OPTICS_LIMITS = Object.freeze({
  beamDiameterMm: Object.freeze([0.3, 3]),
  focalMm: Object.freeze([2, 30]),
  mfdUm: Object.freeze([2, 20]),
  wavelengthNm: Object.freeze([400, 700]), // visible light, so that the beam has a color
});

/** Approximate color of a visible wavelength, as sRGB [r, g, b] from 0 to 1 (Bruton's ramps). */
export function wavelengthToRgb(nm = DEFAULT_NM) {
  const clamp = (v) => Math.min(1, Math.max(0, v));
  if (nm < 440) return [clamp((440 - nm) / 60), 0, 1];
  if (nm < 490) return [0, clamp((nm - 440) / 50), 1];
  if (nm < 510) return [0, 1, clamp((510 - nm) / 20)];
  if (nm < 580) return [clamp((nm - 510) / 70), 1, 0];
  return [1, clamp((645 - nm) / 65), 0];
}

// 1/e^2 radii at the lens: the laser beam, and the fiber mode seen back through the lens.
const radii = ({ beamDiameterMm, focalMm, mfdUm, wavelengthNm }) => [
  beamDiameterMm / 2,
  matchProduct(focalMm, wavelengthNm) / (mfdUm / 1000) / 2,
];

/** Best coupling the chosen beam, lens and fiber allow (1 when they match). */
export function modeMatch(parts = DEFAULT_OPTICS) {
  const [w1, w2] = radii(parts);
  return ((2 * w1 * w2) / (w1 * w1 + w2 * w2)) ** 2;
}

/**
 * Exact overlap of the laser's Gaussian mode (radius w1) with the fiber's (w2): lateral offset D (mm),
 * angle T (rad) and a wavefront curvature 1/R = focusMm / f^2 on the fiber mode.
 */
export function couplingEfficiency(offsetMm, angleRad, focusMm = 0, parts = DEFAULT_OPTICS) {
  const [w1, w2] = radii(parts);
  const f = parts.focalMm;
  const k = (2 * Math.PI) / ((parts.wavelengthNm ?? DEFAULT_NM) * 1e-6);
  const ar = 1 / (w1 * w1) + 1 / (w2 * w2);
  const ai = (k * focusMm) / (2 * f * f);
  const a2 = ar * ar + ai * ai;
  let bbr = 0;
  let bbi = 0;
  let d2 = 0;
  for (let i = 0; i < 2; i++) {
    const br = (2 * offsetMm[i]) / (w1 * w1);
    const bi = k * angleRad[i];
    bbr += br * br - bi * bi;
    bbi += 2 * br * bi;
    d2 += offsetMm[i] * offsetMm[i];
  }
  const re = (bbr * ar + bbi * ai) / (2 * a2); // Re(B.B / 2A)
  return (4 / (w1 * w1 * w2 * w2 * a2)) * Math.exp(re - (2 * d2) / (w1 * w1));
}

/** Weak cladding-light response that gives the player a gradient to follow. */
export function claddingLeak(offsetMm, angleRad) {
  const d2 = offsetMm[0] ** 2 + offsetMm[1] ** 2;
  const t2 = angleRad[0] ** 2 + angleRad[1] ** 2;
  return 2e-4 * Math.exp(-d2 / 4) * Math.exp(-t2 / 0.005 ** 2);
}

// ---------- seeded hidden target ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function couplerFrame(rand) {
  const span = () => rand() * 2 - 1;
  const oy = span() * 1; // mm
  const oz = span() * 1;
  const tv = span() * 2e-3; // rad
  const th = span() * 2e-3;
  const axis = norm([1, Math.tan(tv), Math.tan(th)]);
  const h = norm(cross(axis, [0, 1, 0])); // +z: to the right, looking along the beam
  const v = cross(h, axis); // +y: up
  const centre = [LAYOUT.coupler[0], LAYOUT.coupler[1] + oy, LAYOUT.coupler[2] + oz];
  return { centre, axis, h, v };
}

// ---------- ray trace ----------
function exitBounds(o, d) {
  const { min, max } = LAYOUT.bounds;
  let t = Infinity;
  for (let i = 0; i < 3; i++) {
    if (d[i] > 1e-12) t = Math.min(t, (max[i] - o[i]) / d[i]);
    else if (d[i] < -1e-12) t = Math.min(t, (min[i] - o[i]) / d[i]);
  }
  return add(o, d, Math.max(0, t));
}

function trace(knobs, frame) {
  const segments = [];
  let o = [...LAYOUT.laser];
  let d = [...LAYOUT.laserDir];
  const push = (to) => segments.push({ from: [...o], to: [...to] });

  for (const [name, mirror] of [['m1', LAYOUT.m1], ['m2', LAYOUT.m2]]) {
    const n = mirrorNormal(
      mirror.n0,
      knobs[`${name}.yaw`] * OPTICS.mirrorRadPerDeg,
      knobs[`${name}.pitch`] * OPTICS.mirrorRadPerDeg,
    );
    const denom = dot(d, n);
    const t = denom < -1e-9 ? dot(sub(mirror.centre, o), n) / denom : -1;
    const hit = t > 0 ? add(o, d, t) : null;
    const radial = hit ? Math.hypot(...sub(hit, mirror.centre)) : Infinity;
    if (radial > OPTICS.mirrorClearRadiusMm) {
      // Hits the mount face, or passes it and flies on to the bounding box.
      push(radial <= MOUNT_HALF_SIZE ? hit : exitBounds(o, d));
      return { segments, hit: `${name}-miss`, offset: null, angle: null };
    }
    push(hit);
    o = hit;
    d = norm(reflect(d, n));
  }

  const along = dot(d, frame.axis);
  const t = along > 1e-9 ? dot(sub(frame.centre, o), frame.axis) / along : -1;
  if (t <= 0) {
    push(exitBounds(o, d));
    return { segments, hit: 'lens-miss', offset: null, angle: null };
  }
  const end = add(o, d, t);
  const rel = sub(end, frame.centre);
  const offset = [dot(rel, frame.h), dot(rel, frame.v)];
  const angle = [Math.atan2(dot(d, frame.h), along), Math.atan2(dot(d, frame.v), along)];
  const radial = Math.hypot(...offset);
  push(radial <= COUPLER_BODY_RADIUS ? end : exitBounds(o, d));
  return { segments, hit: radial <= OPTICS.lensClearRadiusMm ? 'coupler' : 'lens-miss', offset, angle };
}

function evaluate(knobs, frame, parts = DEFAULT_OPTICS) {
  const ray = trace(knobs, frame);
  const focusMm = knobs['col.focus'] * OPTICS.focusMmPerDeg;
  let eta = 0;
  let powerW = 0;
  if (ray.hit === 'coupler') {
    eta = couplingEfficiency(ray.offset, ray.angle, focusMm, parts);
    powerW = OPTICS.p0W * OPTICS.peakTransmission * Math.max(eta, claddingLeak(ray.offset, ray.angle));
  }
  return { ray, focusMm, eta, powerW };
}

// ---------- start position ----------
// Newton solve: mirror knobs that give a wanted offset (mm) and angle (rad) at the coupler.
function solveKnobs(frame, offset, angle) {
  const ids = ['m1.yaw', 'm1.pitch', 'm2.yaw', 'm2.pitch'];
  const want = [offset[0], offset[1], angle[0] * 1000, angle[1] * 1000];
  const x = [0, 0, 0, 0];
  const residual = (values) => {
    const knobs = { 'col.focus': 0 };
    ids.forEach((id, i) => (knobs[id] = values[i]));
    const ray = trace(knobs, frame);
    if (!ray.offset) return null;
    return [ray.offset[0], ray.offset[1], ray.angle[0] * 1000, ray.angle[1] * 1000].map((v, i) => v - want[i]);
  };
  for (let iteration = 0; iteration < 12; iteration++) {
    const r = residual(x);
    if (!r) return null;
    if (Math.max(...r.map(Math.abs)) < 1e-7) return x;
    const jac = [0, 1, 2, 3].map(() => [0, 0, 0, 0, 0]);
    for (let j = 0; j < 4; j++) {
      const probe = [...x];
      probe[j] += 0.5;
      const rp = residual(probe);
      if (!rp) return null;
      for (let i = 0; i < 4; i++) jac[i][j] = (rp[i] - r[i]) / 0.5;
    }
    for (let i = 0; i < 4; i++) jac[i][4] = r[i];
    // Gauss-Jordan with partial pivoting.
    for (let c = 0; c < 4; c++) {
      let p = c;
      for (let i = c + 1; i < 4; i++) if (Math.abs(jac[i][c]) > Math.abs(jac[p][c])) p = i;
      [jac[c], jac[p]] = [jac[p], jac[c]];
      if (Math.abs(jac[c][c]) < 1e-12) return null;
      for (let i = 0; i < 4; i++) {
        if (i === c) continue;
        const factor = jac[i][c] / jac[c][c];
        for (let j = c; j < 5; j++) jac[i][j] -= factor * jac[c][j];
      }
    }
    for (let i = 0; i < 4; i++) x[i] -= jac[i][4] / jac[i][i];
  }
  return x;
}

function pickStart(rand, frame) {
  const polar = (min, max) => {
    const radius = min + rand() * (max - min);
    const phi = rand() * Math.PI * 2;
    return [radius * Math.cos(phi), radius * Math.sin(phi)];
  };
  for (let attempt = 0; attempt < 200; attempt++) {
    const offset = polar(0.8, 1.6);
    const angle = polar(1e-3, 3e-3);
    const x = solveKnobs(frame, offset, angle);
    if (!x) continue;
    const focus = (rand() < 0.5 ? -1 : 1) * Math.round(100 + rand() * 100); // 0.07 to 0.14 mm off
    const knobs = {
      'm1.yaw': Math.round(x[0]),
      'm1.pitch': Math.round(x[1]),
      'm2.yaw': Math.round(x[2]),
      'm2.pitch': Math.round(x[3]),
      'col.focus': focus,
    };
    const state = evaluate(knobs, frame);
    if (state.ray.hit === 'coupler' && state.eta < 0.01 && state.powerW > OPTICS.meterFloorW) return knobs;
  }
  throw new Error('optics: no valid start position for this seed');
}

export function createSim({ seed } = {}) {
  const listeners = new Set();
  let currentSeed;
  let frame;
  let knobs;
  let parts = { ...DEFAULT_OPTICS }; // kept across resets
  let cache = null;

  const randomSeed = () => Math.floor(Math.random() * 4294967296) >>> 0;

  function load(nextSeed) {
    currentSeed = (nextSeed ?? randomSeed()) >>> 0;
    const rand = mulberry32(currentSeed);
    frame = couplerFrame(rand);
    knobs = pickStart(rand, frame);
    cache = null;
  }

  function snapshot() {
    cache ??= evaluate(knobs, frame, parts);
    const { ray, focusMm, eta, powerW } = cache;
    return {
      seed: currentSeed,
      knobs: { ...knobs },
      segments: ray.segments.map((s) => ({ from: [...s.from], to: [...s.to] })),
      hit: ray.hit,
      offsetMm: ray.offset ? [...ray.offset] : null,
      angleMrad: ray.angle ? [ray.angle[0] * 1000, ray.angle[1] * 1000] : null,
      focusMm,
      eta,
      powerW,
      optics: { ...parts },
      matchEta: modeMatch(parts),
    };
  }

  function emit() {
    for (const fn of [...listeners]) fn(snapshot());
  }

  function set(id, deg) {
    if (!KNOBS.includes(id)) throw new Error(`optics: unknown knob "${id}"`);
    if (!Number.isFinite(deg)) return;
    const limit = KNOB_LIMIT[id];
    const next = Math.min(limit, Math.max(-limit, deg));
    if (next === knobs[id]) return;
    knobs[id] = next;
    cache = null;
    emit();
  }

  /** Change beam diameter, lens focal length, fiber MFD and/or wavelength. Values are kept within OPTICS_LIMITS. */
  function setOptics(changes = {}) {
    let changed = false;
    for (const [key, value] of Object.entries(changes)) {
      if (!Object.hasOwn(OPTICS_LIMITS, key)) throw new Error(`optics: unknown setting "${key}"`);
      if (!Number.isFinite(value)) continue;
      const [min, max] = OPTICS_LIMITS[key];
      const next = Math.min(max, Math.max(min, value));
      if (next === parts[key]) continue;
      parts = { ...parts, [key]: next };
      changed = true;
    }
    if (!changed) return;
    cache = null;
    emit();
  }

  load(seed);

  return {
    set,
    setOptics,
    nudge(id, deltaDeg) {
      set(id, (knobs[id] ?? 0) + deltaDeg);
    },
    reset(nextSeed) {
      load(nextSeed);
      emit();
    },
    snapshot,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** Auto-ranged power reading with four significant figures. */
export function formatPower(watts) {
  if (!Number.isFinite(watts) || watts < OPTICS.meterFloorW) return { value: '0.0', unit: 'nW' };
  const units = ['nW', 'uW', 'mW'];
  let v = watts / 1e-9;
  let u = 0;
  while (v >= 999.95 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  const decimals = v >= 99.995 ? 1 : v >= 9.9995 ? 2 : 3;
  return { value: v.toFixed(decimals), unit: units[u] };
}
