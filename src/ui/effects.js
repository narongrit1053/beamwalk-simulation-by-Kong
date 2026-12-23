// Feedback: synthesised sounds (no audio files, off until asked) and a short text "decode".

export function createSound() {
  let context = null;
  let on = false;
  let last = 0;

  function tone(frequency, length, volume, delay = 0, type = 'square') {
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + length);
  }

  return {
    toggle() {
      on = !on;
      if (on) {
        context ??= new AudioContext(); // created on a click, as browsers require
        context.resume();
        tone(660, 0.08, 0.05);
      }
      return on;
    },
    /** Detent tick whose pitch follows the power (0..1 on the log bar), like a lab meter's audio. */
    tick(level) {
      if (!on || performance.now() - last < 45) return;
      last = performance.now();
      tone(180 + level ** 3 * 1400, 0.035, 0.035);
    },
    chime() {
      if (!on) return;
      [660, 880, 1320].forEach((f, i) => tone(f, 0.22, 0.05, i * 0.07, 'sine'));
    },
  };
}

const GLYPHS = '#%&/<>+=0123456789';

/** Briefly scrambles an element's text into place. Skipped for reduced motion. */
export function decode(element, reducedMotion) {
  if (reducedMotion) return;
  const text = element.dataset.text ?? (element.dataset.text = element.textContent);
  let frame = 0;
  clearInterval(element.decodeTimer);
  element.decodeTimer = setInterval(() => {
    frame += 2;
    element.textContent = [...text]
      .map((c, i) => (i < frame || c === ' ' ? c : GLYPHS[(i * 7 + frame) % GLYPHS.length]))
      .join('');
    if (frame >= text.length) clearInterval(element.decodeTimer);
  }, 24);
}
