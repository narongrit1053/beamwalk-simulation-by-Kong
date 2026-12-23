// Optical breadboard (one textured surface), contact shadows, and the post hardware.
import * as THREE from 'three';
import { lathe, rod, extrude, roundedRectShape, circlePath, knurl, thread, capScrew, place, boxUV } from './geometry.js';
import { canvasTexture, glowTexture } from './materials.js';

const PITCH = 25;
const COLS = 35;
const ROWS = 23;
const THICK = 12.7;

// One 25 x 25 mm cell with a chamfered, threaded M6 hole painted on it.
function holeTexture() {
  return canvasTexture(128, 128, (ctx) => {
    ctx.fillStyle = '#808080'; // multiplied by the board colour; white leaves room for highlights
    ctx.fillRect(0, 0, 128, 128);
    const disc = (r, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(64, 64, r, 0, Math.PI * 2);
      ctx.fill();
    };
    disc(20, '#000');
    // Chamfer: lit on the far side, shaded on the near side.
    const chamfer = ctx.createLinearGradient(52, 46, 76, 84);
    chamfer.addColorStop(0, '#222');
    chamfer.addColorStop(1, '#fff');
    disc(18.5, chamfer);
    disc(14.5, '#111');
    ctx.strokeStyle = '#aaa';
    ctx.lineWidth = 1.3;
    for (const r of [12, 9]) {
      ctx.beginPath();
      ctx.arc(64, 62, r, 0.1, Math.PI - 0.1);
      ctx.stroke();
    }
    disc(6, '#000');
  }, { srgb: true, repeat: true, anisotropy: 8 });
}

export function createBreadboard(M) {
  const group = new THREE.Group();
  const width = COLS * PITCH;
  const depth = ROWS * PITCH;

  // Vertex shading darkens the edges, standing in for a studio spotlight.
  const top = new THREE.PlaneGeometry(width, depth, 14, 10);
  top.rotateX(-Math.PI / 2);
  const p = top.attributes.position;
  const shade = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i) / 560, p.getZ(i) / 400);
    shade.fill(1 - 0.6 * THREE.MathUtils.smoothstep(r, 0.3, 1), i * 3, i * 3 + 3);
  }
  top.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  const map = holeTexture();
  map.repeat.set(COLS, ROWS);
  const surface = M.board.clone();
  surface.map = map;
  surface.color.set(0x43454c);
  surface.vertexColors = true;
  group.add(new THREE.Mesh(top, surface));

  const frame = roundedRectShape(900, 600, 6);
  const inner = new THREE.Path();
  inner.moveTo(-width / 2, -depth / 2);
  inner.lineTo(-width / 2, depth / 2);
  inner.lineTo(width / 2, depth / 2);
  inner.lineTo(width / 2, -depth / 2);
  inner.closePath();
  frame.holes.push(inner);
  const rim = extrude(frame, THICK, { bevel: 1.2 });
  rim.rotateX(-Math.PI / 2);
  rim.translate(0, -THICK, 0);
  group.add(new THREE.Mesh(boxUV(rim), M.board));
  return group;
}

/** Soft dark patches under the hardware, in place of real-time shadows. Entries: [x, z, width, depth, turn]. */
export function createContactShadows(spots) {
  const map = glowTexture([[0, 0.85], [0.45, 0.6], [0.75, 0.22], [1, 0]], '0,0,0');
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, color: 0x000000 });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, spots.length);
  const dummy = new THREE.Object3D();
  spots.forEach(([x, z, w, d, turn = 0], i) => {
    dummy.position.set(x, 0.2, z);
    dummy.rotation.set(-Math.PI / 2, 0, turn);
    dummy.scale.set(w, d, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  return mesh;
}

/**
 * Stainless post in a post holder on a clamped pedestal base.
 * `forkAngle` (about +Y, 0 = +X) is the side the clamping fork reaches to.
 */
export function addPost(batch, M, x, z, topY, forkAngle = 0) {
  const up = [-Math.PI / 2, 0, 0]; // lathe axis +Z -> +Y
  const at = (g, y = 0) => place(place(g, [0, 0, 0], up), [x, y, z]);

  batch.add(M.anodized, at(rod(17, 0, 6.5, { chamfer: 1.2 })));
  batch.add(M.anodizedSmooth, at(lathe([
    [0, 6.5], [12.4, 6.5], [13, 7.2], [13, 11], [12.5, 11.4], [12.5, 49], [13.2, 49.4], [13.2, 53.4],
    [12.4, 54.2], [7.4, 54.2], [6.45, 53], [6.45, 48],
  ])));
  batch.add(M.stainless, at(rod(6.35, 30, topY, { chamfer: 0.8 })));
  batch.add(M.stainless, at(rod(6.9, topY - 4.5, topY - 3.2, { chamfer: 0.35, bore: 6.2 })));

  // Thumbscrew that locks the post.
  const side = forkAngle + Math.PI * 0.62;
  const thumb = (g, out) => {
    g.rotateY(Math.PI / 2); // axis +Z -> +X
    g.translate(out, 0, 0);
    g.rotateY(side);
    g.translate(x, 42, z);
    return g;
  };
  batch.add(M.stainless, thumb(thread(2.4, 0, 6, { pitch: 1.5 }), 11.5));
  batch.add(M.anodized, thumb(knurl(5.6, 7, { teeth: 14, pitch: 2.2 }), 16.5));

  // Clamping fork with a slot and one cap screw into the table.
  const fork = roundedRectShape(46, 24, 11);
  const slot = new THREE.Path();
  slot.absarc(4, 0, 3.4, Math.PI / 2, -Math.PI / 2, false);
  slot.absarc(13, 0, 3.4, -Math.PI / 2, Math.PI / 2, false);
  slot.closePath();
  fork.holes.push(slot, circlePath(-13, 0, 3));
  const plate = extrude(fork, 8, { bevel: 0.9 });
  plate.rotateX(-Math.PI / 2);
  plate.translate(27, 0, 0);
  plate.rotateY(forkAngle);
  plate.translate(x, 0, z);
  batch.add(M.anodized, plate);

  const [head, floor] = capScrew(5.2, 5.6);
  for (const [material, geometry] of [[M.oxide, head], [M.black, floor]]) {
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(35, 8, 0);
    geometry.rotateY(forkAngle);
    geometry.translate(x, 0, z);
    batch.add(material, geometry);
  }
}
