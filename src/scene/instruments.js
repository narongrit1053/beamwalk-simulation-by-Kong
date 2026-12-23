// Laser head, fiber coupler, fiber patch cable and bench power meter. Original generic designs.
import * as THREE from 'three';
import { formatPower, OPTICS, LAYOUT } from '../sim/optics.js';
import {
  lathe, rod, extrude, roundedRectShape, circlePath, knurl, capScrew, tube, place, Batch,
} from './geometry.js';
import { canvasTexture } from './materials.js';
import { addPost } from './table.js';

const AMBER = 0xffb700;
const ALONG_X = [0, Math.PI / 2, 0]; // lathe axis +Z -> +X

const screwInto = (batch, M, radius, height, position, rotation) => {
  const [head, floor] = capScrew(radius, height);
  batch.add(M.oxide, place(head, position, rotation));
  batch.add(M.black, place(floor, position, rotation));
};

function drawLabel(ctx, nm) {
    ctx.setTransform(0.5, 0, 0, 0.5, 0, 0); // drawn in 512 x 224 units
    const w = 512;
    const h = 224;
    ctx.fillStyle = '#f2c40d';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = ctx.fillStyle = '#111';
    ctx.lineWidth = 9;
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(108, 40);
    ctx.lineTo(185, 176);
    ctx.lineTo(31, 176);
    ctx.closePath();
    ctx.stroke();
    ctx.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = i === 0 ? 56 : 27;
      ctx.beginPath();
      ctx.moveTo(108, 130);
      ctx.lineTo(108 + Math.cos(a) * r, 130 + Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(108, 130, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.font = '700 46px Arial, sans-serif';
    ctx.fillText('LASER', 350, 70);
    ctx.fillText('RADIATION', 350, 118);
    ctx.font = '600 30px Arial, sans-serif';
    ctx.fillText(`${nm} nm   < 5 mW`, 350, 165);
    ctx.fillText('CLASS 3R', 350, 198);
}

export function createLaser(M, scene) {
  const batch = new Batch();
  const [ax, ay, az] = LAYOUT.laser;
  const body = (g) => place(place(g, [0, 0, 0], ALONG_X), [ax, ay, az]);

  batch.add(M.anodizedSmooth, body(lathe([
    [0, -148], [16.5, -148], [19, -146], [19, -132], [17.6, -131.4], [17.6, -130], [20, -128.8],
    [20, -112], [19.3, -111.4], [19.3, -110], [20, -109.4], [20, -22], [18, -20.8], [18, -18.6],
    [20.6, -17.2], [20.6, -2.4], [18.6, -0.4], [8.6, -0.4], [8, -1.2], [2.2, -1.2], [2, -9], [0, -9],
  ], 28)));
  batch.add(M.stainless, body(rod(9.8, -1, 0.3, { chamfer: 0.4, bore: 5.6 })));
  batch.add(M.alu, body(rod(20.25, -124, -121.6, { chamfer: 0.5, bore: 19 })));
  batch.add(M.stainless, body(rod(6, -152, -147.6, { chamfer: 0.8 })));
  for (const [dx, dy] of [[0, 14.6], [13, -7], [-13, -7]]) {
    screwInto(batch, M, 2, 1.6, [ax - 2, ay + dy, az + dx], [0, Math.PI / 2, 0]);
  }

  // Split ring clamps on posts.
  for (const x of [-372, -283]) {
    const shape = roundedRectShape(52, 52, 7, { tr: 9, tl: 9 });
    shape.holes.push(circlePath(0, 0, 20.1));
    batch.add(M.anodized, place(extrude(shape, 14, { bevel: 1, curveSegments: 10 }), [x - 7, ay, az], ALONG_X));
    batch.add(M.black, place(new THREE.BoxGeometry(14.2, 7, 1.2), [x, ay + 22.8, az]));
    screwInto(batch, M, 3.6, 3, [x, ay + 25.6, az + 9], [-Math.PI / 2, 0, 0]);
    addPost(batch, M, x, az, ay - 25.6, Math.PI / 2 * (x < -300 ? 1 : -1));
  }

  batch.add(M.rubber, tube([
    [ax - 150, ay, az], [ax - 172, ay - 1, az], [ax - 188, ay - 30, az + 6], [ax - 196, 14, az + 22],
    [ax - 203, 3.5, az + 48], [ax - 222, -4, az + 70], [ax - 244, -34, az + 82],
  ], 3.2));
  batch.add(M.rubber, body(lathe([[5.6, -152], [4.8, -156], [3.4, -168], [0, -168]])));
  batch.build(scene);

  const label = new THREE.PlaneGeometry(52, 23, 1, 6);
  const p = label.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = THREE.MathUtils.degToRad(42) + p.getY(i) / 20.2;
    p.setXYZ(i, p.getX(i), Math.sin(a) * 20.2, Math.cos(a) * 20.2);
  }
  label.computeVertexNormals();
  const map = canvasTexture(256, 112, (ctx) => drawLabel(ctx, 633), { srgb: true });
  const labelMesh = new THREE.Mesh(label, new THREE.MeshStandardMaterial({ map, roughness: 0.45 }));
  labelMesh.position.set(ax - 68, ay, az);
  scene.add(labelMesh);

  const led = new THREE.Mesh(
    new THREE.SphereGeometry(2.1, 10, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x27ff6a).multiplyScalar(2.2) }),
  );
  led.position.set(ax - 122, ay + 20, az);
  scene.add(led);

  let printed = 633;
  return {
    setWavelength(nm) {
      if (nm === printed) return;
      printed = nm;
      drawLabel(map.image.getContext('2d'), nm);
      map.needsUpdate = true;
    },
  };
}

