# Optics Alignment Sim: spec and contract

A browser game-like simulation of beam walking: turn the adjusters of two kinematic mirrors until a laser couples into a fiber, and watch the power meter rise.

Static site, ES modules, no build step, no runtime network requests. Everything is vendored locally.

## 1. File ownership

| Path | Owner |
|---|---|
| `SPEC.md` | Web Lead |
| `src/sim/optics.js` (pure maths: no DOM, no Three.js) | Three.js Specialist |
| `src/scene/**`, `assets/3d/**`, `vendor/three/**` | Three.js Specialist |
| `scene-demo.html` (bare test page for the scene) | Three.js Specialist |
| `tests/optics.test.mjs` (`node --test`) | Three.js Specialist |
| `LICENSES.md` | Three.js Specialist creates it; Frontend appends fonts and sounds |
| `index.html`, `styles/**`, `src/main.js`, `src/ui/**`, `src/input/**`, `assets/fonts/**` | Frontend Engineer |
| `tests/input.test.mjs`, `serve.mjs`, `README.md` | Frontend Engineer |

Need a change in the other owner's file? Ask in the channel; do not edit it.

`index.html` import map: `three` -> `./vendor/three/build/three.module.js`, `three/addons/` -> `./vendor/three/addons/`. Pin one exact Three.js version and record it in `LICENSES.md`. Copy only the addons in use, plus their transitive imports.

## 2. Bench layout (mm, y up, table surface at y = 0, beam height 100)

Z-fold, so both mirrors are visible from the default camera:

| Part | Centre (x, y, z) | Nominal direction |
|---|---|---|
| Laser aperture | (-250, 100, 150) | emits +x |
| M1 mirror face | (0, 100, 150) | +x in, -z out; n0 = (-1, 0, -1)/sqrt2 |
| M2 mirror face | (0, 100, -150) | -z in, +x out; n0 = (1, 0, 1)/sqrt2 |
| Coupler lens plane | (250, 100, -150) | accepts +x |

The power meter console sits on the table where its display faces the default camera. A fiber patch cable runs from the coupler to the meter's sensor. Scene scale is the scene owner's choice; the contract is always in mm.

## 3. Physics (`optics.js`)

Constants: wavelength 633 nm, P0 = 5 mW, Gaussian radius w = 0.5 mm with its waist at the coupler lens plane, coupler focal length f = 11 mm, peak transmission 0.92, lens clear radius 2.5 mm, mirror clear radius 11.4 mm.

**Adjusters.** Knob angle in degrees, positive = clockwise as the player sees the knob. 360 deg = 8 mrad of mirror tilt (80 TPI class screw; simulation value). Range +/-3000 deg, clamped. Focus knob: 360 deg = 0.25 mm of lens travel, clamped to +/-0.5 mm.

**Mirror tilt.** `r = normalize(cross(Y, n0))`. Normal = n0 rotated about Y by yaw, then about r by pitch. Pivot at the centre of the mirror face. The beam therefore turns by twice the horizontal tilt.

**Trace.** Real 3D ray: laser -> plane M1 -> plane M2 -> coupler lens plane, using `d' = d - 2(d.n)n`. Do not use small-angle shortcuts for the trace. A ray outside a mirror's clear radius ends there (`hit: 'm1-miss'` or `'m2-miss'`) and continues visually to whatever it hits (a plain bounding plane is enough).

**Hidden target.** The coupler has a seeded offset (up to +/-1 mm in y and z) and tilt (up to +/-2 mrad in both axes), so "all knobs at zero" is not the answer. Every seed must be solvable within range.

**Coupling.** In the coupler frame let D = beam offset (2D, mm), T = beam angle (2D, rad), k = 2*pi/lambda, d = focus error (mm), 1/R = d/f^2, c = k/(2R).

    A = 2/w^2 + i*c
    B = 2*D/w^2 + i*k*T          (2D complex vector; B.B is not conjugated)
    eta = |(2/w^2)/A|^2 * exp( Re( B.B/(2A) ) - 2*|D|^2/w^2 )

