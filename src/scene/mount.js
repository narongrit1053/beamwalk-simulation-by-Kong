// Original two-adjuster kinematic mirror mount (generic 1-inch class). Not derived from any CAD.
// Local frame: +Z = mirror face normal, +Y = up, +X = pitch axis. Mirror face centre at the origin.
import * as THREE from 'three';
import {
  lathe, rod, extrude, roundedRectShape, circlePath, knurl, thread, capScrew, spring, place, Batch,
} from './geometry.js';

const PIVOT = [-18, -18];
const PITCH_ADJ = [-18, 18];
const YAW_ADJ = [18, -18];
const FRONT_BACK_Z = -9; // rear face of the moving plate
const BASE_FRONT_Z = -12.6; // front face of the fixed plate
const BASE_BACK_Z = -22.8;
const EXAGGERATION = 6;
const MAX_VISUAL_TILT = 0.085;
const MM_PER_REV = 0.3175; // 80 threads per inch

export const visualTilt = (rad) => MAX_VISUAL_TILT * Math.tanh((rad * EXAGGERATION) / MAX_VISUAL_TILT);

function knobAssembly(M) {
  const group = new THREE.Group(); // turns about its own Z, CW seen from behind = +Z rotation
  const b = new Batch();
  b.add(M.brass, thread(3.1, -36, -22));
  b.add(M.alu, knurl(8.2, 11, { teeth: 20, pitch: 2.2, depth: 0.55 }), new THREE.Matrix4().makeTranslation(0, 0, -45));
  b.add(M.stainless, rod(8.8, -34.6, -32.8, { chamfer: 0.5, bore: 3 }));
  b.add(M.alu, lathe([[0, -45.2], [2.4, -45.2], [2.4, -46.4], [6.6, -46.4], [7.4, -45.6], [7.4, -45]]));
  b.add(M.black, lathe([[0, -46.45], [2.3, -46.45]], 6));
  // Index mark and ticks, so that every bit of rotation is visible.
  b.add(M.enamel, place(new THREE.BoxGeometry(1.1, 3.4, 0.3), [0, 4.7, -46.45]));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tick = new THREE.BoxGeometry(0.4, i % 3 === 0 ? 1.5 : 0.8, 1.2);
    place(tick, [0, 8.62, -33.7]);
    tick.rotateZ(a);
    b.add(M.black, tick);
  }
  b.build(group);
  return group;
}