export function createCoupler(M, scene) {
  const [cx, cy, cz] = LAYOUT.coupler;
  const head = new THREE.Group(); // follows the hidden lateral offset
  head.position.set(cx, cy, cz);
  scene.add(head);

  // Everything below is in coupler-local coordinates, built along +Z and then turned to +X.
  const barrel = new Batch();
  const along = (g) => place(g, [0, 0, 0], ALONG_X);
  barrel.add(M.anodizedSmooth, along(lathe([
    [5.35, 3.2], [5.35, -0.2], [6.2, -1], [9.8, -1], [11, 0.2], [11, 6.8], [10.2, 7.4], [10.2, 9.2], [10.8, 9.6],
    [10.8, 27], [12, 27.8], [12, 31], [11, 32], [11, 40], [8, 41], [0, 41],
  ], 24)));
  barrel.add(M.stainless, along(rod(8.4, -1.35, -0.6, { chamfer: 0.25, bore: 6.4 })));
  barrel.add(M.black, along(lathe([[5.35, 3.4], [2.5, 3.4], [2.5, 4.2], [4.8, 6], [4.8, 24], [0, 24]])));
  barrel.add(M.brass, along(rod(1.25, 17, 24, { chamfer: 0.2 })));
  barrel.add(M.enamel, place(new THREE.BoxGeometry(3.4, 0.35, 0.6), [8.2, 10.85, 0]));
  barrel.add(M.stainless, along(rod(5.6, 41, 45, { chamfer: 0.6 })));
  barrel.add(M.stainless, along(place(knurl(6.2, 8, { teeth: 14, pitch: 2.6 }), [0, 0, 45])));
  barrel.add(M.stainless, along(rod(4.4, 53, 57, { chamfer: 0.5 })));
  barrel.add(M.boot, along(lathe([
    [0, 57], [3.9, 57], [3.9, 61], [3.3, 61.6], [3.6, 63], [3, 63.6], [3.2, 65], [2.6, 65.6], [2.8, 67], [1.9, 70], [0, 70],
  ], 14)));
  barrel.build(head);

  const lens = new THREE.Mesh(
    lathe([[0, 0], [1.6, 0.09], [3.2, 0.4], [4.4, 0.85], [5.3, 1.5], [5.3, 2.7], [0, 2.9]], 24),
    M.lens,
  );
  lens.renderOrder = 4;
  lens.rotation.y = Math.PI / 2;
  head.add(lens);

  // Focus ring with engraved ticks: turns with col.focus.
  const ring = new THREE.Group();
  const spin = new Batch();
  spin.add(M.alu, along(place(knurl(14.4, 11, { teeth: 30, pitch: 2.2, depth: 0.55 }), [0, 0, 12])));
  spin.add(M.anodizedSmooth, along(rod(13.4, 23, 26.2, { chamfer: 0.6, bore: 10.9 })));
  spin.add(M.anodizedSmooth, along(rod(13.8, 10.6, 12, { chamfer: 0.4, bore: 10.9 })));
  for (let i = 0; i < 18; i++) {
    const tick = new THREE.BoxGeometry(0.3, i % 9 === 0 ? 1.1 : 0.55, 0.45);
    place(tick, [0, 13.42, 0]);
    tick.rotateZ((i / 18) * Math.PI * 2);
    spin.add(M.enamel, along(place(tick, [0, 0, 24.6])));
  }
  spin.build(ring);
  head.add(ring);

  const highlight = new THREE.Mesh(
    new THREE.TorusGeometry(14.9, 0.42, 6, 32),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(AMBER).multiplyScalar(1.5) }),
  );
  highlight.rotation.y = Math.PI / 2;
  highlight.position.x = 10.6;
  highlight.visible = false;
  head.add(highlight);

  // Fixed adapter plate and post.
  const holder = new Batch();
  const shape = roundedRectShape(44, 44, 5, { tr: 8, tl: 8 });
  shape.holes.push(circlePath(0, 0, 11.05));
  holder.add(M.anodized, place(extrude(shape, 10, { bevel: 1, curveSegments: 10 }), [cx + 30, cy, cz], ALONG_X));
  for (const [dz, dy] of [[14, 14], [-14, -14], [14, -14], [-14, 14]]) {
    screwInto(holder, M, 2.6, 2.2, [cx + 30, cy + dy, cz + dz], [0, -Math.PI / 2, 0]);
  }
  addPost(holder, M, cx + 35, cz, cy - 22, 0);
  holder.build(scene);

  return {
    head,
    lens,
    ring,
    highlight,
    set(focusDeg, focusMm, lateral, focalMm = OPTICS.focalMm) {
      // A shorter focal length is drawn as a rounder lens.
      lens.scale.z = THREE.MathUtils.clamp(OPTICS.focalMm / focalMm, 0.5, 2);
      ring.rotation.x = THREE.MathUtils.degToRad(focusDeg);
      lens.position.x = focusMm * 1.6; // lens travel, drawn slightly larger than life
      if (lateral) head.position.set(cx + lateral[0], cy + lateral[1], cz + lateral[2]);
    },
  };
}