This is the exact overlap of two equal Gaussian modes. With d = 0 it reduces to `exp(-|D|^2/w^2) * exp(-(pi*w*|T|/lambda)^2)`.

**First light.** Real fibers also carry a trace of cladding light, which gives the player something to follow:
`leak = 2e-4 * exp(-|D|^2/2^2) * exp(-|T|^2/0.005^2)`.

`power = P0 * 0.92 * max(eta, leak)`; 0 when the beam misses a mirror or the lens (|D| > 2.5 mm). Meter floor 1 nW.

### API

```js
export const KNOBS = ['m1.yaw', 'm1.pitch', 'm2.yaw', 'm2.pitch', 'col.focus'];
export function createSim({ seed } = {});
// sim.nudge(id, deltaDeg)  sim.set(id, deg)  sim.reset(seed?)  sim.snapshot()  sim.subscribe(fn) -> unsubscribe
export function formatPower(watts);   // { value: '1.234', unit: 'mW' }, auto-range nW/uW/mW, below floor -> '0.0' nW

// snapshot (plain data):
{
  seed,
  knobs: { 'm1.yaw': 0, ... },                      // degrees
  segments: [{ from: [x,y,z], to: [x,y,z] }, ...],  // mm
  hit: 'coupler' | 'lens-miss' | 'm1-miss' | 'm2-miss',
  offsetMm: [h, v], angleMrad: [h, v],              // error at the coupler; null when a mirror is missed
  focusMm, eta, powerW
}
```

`reset` picks a start with the beam on both mirrors and inside the lens, eta < 0.01, and a reading above the meter floor.

## 4. Scene (`src/scene/index.js`)

```js
export async function createScene(canvas, { reducedMotion = false, onProgress } = {});
// -> {
//   update(snapshot),              beam, mirror tilt, adjuster rotation, spots, 3D meter display (uses formatPower)
//   setActive({ left, right }),    knob ids; subtle highlight of those two adjusters
//   setView('bench'|'m1'|'m2'|'coupler'),
//   setZoomEnabled(bool),          the UI turns wheel zoom off while a knob is selected
//   capture() -> Promise<Blob>,    PNG
//   stats: { fps },
//   dispose()                      frees GPU memory, loop, listeners
// }
```

The scene owns the renderer, render loop, drag-to-orbit camera (limited so it cannot go under the table) and canvas resizing. It creates no HTML and handles no knobs or gamepads. It throws a readable error if WebGL2 is missing.

**Look.** Dark lab, near-black backdrop, soft studio key light and rim light, so that the HUD reads on top. PBR throughout:
- Matte black anodized breadboard, 25 mm pitch of tapped M6 holes (instanced), bevelled edges.
- Two kinematic mounts: front and back plate, gap, two rear adjusters with knurled knobs, spring detail, retaining screw, stainless post, post holder, base and clamp screws. Adjusters visibly turn and the front plate visibly tilts (exaggerating the visual tilt is allowed, but say so in `LICENSES.md` or the README notes; the beam itself always follows the real trace).
- Dielectric mirror coating with a slight angle-dependent tint and a glass edge.
- Cylindrical laser head with mount, collimator with real glass lens, knurled focus ring that turns with `col.focus`, fiber connector and patch cable.
- Bench power meter with a live display.
- Beam: thin bright core plus soft dust scatter, spots and glow where it lands, restrained bloom. It must still look like a beam, not a neon tube.

**Models and licences.** Build the mounts and mirrors procedurally as original geometry in the general class of a 1-inch kinematic mount. Do **not** load, convert, trace or bundle manufacturer CAD. No brand names, logos or part numbers on any model. Any third-party asset must be CC0, MIT or OFL and listed in `LICENSES.md` with source and licence.

