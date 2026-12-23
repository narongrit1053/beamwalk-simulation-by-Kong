// App entry: one sim, the 3D scene, and the HUD around it.
import { createSim, OPTICS } from './sim/optics.js';
import { createScene } from './scene/index.js';
import { INITIAL_MODE, RATIOS, pairFor, pickModelKnob, toggleAxis, toggleGroup } from './input/mapping.js';
import { bindControls } from './input/controls.js';
import { createKnob } from './ui/knob.js';
import { createHud, percentOf } from './ui/hud.js';
import { createSound, decode } from './ui/effects.js';
import { createOpticsPanel } from './ui/optics-panel.js';
import { createPadMenu } from './ui/pad-menu.js';

const el = (id) => document.getElementById(id);
const canvas = el('scene');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Sharpness of the 3D picture: [name, the scene's resolution step]. The app starts on the lowest.
const GRAPHICS = [['low', 2], ['medium', 1], ['high', 0]];
let graphics = 0;

const sim = createSim();
const hud = createHud();
const sound = createSound();
const panel = createOpticsPanel(el('optics-panel'), sim);
const knobs = { left: createKnob(el('knob-left'), 'left'), right: createKnob(el('knob-right'), 'right') };

let scene = null;
let mode = INITIAL_MODE;
let selected = null;
let ratio = 1; // circles of a stick or drag per knob turn
let turns = 0; // counts mode switches, for the ring spin
let queued = false;
let padShown;

const announce = (text) => (el('announce').textContent = text);
const KNOB_NAMES = {
  'm1.yaw': 'Mirror 1 horizontal', 'm1.pitch': 'Mirror 1 vertical',
  'm2.yaw': 'Mirror 2 horizontal', 'm2.pitch': 'Mirror 2 vertical',
};

function render() {
  queued = false;
  const snapshot = sim.snapshot();
  const reached = hud.render(snapshot);
  panel.render(snapshot);
  const pair = pairFor(mode);
  for (const side of ['left', 'right']) {
    knobs[side].render({
      spec: pair[side],
      deg: snapshot.knobs[pair[side].id],
      focusMm: snapshot.focusMm,
      percent: percentOf(snapshot.powerW),
      selected: selected === side,
      next: mode.next === side,
    });
  }
  if (reached.length) {
    sound.chime();
    for (const { item } of reached) decode(item.firstElementChild, reducedMotion);
    announce(`Reached: ${reached.at(-1).label}`);
  }
}
// Several turns in one frame (two sticks) cost one HUD redraw.
function refresh() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(render);
}

function showMode(changed) {
  const col = mode.group === 'col';
  const pair = pairFor(mode);
  document.body.dataset.group = mode.group;
  el('mode-axis').setAttribute('aria-disabled', String(col));
  el('mode-axis').setAttribute('aria-label', col
    ? 'A: axis, not used for the collimator'
    : `A: axis is ${mode.axis === 'h' ? 'horizontal' : 'vertical'}. Press to switch.`);
  el('mode-group').setAttribute('aria-label', `B: knobs drive the ${col ? 'collimator' : 'mirrors'}. Press to switch.`);
  // Knobs picked on the model can mix axes or groups; only light up what both controls share.
  const ids = [pair.left.id, pair.right.id];
  const lit = {
    col: ids.every((id) => id === 'col.focus'),
    mirrors: ids.every((id) => id !== 'col.focus'),
    h: !col && ids.every((id) => !id.endsWith('.pitch')),
    v: !col && ids.every((id) => !id.endsWith('.yaw')),
  };
  for (const node of document.querySelectorAll('[data-option]')) node.classList.toggle('active', lit[node.dataset.option]);
  scene?.setActive({ left: pair.left.id, right: pair.right.id });
  if (changed) {
    turns++;
    document.body.style.setProperty('--ring-turn', `${turns * 24}deg`);
    for (const node of document.querySelectorAll('[data-option].active')) decode(node, reducedMotion);
    announce(col ? 'Knobs drive the collimator focus, coarse and fine' : `Knobs drive the mirrors, ${mode.axis === 'h' ? 'horizontal' : 'vertical'}`);
  }
  refresh();
}

function select(side) {
  if (side === selected) return;
  selected = side;
  if (!side && document.activeElement?.classList.contains('dial')) document.activeElement.blur();
  scene?.setZoomEnabled(!side);
  refresh();
}

/** The line under the screen size: whether a gamepad is there, and what its buttons do now. */
function showPad() {
  el('pad-state').textContent = padShown === 'standard'
    ? (menu.open ? 'Menu: D-pad · A press · Back' : 'Start: menu · LB/RB: ratio')
    : padShown === 'other' ? 'Gamepad: unknown layout' : 'Gamepad: press a button';
}

function setRatio(value) {
  ratio = value;
  el('gear').querySelector(`input[value="${value}"]`).checked = true;
  el('gear-note').textContent = `${value} circle${value > 1 ? 's' : ''} = 1 turn`;
}

