// Plain PBR materials and a few small canvas textures. Built for low-end computers: no image files,
// no normal or roughness maps, no layered (clearcoat / iridescence / transmission) shading.
import * as THREE from 'three';

export function canvasTexture(width, height, draw, { srgb = false, repeat = false, anisotropy = 4 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/** Soft round falloff with alpha: used for the beam glow and the contact shadows. */
export function glowTexture(stops = [[0, 1], [0.12, 0.55], [0.35, 0.14], [1, 0]], color = '255,255,255') {
  return canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [at, a] of stops) g.addColorStop(at, `rgba(${color},${a})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}

// A painted-on reflection for the mirror faces: cheaper than a live one, and it still reads as a mirror.
function mirrorSheen() {
  return canvasTexture(64, 64, (ctx) => {
    const g = ctx.createLinearGradient(0, 64, 64, 0);
    for (const [at, color] of [[0, '#1c2230'], [0.38, '#4d5a74'], [0.52, '#c3cee4'], [0.62, '#66748f'], [1, '#2b3346']]) {
      g.addColorStop(at, color);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }, { srgb: true });
}

export function createMaterials() {
  const std = (p) => new THREE.MeshStandardMaterial(p);
  return {
    anodized: std({ color: 0x34363c, metalness: 0.7, roughness: 0.4 }),
    anodizedSmooth: std({ color: 0x2b2d33, metalness: 0.78, roughness: 0.3 }),
    board: std({ color: 0x1d1e21, metalness: 0.55, roughness: 0.52 }),
    stainless: std({ color: 0xc9ccd0, metalness: 1, roughness: 0.3 }),
    alu: std({ color: 0xaeb1b6, metalness: 1, roughness: 0.4 }),
    brass: std({ color: 0xc7a15c, metalness: 1, roughness: 0.32 }),
    oxide: std({ color: 0x2b2c2f, metalness: 0.85, roughness: 0.36 }),
    black: std({ color: 0x050506, metalness: 0, roughness: 0.8 }),
    rubber: std({ color: 0x101012, metalness: 0, roughness: 0.55 }),
    paint: std({ color: 0x2c2f34, metalness: 0.35, roughness: 0.48 }),
    enamel: std({ color: 0xd9d9d4, metalness: 0, roughness: 0.4 }),
    jacket: std({ color: 0xe3a909, metalness: 0, roughness: 0.36 }),
    boot: std({ color: 0x156b3c, metalness: 0, roughness: 0.48 }),
    substrate: std({ color: 0xaebfba, metalness: 0.15, roughness: 0.34 }),
    coating: new THREE.MeshBasicMaterial({ map: mirrorSheen() }),
    // Glass as a tinted, very reflective thin shell.
    lens: std({
      color: 0x4a6a78, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.55,
      depthWrite: false, envMapIntensity: 2.6,
    }),
  };
}
