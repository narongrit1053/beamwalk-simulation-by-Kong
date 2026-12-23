// The laser beam: a thin bright core, a soft sheath, and a glowing spot where it lands.
import * as THREE from 'three';
import { glowTexture } from './materials.js';

const MAX_SEGMENTS = 4;
const RED = new THREE.Color(1, 0.012, 0.006); // 633 nm, until setColor says otherwise

const haloMaterial = () => new THREE.ShaderMaterial({
  uniforms: { uColor: { value: RED.clone().multiplyScalar(0.34) } },
  vertexShader: /* glsl */ `
    varying vec3 vNormalV;
    varying vec3 vPosV;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vPosV = mv.xyz;
      vNormalV = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uColor;
    varying vec3 vNormalV;
    varying vec3 vPosV;
    void main() {
      float facing = abs(dot(normalize(vNormalV), normalize(-vPosV)));
      float f2 = facing * facing;
      gl_FragColor = vec4(uColor * f2 * f2 * facing, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

export function createBeam(scene) {
  const group = new THREE.Group();
  group.userData.passThrough = true; // clicks go through the beam
  scene.add(group);

  const unit = (radius, sides) => {
    const g = new THREE.CylinderGeometry(radius, radius, 1, sides, 1, true);
    g.translate(0, 0.5, 0);
    return g;
  };
  const coreGeometry = unit(0.45, 6);
  const haloGeometry = unit(2.6, 12);
  const coreMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.045, 0.03) });
  const halo = haloMaterial();

  const segments = Array.from({ length: MAX_SEGMENTS }, () => {
    const core = new THREE.Mesh(coreGeometry, coreMaterial);
    const sheath = new THREE.Mesh(haloGeometry, halo);
    sheath.renderOrder = 2;
    group.add(core, sheath);
    return { core, sheath };
  });

  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const spotMaterial = new THREE.MeshBasicMaterial({
    map: glowTexture([[0, 1], [0.18, 0.8], [0.45, 0.16], [1, 0]]),
    color: new THREE.Color(5, 0.18, 0.08), polygonOffset: true, polygonOffsetFactor: -4, ...additive,
  });
  const glowMaterial = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.8, 0.05, 0.02), ...additive });
  const spotGeometry = new THREE.PlaneGeometry(1, 1);
  const spots = Array.from({ length: MAX_SEGMENTS }, () => {
    const mark = new THREE.Mesh(spotGeometry, spotMaterial);
    const glow = new THREE.Sprite(glowMaterial);
    mark.renderOrder = glow.renderOrder = 3;
    group.add(mark, glow);
    return { mark, glow };
  });

  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const incoming = new THREE.Vector3();
  const normal = new THREE.Vector3();

  /** Surface normal where segment i ends: mirror bisector, lens face, or the bounding box face. */
  function endNormal(list, i) {
    incoming.fromArray(list[i].to).sub(from.fromArray(list[i].from)).normalize();
    const next = list[i + 1];
    if (next) return normal.fromArray(next.to).sub(from.fromArray(next.from)).normalize().sub(incoming).normalize();
    if (Math.abs(list[i].to[1]) < 0.01) return normal.set(0, 1, 0);
    return normal.copy(incoming).negate();
  }

  return {
    /** Linear-light laser color. */
    setColor(color) {
      coreMaterial.color.copy(color).multiplyScalar(3.4);
      coreMaterial.color.g += 0.4 * color.b; // keeps a bright blue core from turning pink
      halo.uniforms.uColor.value.copy(color).multiplyScalar(0.34);
      spotMaterial.color.copy(color).multiplyScalar(5).addScalar(0.08);
      glowMaterial.color.copy(color).multiplyScalar(1.8).addScalar(0.02);
    },
    /** `width` thickens the beam and its spots: 1 is the 1 mm default. */
    set(list, width = 1) {
      for (let i = 0; i < MAX_SEGMENTS; i++) {
        const seg = list[i];
        const { core, sheath } = segments[i];
        const { mark, glow } = spots[i];
        core.visible = sheath.visible = mark.visible = glow.visible = Boolean(seg);
        if (!seg) continue;
        const face = endNormal(list, i);
        from.fromArray(seg.from);
        to.fromArray(seg.to);
        dir.subVectors(to, from);
        const length = dir.length();
        dir.normalize();
        for (const mesh of [core, sheath]) {
          mesh.position.copy(from);
          mesh.quaternion.setFromUnitVectors(Y, dir);
          mesh.scale.set(width, length, width);
        }
        const last = i === list.length - 1;
        mark.position.copy(to).addScaledVector(face, last ? 1.45 : 0.12);
        mark.quaternion.setFromUnitVectors(Z, face);
        mark.scale.setScalar((last ? 4.5 : 5.5) * width);
        glow.position.copy(to).addScaledVector(face, 2.2);
        glow.scale.setScalar((last ? 13 : 15) * width);
      }
    },
  };
}
