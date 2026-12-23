# Beamwalk Simulation by Kong

**Play it live:** https://narongrit1053.github.io/beamwalk-simulation-by-Kong/

MIT licensed (see `LICENSE`); third-party items keep their own licences (see `LICENSES.md`).

A browser simulation of beam walking: turn the adjusters of two kinematic mirrors until a laser couples into
an optical fiber, and watch the power meter climb.

## Run

```
node serve.mjs          # then open http://127.0.0.1:5173/
node serve.mjs 8080     # another port
node --test             # tests
```

No build step and no network access: everything is in this folder. It needs a browser with WebGL 2.

## Play

The two dots at the bottom show the error at the fiber: **position** and **angle**. Both in their dashed
circles means aligned.

1. Turn Mirror 1 (left knob) until the position dot is centred.
2. Turn Mirror 2 (right knob) until the angle dot is centred.
3. Repeat until neither moves, then press **A** and do the same vertically.
4. Press **B** and peak the focus: left knob coarse, right knob fine.

## Change the parts

**Optics + calc** (top right) sets the wavelength (400 to 700 nm, which also colors the beam), the laser beam diameter (1/e²), the lens focal length and the fiber
mode-field diameter (MFD). The readout then shows the **limit**: the best coupling those parts allow.

The calculator finds any one of the last three from the other two, at the chosen wavelength λ:

| Find | Formula |
|---|---|
| Beam diameter | D = 4λf / (π · MFD) |
| Fiber MFD | MFD = 4λf / (π · D) |
| Focal length | f = π · D · MFD / (4λ) |

**Match parts to this color** brings back the starting beam and lens with the fiber that suits the
wavelength. **Use on bench** applies the result. Lens focal length is not the focus knob: the knob moves the lens a
fraction of a millimetre.

## Pick knobs on the bench

Click a mirror screw, the lens or its ring: the first click goes to the left control, the next to the right,
and so on. The lens on both gives coarse and fine focus. A keeps your mirrors and flips the axis; B goes back
to the standard pairs.

## Controls

| Input | Turn | Switch |
|---|---|---|
| Mouse | Click a knob, then scroll: up = clockwise, 5° a notch, Shift = 1°. Dragging in a circle around the knob also works. Esc or a click on empty space releases it; the wheel then zooms the camera. | A and B buttons on screen |
| Gamepad (standard layout) | Circle the left and right sticks to turn the left and right knobs, together if you like: clockwise turns clockwise. Just pushing a stick does nothing. LB / RB = circle ratio toward 1:1 (faster) or 1:5 (finer). | A = horizontal/vertical, B = mirrors/collimator, Start = menu |
| Keyboard | Tab to a knob, arrow keys (Shift = 1°), Page Up/Down = 45° | A and B keys |
| Touch | Drag in a circle around a knob | Tap A or B |

**Circle ratio** (under A and B) sets how many circles of a stick or a drag turn a knob once: 1:1, 1:2 (two
circles) or 1:5 (five circles, finest). The wheel and keys are not affected.

**Controller map** (bottom right; on phones, at the top) shows a picture of the gamepad and what each button does.

**Gamepad menu:** **Start** jumps to the view buttons. The D-pad (or left stick) moves to any button on screen,
including the optics panel, where left and right change a value. **A** presses, **B** closes the panel or leaves,
and **Back** returns to the knobs. Orbiting the bench and picking screws on the model still need a mouse or finger.

**Graphics** (top right) switches the sharpness of the 3D picture: low, medium or high. It starts on low each
time the page is opened.

Drag the bench to orbit the camera. A browser shows a gamepad only after one of its buttons is pressed; that
first press wakes it and does not switch anything.

## Files

| Path | What |
|---|---|
| `src/sim/optics.js` | Ray trace and fiber coupling (pure maths) |
| `src/scene/` | 3D bench |
| `src/input/` | Input rules (`mapping.js`, tested) and their DOM wiring |
| `src/ui/`, `src/main.js`, `index.html`, `styles/` | Interface |
| `scene-demo.html` | Bare test page for the 3D scene |

The contract is in `SPEC.md`; third-party items are in `LICENSES.md`.
