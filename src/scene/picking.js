// Which adjuster of the model is under a screen point. Small knobs stay easy to hit, hidden ones are
// not picked.
import * as THREE from 'three';

const MIN_REACH = { mouse: 18, pen: 20, touch: 24 }; // CSS px around the centre of a knob

/** targets: [{ id, object (the part itself), offset: Vector3 (object space), radius (mm) }] */
export function createPicker(canvas, camera, scene, targets) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const centre = new THREE.Vector3();
  const view = new THREE.Vector3();

  const isWithin = (object, part) => {
    for (let node = object; node; node = node.parent) if (node === part) return true;
    return false;
  };
  const isSolid = (object) => {
    if (!object.isMesh || object.material.transparent) return false;
    for (let node = object; node; node = node.parent) if (!node.visible || node.userData.passThrough) return false;
    return true;
  };
  const firstSolid = (x, y) => {
    raycaster.setFromCamera(ndc.set(x, y), camera);
    return raycaster.intersectObjects(scene.children, true).find((hit) => isSolid(hit.object));
  };

  return function pickKnob(clientX, clientY, pointerType = 'mouse') {
    const box = canvas.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    camera.updateMatrixWorld();
    scene.updateMatrixWorld();
    const scale = box.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const min = MIN_REACH[pointerType] ?? MIN_REACH.mouse;

    const near = [];
    for (const target of targets) {
      centre.copy(target.offset).applyMatrix4(target.object.matrixWorld);
      const depth = -view.copy(centre).applyMatrix4(camera.matrixWorldInverse).z;
      if (depth <= camera.near) continue;
      view.applyMatrix4(camera.projectionMatrix);
      const miss = Math.hypot(((view.x + 1) / 2) * box.width - x, ((1 - view.y) / 2) * box.height - y);
      const score = miss / Math.max(min, (target.radius * scale) / depth);
      if (score < 1) near.push({ target, score, centre: centre.clone() });
    }
    if (!near.length) return null; // nothing close: no need to trace rays

    // The part drawn right under the pointer wins.
    const under = firstSolid((x / box.width) * 2 - 1, 1 - (y / box.height) * 2);
    const direct = under && near.find(({ target }) => isWithin(under.object, target.object));
    if (direct) return direct.target.id;

    // Otherwise the closest one on screen that nothing stands in front of.
    near.sort((a, b) => a.score - b.score);
    for (const { target, centre: point } of near) {
      const distance = point.distanceTo(camera.position);
      point.project(camera);
      const blocker = firstSolid(point.x, point.y);
      if (!blocker || isWithin(blocker.object, target.object) || blocker.distance > distance - target.radius) {
        return target.id;
      }
    }
    return null;
  };
}
