import * as THREE from './vendor/three.module.js?v=867f787';

// BoxGeometry whose UVs are scaled so a texture tile keeps a fixed world size on every face.
// Face order in BoxGeometry: +x, -x, +y, -y, +z, -z; each face has 4 vertices.
export function worldBox(w, h, d, repeatFt = 4, uvOffset = [0, 0]) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const faceSize = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [fu, fv] = faceSize[f];
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * fu / repeatFt + uvOffset[0], uv.getY(k) * fv / repeatFt + uvOffset[1]);
    }
  }
  uv.needsUpdate = true;
  return g;
}

export function worldPlane(w, h, repeatFt = 4, segments = 1) {
  const g = new THREE.PlaneGeometry(w, h, segments, segments);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / repeatFt, uv.getY(i) * h / repeatFt);
  return g;
}

// Axis-aligned box helper: plan rect {x,y,w,d} spans world x..x+w and z..z+d; from y0 to y1 in height.
export function boxAt(rect, y0, y1, material, repeatFt = 4) {
  const h = y1 - y0;
  const g = worldBox(rect.w, h, rect.d, repeatFt);
  const m = new THREE.Mesh(g, material);
  m.position.set(rect.x + rect.w / 2, y0 + h / 2, rect.y + rect.d / 2);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function rectCenter(r) { return [r.x + r.w / 2, r.y + r.d / 2]; }
export function pointInRect(px, py, r, eps = 0) {
  return px >= r.x - eps && px <= r.x + r.w + eps && py >= r.y - eps && py <= r.y + r.d + eps;
}
