// Original procedural geometry helpers. All sizes in mm.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const CREASE = THREE.MathUtils.degToRad(34);

/** Box-projected UVs so that textures keep one physical scale on every part. */
export function boxUV(geometry, scale = 1 / 40) {
  const p = geometry.attributes.position;
  const n = geometry.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    let u;
    let v;
    if (ax >= ay && ax >= az) [u, v] = [p.getZ(i), p.getY(i)];
    else if (ay >= az) [u, v] = [p.getX(i), p.getZ(i)];
    else [u, v] = [p.getX(i), p.getY(i)];
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

const crease = (geometry) => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  return boxUV(toCreasedNormals(flat, CREASE));
};

/** Surface of revolution about +Z. Profile is [[radius, z], ...]; sharp corners stay sharp. */
export function lathe(profile, segments = 20) {
  const points = profile.map(([r, z]) => new THREE.Vector2(r, z));
  const g = new THREE.LatheGeometry(points, segments);
  g.rotateX(Math.PI / 2);
  return crease(g);
}

/** Chamfered cylinder from z0 to z1, optionally with a bore. */
export function rod(radius, z0, z1, { chamfer = 0.5, bore = 0, segments = 16 } = {}) {
  const c = chamfer;
  return lathe(
    [
      [bore, z0], [radius - c, z0], [radius, z0 + c], [radius, z1 - c], [radius - c, z1], [bore, z1],
      ...(bore ? [[bore, z0]] : []),
    ],
    segments,
  );
}

export function roundedRectShape(w, h, radius, cornerChamfer = {}) {
  const x = w / 2;
  const y = h / 2;
  const s = new THREE.Shape();
  const corners = [
    ['br', x, -y, 1, 0, 0, 1],
    ['tr', x, y, 0, 1, -1, 0],
    ['tl', -x, y, -1, 0, 0, -1],
    ['bl', -x, -y, 0, -1, 1, 0],
  ];
  s.moveTo(-x + radius, -y);
  for (const [key, cx, cy, inX, inY, outX, outY] of corners) {
    const big = cornerChamfer[key];
    const r = big ?? radius;
    s.lineTo(cx - inX * r, cy - inY * r);
    if (big) s.lineTo(cx + outX * r, cy + outY * r);
    else s.quadraticCurveTo(cx, cy, cx + outX * r, cy + outY * r);
  }
  return s;
}

export function circlePath(x, y, r) {
  const p = new THREE.Path();
  p.absarc(x, y, r, 0, Math.PI * 2, true);
  return p;
}

/** Extruded shape with a bevel that stays inside the outline, spanning z = 0..depth. */
export function extrude(shape, depth, { bevel = 0.6, curveSegments = 8 } = {}) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
    curveSegments,
  });
  g.translate(0, 0, bevel);
  return crease(g);
}

/** Diamond knurl on a cylinder along +Z from z = 0..length, with chamfered ends. */
export function knurl(radius, length, { teeth = 34, pitch = 1.5, depth = 0.45 } = {}) {
  const around = teeth * 2; // one peak and one groove per tooth
  const along = Math.max(2, Math.round(length / pitch) * 2);
  const tri = (x) => 1 - 2 * Math.abs(x - Math.floor(x) - 0.5);
  const vertex = (i, j) => {
    const a = (i / around) * Math.PI * 2;
    const z = (j / along) * length;
    const u = (i / around) * teeth;
    const v = (j / along) * Math.round(length / pitch);
    const edge = Math.min(1, Math.min(z, length - z) / 0.7);
    const r = radius - depth * (1 - Math.min(tri(u + v), tri(u - v))) - (1 - edge) * 0.5;
    return [Math.cos(a) * r, Math.sin(a) * r, z];
  };
  const position = [];
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < around; i++) {
      const a = vertex(i, j);
      const b = vertex(i + 1, j);
      const c = vertex(i + 1, j + 1);
      const d = vertex(i, j + 1);
      // Split quads alternately so facets follow both knurl directions.
      if ((i + j) % 2) position.push(...a, ...b, ...c, ...a, ...c, ...d);
      else position.push(...a, ...b, ...d, ...b, ...c, ...d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  return boxUV(g);
}

/** Fine-pitch screw thread along +Z. */
export function thread(radius, z0, z1, { pitch = 1.2, depth = 0.45, segments = 10 } = {}) {
  const profile = [[0, z0], [radius - depth, z0]];
  for (let z = z0 + pitch / 2; z < z1 - pitch / 2; z += pitch) {
    profile.push([radius, z], [radius - depth, z + pitch / 2]);
  }
  profile.push([radius - depth, z1], [0, z1]);
  return lathe(profile, segments);
}

/** Socket-head cap screw; head sits on z = 0 and grows along +Z. Returns [body, recessFloor]. */
export function capScrew(headRadius = 5, height = 6) {
  const recess = height * 0.45;
  const face = new THREE.Shape();
  face.absarc(0, 0, headRadius, 0, Math.PI * 2, false);
  const hex = new THREE.Path();
  for (let i = 0; i <= 6; i++) {
    const a = (-i / 6) * Math.PI * 2;
    const r = headRadius * 0.55;
    if (i === 0) hex.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else hex.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  face.holes.push(hex);
  const top = extrude(face, recess, { bevel: Math.min(0.4, recess / 3), curveSegments: 6 });
  top.translate(0, 0, height - recess);
  const body = lathe([[0, 0], [headRadius - 0.3, 0], [headRadius, 0.3], [headRadius, height - recess + 0.2]], 12);
  const floor = lathe([[headRadius * 0.62, height - recess], [0, height - recess]], 6);
  return [mergeGeometries([body, top]), floor];
}

export class Helix extends THREE.Curve {
  constructor(radius, length, turns) {
    super();
    Object.assign(this, { radius, length, turns });
  }
  getPoint(t, target = new THREE.Vector3()) {
    const a = t * this.turns * Math.PI * 2;
    return target.set(Math.cos(a) * this.radius, Math.sin(a) * this.radius, t * this.length);
  }
}

export function spring(radius, length, turns, wire) {
  return boxUV(new THREE.TubeGeometry(new Helix(radius, length, turns), turns * 10, wire, 4).toNonIndexed());
}

export function tube(points, radius, segments = 80, radial = 7) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  return boxUV(new THREE.TubeGeometry(curve, segments, radius, radial).toNonIndexed());
}

/** Move/rotate a geometry and return it (rotation as XYZ Euler, applied before translation). */
export function place(geometry, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0]) {
  if (rx || ry || rz) geometry.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)));
  geometry.translate(x, y, z);
  return geometry;
}

/** Collects geometry per material and emits one mesh per material, to keep draw calls low. */
export class Batch {
  constructor() {
    this.map = new Map();
  }
  add(material, geometry, matrix) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.uv) boxUV(g);
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    g.clearGroups();
    if (!this.map.has(material)) this.map.set(material, []);
    this.map.get(material).push(g);
    return this;
  }
  build(parent) {
    const meshes = [];
    for (const [material, list] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      list.forEach((g) => g.dispose());
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.map.clear();
    return meshes;
  }
}
