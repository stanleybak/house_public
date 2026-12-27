// Procedural materials: every texture is drawn on a canvas so the app has no image dependencies.
import * as THREE from './vendor/three.module.js?v=654aeca';

function canvasTexture(size, draw, repeatFt) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.userData.repeatFt = repeatFt; // world feet covered by one tile
  return t;
}

function noise(g, size, alpha) {
  const img = g.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * alpha * 255;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

export const textures = {
  brick: () => canvasTexture(512, (g, s) => {
    // tile covers 4 ft x 4 ft: 6 bricks wide (8 in), 18 courses (2.67 in)
    g.fillStyle = '#b9b2a6'; g.fillRect(0, 0, s, s);
    const cols = 6, rows = 18, bw = s / cols, bh = s / rows, m = 2;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) ? bw / 2 : 0;
      for (let c = -1; c < cols + 1; c++) {
        const shade = 0.85 + Math.random() * 0.3;
        g.fillStyle = `rgb(${Math.round(150 * shade)},${Math.round(62 * shade)},${Math.round(48 * shade)})`;
        g.fillRect(c * bw + off + m, r * bh + m, bw - 2 * m, bh - 2 * m);
      }
    }
    noise(g, s, 0.08);
  }, 4),
  siding: () => canvasTexture(512, (g, s) => {
    // horizontal lap siding, 6 in exposure; tile covers 4 ft
    const rows = 8, h = s / rows;
    for (let r = 0; r < rows; r++) {
      const grad = g.createLinearGradient(0, r * h, 0, (r + 1) * h);
      grad.addColorStop(0, '#6e7378'); grad.addColorStop(0.85, '#878c91'); grad.addColorStop(1, '#4e5257');
      g.fillStyle = grad; g.fillRect(0, r * h, s, h);
    }
    noise(g, s, 0.04);
  }, 4),
  shake: () => canvasTexture(512, (g, s) => {
    g.fillStyle = '#8a8f93'; g.fillRect(0, 0, s, s);
    const rows = 6, h = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = (r % 2) * 10 - 20;
      while (x < s) {
        const w = 18 + Math.random() * 22;
        const sh = 0.8 + Math.random() * 0.4;
        g.fillStyle = `rgb(${Math.round(135 * sh)},${Math.round(140 * sh)},${Math.round(144 * sh)})`;
        g.fillRect(x + 1, r * h, w - 2, h - 2);
        x += w;
      }
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, (r + 1) * h - 3, s, 3);
    }
  }, 4),
  shingle: () => canvasTexture(512, (g, s) => {
    g.fillStyle = '#5c5e60'; g.fillRect(0, 0, s, s);
    const rows = 10, h = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = (r % 2) * 12 - 24;
      while (x < s) {
        const w = 24; const sh = 0.85 + Math.random() * 0.3;
        g.fillStyle = `rgb(${Math.round(92 * sh)},${Math.round(94 * sh)},${Math.round(97 * sh)})`;
        g.fillRect(x + 1, r * h, w - 2, h - 2);
        x += w;
      }
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, (r + 1) * h - 2, s, 2);
    }
  }, 5),
  woodFloor: () => canvasTexture(1024, (g, s) => {
    // 7 in planks, tile 6 ft
    g.fillStyle = '#9a6b42'; g.fillRect(0, 0, s, s);
    const rows = 10, h = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = -Math.random() * 200;
      while (x < s) {
        const w = 120 + Math.random() * 200; const sh = 0.8 + Math.random() * 0.35;
        g.fillStyle = `rgb(${Math.round(155 * sh)},${Math.round(108 * sh)},${Math.round(66 * sh)})`;
        g.fillRect(x + 1, r * h + 1, w - 2, h - 2);
        x += w;
      }
    }
    noise(g, s, 0.05);
  }, 6),
  tile: () => canvasTexture(512, (g, s) => {
    g.fillStyle = '#c9c6c0'; g.fillRect(0, 0, s, s);
    const n = 4, t = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const sh = 0.93 + Math.random() * 0.1;
      g.fillStyle = `rgb(${Math.round(226 * sh)},${Math.round(223 * sh)},${Math.round(216 * sh)})`;
      g.fillRect(i * t + 2, j * t + 2, t - 4, t - 4);
    }
  }, 4),
  concrete: () => canvasTexture(256, (g, s) => {
    g.fillStyle = '#a8a7a3'; g.fillRect(0, 0, s, s); noise(g, s, 0.12);
  }, 6),
  asphalt: () => canvasTexture(256, (g, s) => {
    g.fillStyle = '#4a4a4c'; g.fillRect(0, 0, s, s); noise(g, s, 0.15);
  }, 8),
  grass: () => canvasTexture(256, (g, s) => {
    g.fillStyle = '#5f8a3c'; g.fillRect(0, 0, s, s); noise(g, s, 0.18);
  }, 8),
  paver: () => canvasTexture(256, (g, s) => {
    g.fillStyle = '#8c8578'; g.fillRect(0, 0, s, s);
    const cols = 6, rows = 12, bw = s / cols, bh = s / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) ? bw / 2 : 0;
      for (let c = -1; c <= cols; c++) {
        const sh = 0.85 + Math.random() * 0.3;
        g.fillStyle = `rgb(${Math.round(170 * sh)},${Math.round(150 * sh)},${Math.round(125 * sh)})`;
        g.fillRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
  }, 4),
  garageDoor: () => canvasTexture(256, (g, s) => {
    // 4 raised panel rows across the door height (tile = full door, set repeat 1)
    g.fillStyle = '#f2f2f0'; g.fillRect(0, 0, s, s);
    const rows = 4, cols = 4, h = s / rows, w = s / cols;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      g.fillStyle = '#dcdcd8'; g.fillRect(c * w + 8, r * h + 8, w - 16, h - 16);
      g.fillStyle = '#f6f6f4'; g.fillRect(c * w + 14, r * h + 14, w - 28, h - 28);
    }
  }, 1),
  paintedBrick: () => canvasTexture(256, (g, s) => {
    // white-painted brick: light bricks with slightly darker mortar lines
    g.fillStyle = '#d9d6cf'; g.fillRect(0, 0, s, s);
    const cols = 6, rows = 18, bw = s / cols, bh = s / rows, m = 2;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) ? bw / 2 : 0;
      for (let c = -1; c < cols + 1; c++) {
        const sh = 0.95 + Math.random() * 0.06;
        g.fillStyle = `rgb(${Math.round(243 * sh)},${Math.round(241 * sh)},${Math.round(236 * sh)})`;
        g.fillRect(c * bw + off + m, r * bh + m, bw - 2 * m, bh - 2 * m);
      }
    }
    noise(g, s, 0.03);
  }, 4),
  hearthTile: () => canvasTexture(256, (g, s) => {
    g.fillStyle = '#4a4542'; g.fillRect(0, 0, s, s);
    const n = 3, t = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const sh = 0.9 + Math.random() * 0.2; g.fillStyle = `rgb(${Math.round(95 * sh)},${Math.round(88 * sh)},${Math.round(82 * sh)})`; g.fillRect(i * t + 2, j * t + 2, t - 4, t - 4); }
    noise(g, s, 0.06);
  }, 3),
  art_a: () => canvasTexture(256, (g, s) => {  // abstract landscape bands
    const cols = ['#8aa6c1', '#c9d6df', '#6f8f72', '#3f6f2e', '#b58b5a']; let y = 0;
    for (const c of cols) { g.fillStyle = c; g.fillRect(0, y, s, s / 5); y += s / 5; } noise(g, s, 0.06);
  }, 1),
  art_b: () => canvasTexture(256, (g, s) => {  // botanical print
    g.fillStyle = '#f2efe6'; g.fillRect(0, 0, s, s); g.strokeStyle = '#4e6b3a'; g.lineWidth = 6;
    for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(s / 2, s * 0.9); g.quadraticCurveTo(s / 2 + (i - 3) * 40, s / 2, s / 2 + (i - 3) * 55, s * 0.15); g.stroke(); }
  }, 1),
  art_c: () => canvasTexture(256, (g, s) => {  // geometric
    g.fillStyle = '#2d3e55'; g.fillRect(0, 0, s, s); g.fillStyle = '#e8c070'; g.beginPath(); g.arc(s * 0.6, s * 0.4, s * 0.25, 0, 7); g.fill();
    g.fillStyle = '#c9d6df'; g.fillRect(s * 0.15, s * 0.6, s * 0.7, s * 0.08);
  }, 1),
  paint: () => canvasTexture(512, (g, s) => {  // very subtle roller texture so walls catch light
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s); noise(g, s, 0.01);
    g.globalAlpha = 0.01; for (let i = 0; i < 400; i++) { g.fillStyle = Math.random() > 0.5 ? '#000' : '#fff'; g.beginPath(); g.ellipse(Math.random() * s, Math.random() * s, 10 + Math.random() * 30, 3 + Math.random() * 8, Math.random() * 3, 0, 7); g.fill(); } g.globalAlpha = 1;
  }, 3),
  // speckled grey-and-tan granite, as on the counters in the listing photos: blotches at three sizes over a mid grey
  granite: () => canvasTexture(1024, (g, s) => {
    g.fillStyle = '#8f8b84'; g.fillRect(0, 0, s, s);
    const cols = ['#2a2927', '#3d3a37', '#b9b3a8', '#d8d3c8', '#8a7460', '#6c6a66', '#a39e94', '#57504a'];
    const blot = (n, r0, r1, alpha) => {
      g.globalAlpha = alpha;
      for (let i = 0; i < n; i++) {
        g.fillStyle = cols[(Math.random() * cols.length) | 0];
        const x = Math.random() * s, y = Math.random() * s, r = r0 + Math.random() * (r1 - r0);
        for (const [ox, oy] of [[0, 0], [s, 0], [0, s], [-s, 0], [0, -s]]) {      // wrap, so the tile has no seam
          if (x + ox < -r1 * 2 || x + ox > s + r1 * 2 || y + oy < -r1 * 2 || y + oy > s + r1 * 2) continue;
          g.beginPath(); g.ellipse(x + ox, y + oy, r, r * (0.5 + Math.random() * 0.7), Math.random() * 3.14, 0, 6.3); g.fill();
        }
      }
    };
    blot(500, 14, 34, 0.25); blot(5000, 3, 9, 0.55); blot(22000, 1, 3.2, 0.8);
    g.globalAlpha = 1;
  }, 3),
  // linear mosaic backsplash: short strips of stone and glass in off-white, beige and grey, as in the listing photos
  backsplash: () => canvasTexture(512, (g, s) => {
    g.fillStyle = '#d9d5cc'; g.fillRect(0, 0, s, s);
    const cols = ['#ece8df', '#d6cdbd', '#b9ae9c', '#9c978f', '#c9c6c0', '#f4f1ea', '#a89a86', '#8b8780', '#dcd3c2'];
    const rows = 32, rh = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = -Math.random() * 60;
      while (x < s) {
        const w = 40 + Math.random() * 90;
        g.fillStyle = cols[(Math.random() * cols.length) | 0];
        g.fillRect(x + 1, r * rh + 1, w - 2, rh - 2);
        if (x + w > s) g.fillRect(x - s + 1, r * rh + 1, w - 2, rh - 2);
        x += w;
      }
    }
    noise(g, s, 0.03);
  }, 2),
};

