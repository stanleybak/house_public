// Small parametric furniture library. Each item: {type, x, y, w, d, rot (deg, optional), room (optional), opts}
// x,y,w,d is the plan footprint rectangle (feet) before rotation; rot rotates about the footprint centre.
import * as THREE from './vendor/three.module.js?v=e39e100';
import { OBJLoader } from './vendor/OBJLoader.js?v=e39e100';
import { MTLLoader } from './vendor/MTLLoader.js?v=e39e100';
import { GLTFLoader } from './vendor/GLTFLoader.js?v=e39e100';

// Real models (Kenney Furniture Kit and Car Kit, CC0, in assets/models) replace the parametric shapes once
// loaded. flip: the model's back is at +z, so turn it to match this library's convention (back at -z).
// stretch: flat items may scale non-uniformly to fill the footprint.
const G = n => ({ glb: 'gen/' + n + '.gltf.json', fit: 'xz' });   // generated in Blender (scripts/blender/make_models.py): back at -z, sized to the footprint
const MODELS = {
  sofa: G('sofa'), armchair: G('armchair'), ottoman: G('ottoman'), chair: { glb: 'gen/chair.gltf.json' }, stool: { glb: 'gen/stool.gltf.json' },
  bed: { ...G('bedDouble'), single: 'gen/bedSingle.gltf.json' }, nightstand: G('nightstand'), dresser: G('dresser'), bookcase: G('bookcase'),
  shelving: G('shelving'), wardrobe: G('wardrobe'), lockers: G('wardrobe'), tool_cabinet: G('tool_cabinet'), desk: G('desk'), table: G('table'),
  coffee_table: G('coffee_table'), tv_stand: G('tv_stand'), tv: { ...G('tv'), lift: 2.0 }, bench: G('bench'),
  toilet: { glb: 'gen/toilet.gltf.json' }, vanity: G('vanity'), tub: G('tub'), shower: G('shower'), washer: G('washer'), dryer: G('dryer'),
  fridge: G('fridge'), range: G('range'), shrub: G('shrub'),
  // Kenney Furniture Kit and Car Kit (CC0) for the rest. flip: the model's back is at +z, so turn it to this library's
  // convention (back at -z). stretch: flat items may scale non-uniformly to fill the footprint.
  plant: { glb: 'ph/potted_plant_04.gltf.json' },   // Poly Haven scan (CC0)
  cabinet_run: { m: 'kitchenCabinet' }, upper_cabinets: { m: 'kitchenCabinetUpper' },
  rug: { m: 'rugRectangle', stretch: true },
  car: { glb: 'cars/sedan.gltf.json', alt: 'cars/suv.gltf.json', center: true },
};
const modelCache = {};
export function loadModel(key) {
  if (modelCache[key]) return modelCache[key];
  // files are served as .txt / .gltf.json so any static host (and the artifact server) can serve them
  modelCache[key] = key.endsWith('.gltf.json')
    ? new GLTFLoader().loadAsync('assets/models/' + key + '?v=e39e100').then(g => g.scene)
    : new MTLLoader().setPath('assets/models/furniture/').loadAsync(key + '.mtl.txt?v=e39e100').then(mtl => {
        mtl.preload();
        return new OBJLoader().setMaterials(mtl).setPath('assets/models/furniture/').loadAsync(key + '.obj.txt?v=e39e100');
      });
  return modelCache[key];
}
// Scale, orient and centre a model into a footprint w x d (feet), bottom on the floor.
// Kenney's "carpet" materials are the upholstery: tint them to the palette so the finish picker still applies.
const TINT = { carpet: 'fabric', carpetDarker: 'fabric2', wood: 'woodTone', woodDark: 'darkWood', fabric: 'fabric', fabric2: 'fabric2', cabinet: 'cabinet' };
// material names of the generated models that take a shared photo texture: [texture, feet per UV unit]
const MODEL_TEX = { fabric: ['furnFabric', 1], fabric2: ['furnFabric', 1], linen: ['furnFabric', 1], wood: ['furnWood', 1], woodDark: ['furnWood', 1], foliage: ['grass', 3] };
export function fitModel(src, w, d, spec, lib, type) {
  const obj = src.clone(true);
  obj.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const cloned = mats.map(mm => {
      const c = mm.clone(); if (c.shininess !== undefined) c.shininess = 6;
      const role = type === 'rug' && mm.name.startsWith('carpet') ? 'rug' : TINT[mm.name];
      if (role && lib) lib.tint(c, role);
      if (lib && spec.glb && spec.glb.startsWith('gen/') && MODEL_TEX[mm.name]) lib.useModelTex(c, ...MODEL_TEX[mm.name]);
      return c;
    });
    o.material = Array.isArray(o.material) ? cloned : cloned[0];
  });
  const wrap = new THREE.Group(); wrap.add(obj);
  if (spec.flip) obj.rotation.y = Math.PI;
  obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(obj), sz = new THREE.Vector3(); b.getSize(sz);
  const sx = w / sz.x, sz2 = d / sz.z, s = Math.min(sx, sz2);
  // fit 'xz': fill the footprint both ways and keep the height near the model's own (it follows the depth, within 15%)
  const scale = spec.stretch ? new THREE.Vector3(sx, s, sz2) : spec.fit === 'xz' ? new THREE.Vector3(sx, Math.max(0.85, Math.min(1.15, sz2)), sz2) : new THREE.Vector3(s, s, s);
  const c = new THREE.Vector3(); b.getCenter(c);
  // centre across, bottom on the floor, and the BACK (-z, the wall side) flush with the footprint's back edge
  // (positions are in the wrapper's unscaled units: the wrapper's scale multiplies them)
  // long models whose length sets the scale (cars) are centred; everything else sits back-flush
  const usedD = sz.z * scale.z;
  const zoff = spec.center ? -(c.z) : -b.min.z - (d / 2) / scale.z;
  obj.position.set(obj.position.x - c.x, obj.position.y - b.min.y, obj.position.z + zoff);
  wrap.scale.copy(scale);
  if (spec.lift) wrap.position.y = spec.lift;
  return wrap;
}