const METER = { x: 232, z: 98, yaw: -0.5, w: 176, h: 108, d: 64 };

export function createMeter(M, scene) {
  const { x, z, yaw, w, h, d } = METER;
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  root.rotation.y = yaw;
  scene.add(root);

  const console_ = new THREE.Group();
  console_.position.set(0, 5, 0);
  console_.rotation.x = -0.2; // face tilted back toward the viewer's eye
  root.add(console_);

  const feet = new Batch();
  for (const fx of [-70, 70]) {
    for (const fz of [-22, 22]) feet.add(M.rubber, place(rod(7, 0, 6, { chamfer: 1.4 }), [fx, 0, fz], [-Math.PI / 2, 0, 0]));
  }
  feet.build(root);

  const body = new Batch();
  body.add(M.paint, place(extrude(roundedRectShape(w, h, 9), d, { bevel: 3 }), [0, h / 2, -d / 2]));
  const trim = roundedRectShape(w - 8, h - 8, 6);
  trim.holes.push(roundedRectShape(w - 13, h - 13, 4));
  body.add(M.alu, place(extrude(trim, 1.6, { bevel: 0.5 }), [0, h / 2, d / 2 - 0.4]));
  const bezel = roundedRectShape(146, 70, 5);
  bezel.holes.push(roundedRectShape(136, 60, 2));
  body.add(M.anodizedSmooth, place(extrude(bezel, 3, { bevel: 0.9 }), [-8, 60, d / 2 - 0.6]));
  // Front controls.
  for (let i = 0; i < 3; i++) {
    const bx = -62 + i * 24;
    body.add(M.black, place(extrude(roundedRectShape(19, 11, 4), 1.2, { bevel: 0.3 }), [bx, 15, d / 2 - 0.3]));
    body.add(M.rubber, place(extrude(roundedRectShape(16, 8, 3.5), 3, { bevel: 1 }), [bx, 15, d / 2 - 0.3]));
  }
  body.add(M.alu, place(knurl(9.5, 9, { teeth: 22, pitch: 2.2 }), [74, 60, d / 2]));
  body.add(M.anodizedSmooth, place(rod(8.6, 9, 10.4, { chamfer: 0.6 }), [74, 60, d / 2]));
  body.add(M.enamel, place(new THREE.BoxGeometry(1, 5, 0.3), [74, 64, d / 2 + 10.5]));
  body.add(M.stainless, place(rod(6, 0, 7, { chamfer: 0.5, bore: 3.6 }), [56, 15, d / 2]));
  body.add(M.brass, place(rod(1.3, 0, 5, { chamfer: 0.3 }), [56, 15, d / 2]));
  // Rear sensor input where the fiber ends.
  body.add(M.stainless, place(rod(7.5, 0, 9, { chamfer: 0.8 }), [-40, 40, -d / 2 - 8.5]));
  body.add(M.stainless, place(knurl(6.2, 8, { teeth: 14, pitch: 2.6 }), [-40, 40, -d / 2 - 16]));
  body.add(M.boot, place(lathe([[0, -20], [1.9, -20], [3.4, -12], [3.8, 0], [0, 0]]), [-40, 40, -d / 2 - 16]));
  for (let i = 0; i < 6; i++) body.add(M.black, place(new THREE.BoxGeometry(1.2, 40, 2.6), [w / 2 - 0.5, h / 2, -20 + i * 7]));
  body.build(console_);

  const ledMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(AMBER).multiplyScalar(1.8) });
  const led = new THREE.Mesh(new THREE.SphereGeometry(1.8, 8, 6), ledMaterial);
  led.position.set(74, 32, d / 2 + 0.4);
  console_.add(led);

  // Live display.
  const canvas = document.createElement('canvas');
  canvas.width = 544; // drawn in 1088 x 480 units, stored at half size to keep uploads cheap
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  ctx.scale(0.5, 0.5);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(136, 60),
    new THREE.MeshStandardMaterial({
      color: 0x000000, roughness: 0.09, metalness: 0, emissive: 0xffffff, emissiveMap: texture,
      emissiveIntensity: 1.0, envMapIntensity: 0.35,
    }),
  );
  screen.position.set(-8, 60, d / 2 + 0.25);
  console_.add(screen);

  let shown = '';
  let pending = null;
  let drawnAt = -Infinity;
  let wavelength = 633;
  // Like a real meter, the display refreshes at most 10 times a second. Returns true when redrawn.
  function draw(powerW, nm = wavelength) {
    pending = powerW;
    wavelength = nm;
  }
  function flush(force = false) {
    const now = performance.now();
    if (pending === null || (!force && now - drawnAt < 100)) return false;
    const powerW = pending;
    pending = null;
    const { value, unit } = formatPower(powerW);
    const full = OPTICS.p0W * OPTICS.peakTransmission;
    const percent = powerW >= OPTICS.meterFloorW ? (powerW / full) * 100 : 0;
    const percentText = percent >= 10 ? percent.toFixed(1) : percent >= 0.1 ? percent.toFixed(2) : percent.toFixed(3);
    const key = `${value}${unit}${percentText}@${wavelength}`;
    if (key === shown) return false;
    shown = key;
    drawnAt = now;

    const W = 1088;
    const H = 480;
    ctx.fillStyle = '#05070a';
    ctx.fillRect(0, 0, W, H);
    const font = (weight, size) => `${weight} ${size}px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8fa1ad';
    ctx.font = font(600, 40);
    ctx.fillText('OPTICAL POWER', 36, 62);
    ctx.textAlign = 'right';
    ctx.fillText(`${wavelength} nm · AUTO`, W - 36, 62);

    ctx.fillStyle = '#ffc233';
    ctx.font = font(700, 204);
    ctx.fillText(value, W - 236, 266);
    ctx.textAlign = 'left';
    ctx.font = font(600, 96);
    ctx.fillText(unit, W - 212, 266);

    ctx.fillStyle = '#d5dee4';
    ctx.font = font(600, 46);
    ctx.fillText(`COUPLING ${percentText} %`, 36, 340);

    // Log bar, 1 nW to 5 mW.
    const lo = Math.log10(OPTICS.meterFloorW);
    const hi = Math.log10(OPTICS.p0W);
    const level = Math.max(0, Math.min(1, (Math.log10(Math.max(powerW, 1e-12)) - lo) / (hi - lo)));
    const segments = 48;
    const step = (W - 72) / segments;
    for (let i = 0; i < segments; i++) {
      ctx.fillStyle = i / segments < level ? (i / segments > 0.9 ? '#7dffb0' : '#ffb700') : '#1b232b';
      ctx.fillRect(36 + i * step, 366, step - 5, 48);
    }
    ctx.fillStyle = '#66767f';
    ctx.font = font(500, 30);
    for (const [label, watts, align] of [['1nW', 1e-9, 'left'], ['1µW', 1e-6, 'center'], ['1mW', 1e-3, 'center']]) {
      ctx.textAlign = align;
      ctx.fillText(label, 36 + ((Math.log10(watts) - lo) / (hi - lo)) * (W - 72), 456);
    }
    texture.needsUpdate = true;
    return true;
  }
  draw(0);
  flush(true);

  root.updateMatrixWorld(true);
  const sensor = console_.localToWorld(new THREE.Vector3(-40, 40, -d / 2 - 35));
  const sensorIn = console_.localToWorld(new THREE.Vector3(-40, 40, -d / 2 - 58));
  return { root, screen, draw, flush, sensor: sensor.toArray(), approach: sensorIn.toArray() };
}

export function createFiber(M, scene, meter) {
  const [cx, cy, cz] = LAYOUT.coupler;
  const [ax, , az] = meter.approach;
  const geometry = tube([
    [cx + 68, cy, cz], [cx + 88, cy - 1, cz], [cx + 112, cy - 30, cz + 4], [cx + 124, 30, cz + 30],
    [cx + 122, 2.4, cz + 54], [cx + 98, 1.8, cz + 76], [ax + 50, 1.8, az - 56], [ax + 16, 9, az - 28],
    meter.approach, meter.sensor,
  ], 1.6, 110, 6);
  const fiber = new THREE.Mesh(geometry, M.jacket);
  scene.add(fiber);
}
