// Scene mount point: createScene(canvas, options) -> handle. See SPEC.md section 4.
// Tuned for low-end computers: one forward pass, capped resolution, and drawing only on change.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSim, wavelengthToRgb, LAYOUT, OPTICS } from '../sim/optics.js';
import { Batch } from './geometry.js';
import { createMaterials } from './materials.js';
import { createEnvironment, createLights } from './environment.js';
import { createBreadboard, createContactShadows, addPost } from './table.js';
import { createMount } from './mount.js';
import { createLaser, createCoupler, createMeter, createFiber } from './instruments.js';
import { createBeam } from './beam.js';
import { createPicker } from './picking.js';

const BASE_FOV = 30;
const DESIGN_ASPECT = 1.6;
const VIEWS = {
  bench: { target: [-8, 34, 6], position: [-235, 640, 900] },
  m1: { target: [-6, 92, 150], position: [-192, 196, 206] },
  m2: { target: [6, 92, -150], position: [192, 196, -206] }, // side on, so both knobs show
  coupler: { target: [266, 94, -150], position: [160, 172, -16] },
};
// Tall screens look down the length of the bench, so that all of it fits.
const PORTRAIT_BENCH = { target: [-20, 40, -6], position: [-880, 1110, 400] };
const PORTRAIT_BELOW = 0.8;
// Most pixels ever drawn, whatever the screen size. Slow machines step down this list.
const PIXEL_BUDGETS = [1.3e6, 0.9e6, 0.55e6];
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

const NO_WEBGL2 =
  'This simulation needs WebGL 2, which this browser or graphics driver does not provide. ' +
  'Use an up-to-date Chrome, Edge, Firefox or Safari with hardware acceleration switched on.';

