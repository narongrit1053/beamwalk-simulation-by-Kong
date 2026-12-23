// A dark-lab studio: small procedural softbox reflections plus one key and one rim light.
import * as THREE from 'three';

export function createEnvironment(renderer) {
  const studio = new THREE.Scene();
  const owned = [];
  const add = (geometry, material) => {
    owned.push(geometry, material);
    const mesh = new THREE.Mesh(geometry, material);
    studio.add(mesh);
    return mesh;
  };
  add(new THREE.BoxGeometry(24, 14, 24), new THREE.MeshBasicMaterial({ color: 0x0b0c0f, side: THREE.BackSide }));
  const panel = (w, h, hex, intensity, position) => {
    const material = new THREE.MeshBasicMaterial();
    material.color.set(hex).multiplyScalar(intensity);
    const mesh = add(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(...position);
    mesh.lookAt(0, 0, 0);
  };
  panel(9, 6, 0xfff2e4, 3.0, [-3, 6.6, 3]); // overhead key softbox
  panel(14, 2.4, 0xdfe8ff, 1.3, [1, 5.5, -7]); // long strip behind
  panel(1.6, 8, 0xffffff, 2.2, [-10, 2, 1]); // tall strip, left
  panel(1.2, 7, 0xaac2f5, 2.8, [10, 2.5, -5]); // cool rim strip, right
  panel(12, 4, 0xd6dae2, 0.8, [-1, 2.5, 11]); // weak front bounce
  panel(20, 20, 0x3a4050, 0.35, [0, -6.8, 0]); // bench bounce, so mirrors have something to show

  // A small cube (128 px) is plenty for these soft shapes.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(studio, 0.03, 0.1, 100, { size: 128 });
  pmrem.dispose();
  owned.forEach((o) => o.dispose());
  return target;
}

export function createLights(scene) {
  const key = new THREE.DirectionalLight(0xfff0df, 2.1);
  key.position.set(-380, 900, 430);
  const rim = new THREE.DirectionalLight(0xb4c6ee, 0.9);
  rim.position.set(520, 250, -560);
  scene.add(key, rim);
}