function box(g, x, y, z, w, h, d, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
}
// box with rounded vertical edges and a small bevel on top: used for cushions and upholstered parts
function soft(g, x, y, z, w, h, d, mat, r = 0.25) {
  r = Math.min(r, w / 2 - 0.01, d / 2 - 0.01);
  const sh = new THREE.Shape();
  sh.moveTo(-w / 2 + r, -d / 2); sh.lineTo(w / 2 - r, -d / 2); sh.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  sh.lineTo(w / 2, d / 2 - r); sh.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2); sh.lineTo(-w / 2 + r, d / 2);
  sh.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r); sh.lineTo(-w / 2, -d / 2 + r); sh.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  const bev = Math.min(0.12, h / 4);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: h - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 6 });
  const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y - h / 2 + bev, z);
  m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
}
function cyl(g, x, y, z, r, h, mat, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
  m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
}

// Builders work in a local frame centred on the footprint: x in [-w/2, w/2], z in [-d/2, d/2], y up.
// The "head" / back of the item faces -z.
const LIB = {
  bed(g, w, d, m, o) {
    box(g, 0, 0.6, 0.1, w, 0.5, d - 0.2, m.darkWood);          // frame
    soft(g, 0, 1.3, 0.1, w - 0.2, 0.9, d - 0.4, m.white, 0.2);       // mattress
    soft(g, 0, 1.95, 0.35, w - 0.3, 0.3, d * 0.6, m.fabric, 0.2); // duvet
    box(g, 0, 1.5, d / 2 - 1.1, w - 0.2, 0.25, 0.55, m.fabric2);
    box(g, 0, 2.0, -d / 2 + 0.1, w, 2.2, 0.2, m.darkWood);     // headboard
    for (const s of [-1, 1]) soft(g, s * (w / 4), 1.9, -d / 2 + 0.75, w / 3, 0.35, 1.0, m.white, 0.15); // pillows
  },
  nightstand(g, w, d, m) { box(g, 0, 1.1, 0, w, 2.2, d, m.darkWood); cyl(g, 0, 3.0, 0, 0.5, 1.4, m.white, 10); },
  dresser(g, w, d, m) { box(g, 0, 1.5, 0, w, 3.0, d, m.darkWood); },
  sofa(g, w, d, m) {
    const arm = Math.min(0.7, w / 6), seatH = 1.45, backD = 0.75;
    box(g, 0, 0.35, 0.1, w - 2 * arm, 0.5, d - 0.5, m.fabric2);                      // base/skirt
    soft(g, 0, seatH + 0.35, -d / 2 + backD / 2 + 0.05, w - 2 * arm, 1.5, backD, m.fabric, 0.3); // back
    for (const s of [-1, 1]) soft(g, s * (w / 2 - arm / 2), 1.0, 0.05, arm, 2.0, d - 0.2, m.fabric, 0.3); // arms
    const n = Math.max(1, Math.round((w - 2 * arm) / 2.6)), cw = (w - 2 * arm) / n;
    for (let i = 0; i < n; i++) {
      const cx = -w / 2 + arm + cw * (i + 0.5);
      soft(g, cx, seatH - 0.25, backD / 2 + 0.05, cw - 0.08, 0.55, d - backD - 0.5, m.fabric, 0.2);   // seat cushion
      soft(g, cx, seatH + 0.75, -d / 2 + backD + 0.3, cw - 0.12, 1.1, 0.5, m.fabric2, 0.2);         // back cushion
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, sx * (w / 2 - 0.3), 0.1, sz * (d / 2 - 0.3), 0.08, 0.2, m.darkWood, 8);
  },
  armchair(g, w, d, m) { LIB.sofa(g, w, d, m); },
  ottoman(g, w, d, m) { soft(g, 0, 0.75, 0, w, 1.4, d, m.fabric2, 0.3); for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, sx * (w / 2 - 0.25), 0.05, sz * (d / 2 - 0.25), 0.07, 0.1, m.darkWood, 8); },
  coffee_table(g, w, d, m) { box(g, 0, 1.4, 0, w, 0.15, d, m.darkWood); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, sx * (w / 2 - 0.2), 0.7, sz * (d / 2 - 0.2), 0.2, 1.4, 0.2, m.darkWood); },
  table(g, w, d, m) { box(g, 0, 2.45, 0, w, 0.15, d, m.darkWood); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, sx * (w / 2 - 0.3), 1.2, sz * (d / 2 - 0.3), 0.25, 2.4, 0.25, m.darkWood); },
  chair(g, w, d, m) { soft(g, 0, 1.5, 0, w, 0.2, d, m.darkWood, 0.15); box(g, 0, 2.3, -d / 2 + 0.08, w, 1.8, 0.15, m.darkWood); box(g, 0, 2.3, -d / 2 + 0.2, w * 0.8, 1.2, 0.1, m.fabric); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, sx * (w / 2 - 0.1), 0.75, sz * (d / 2 - 0.1), 0.12, 1.5, 0.12, m.darkWood); },
  stool(g, w, d, m) { cyl(g, 0, 2.3, 0, w / 2, 0.2, m.white); cyl(g, 0, 1.1, 0, 0.1, 2.2, m.steel, 8); box(g, 0, 2.9, -d / 2 + 0.15, w, 1.2, 0.2, m.white); },
  tv(g, w, d, m) { box(g, 0, 3.5, 0, w, w * 0.56, 0.15, m.black); },
  tv_stand(g, w, d, m) { box(g, 0, 1.0, 0, w, 2.0, d, m.darkWood); },
  rug(g, w, d, m) { const r = box(g, 0, 0.02, 0, w, 0.04, d, m.fabric2); r.castShadow = false; },
  desk(g, w, d, m) { box(g, 0, 2.45, 0, w, 0.12, d, m.white); for (const s of [-1, 1]) box(g, s * (w / 2 - 0.3), 1.2, 0, 0.15, 2.4, d - 0.4, m.black); },
  bookcase(g, w, d, m) { box(g, 0, 3.0, 0, w, 6.0, d, m.darkWood); for (let i = 1; i < 5; i++) box(g, 0, i * 1.2, 0.05, w - 0.2, 0.08, d - 0.1, m.white); },
  // long vanity counter: cabinet base, stone top, two undermount basins with taps, full-width mirror and two sconces
  vanity_counter(g, w, d, m) {
    box(g, 0, 1.4, 0.05, w, 2.6, d - 0.1, m.cabinet); box(g, 0, 0.15, 0.2, w, 0.3, d - 0.5, m.black);
    box(g, 0, 2.85, 0, w + 0.06, 0.14, d + 0.06, m.granite);
    const n = w > 5 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const x = n === 1 ? 0 : (i ? 1 : -1) * w * 0.25;
      box(g, x, 2.9, 0.1, 1.7, 0.06, d * 0.55, m.porcelain);
      cyl(g, x, 3.2, -d / 2 + 0.25, 0.05, 0.6, m.steel, 8); box(g, x, 3.45, -d / 2 + 0.45, 0.08, 0.06, 0.45, m.steel);
      for (let k = -1; k <= 1; k += 2) box(g, x + k * 0.55, 1.6, d / 2 + 0.01, 0.9, 1.9, 0.03, m.white);
    }
    box(g, 0, 5.1, -d / 2 + 0.04, w - 0.6, 3.2, 0.06, m.darkWood); box(g, 0, 5.1, -d / 2 + 0.085, w - 0.8, 3.0, 0.02, m.steel).castShadow = false; box(g, 0, 5.1, -d / 2 + 0.115, w - 0.8, 3.0, 0.02, m.glass).castShadow = false;
    for (const sx of [-1, 1]) { const b = box(g, sx * (w / 2 - 0.15), 5.6, -d / 2 + 0.2, 0.18, 0.9, 0.18, m.white); b.castShadow = false; }
  },
  // closet run: shelf, hanging rod and a row of clothes, filling the footprint
  closet_rod(g, w, d, m) {
    box(g, 0, 5.75, 0, w, 0.08, d, m.white);
    const rod = cyl(g, 0, 5.3, 0, 0.05, w, m.steel, 8); rod.rotation.z = Math.PI / 2;
    const n = Math.max(2, Math.floor(w / 0.45));
    for (let i = 0; i < n; i++) { const mat = [m.fabric, m.fabric2, m.white, m.darkWood][i % 4]; box(g, -w / 2 + (i + 0.5) * (w / n), 3.6 + (i % 3) * 0.25, 0, (w / n) * 0.7, 3.0 - (i % 3) * 0.5, Math.min(1.6, d - 0.3), mat); }
  },
  wardrobe(g, w, d, m) { box(g, 0, 3.5, 0, w, 7.0, d, m.white); },
  shelving(g, w, d, m) { for (let i = 0; i < 5; i++) box(g, 0, 0.3 + i * 1.5, 0, w, 0.1, d, m.steel); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, sx * (w / 2 - 0.05), 3.2, sz * (d / 2 - 0.05), 0.1, 6.4, 0.1, m.steel); },
  toilet(g, w, d, m) {
    // tank against the wall (-z), elongated bowl toward the room
    box(g, 0, 1.9, -d / 2 + 0.35, w * 0.95, 1.2, 0.7, m.porcelain);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.5, 1.1, 20), m.porcelain); b.scale.z = 1.35; b.position.set(0, 0.6, d / 2 - 0.75); b.castShadow = true; g.add(b);
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.12, 20), m.porcelain); seat.scale.z = 1.35; seat.position.set(0, 1.2, d / 2 - 0.75); g.add(seat);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.06, 20), m.white); lid.scale.z = 1.35; lid.position.set(0, 1.3, d / 2 - 0.75); g.add(lid);
    cyl(g, 0, 0.4, d / 2 - 0.75, 0.35, 0.8, m.porcelain, 12);   // pedestal
    box(g, w * 0.3, 2.35, -d / 2 + 0.35, 0.25, 0.08, 0.15, m.steel); // flush lever
  },
  vanity(g, w, d, m) { box(g, 0, 1.5, 0, w, 3.0, d, m.darkWood); box(g, 0, 3.05, 0, w + 0.1, 0.1, d + 0.1, m.porcelain); box(g, 0, 2.9, 0, Math.min(2.0, w - 0.6), 0.3, d - 0.6, m.porcelain); cyl(g, 0, 3.4, -d / 2 + 0.3, 0.08, 0.7, m.steel, 8); box(g, 0, 5.2, -d / 2 + 0.05, w - 0.4, 2.6, 0.05, m.glass); },
  tub(g, w, d, m) { soft(g, 0, 0.8, 0, w, 1.6, d, m.porcelain, 0.3); box(g, 0, 1.5, 0, w - 0.5, 0.4, d - 0.5, m.tile); const rod = cyl(g, 0, 6.5, d / 2 - 0.1, 0.04, w, m.steel, 8); rod.rotation.z = Math.PI / 2; cyl(g, -w / 2 + 0.5, 3.0, -d / 2 + 0.1, 0.05, 1.6, m.steel, 8); cyl(g, -w / 2 + 0.5, 5.6, -d / 2 + 0.3, 0.1, 0.1, m.steel, 8); },
  shower(g, w, d, m) { box(g, 0, 0.2, 0, w, 0.4, d, m.tile); box(g, 0, 3.5, 0, 0.04, 6.5, d, m.glass); cyl(g, 0, 7.0, 0, 0.05, w * 0.6, m.steel, 6).rotation.z = Math.PI / 2; },
  washer(g, w, d, m) { box(g, 0, 1.6, 0, w, 3.2, d, m.white); cyl(g, 0, 1.6, d / 2, 0.9, 0.1, m.black, 16).rotation.x = Math.PI / 2; },
  dryer(g, w, d, m) { LIB.washer(g, w, d, m); },
  utility_sink(g, w, d, m) { box(g, 0, 1.4, 0, w, 1.1, d, m.white); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, sx * (w / 2 - 0.1), 0.45, sz * (d / 2 - 0.1), 0.1, 0.9, 0.1, m.steel); },
  water_heater(g, w, d, m) { cyl(g, 0, 2.5, 0, w / 2, 5.0, m.white, 16); },
  furnace(g, w, d, m) { box(g, 0, 2.5, 0, w, 5.0, d, m.steel); },
  workbench(g, w, d, m) { box(g, 0, 3.0, 0, w, 0.2, d, m.mantel); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, sx * (w / 2 - 0.2), 1.5, sz * (d / 2 - 0.2), 0.3, 3.0, 0.3, m.mantel); box(g, 0, 5.0, -d / 2 + 0.1, w, 2.0, 0.2, m.white); },
  tool_cabinet(g, w, d, m) { box(g, 0, 1.8, 0, w, 3.6, d, m.car); },
  treadmill(g, w, d, m) { box(g, 0, 0.4, 0.3, w, 0.5, d - 0.6, m.black); box(g, 0, 2.5, -d / 2 + 0.3, w, 0.2, 0.3, m.black); for (const s of [-1, 1]) box(g, s * (w / 2 - 0.1), 1.5, -d / 2 + 0.3, 0.1, 2.5, 0.2, m.steel); },
  bike(g, w, d, m) { box(g, 0, 1.0, 0, w, 0.6, d, m.black); box(g, 0, 2.6, -d / 2 + 0.6, w * 0.8, 0.2, 0.3, m.black); box(g, 0, 1.6, 0, 0.3, 1.2, 0.3, m.steel); },
  rack(g, w, d, m) { box(g, 0, 0.15, 0, w, 0.3, d, m.black); for (let i = 0; i < 4; i++) cyl(g, -w / 2 + 0.5 + i * (w - 1) / 3, 0.9, 0, 0.3, 1.2, m.black, 10); },
  mat(g, w, d, m) { const r = box(g, 0, 0.03, 0, w, 0.06, d, m.fabric); r.castShadow = false; },
  car(g, w, d, m) {
    box(g, 0, 1.6, 0, w, 1.6, d, m.car);
    box(g, 0, 3.2, 0.3, w - 0.6, 1.6, d * 0.5, m.glass);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const t = cyl(g, sx * (w / 2 - 0.1), 1.1, sz * (d / 2 - 2.4), 1.1, 0.7, m.rubber, 14); t.rotation.z = Math.PI / 2; }
  },
  cabinet_run(g, w, d, m) { box(g, 0, 1.45, 0, w, 2.9, d, m.cabinet); box(g, 0, 2.98, 0, w + 0.1, 0.15, d + 0.1, m.granite); },
  upper_cabinets(g, w, d, m) { box(g, 0, 5.75, 0, w, 2.5, d, m.cabinet); },
  pantry(g, w, d, m) { box(g, 0, 3.5, 0, w, 7.0, d, m.cabinet); },
  wall_oven(g, w, d, m) { box(g, 0, 3.5, 0, w, 7.0, d, m.cabinet); box(g, 0, 3.6, d / 2 + 0.01, w - 0.3, 2.0, 0.05, m.black); },
  fridge(g, w, d, m) { box(g, 0, 2.95, 0, w, 5.9, d, m.steel); },
  range(g, w, d, m) { box(g, 0, 1.5, 0, w, 3.0, d, m.steel); box(g, 0, 3.05, 0, w, 0.05, d, m.black); },
  plant(g, w, d, m) { cyl(g, 0, 0.6, 0, w / 2.5, 1.2, m.darkWood, 10); const s = new THREE.Mesh(new THREE.SphereGeometry(w / 2, 8, 6), m.foliage); s.position.y = 1.2 + w / 2; s.castShadow = true; g.add(s); },
  crib(g, w, d, m) { box(g, 0, 1.5, 0, w, 0.2, d, m.white); for (const sx of [-1, 1]) box(g, sx * (w / 2), 2.0, 0, 0.1, 3.0, d, m.white); for (const sz of [-1, 1]) box(g, 0, 2.0, sz * (d / 2), w, 3.0, 0.1, m.white); },
  bench(g, w, d, m) { box(g, 0, 1.5, 0, w, 0.15, d, m.mantel); for (const s of [-1, 1]) box(g, s * (w / 2 - 0.2), 0.75, 0, 0.15, 1.5, d - 0.2, m.mantel); },
  // mudroom lockers: open bays with a bench, shoe cubbies below, a shelf with baskets above, hooks and a few coats
  lockers(g, w, d, m) {
    const n = Math.max(2, Math.round(w / 1.6)), bw = w / n;
    box(g, 0, 3.5, -d / 2 + 0.04, w, 7.0, 0.08, m.white);                         // back panel
    for (let i = 0; i <= n; i++) box(g, -w / 2 + i * bw, 3.5, 0, 0.08, 7.0, d, m.white);   // dividers
    box(g, 0, 6.96, 0, w, 0.08, d, m.white); box(g, 0, 5.6, 0, w, 0.08, d, m.white);        // top and upper shelf
    box(g, 0, 1.5, 0.05, w, 0.14, d + 0.1, m.mantel);                               // bench seat
    box(g, 0, 0.75, -d * 0.1, w, 0.06, d * 0.8, m.white); box(g, 0, 0.04, 0, w, 0.08, d, m.white);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * bw;
      box(g, x, 6.15, 0.05, bw * 0.7, 0.8, d * 0.7, i % 2 ? m.mantel : m.fabric2);   // basket
      cyl(g, x - bw * 0.2, 5.1, -d / 2 + 0.15, 0.04, 0.2, m.steel, 6).rotation.x = Math.PI / 2;
      cyl(g, x + bw * 0.2, 5.1, -d / 2 + 0.15, 0.04, 0.2, m.steel, 6).rotation.x = Math.PI / 2;
      if (i % 3 !== 2) box(g, x - bw * 0.2, 3.9, -d / 2 + 0.3, bw * 0.3, 2.3, 0.35, [m.fabric, m.car, m.darkWood][i % 3]);  // coat
      if (i % 2 === 0) box(g, x, 0.35, 0.1, bw * 0.5, 0.45, d * 0.5, m.black);       // shoes
    }
  },
  island(g, w, d, m) { box(g, 0, 1.45, 0, w, 2.9, d, m.cabinet); box(g, 0, 2.98, 0, w + 0.2, 0.15, d + 0.2, m.granite); },
  picture(g, w, d, m, o) {
    // framed art hung on a wall; the thin dimension is the wall-normal one
    const along = Math.max(w, d), thin = 0.08, h = (o.h || 5.0), ah = along * 0.75;
    const frame = box(g, 0, h, 0, along, ah, thin, m.darkWood); frame.castShadow = false;
    const art = new THREE.Mesh(new THREE.PlaneGeometry(along - 0.25, ah - 0.25), m['art_' + (o.art || 'a')] || m.fabric2);
    art.position.set(0, h, thin / 2 + 0.005); g.add(art);
  },
  box(g, w, d, m, o) { box(g, 0, (o.h || 3) / 2, 0, w, o.h || 3, d, m[o.mat || 'darkWood'] || m.darkWood); },
};