export async function createScene(canvas, { reducedMotion = false, onProgress } = {}) {
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) throw new Error(NO_WEBGL2);
  probe.getExtension('WEBGL_lose_context')?.loseContext();

  const progress = async (fraction) => {
    onProgress?.(fraction);
    await nextTask();
  };
  await progress(0.05);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: false });
  } catch (error) {
    throw new Error(`${NO_WEBGL2} (${error.message})`);
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030304);
  const environment = createEnvironment(renderer);
  scene.environment = environment.texture;
  scene.environmentIntensity = 1.15;
  createLights(scene);
  await progress(0.2);

  const M = createMaterials();
  scene.add(createBreadboard(M));
  await progress(0.4);

  const mounts = { m1: createMount(M, LAYOUT.m1), m2: createMount(M, LAYOUT.m2) };
  const supports = new Batch();
  const shadows = [];
  for (const [name, fork] of [['m1', 0], ['m2', Math.PI]]) {
    scene.add(mounts[name].root);
    const { centre, n0 } = LAYOUT[name];
    const x = centre[0] - n0[0] * 16;
    const z = centre[2] - n0[2] * 16;
    addPost(supports, M, x, z, centre[1] - 25, fork);
    shadows.push([x, z, 74, 74], [x + (fork ? -30 : 30), z, 66, 40]);
  }
  supports.build(scene);
  await progress(0.6);

  const laser = createLaser(M, scene);
  const coupler = createCoupler(M, scene);
  const meter = createMeter(M, scene);
  createFiber(M, scene, meter);
  const beam = createBeam(scene);
  shadows.push(
    [-372, 150, 74, 74], [-283, 150, 74, 74], [-372, 120, 40, 66], [-283, 180, 40, 66],
    [285, -150, 74, 74], [315, -150, 66, 40],
    [meter.root.position.x, meter.root.position.z, 270, 140, meter.root.rotation.y],
  );
  scene.add(createContactShadows(shadows));
  await progress(0.75);

  const camera = new THREE.PerspectiveCamera(BASE_FOV, 16 / 9, 8, 5000);
  camera.position.set(...VIEWS.bench.position);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(...VIEWS.bench.target);
  controls.enablePan = false;
  controls.enableDamping = !reducedMotion;
  controls.dampingFactor = 0.12;
  controls.minDistance = 90;
  controls.maxDistance = 1800;
  controls.maxPolarAngle = 1.44; // never under the table
  controls.minPolarAngle = 0.08;
  controls.rotateSpeed = 0.7;
  controls.update();

  const stats = { fps: 0, frameMs: 0, drawCalls: 0, triangles: 0, quality: 0, pixelRatio: 1 };
  let quality = 0;
  let autoQuality = true;
  let disposed = false;
  let raf = 0;
  let width = 0;
  let height = 0;
  let dirty = true; // something changed since the last drawn frame
  let transition = null;
  let last = performance.now();
  let frames = 0;
  let windowStart = last;
  let drewLast = false;
  let drawn = 0;
  let warmup = 60; // draw the first frames continuously, to learn how fast this computer is
  let busyMs = 0;
  let busyFrames = 0;
  let portrait = false;
  let userMoved = false;
  let currentView = 'bench';
  const invalidate = () => {
    dirty = true;
  };

  const viewOf = (name) => (name === 'bench' && portrait ? PORTRAIT_BENCH : VIEWS[name]);
  function jumpTo(view) {
    transition = null;
    camera.position.set(...view.position);
    controls.target.set(...view.target);
    controls.update();
    invalidate();
  }

  function resize() {
    width = Math.max(1, canvas.clientWidth || canvas.width);
    height = Math.max(1, canvas.clientHeight || canvas.height);
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(PIXEL_BUDGETS[quality] / (width * height)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Keep the subject in frame on narrow screens.
    const tall = camera.aspect < PORTRAIT_BELOW;
    const half = tall
      ? 0.27 / camera.aspect
      : Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) * Math.max(1, DESIGN_ASPECT / camera.aspect);
    camera.fov = Math.min(78, THREE.MathUtils.radToDeg(Math.atan(half) * 2));
    if (tall !== portrait) {
      portrait = tall;
      if (!userMoved && currentView === 'bench') jumpTo(viewOf('bench'));
    }
    camera.updateProjectionMatrix();
    stats.quality = quality;
    stats.pixelRatio = ratio;
    invalidate();
  }

  function render() {
    dirty = false;
    renderer.render(scene, camera);
    stats.drawCalls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const elapsed = now - last;
    last = now;

    if (canvas.clientWidth !== width || canvas.clientHeight !== height) resize();
    if (transition) {
      transition.t = Math.min(1, transition.t + Math.min(0.1, Math.max(0, elapsed / 1000)) / 0.7);
      const k = transition.t < 0.5 ? 4 * transition.t ** 3 : 1 - (-2 * transition.t + 2) ** 3 / 2;
      camera.position.lerpVectors(transition.fromPosition, transition.toPosition, k);
      controls.target.lerpVectors(transition.fromTarget, transition.toTarget, k);
      if (transition.t === 1) transition = null;
      invalidate();
    }
    controls.update(); // fires "change" (which invalidates) while the camera still moves
    if (meter.flush()) invalidate();
    if (warmup > 0) {
      warmup--;
      invalidate();
    }

    // The time between two ticks says something about speed only if the first of them drew.
    if (drewLast && elapsed < 250 && !document.hidden) {
      busyMs += elapsed;
      busyFrames++;
    }
    drewLast = dirty;
    if (dirty) {
      render();
      drawn++;
    }

    // Step the resolution down (never back up) if drawing stays below about 30 fps.
    if (busyFrames >= 45) {
      stats.frameMs = busyMs / busyFrames;
      if (autoQuality && stats.frameMs > 34 && quality < PIXEL_BUDGETS.length - 1) {
        quality++;
        resize();
      }
      busyMs = busyFrames = 0;
    }

    // fps is the page's frame rate. An idle stretch says nothing about drawing speed (some browsers slow
    // their frame clock when nothing changes), so it never lowers the reading.
    frames++;
    if (now - windowStart >= 500) {
      const rate = Math.round((frames * 1000) / (now - windowStart));
      stats.fps = drawn >= 2 ? rate : Math.max(stats.fps, rate);
      frames = drawn = 0;
      windowStart = now;
    }
  }

  function start() {
    if (raf || disposed || document.hidden) return;
    last = windowStart = performance.now();
    frames = drawn = 0;
    drewLast = false;
    invalidate();
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }
  const onVisibility = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', onVisibility);
  const observer = new ResizeObserver(() => {
    if (disposed) return;
    resize();
    render(); // resizing clears the canvas, so draw again before the browser shows it
  });
  observer.observe(canvas);
  const onStart = () => {
    transition = null;
    userMoved = true;
  };
  controls.addEventListener('start', onStart);
  controls.addEventListener('change', invalidate);
  const onLost = (event) => event.preventDefault();
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', invalidate);

  // ---------- state from the simulation ----------
  const laserColor = new THREE.Color();
  function update(snapshot) {
    if (disposed || !snapshot) return;
    const { knobs, segments, offsetMm, focusMm, powerW, optics } = snapshot;
    for (const name of ['m1', 'm2']) {
      const yawDeg = knobs[`${name}.yaw`];
      const pitchDeg = knobs[`${name}.pitch`];
      mounts[name].set({
        yawDeg,
        pitchDeg,
        yawRad: yawDeg * OPTICS.mirrorRadPerDeg,
        pitchRad: pitchDeg * OPTICS.mirrorRadPerDeg,
      });
    }
    // Draw the coupler where the trace says it is: beam end minus the reported offset.
    let lateral = null;
    if (offsetMm) {
      const end = segments[segments.length - 1].to;
      lateral = [end[0] - LAYOUT.coupler[0], end[1] - offsetMm[1] - LAYOUT.coupler[1], end[2] - offsetMm[0] - LAYOUT.coupler[2]];
      if (Math.hypot(...lateral) > 3) lateral = null;
    }
    coupler.set(knobs['col.focus'], focusMm, lateral, optics?.focalMm);
    beam.set(segments, optics ? optics.beamDiameterMm / (2 * OPTICS.waistMm) : 1);
    const nm = Math.round(optics?.wavelengthNm ?? 633);
    // The 2.6 power turns screen color into light, and keeps 633 nm the deep red it was.
    const [r, g, b] = wavelengthToRgb(nm);
    beam.setColor(laserColor.setRGB(r ** 2.6, g ** 2.6, b ** 2.6));
    laser.setWavelength(nm);
    meter.draw(powerW, nm);
    invalidate();
  }

  const rings = {
    'm1.yaw': mounts.m1.adjusters.yaw.ring,
    'm1.pitch': mounts.m1.adjusters.pitch.ring,
    'm2.yaw': mounts.m2.adjusters.yaw.ring,
    'm2.pitch': mounts.m2.adjusters.pitch.ring,
    'col.focus': coupler.highlight,
  };
  function setActive({ left, right } = {}) {
    for (const [id, ring] of Object.entries(rings)) ring.visible = id === left || id === right;
    invalidate();
  }

  function setView(name) {
    if (!VIEWS[name]) throw new Error(`scene: unknown view "${name}"`);
    currentView = name;
    userMoved = false;
    const view = viewOf(name);
    if (reducedMotion) return jumpTo(view);
    transition = {
      t: 0,
      fromPosition: camera.position.clone(),
      fromTarget: controls.target.clone(),
      toPosition: new THREE.Vector3(...view.position),
      toTarget: new THREE.Vector3(...view.target),
    };
  }

  // The clickable parts of the model: the four adjuster knobs, and the collimator ring and lens.
  const at = (id, object, x, y, z, radius) => ({ id, object, offset: new THREE.Vector3(x, y, z), radius });
  const pickKnob = createPicker(canvas, camera, scene, [
    ...['m1', 'm2'].flatMap((m) => ['yaw', 'pitch'].map((axis) => at(`${m}.${axis}`, mounts[m].adjusters[axis].knob, 0, 0, -40, 11))),
    at('col.focus', coupler.head, 17, 0, 0, 16),
    at('col.focus', coupler.head, 2, 0, 0, 12),
  ]);

  function dispose() {
    if (disposed) return;
    disposed = true;
    stop();
    observer.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', invalidate);
    controls.removeEventListener('start', onStart);
    controls.removeEventListener('change', invalidate);
    controls.dispose();
    const materials = new Set(Object.values(M));
    scene.traverse((object) => {
      object.geometry?.dispose();
      for (const material of [object.material].flat()) if (material) materials.add(material);
      if (object.isInstancedMesh) object.dispose();
    });
    for (const material of materials) {
      material.map?.dispose();
      material.emissiveMap?.dispose();
      material.dispose();
    }
    environment.dispose();
    renderer.dispose();
  }

  // Start from a valid state, then compile every shader before the first visible frame.
  resize();
  update(createSim({ seed: 1 }).snapshot());
  meter.flush(true);
  await progress(0.85);
  await renderer.compileAsync(scene, camera);
  render();
  await progress(1);
  start();

  return {
    update,
    setActive,
    /** Knob id of the adjuster (or collimator lens) at a screen point, else null. */
    pickKnob,
    setView,
    setZoomEnabled(enabled) {
      controls.enableZoom = Boolean(enabled);
    },
    capture() {
      return new Promise((resolve, reject) => {
        if (disposed) return reject(new Error('scene: disposed'));
        meter.flush(true);
        render(); // read the canvas in the same task as the draw
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('scene: capture failed'))), 'image/png');
      });
    },
    stats,
    dispose,
    /** Test hook: pin a resolution step (0 = sharpest). */
    setQuality(level) {
      quality = Math.max(0, Math.min(PIXEL_BUDGETS.length - 1, level));
      autoQuality = false;
      resize();
    },
  };
}
