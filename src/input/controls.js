// DOM wiring for mouse, touch, keyboard and gamepad. Every turn goes out through actions.turn;
// circling (a stick or a drag) goes through actions.circle, which applies the chosen ratio first.
import { createWheel, createPadReader, swept, WHEEL } from './mapping.js';

const ARROWS = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 9, PageDown: -9 };

/** actions: { turn(side, deg), circle(side, deg), select(side|null), selected(), axis(), group(), pad(pad|null), knobAt(event), pick(id), label(id), stepRatio(by) } */
export function bindControls({ canvas, dials, actions, menu }) {
  const wheel = createWheel();

  // Capture phase: runs before the camera controls, so a selected knob keeps the wheel.
  addEventListener('wheel', (event) => {
    const side = actions.selected();
    if (!side || event.ctrlKey) return; // Ctrl+wheel stays browser zoom
    event.preventDefault();
    event.stopPropagation();
    const deg = wheel(event);
    if (deg) actions.turn(side, deg);
  }, { passive: false, capture: true });

  for (const [side, dial] of Object.entries(dials)) {
    let last = null; // drag angle, for touch screens and for dragging with a mouse
    const angleAt = (event) => {
      const box = dial.getBoundingClientRect();
      const x = event.clientX - box.left - box.width / 2;
      const y = event.clientY - box.top - box.height / 2;
      return Math.hypot(x, y) < 10 ? null : (Math.atan2(y, x) * 180) / Math.PI;
    };
    dial.addEventListener('pointerdown', (event) => {
      if (event.button) return;
      actions.select(side);
      dial.setPointerCapture(event.pointerId);
      last = angleAt(event);
    });
    dial.addEventListener('pointermove', (event) => {
      if (!dial.hasPointerCapture(event.pointerId)) return;
      const angle = angleAt(event);
      if (angle !== null && last !== null) {
        const delta = swept(last, angle);
        if (delta) actions.circle(side, delta);
      }
      last = angle;
    });
    dial.addEventListener('focus', () => actions.select(side));
    dial.addEventListener('keydown', (event) => {
      const notches = ARROWS[event.key];
      if (!notches || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      actions.select(side);
      actions.turn(side, notches * (event.shiftKey ? WHEEL.fineStep : WHEEL.step));
    });
  }

  // A click (not an orbit drag) on a model knob picks it; on empty space it releases the knob.
  let down = null;
  canvas.addEventListener('pointerdown', (event) => (down = event.button ? null : [event.clientX, event.clientY]));
  canvas.addEventListener('pointerup', (event) => {
    if (down && Math.hypot(event.clientX - down[0], event.clientY - down[1]) < 6) {
      const id = actions.knobAt(event);
      if (id) actions.pick(id);
      else actions.select(null);
    }
    down = null;
  });
  let hover = null; // the latest mouse move, handled once per frame
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    if (!hover) {
      requestAnimationFrame(() => {
        const id = actions.knobAt(hover);
        canvas.style.cursor = id ? 'pointer' : '';
        canvas.title = id ? actions.label(id) : '';
        hover = null;
      });
    }
    hover = event;
  });

  addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.('input:not([type=radio]), select, textarea')) return;
    const key = event.key.toLowerCase();
    if (key === 'a') actions.axis();
    else if (key === 'b') actions.group();
    else if (event.key === 'Escape') actions.select(null);
  });

  // Gamepad: polled every frame. Paused while the window is not focused.
  const read = createPadReader();
  let focused = true;
  addEventListener('blur', () => (focused = false));
  addEventListener('focus', () => (focused = true));
  // A mouse or a finger takes over from the gamepad menu.
  addEventListener('pointerdown', () => menu.leave(), { capture: true });
  const poll = (now) => {
    requestAnimationFrame(poll);
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((p) => p && p.connected !== false);
    const pad = pads.find((p) => p.mapping === 'standard') ?? pads[0] ?? null;
    actions.pad(pad);
    const frame = read(pad, focused, now);
    if (!pad) menu.leave();
    if (frame.faster) actions.stepRatio(-1);
    if (frame.finer) actions.stepRatio(1);
    if (frame.start) menu.start();
    else if (menu.open) {
      // In the menu the sticks and A, B work the interface, not the knobs.
      if (frame.back) menu.exit();
      else if (frame.b) menu.back();
      else if (frame.a) menu.press();
      else if (frame.nav) menu.move(frame.nav, frame.fast);
    } else {
      if (frame.a) actions.axis();
      if (frame.b) actions.group();
      if (frame.left) actions.circle('left', frame.left);
      if (frame.right) actions.circle('right', frame.right);
    }
  };
  requestAnimationFrame(poll);
}
