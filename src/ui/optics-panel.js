// Bench optics (wavelength, beam diameter, lens focal length, fiber MFD) and the three-way matching calculator.
import { matchOptics, wavelengthToRgb, DEFAULT_OPTICS, OPTICS_LIMITS } from '../sim/optics.js';

const FIELDS = {
  wavelengthNm: { name: 'Wavelength', short: 'λ', unit: 'nm', digits: 0, step: 1 },
  beamDiameterMm: { name: 'Beam diameter', short: 'D', unit: 'mm', digits: 3, step: 0.01 },
  focalMm: { name: 'Lens focal length', short: 'f', unit: 'mm', digits: 2, step: 0.1 },
  mfdUm: { name: 'Fiber MFD', short: 'MFD', unit: 'µm', digits: 2, step: 0.01 },
};
const SETTINGS = Object.keys(FIELDS);
const KEYS = SETTINGS.slice(1); // what the calculator solves for; the wavelength is the laser's
const show = (key, value) => String(Number(value.toFixed(FIELDS[key].digits)));
const within = (key, value) => value >= OPTICS_LIMITS[key][0] && value <= OPTICS_LIMITS[key][1];

const label = (key) => `${FIELDS[key].name} <i class="unit">${FIELDS[key].unit}</i>`;

export function createOpticsPanel(root, sim) {
  root.innerHTML = `
    <form class="bench-optics" novalidate>
      <h2>Bench optics</h2>
      ${SETTINGS.map((key) => {
    const [min, max] = OPTICS_LIMITS[key];
    const bounds = `min="${min}" max="${max}" step="${FIELDS[key].step}"`;
    return `<div class="field">
          <label for="set-${key}">${label(key)}</label>
          <input type="range" data-slide="${key}" ${bounds} aria-label="${FIELDS[key].name} slider">
          <input type="number" id="set-${key}" data-set="${key}" ${bounds} inputmode="decimal">
        </div>`;
  }).join('')}
      <p class="limit-line">Best coupling with these: <b data-best></b></p>
      <button type="button" data-matched>Match parts to this color</button>
    </form>
    <form class="calculator" novalidate>
      <h2>Calculator · <span class="unit">MFD = 4λf / πD</span></h2>
      <fieldset>
        <legend>Find</legend>
        ${KEYS.map((key) => `<label><input type="radio" name="find" value="${key}"><span>${FIELDS[key].name}</span></label>`).join('')}
      </fieldset>
      ${KEYS.map((key) => `<div class="field known" data-known="${key}">
          <label for="calc-${key}">Known: ${label(key)}</label>
          <input type="number" id="calc-${key}" data-calc="${key}" min="0" step="${FIELDS[key].step}" inputmode="decimal">
        </div>`).join('')}
      <p class="result" aria-live="polite"><span data-result></span></p>
      <p class="warn" data-warn></p>
      <button type="button" data-apply>Use on bench</button>
    </form>
    <button type="button" class="close" aria-label="Close optics panel">Close</button>`;

  const $ = (selector) => root.querySelector(selector);
  const calculator = $('.calculator');
  const calcInput = (key) => $(`[data-calc="${key}"]`);
  let answer = null;

  function solve() {
    const find = calculator.elements.find.value;
    const known = Object.fromEntries(KEYS.filter((key) => key !== find).map((key) => [key, calcInput(key).valueAsNumber]));
    for (const key of KEYS) $(`[data-known="${key}"]`).hidden = key === find;
    const valid = Object.values(known).every((v) => Number.isFinite(v) && v > 0);
    const { wavelengthNm } = sim.snapshot().optics;
    answer = valid ? matchOptics({ ...known, wavelengthNm }) : null;
    const { short, unit } = FIELDS[find];
    $('[data-result]').innerHTML = answer
      ? `${short} = <b>${answer[find].toFixed(3)}</b> <i class="unit">${unit}</i> at <i class="unit">${show('wavelengthNm', wavelengthNm)} nm</i>`
      : 'Enter both values above zero';
    const outside = answer ? KEYS.filter((key) => !within(key, answer[key])) : [];
    $('[data-warn]').textContent = outside.length
      ? `Outside the bench range: ${outside.map((key) => `${FIELDS[key].name} ${OPTICS_LIMITS[key].join(' to ')} ${FIELDS[key].unit}`).join(', ')}`
      : '';
    $('[data-apply]').disabled = !answer || outside.length > 0;
  }

  /** Start the calculator from what is on the bench. */
  function prefill() {
    const { optics } = sim.snapshot();
    for (const key of KEYS) calcInput(key).value = show(key, optics[key]);
    solve();
  }

  root.addEventListener('input', (event) => {
    const { slide, set, calc } = event.target.dataset;
    const key = slide ?? set;
    // Typed values apply once they are in range, so "0." on the way to "0.8" does not jump to the minimum.
    if (key && within(key, event.target.valueAsNumber)) sim.setOptics({ [key]: event.target.valueAsNumber });
    if (calc || event.target.name === 'find' || key === 'wavelengthNm') solve();
  });
  // Leaving a box puts back the value really in use (clamped to the bench range).
  root.addEventListener('change', (event) => {
    const key = event.target.dataset.set;
    if (!key) return;
    if (Number.isFinite(event.target.valueAsNumber)) sim.setOptics({ [key]: event.target.valueAsNumber });
    event.target.value = show(key, sim.snapshot().optics[key]);
    solve();
  });
  root.addEventListener('submit', (event) => event.preventDefault());
  // Default beam and lens with the fiber that suits the chosen color.
  $('[data-matched]').addEventListener('click', () => {
    const { beamDiameterMm, focalMm } = DEFAULT_OPTICS;
    sim.setOptics(matchOptics({ beamDiameterMm, focalMm, wavelengthNm: sim.snapshot().optics.wavelengthNm }));
  });
  $('[data-apply]').addEventListener('click', () => sim.setOptics(answer));

  calculator.elements.find.value = 'beamDiameterMm';
  prefill();

  return {
    prefill,
    render({ optics, matchEta }) {
      const rgb = wavelengthToRgb(optics.wavelengthNm).map((c) => Math.round(c * 255));
      $('[data-slide="wavelengthNm"]').style.accentColor = `rgb(${rgb.join(' ')})`;
      for (const key of SETTINGS) {
        const number = $(`[data-set="${key}"]`);
        if (document.activeElement !== number) number.value = show(key, optics[key]);
        $(`[data-slide="${key}"]`).value = String(optics[key]);
      }
      $('[data-best]').textContent = `${(matchEta * 100).toFixed(1)} %`;
    },
  };
}