export function createMount(M, { centre, n0 }) {
  const root = new THREE.Group();
  const z = new THREE.Vector3(...n0).normalize();
  const y = new THREE.Vector3(0, 1, 0);
  const x = new THREE.Vector3().crossVectors(y, z);
  root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  root.position.set(...centre);

  // ---------- fixed plate ----------
  const fixed = new Batch();
  const backShape = roundedRectShape(50, 50, 4, { tr: 13 });
  backShape.holes.push(circlePath(0, 0, 10.5));
  for (const [px, py] of [PITCH_ADJ, YAW_ADJ]) backShape.holes.push(circlePath(px, py, 3.4));
  fixed.add(M.anodized, place(extrude(backShape, BASE_FRONT_Z - BASE_BACK_Z, { bevel: 0.9 }), [0, 0, BASE_BACK_Z]));
  for (const [px, py] of [PITCH_ADJ, YAW_ADJ]) {
    // Hex lock nut and bushing.
    fixed.add(M.stainless, place(lathe([[3.4, -5.4], [5.6, -5.4], [6.4, -4.6], [6.4, -0.6], [5.6, 0], [3.4, 0]], 6), [px, py, BASE_BACK_Z]));
    fixed.add(M.stainless, place(rod(4.6, -7.4, -5.2, { chamfer: 0.5, bore: 3.3 }), [px, py, BASE_BACK_Z]));
  }
  const [head, floor] = capScrew(3.6, 3.2);
  for (const [material, geometry] of [[M.oxide, head], [M.black, floor]]) {
    fixed.add(material, place(geometry, [11, 25, -17.5], [-Math.PI / 2, 0, 0]));
  }
  // Pivot ball seats.
  fixed.add(M.stainless, place(rod(3.6, 0, 1, { chamfer: 0.3 }), [PIVOT[0], PIVOT[1], BASE_FRONT_Z - 0.3]));
  fixed.add(M.stainless, place(new THREE.SphereGeometry(2.3, 12, 8), [PIVOT[0], PIVOT[1], -10.8]));
  fixed.build(root);

  // ---------- moving plate with the mirror ----------
  const front = new THREE.Group();
  root.add(front);
  const moving = new Batch();
  const frontShape = roundedRectShape(50, 50, 4, { tr: 13 });
  frontShape.holes.push(circlePath(0, 0, 13));
  moving.add(M.anodized, place(extrude(frontShape, 1 - FRONT_BACK_Z, { bevel: 0.9, curveSegments: 12 }), [0, 0, FRONT_BACK_Z]));
  // Retaining lip around the optic.
  moving.add(M.anodizedSmooth, lathe([[11.75, 0.05], [13.9, 0.6], [14.2, 1.3], [13.7, 1.7], [12.3, 1.7], [11.75, 0.8], [11.75, 0.05]], 32));
  const [setHead, setFloor] = capScrew(3, 2.4);
  for (const [material, geometry] of [[M.oxide, setHead], [M.black, setFloor]]) {
    moving.add(material, place(geometry, [-4, 24.4, -4], [-Math.PI / 2, 0, 0]));
  }
  for (const [px, py] of [PIVOT, PITCH_ADJ, YAW_ADJ]) {
    moving.add(M.stainless, place(rod(3.6, -1, 0, { chamfer: 0.3 }), [px, py, FRONT_BACK_Z + 0.2]));
  }
  moving.add(M.substrate, lathe([[0, -6.35], [12.2, -6.35], [12.7, -5.85], [12.7, -0.55], [12.15, -0.02]], 32));
  moving.build(front);

  const face = new THREE.Mesh(new THREE.CircleGeometry(12.15, 32), M.coating);
  front.add(face);

  // ---------- adjusters, springs ----------
  const highlight = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb700).multiplyScalar(1.5) });
  const adjuster = ([px, py]) => {
    const knob = knobAssembly(M);
    knob.position.set(px, py, 0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(9.7, 0.42, 6, 32), highlight);
    ring.position.set(px, py, -32);
    ring.visible = false;
    // Ball-ended tip that pushes the moving plate.
    const tip = new THREE.Mesh(rod(2.2, 0, 1, { chamfer: 0.15 }), M.stainless);
    tip.position.set(px, py, BASE_FRONT_Z);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), M.stainless);
    ball.position.set(px, py, FRONT_BACK_Z);
    root.add(knob, ring, tip, ball);
    return { knob, ring, tip, ball, px, py };
  };
  const adjusters = { yaw: adjuster(YAW_ADJ), pitch: adjuster(PITCH_ADJ) };

  const springGeometry = spring(2.5, 1, 5, 0.36);
  const springs = [[21, 4], [4, 21]].map(([px, py]) => {
    const mesh = new THREE.Mesh(springGeometry, M.stainless);
    mesh.position.set(px, py, BASE_FRONT_Z);
    root.add(mesh);
    return mesh;
  });

  const probe = new THREE.Vector3();
  const qYaw = new THREE.Quaternion();
  const axisX = new THREE.Vector3(1, 0, 0);
  // Depth of the moving plate's rear face above a point of the fixed plate.
  const gapAt = (px, py) => probe.set(px, py, FRONT_BACK_Z).applyQuaternion(front.quaternion).z - BASE_FRONT_Z;

  function set({ yawDeg, pitchDeg, yawRad, pitchRad }) {
    // Same order as the optics: yaw about +Y first, then pitch about the fixed r axis.
    qYaw.setFromAxisAngle(y, visualTilt(yawRad));
    front.quaternion.setFromAxisAngle(axisX, visualTilt(pitchRad)).multiply(qYaw);
    for (const [adj, deg] of [[adjusters.yaw, yawDeg], [adjusters.pitch, pitchDeg]]) {
      adj.knob.rotation.z = THREE.MathUtils.degToRad(deg);
      adj.knob.position.z = (deg / 360) * MM_PER_REV;
      const gap = gapAt(adj.px, adj.py);
      adj.tip.scale.z = Math.max(0.2, gap - 1);
      adj.ball.position.z = BASE_FRONT_Z + Math.max(0.4, gap - 1.4);
    }
    for (const s of springs) s.scale.z = Math.max(0.5, gapAt(s.position.x, s.position.y));
  }

  return { root, front, adjusters, set };
}
