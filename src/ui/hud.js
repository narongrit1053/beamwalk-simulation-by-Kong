// Power readout, coupling checklist and the two aiming reticles.
import { formatPower, matchOptics, DEFAULT_OPTICS, OPTICS } from '../sim/optics.js';

export const MILESTONES = [
  { percent: 1, label: 'First light · 1 %' },
  { percent: 10, label: '10 % coupling' },
  { percent: 50, label: '50 % coupling' },
  { percent: 80, label: '80 % · aligned' },
];
const FULL_W = OPTICS.p0W * OPTICS.peakTransmission;
const LOG_LO = Math.log10(OPTICS.meterFloorW);
const LOG_HI = Math.log10(OPTICS.p0W); // same 1 nW to 5 mW span as the 3D meter
const logLevel = (watts) => Math.max(0, Math.min(1, (Math.log10(Math.max(watts, 1e-12)) - LOG_LO) / (LOG_HI - LOG_LO)));
export const percentOf = (watts) => (watts >= OPTICS.meterFloorW ? (watts / FULL_W) * 100 : 0);
const percentText = (p) => p.toFixed(p >= 10 ? 1 : p >= 0.1 ? 2 : 3);
const unitText = (unit) => (unit === 'uW' ? 'µW' : unit);

// Reticle: square-root scale, so the last few hundredths near the centre stay readable.
const RADIUS = 52;
const SCOPES = [
  { key: 'offsetMm', range: 2.5, digits: 2 },
  { key: 'angleMrad', range: 5, digits: 2 },
];

/** Error that costs a fifth of the best coupling these parts allow: offset (mm) and angle (mrad). */
export function goodZones({ beamDiameterMm, focalMm, mfdUm, wavelengthNm = DEFAULT_OPTICS.wavelengthNm }) {
  const w1 = (beamDiameterMm / 2) ** 2;
  const w2 = (matchOptics({ focalMm, mfdUm, wavelengthNm }).beamDiameterMm / 2) ** 2; // fiber mode at the lens
  const loss = Math.sqrt(-Math.log(0.8));
  return {
    offsetMm: loss * Math.sqrt((w1 + w2) / 2),
    angleMrad: ((loss * wavelengthNm * 1e-6) / (Math.PI * Math.sqrt((2 * w1 * w2) / (w1 + w2)))) * 1000,
  };
}

const STATUS = {
  'm1-miss': 'Beam misses mirror 1',
  'm2-miss': 'Beam misses mirror 2',
  'lens-miss': 'Beam misses the lens',
};

export function createHud(doc = document) {
  const el = (id) => doc.getElementById(id);
  let peakW = 0;
  let partsKey = '';
  let zones = null;
  const done = new Set();

  const list = el('checklist');
  list.innerHTML = MILESTONES.map((m) => `<li data-percent="${m.percent}" data-short="${m.percent} %"><span>${m.label}</span></li>`).join('');

  const scopes = SCOPES.map((scope) => {
    const node = el(`scope-${scope.key}`);
    return { ...scope, node, dot: node.querySelector('.dot'), value: node.querySelector('[data-value]') };
  });

  function render(snapshot) {
    const { powerW, hit, optics, matchEta } = snapshot;
    const parts = Object.values(optics).join();
    if (parts !== partsKey) {
      partsKey = parts;
      peakW = 0; // a peak made with other parts says nothing about these
      zones = goodZones(optics);
      for (const scope of scopes) {
        scope.node.querySelector('.zone').setAttribute('r', String(RADIUS * Math.sqrt(Math.min(1, zones[scope.key] / scope.range))));
      }
    }
    const limit = matchEta * 100;
    const { value, unit } = formatPower(powerW);
    const percent = percentOf(powerW);
    peakW = Math.max(peakW, powerW);
    const peak = percentOf(peakW);

    el('power-value').textContent = value;
    el('power-unit').textContent = unitText(unit);
    el('coupling').textContent = `${percentText(percent)} %`;
    el('peak').textContent = `${percentText(peak)} %`;
    el('linear-fill').style.transform = `scaleX(${Math.min(1, percent / 100)})`;
    el('linear-peak').style.left = `${Math.min(100, peak)}%`;
    el('log-fill').style.clipPath = `inset(0 ${(1 - logLevel(powerW)) * 100}% 0 0)`;
    el('log-peak').style.left = `${logLevel(peakW) * 100}%`;
    const capped = limit < 99.5;
    el('limit').hidden = el('linear-limit').hidden = !capped;
    el('limit').textContent = `Limit ${percentText(limit)} %`;
    el('linear-limit').style.left = `${limit}%`;
    el('status').textContent =
      STATUS[hit] ??
      (limit < 80 && percent >= 1 && percent >= limit * 0.97 ? 'As good as these parts allow' : percent >= 80 ? 'Aligned. Lovely.' : percent >= 50 ? 'Nearly there'
        : percent >= 10 ? 'Keep walking' : percent >= 1 ? 'First light' : 'On the lens · follow the faint signal');
    doc.body.classList.toggle('aligned', percent >= 80);

    const reached = [];
    for (const milestone of MILESTONES) {
      if (percent >= milestone.percent && !done.has(milestone.percent)) {
        done.add(milestone.percent);
        const item = list.querySelector(`[data-percent="${milestone.percent}"]`);
        item.classList.add('done');
        reached.push({ ...milestone, item });
      }
    }

    for (const scope of scopes) {
      const error = snapshot[scope.key];
      scope.node.classList.toggle('blind', !error);
      if (!error) {
        scope.value.textContent = 'no beam';
        continue;
      }
      const [h, v] = error;
      const size = Math.hypot(h, v);
      const r = RADIUS * Math.sqrt(Math.min(1, size / scope.range));
      scope.dot.style.transform = size ? `translate(${(h / size) * r}px, ${(-v / size) * r}px)` : 'none';
      scope.node.classList.toggle('outside', size > scope.range);
      scope.node.classList.toggle('good', size <= zones[scope.key]);
      scope.value.textContent = `h ${h.toFixed(scope.digits)} · v ${v.toFixed(scope.digits)}`;
    }
    return reached;
  }

  function reset() {
    peakW = 0;
    done.clear();
    for (const item of list.children) item.classList.remove('done');
  }

  return { render, reset };
}