const actions = {
  stepRatio: (by) => setRatio(RATIOS[Math.max(0, Math.min(RATIOS.length - 1, RATIOS.indexOf(ratio) + by))]),
  turn(side, deg) {
    const knob = pairFor(mode)[side];
    const before = sim.snapshot().knobs[knob.id];
    sim.nudge(knob.id, deg * knob.gain);
    const after = sim.snapshot().knobs[knob.id];
    // Detent: a tick each time the knob passes a 5 degree mark.
    if (Math.floor(before / knob.gain / 5) !== Math.floor(after / knob.gain / 5)) {
      sound.tick(Math.max(0, 1 + Math.log10(Math.max(sim.snapshot().powerW, 1e-12) / OPTICS.p0W) / 6.7));
    }
  },
  circle: (side, deg) => actions.turn(side, deg / ratio),
  select,
  selected: () => selected,
  knobAt: (event) => scene?.pickKnob?.(event.clientX, event.clientY, event.pointerType) ?? null,
  label: (id) => (id === 'col.focus' ? 'Lens focus' : KNOB_NAMES[id]),
  pick(id) {
    const picked = pickModelKnob(mode, id);
    mode = picked.mode;
    showMode(false);
    knobs[picked.side].dial.focus({ preventScroll: true });
    select(picked.side);
    const knob = pairFor(mode)[picked.side];
    announce(`${picked.side} control: ${knob.name} ${knob.role}`);
  },
  axis() {
    const next = toggleAxis(mode);
    if (next === mode) return;
    mode = next;
    showMode(true);
  },
  group() {
    mode = toggleGroup(mode);
    showMode(true);
  },
  pad(pad) {
    const state = !pad ? 'none' : pad.mapping === 'standard' ? 'standard' : 'other';
    if (state === padShown) return;
    const was = padShown;
    padShown = state;
    showPad();
    el('pad-state').classList.toggle('on', Boolean(pad));
    if (was !== undefined) announce(pad ? 'Gamepad connected' : 'Gamepad disconnected');
  },
};

const panels = [el('optics-panel'), el('map-panel')];
const menu = createPadMenu({ panels, closePanel: (sheet) => showPanel(sheet, false), changed: showPad });
bindControls({ canvas, dials: { left: knobs.left.dial, right: knobs.right.dial }, actions, menu });

el('gear').addEventListener('change', (event) => setRatio(Number(event.target.value)));
function showGraphics() {
  const [name, step] = GRAPHICS[graphics];
  el('graphics').textContent = `Graphics: ${name}`;
  scene?.setQuality(step);
}
el('graphics').addEventListener('click', () => {
  graphics = (graphics + 1) % GRAPHICS.length;
  showGraphics();
  announce(`Graphics ${GRAPHICS[graphics][0]}`);
});
el('mode-axis').addEventListener('click', actions.axis);
el('mode-group').addEventListener('click', actions.group);
el('new-target').addEventListener('click', () => {
  hud.reset();
  sim.reset();
  announce('New target. The checklist and peak are cleared.');
});
el('sound').addEventListener('click', () => {
  const on = sound.toggle();
  el('sound').textContent = `Sound ${on ? 'on' : 'off'}`;
  el('sound').setAttribute('aria-pressed', String(on));
});
el('scopes-toggle').addEventListener('click', () => {
  const hidden = document.body.classList.toggle('no-scopes');
  el('scopes-toggle').setAttribute('aria-pressed', String(!hidden));
});
for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => {
    scene?.setView(button.dataset.view);
    for (const other of document.querySelectorAll('[data-view]')) other.setAttribute('aria-pressed', String(other === button));
  });
}
// One sheet at a time; each is opened by the button that names it in aria-controls.
const toggleOf = (sheet) => document.querySelector(`[aria-controls="${sheet.id}"]`);
function showPanel(sheet, open) {
  if (open) for (const other of panels) if (other !== sheet && !other.hidden) showPanel(other, false);
  const held = sheet.contains(document.activeElement);
  sheet.hidden = !open;
  toggleOf(sheet).setAttribute('aria-expanded', String(open));
  if (open) {
    select(null);
    if (sheet.id === 'optics-panel') panel.prefill();
  } else if (held) toggleOf(sheet).focus();
}
for (const sheet of panels) {
  toggleOf(sheet).addEventListener('click', () => showPanel(sheet, sheet.hidden));
  sheet.querySelector('.close').addEventListener('click', () => showPanel(sheet, false));
  sheet.addEventListener('keydown', (event) => event.key === 'Escape' && showPanel(sheet, false));
  // Typing or sliding in a sheet must not also turn a knob with the wheel.
  sheet.addEventListener('focusin', () => select(null));
}
el('capture').addEventListener('click', async () => {
  if (!scene) return;
  try {
    const url = URL.createObjectURL(await scene.capture());
    Object.assign(document.createElement('a'), { href: url, download: `beam-walk-${sim.snapshot().seed}.png` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Picture saved');
  } catch (error) {
    console.error(error);
    announce('The picture could not be saved');
  }
});

const stats = () => {
  el('size').textContent = `${innerWidth}×${innerHeight}`;
  el('fps').textContent = scene ? `${scene.stats.fps} fps` : '';
};
setInterval(stats, 500);
addEventListener('resize', stats);

sim.subscribe(refresh);
showMode(false);
render();
stats();

// The 3D meter draws text on a canvas, so the font has to be there first.
await document.fonts.load('600 40px "JetBrains Mono"').catch(() => {});
try {
  scene = await createScene(canvas, {
    reducedMotion,
    onProgress: (fraction) => (el('intro-progress').textContent = `${Math.round(fraction * 100)} %`),
  });
  sim.subscribe(scene.update);
  scene.update(sim.snapshot()); // subscribe only reports changes
  scene.setZoomEnabled(!selected);
  showGraphics();
  showMode(false);
  el('intro').classList.add('done');
} catch (error) {
  console.error(error);
  el('intro').classList.add('failed');
  el('intro-progress').textContent = error.message;
}
