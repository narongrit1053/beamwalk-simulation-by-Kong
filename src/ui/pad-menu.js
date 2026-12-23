// Gamepad menu: Start goes to the view buttons, the D-pad moves over every control on screen,
// A presses, B closes the panel or leaves, Back returns to the knobs.
import { nextBox } from '../input/mapping.js';

const boxOf = (node) => (node.type === 'radio' ? node.closest('label') : node).getBoundingClientRect();
const covers = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** panel: the optics sheet; closePanel(): hides it. changed(): the menu opened or closed. */
export function createPadMenu({ panel, closePanel, changed }) {
  let open = false;

  // What can be reached now: visible, enabled, and not hidden behind the open panel.
  const controls = () => {
    const sheet = panel.hidden ? null : panel.getBoundingClientRect();
    return [...document.querySelectorAll('main button, main input')].filter((node) => {
      const box = boxOf(node);
      return !node.disabled && box.width > 0 && getComputedStyle(node).visibility !== 'hidden'
        && (!sheet || panel.contains(node) || !covers(box, sheet));
    });
  };
  const current = (list) => list.indexOf(document.activeElement);
  const home = () => document.querySelector('[data-view][aria-pressed="true"]').focus();

  function set(value) {
    if (value === open) return;
    open = value;
    document.body.classList.toggle('pad-menu', open);
    changed();
  }

  return {
    get open() {
      return open;
    },
    start() {
      set(true);
      home();
    },
    /** Back to the knobs, with nothing left over the bench. */
    exit() {
      if (!panel.hidden) closePanel();
      document.activeElement?.blur();
      set(false);
    },
    /** The mouse took over: drop the highlight, leave the page as it is. */
    leave() {
      set(false);
    },
    back() {
      if (panel.hidden) return this.exit();
      closePanel();
      document.getElementById('optics-toggle').focus();
    },
    move(dir, fast) {
      const list = controls();
      const from = current(list);
      if (from < 0) return home();
      const node = list[from];
      // Left and right change a slider or a number; up and down move on.
      if ((dir === 'left' || dir === 'right') && (node.type === 'range' || node.type === 'number')) {
        node[dir === 'right' ? 'stepUp' : 'stepDown'](fast ? 10 : 1);
        for (const type of ['input', 'change']) node.dispatchEvent(new Event(type, { bubbles: true }));
        return;
      }
      list[nextBox(list.map(boxOf), from, dir)].focus();
    },
    press() {
      const list = controls();
      const node = list[current(list)];
      if (!node) return home();
      const wasShut = panel.hidden;
      node.click();
      // Opening the panel moves into it.
      if (wasShut && !panel.hidden) controls().find((inside) => panel.contains(inside))?.focus();
    },
  };
}