// A rug's own picture, drawn to its proportions in light greys so the palette's rug colour tints it.
// kind 0: cream field crossed by wide diamond lines; 1: bordered rug with a medallion field; 2: plain woven with a band border.
export function rugTexture(kind, w, d) {
  const k = Math.min(72, 1024 / Math.max(w, d)), W = Math.round(w * k), H = Math.round(d * k);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, W, H);
  if (kind === 0) {
    g.strokeStyle = '#9d9a94'; g.lineWidth = k * 0.16; g.lineCap = 'round';
    const step = 2.6 * k;
    for (let i = -Math.ceil(H / step) - 1; i < Math.ceil((W + H) / step) + 1; i++) {
      g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step + H, H); g.stroke();
      g.beginPath(); g.moveTo(i * step + H, 0); g.lineTo(i * step, H); g.stroke();
    }
  } else if (kind === 1) {
    const bw = Math.min(W, H) * 0.12;
    g.fillStyle = '#8f8d88'; g.fillRect(0, 0, W, H); g.fillStyle = '#e9e6de'; g.fillRect(bw * 0.3, bw * 0.3, W - bw * 0.6, H - bw * 0.6);
    g.fillStyle = '#a5a29c'; g.fillRect(bw * 0.5, bw * 0.5, W - bw, H - bw); g.fillStyle = '#efece5'; g.fillRect(bw, bw, W - 2 * bw, H - 2 * bw);
    const step = 0.55 * k; g.fillStyle = '#b3b0aa';
    for (let y = bw + step; y < H - bw - step / 2; y += step) for (let x = bw + step + ((Math.round(y / step) % 2) * step) / 2; x < W - bw - step / 2; x += step) {
      g.beginPath(); g.moveTo(x, y - step * 0.3); g.lineTo(x + step * 0.22, y); g.lineTo(x, y + step * 0.3); g.lineTo(x - step * 0.22, y); g.fill();
    }
    g.strokeStyle = '#8f8d88'; g.lineWidth = k * 0.05;
    for (const r of [0.34, 0.26, 0.16]) { g.beginPath(); g.ellipse(W / 2, H / 2, W * r, H * r, 0, 0, 6.3); g.stroke(); }
  } else {
    const bw = Math.min(W, H) * 0.08;
    g.strokeStyle = '#aaa7a1'; g.lineWidth = bw * 0.35; g.strokeRect(bw, bw, W - 2 * bw, H - 2 * bw);
    g.globalAlpha = 0.25; g.strokeStyle = '#b9b6af'; g.lineWidth = 1;
    for (let y = 0; y < H; y += 3) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.globalAlpha = 1;
  }
  noise(g, Math.max(W, H), 0.06);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export class MaterialLib {
  constructor() {
    this.tex = {};
    this.photo = {}; this.tileFt = {}; this.modelMats = [];
    for (const k in textures) this.tex[k] = textures[k]();
    this.palette = 'current';
    this.build();
  }
  // Standard material wrapper that sets texture repeat per face size at mesh build time.
  std(texKey, opts = {}, bump = 0) {
    const m = new THREE.MeshStandardMaterial({ map: texKey ? this.tex[texKey] : null, roughness: 0.9, metalness: 0.0, ...opts });
    if (bump && texKey) { m.bumpMap = this.tex[texKey]; m.bumpScale = bump; }
    m.userData.texKey = texKey;
    return m;
  }
  build() {
    const P = PALETTES[this.palette];
    this.m = {
      brick: this.std('brick', {}, 0.035),
      siding: this.std('siding', {}, 0.03),
      shake: this.std('shake', {}, 0.03),
      shingle: this.std('shingle', {}, 0.03),
      paint: new THREE.MeshStandardMaterial({ color: P.wall, roughness: 0.92, map: this.tex.paint, bumpMap: this.tex.paint, bumpScale: 0.002 }),
      bathPaint: new THREE.MeshStandardMaterial({ color: P.bathWall, roughness: 0.92, map: this.tex.paint, bumpMap: this.tex.paint, bumpScale: 0.002 }),
      garageWall: new THREE.MeshStandardMaterial({ color: '#d8d6d0', roughness: 0.95 }),
      ceiling: new THREE.MeshStandardMaterial({ color: '#f4f3ef', roughness: 1.0, side: THREE.DoubleSide }),
      trim: new THREE.MeshStandardMaterial({ color: '#f7f7f5', roughness: 0.6 }),
      door: new THREE.MeshStandardMaterial({ color: '#f7f7f5', roughness: 0.6 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#b9cfdd', transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.2, side: THREE.DoubleSide }),
      wood: this.std('woodFloor', { roughness: 0.55 }, 0.012),
      tile: this.std('tile', { roughness: 0.35 }, 0.01),
      concrete: this.std('concrete'),
      asphalt: this.std('asphalt'),
      grass: this.std('grass'),
      paver: this.std('paver'),
      garageDoor: this.std('garageDoor', { roughness: 0.5 }),
      granite: this.std('granite', { roughness: 0.18 }),
      paintedBrick: this.std('paintedBrick', { roughness: 0.9 }, 0.03),
      art_a: this.std('art_a', { roughness: 0.8 }), art_b: this.std('art_b', { roughness: 0.8 }), art_c: this.std('art_c', { roughness: 0.8 }),
      lightOn: new THREE.MeshStandardMaterial({ color: '#fff6e0', emissive: '#fff2d0', emissiveIntensity: 1.2, roughness: 0.5 }),
      woodStep: new THREE.MeshStandardMaterial({ color: '#6a4a2e', roughness: 0.6 }),
      bronze: new THREE.MeshStandardMaterial({ color: '#5a4a3a', roughness: 0.5, metalness: 0.4 }),
      hearthTile: this.std('hearthTile', { roughness: 0.5 }),
      cabinet: new THREE.MeshStandardMaterial({ color: P.cabinet, roughness: 0.5 }),
      backsplash: this.std('backsplash', { roughness: 0.28 }, 0.006),
      ovenGlass: new THREE.MeshStandardMaterial({ color: '#0b0c0e', roughness: 0.08, metalness: 0.3 }),
      steel: new THREE.MeshStandardMaterial({ color: '#c9cdd1', roughness: 0.45, metalness: 0.35 }),
      black: new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.5 }),
      fireplace: new THREE.MeshStandardMaterial({ color: P.fireplace, roughness: 0.95 }),
      mantel: new THREE.MeshStandardMaterial({ color: '#6b4a2b', roughness: 0.6 }),
      fabric: new THREE.MeshStandardMaterial({ color: P.fabric, roughness: 1.0 }),
      fabric2: new THREE.MeshStandardMaterial({ color: P.fabric2, roughness: 1.0 }),
      darkWood: new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 0.6 }),
      white: new THREE.MeshStandardMaterial({ color: '#f5f5f5', roughness: 0.4 }),
      porcelain: new THREE.MeshStandardMaterial({ color: '#fafafa', roughness: 0.15 }),
      foliage: new THREE.MeshStandardMaterial({ color: '#3f6f2e', roughness: 1.0 }),
      bark: new THREE.MeshStandardMaterial({ color: '#5a4634', roughness: 1.0 }),
      fence: new THREE.MeshStandardMaterial({ color: '#f0f0ee', roughness: 0.8 }),
      rubber: new THREE.MeshStandardMaterial({ color: '#333', roughness: 0.9 }),
      car: new THREE.MeshStandardMaterial({ color: P.car, roughness: 0.3, metalness: 0.4 }),
      sky: null,
    };
  }
  // Photo-scanned maps (assets/textures, prepared by scripts/fetch_textures.py) replace the drawn textures once they load.
  // The geometry's UVs were laid out for the drawn tile size, so each photo map is scaled by (UV tile / real tile).
  async loadPhotos(base = 'assets/textures/', onChange = () => {}) {
    let man; try { man = await (await fetch(base + 'manifest.json')).json(); } catch (e) { return null; }
    const L = new THREE.TextureLoader();
    const load = (file, srgb, k) => new Promise(res => L.load(base + file, t => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
      t.repeat.set(k, k); res(t);
    }, undefined, () => res(null)));
    const use = { brick: ['brick'], paintedBrick: ['paintedBrick'], shingle: ['shingle'], shake: ['shake'], siding: ['siding'], woodFloor: ['wood'], grass: ['grass'],
      asphalt: ['asphalt'], paver: ['paver'], concrete: ['concrete'], tile: ['tile'], paint: ['paint', 'bathPaint', 'garageWall'] };
    const tint = { shingle: '#868d96', shake: '#8a98a5', siding: '#8f9da8' };   // the grey scans take the house colours from here
    const relief = { paint: 0.35, woodFloor: 0.6, tile: 0.5 };
    await Promise.all(Object.entries(man.textures).map(async ([key, e]) => {
      const uvFt = key === 'paint' ? 4 : (this.tex[key] && this.tex[key].userData.repeatFt) || 4, k = uvFt / e.tile_ft;
      this.tileFt[key] = e.tile_ft;
      const [col, nor, rgh] = await Promise.all(['col', 'nor', 'rgh'].map(m => e.maps[m] ? load(e.maps[m], m === 'col', k) : null));
      this.photo[key] = { col, nor, rgh };
      for (const name of use[key] || []) {
        const m = this.m[name]; if (!m) continue;
        if (col) { col.userData.repeatFt = uvFt; m.map = col; if (tint[key]) m.color.set(tint[key]); }
        if (nor) { m.normalMap = nor; m.normalScale.setScalar(relief[key] || 1); m.bumpMap = null; }
        if (rgh) { m.roughnessMap = rgh; m.roughness = key === 'woodFloor' ? 0.75 : 1; }
        m.needsUpdate = true;
      }
      if (col && key === 'woodFloor') this.tex.woodFloor = col;
    }));
    for (const args of this.modelMats) this.applyModelTex(...args);
    onChange();
    return man;
  }
  // Model materials (generated furniture, shrubs) share a few photo textures by role. Their UVs are in feet, so each gets
  // its own copy of the texture scaled to real size. Works whichever loads first, the model or the textures.
  // normalOnly keeps the material's own picture and takes just the relief; uvFt may then be [feet across u, feet across v].
  useModelTex(mat, kind, uvFt = 1, normalOnly = false) { this.modelMats.push([mat, kind, uvFt, normalOnly]); this.applyModelTex(mat, kind, uvFt, normalOnly); }
  applyModelTex(mat, kind, uvFt, normalOnly = false) {
    const p = this.photo[kind]; if (!p || !p.col) return;
    const [fu, fv] = Array.isArray(uvFt) ? uvFt : [uvFt, uvFt];
    const copy = t => { const c = t.clone(); c.repeat.set(fu / this.tileFt[kind], fv / this.tileFt[kind]); c.needsUpdate = true; return c; };
    if (!normalOnly) mat.map = copy(p.col);
    if (p.nor) { mat.normalMap = copy(p.nor); mat.normalScale.setScalar(kind === 'furnWood' ? 0.4 : 1); }
    mat.needsUpdate = true;
  }
  // tinted model materials follow the palette
  tint(material, role) {
    this.tinted = this.tinted || [];
    this.tinted.push({ material, role });
    this.applyTint(material, role, PALETTES[this.palette]);
  }
  applyTint(material, role, P) {
    const c = { fabric: P.fabric, fabric2: P.fabric2, rug: P.rug, woodTone: P.woodTone, darkWood: '#4a3220', cabinet: P.cabinet }[role];
    if (c) material.color.set(c);
  }
  setPalette(name) {
    if (!PALETTES[name]) return;
    this.palette = name;
    const P = PALETTES[name];
    for (const t of this.tinted || []) this.applyTint(t.material, t.role, P);
    this.m.paint.color.set(P.wall);
    this.m.bathPaint.color.set(P.bathWall);
    this.m.cabinet.color.set(P.cabinet);
    this.m.fireplace.color.set(P.fireplace);
    this.m.fabric.color.set(P.fabric);
    this.m.fabric2.color.set(P.fabric2);
    this.m.car.color.set(P.car);
    this.m.wood.map = this.tex[P.floor];
    this.m.wood.needsUpdate = true;
  }
}

export const PALETTES = {
  current:   { label: 'Current (greige, white shaker)', wall: '#d9d2c5', bathWall: '#e6e4df', cabinet: '#f3f2ee', fireplace: '#f1efe9', fabric: '#8a8f94', fabric2: '#4b5663', rug: '#9aa3ad', woodTone: '#8a6a48', car: '#1f3a5f', floor: 'woodFloor' },
  warm:      { label: 'Warm white, walnut', wall: '#ece7dd', bathWall: '#efece6', cabinet: '#5a3f2a', fireplace: '#ddd6c8', fabric: '#b89b7a', fabric2: '#4e4a44', rug: '#c9b8a0', woodTone: '#5a3f2a', car: '#6b6b6b', floor: 'woodFloor' },
  cool:      { label: 'Cool grey, navy', wall: '#e3e6e8', bathWall: '#eceeef', cabinet: '#2d3e55', fireplace: '#ffffff', fabric: '#9fa8b3', fabric2: '#2d3e55', rug: '#b7c0cc', woodTone: '#3b3a38', car: '#8a1c1c', floor: 'woodFloor' },
};