**Budget.** Low-end target set by the user on 2026-12-23: 1 GB of memory and an Intel Core i3 class computer; graphics may be simplified to reach it, and this wins over the detail listed above. Pixel ratio capped at 2 with automatic step-down, under 300 draw calls, under 10 MB total transfer.

## 5. UI

Reference: https://random-eyes.vercel.app/. Take its style, not its assets, code or artwork. Measured from its page:
- Full-bleed canvas on pure black; the interface floats over it with no cards or panels.
- Dashed hairline frame inset 24 px with small crosses at the corners and brackets at the mid-sides; UI inset 36 px.
- Large concentric hairline rings and arcs around the centre, with controls and small markers riding on them.
- JetBrains Mono (Kode Mono on buttons), 12 px, uppercase, white at 60 %; single accent `#ffb700`.
- 44 px icon buttons with bracket marks, springy motion `cubic-bezier(.34, 1.56, .64, 1)`.
- Top left title and checklist, top right viewport size and fps, bottom left credit and sound, bottom right one action button. Short black intro fade.

Our screen:
- **Two large tactile knobs**, vertically centred at the left and right edges: ticks, pointer, turn count and degrees, detent feel, label of what they drive.
- **Power readout**: large numerals via `formatPower`, coupling %, log-scale bar, peak hold.
- **Two small reticles**: beam position and beam angle at the coupler. Beginners need both to understand walking. Can be hidden.
- Mode strip that always shows the A and B functions and the active axis.
- Checklist: first light, 10 %, 50 %, 80 % coupling. Reset (new seed), view buttons, capture, sound toggle (off by default).

## 6. Controls

Knob pairs:

| Pair | Left knob | Right knob |
|---|---|---|
| Mirrors, horizontal | `m1.yaw` | `m2.yaw` |
| Mirrors, vertical | `m1.pitch` | `m2.pitch` |
| Collimator | `col.focus` coarse (1x) | `col.focus` fine (0.1x) |

- **A**: horizontal / vertical axis (no effect in the collimator pair; show it dimmed). **B**: mirrors / collimator.
- **Mouse**: click a knob to select it; the wheel turns it: up = CW, down = CCW, 5 deg per notch, Shift = 1 deg. Shift turns `deltaY` into `deltaX` in some browsers, so handle both; normalise `deltaMode` and accumulate trackpad deltas. Use a non-passive listener and prevent page scroll and camera zoom while a knob is selected. Esc or a click on empty space deselects; then the wheel zooms the camera.
- **Gamepad** (standard mapping): left stick X (axis 0) drives the left knob and right stick X (axis 2) the right knob, at the same time, every frame. Right = CW. Deadzone 0.12, rescaled, cubic response, 120 deg/s at full deflection, multiplied by frame time (clamped to 50 ms). Buttons 0 (A) and 1 (B) act on press edges only. Handle connect, disconnect, and window blur; show the connected state.
- **Keyboard**: knobs are focusable `role="slider"` with arrow keys (Shift = fine); keys A and B mirror the gamepad.
- All inputs go through one `sim.nudge` path.

## 7. Done means

1. `node --test` (run in this folder) passes: reflection law; eta = 1 when aligned; the closed form against a numeric overlap integral with offset, tilt and defocus together; every one of 200 seeds is solvable and starts as section 3 requires; input mapping including both sticks in one frame, deadzone, button edges and Shift-wheel.
2. In a real browser through `node serve.mjs`: no console errors, no external requests, no missing files.
3. Someone can go from a fresh start to over 80 % coupling with the on-screen controls only.
4. Both knobs move in the same frame from two sticks (a mocked `navigator.getGamepads` is fine; say if no physical controller was tested).
5. Screenshots at 1920x1080 and 1280x720, and a usable layout at 390x844.
6. `prefers-reduced-motion`, visible focus, and text contrast are handled.