export const FURNITURE_TYPES = Object.keys(LIB);

export function buildFurniture(items, data, cfg, lib, group, colliders) {
  for (const it of items) {
    const fn = LIB[it.type];
    if (!fn) { console.warn('unknown furniture type', it.type); continue; }
    const g = new THREE.Group();
    const proc = new THREE.Group(); proc.name = 'proc'; g.add(proc);
    fn(proc, it.w, it.d, lib.m, it.opts || {});
    const spec = MODELS[it.type];
    if (spec && !(it.opts || {}).parametric) {
      let key = spec.glb || spec.m;
      if (spec.single && Math.min(it.w, it.d) < 4.5) key = spec.single;
      if (spec.alt && (it.opts || {}).variant === 'alt') key = spec.alt;
      loadModel(key).then(src => { const m = fitModel(src, it.w, it.d, spec, lib, it.type); g.remove(proc); g.add(m); }, e => console.warn('model failed', key, e));
    }
    const cx = it.x + it.w / 2, cz = it.y + it.d / 2;
    g.position.set(cx, it.z || 0, cz);
    g.rotation.y = -(it.rot || 0) * Math.PI / 180;
    g.userData.item = it;
    group.add(g);
    if (colliders && !/rug|mat|tv$|plant|picture/.test(it.type)) {
      // collider is the rotated footprint's bounding box
      const r = (it.rot || 0) * Math.PI / 180, cw = Math.abs(Math.cos(r)), sw = Math.abs(Math.sin(r));
      const hw = (it.w * cw + it.d * sw) / 2, hd = (it.w * sw + it.d * cw) / 2;
      colliders.push({ x0: cx - hw, x1: cx + hw, z0: cz - hd, z1: cz + hd, furniture: true });
    }
  }
}
