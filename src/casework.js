// Kitchen and built-in casework drawn from the plan: shaker-front cabinets with pulls and a toe kick, stone counters,
// an undermount sink with a tap, a wall-oven tower, a cooktop and an island hood. Everything a run draws goes into a
// Batch, which merges it into one mesh per material so a whole kitchen costs a handful of draw calls.
import * as THREE from './vendor/three.module.js?v=654aeca';
import { worldBox } from './geom.js?v=654aeca';

export class Batch {
  constructor() { this.parts = new Map(); this.m = new THREE.Matrix4(); }
  // matrix that places local (u along the run, y up, v from the wall to the front) into the world
  frame(x, z, angle) { this.m = new THREE.Matrix4().makeRotationY(angle).setPosition(x, 0, z); return this; }
  add(geo, mat, local) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(local ? this.m.clone().multiply(local) : this.m);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
  }
  // box between local corners; uvFt > 0 lays the texture out at that many feet per tile
  box(mat, u0, u1, y0, y1, v0, v1, uvFt = 0) {
    const w = u1 - u0, h = y1 - y0, d = v1 - v0;
    if (w <= 0 || h <= 0 || d <= 0) return;
    const g = uvFt ? worldBox(w, h, d, uvFt, [u0 / uvFt, v0 / uvFt]) : new THREE.BoxGeometry(w, h, d);
    this.add(g, mat, new THREE.Matrix4().makeTranslation(u0 + w / 2, y0 + h / 2, v0 + d / 2));
  }
  cyl(mat, u, y, v, r, len, axis = 'y', seg = 12) {
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    const M = new THREE.Matrix4();
    if (axis === 'u') M.makeRotationZ(Math.PI / 2); else if (axis === 'v') M.makeRotationX(Math.PI / 2);
    M.setPosition(u, y, v); this.add(g, mat, M);
  }
  build(group) {
    for (const [mat, list] of this.parts) {
      let n = 0; for (const g of list) n += g.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      let o = 0;
      for (const g of list) {
        pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
        o += g.attributes.position.count; g.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
    }
    this.parts.clear();
  }
}

const T = 0.065;        // door thickness
const GAP = 0.012;      // reveal between fronts
const RAIL = 0.19;      // shaker rail and stile width
const KICK = 0.33, COUNTER = 2.9, SLAB = 0.13;

// One shaker front on the plane v = vf (its back), facing +v. pull: 'h' centred bar, 'l' / 'r' upright bar on that edge
// (at the top for base doors, at the bottom for wall doors), or none.
function front(b, M, u0, u1, y0, y1, vf, pull, wallDoor = false) {
  u0 += GAP; u1 -= GAP; y0 += GAP; y1 -= GAP;
  const w = u1 - u0, h = y1 - y0;
  if (w < 0.2 || h < 0.15) return;
  if (h < 0.75 || w < 0.6) b.box(M.cabinet, u0, u1, y0, y1, vf, vf + T);             // slab drawer front
  else {
    b.box(M.cabinet, u0, u1, y0, y1, vf, vf + T * 0.45);                                // recessed panel
    b.box(M.cabinet, u0, u0 + RAIL, y0, y1, vf, vf + T); b.box(M.cabinet, u1 - RAIL, u1, y0, y1, vf, vf + T);
    b.box(M.cabinet, u0 + RAIL, u1 - RAIL, y0, y0 + RAIL, vf, vf + T); b.box(M.cabinet, u0 + RAIL, u1 - RAIL, y1 - RAIL, y1, vf, vf + T);
  }
  const P = 0.42, vp = vf + T + 0.09;
  const bar = (u, y, axis) => {
    b.cyl(M.steel, u, y, vp, 0.022, P, axis, 8);
    for (const s of [-1, 1]) b.cyl(M.steel, axis === 'u' ? u + s * P * 0.36 : u, axis === 'y' ? y + s * P * 0.36 : y, vf + T + 0.045, 0.016, 0.09, 'v', 6);
  };
  if (pull === 'h') bar((u0 + u1) / 2, h < 0.75 ? (y0 + y1) / 2 : y1 - RAIL / 2, 'u');
  else if (pull === 'l' || pull === 'r') bar(pull === 'l' ? u0 + RAIL / 2 : u1 - RAIL / 2, wallDoor ? y0 + 0.36 : y1 - 0.36, 'y');
}

// A row of doors over [u0, u1]: pairs where the bay is wide, so the pulls meet in the middle.
function doors(b, M, u0, u1, y0, y1, vf, wallDoor = false) {
  const L = u1 - u0; if (L < 0.3) return;
  const bays = Math.max(1, Math.round(L / 2.6));
  for (let i = 0; i < bays; i++) {
    const a = u0 + L * i / bays, c = u0 + L * (i + 1) / bays;
    if (c - a > 1.75) { front(b, M, a, (a + c) / 2, y0, y1, vf, 'r', wallDoor); front(b, M, (a + c) / 2, c, y0, y1, vf, 'l', wallDoor); }
    else front(b, M, a, c, y0, y1, vf, i % 2 ? 'l' : 'r', wallDoor);
  }
}

// Base cabinets over [u0, u1], depth D from the wall, with a toe kick. segs: [{ to, kind }] in order along u;
// kind: 'door' (a drawer over doors), 'drawers', 'sink' (false front over doors), 'dw' (dishwasher), 'open' (nothing).
export function baseRun(b, M, u0, u1, D, segs, top = COUNTER) {
  const vf = D - T;
  let a = u0;
  for (const s of segs) {
    const c = Math.min(s.to, u1);
    if (s.kind !== 'open') {
      b.box(M.cabinet, a, c, KICK, top, 0, vf);                                          // carcass
      b.box(M.black, a, c, 0, KICK, 0, vf - 0.25);                                       // toe kick, set back
    }
    if (s.kind === 'dw') {
      b.box(M.steel, a + GAP, c - GAP, KICK + 0.05, top - 0.02, vf, vf + T);
      b.box(M.black, a + GAP, c - GAP, top - 0.26, top - 0.02, vf + T, vf + T + 0.004);
      b.cyl(M.steel, (a + c) / 2, top - 0.42, vf + T + 0.1, 0.03, c - a - 0.4, 'u', 10);
      for (const s2 of [-1, 1]) b.cyl(M.steel, (a + c) / 2 + s2 * (c - a - 0.6) / 2, top - 0.42, vf + T + 0.05, 0.02, 0.1, 'v', 6);
    } else if (s.kind === 'drawers') {
      const n = 3, hs = [0.55, (top - KICK - 0.55) / 2, (top - KICK - 0.55) / 2];
      let y = top;
      for (let i = 0; i < n; i++) { front(b, M, a, c, y - hs[i], y, vf, 'h'); y -= hs[i]; }
    } else if (s.kind === 'door' || s.kind === 'sink') {
      const bays = Math.max(1, Math.round((c - a) / 2.6));
      for (let i = 0; i < bays; i++) {
        const p = a + (c - a) * i / bays, q = a + (c - a) * (i + 1) / bays;
        front(b, M, p, q, top - 0.55, top, vf, s.kind === 'sink' ? null : 'h');
      }
      doors(b, M, a, c, KICK, top - 0.55, vf);
    }
    a = c;
  }
}

// Wall cabinets over [u0, u1] from y0 to y1, depth D from the wall, with a small crown.
export function wallRun(b, M, u0, u1, y0, y1, D) {
  if (u1 - u0 < 0.5) return;
  b.box(M.cabinet, u0, u1, y0, y1, 0, D - T);
  doors(b, M, u0, u1, y0, y1, D - T, true);
  b.box(M.cabinet, u0 - 0.03, u1 + 0.03, y1, y1 + 0.14, 0, D + 0.04);
}

// Stone counter over [u0, u1] x [v0, v1] with an optional rectangular cut-out for an undermount sink.
export function counter(b, M, u0, u1, v0, v1, hole = null, top = COUNTER) {
  const y0 = top, y1 = top + SLAB, F = 1.7;
  if (!hole) { b.box(M.granite, u0, u1, y0, y1, v0, v1, F); return; }
  b.box(M.granite, u0, hole.u0, y0, y1, v0, v1, F); b.box(M.granite, hole.u1, u1, y0, y1, v0, v1, F);
  b.box(M.granite, hole.u0, hole.u1, y0, y1, v0, hole.v0, F); b.box(M.granite, hole.u0, hole.u1, y0, y1, hole.v1, v1, F);
}

// Undermount basin in a counter cut-out, with a gooseneck tap behind it.
export function sink(b, M, h, top = COUNTER, depth = 0.62, tap = true) {
  const t = 0.03, y0 = top - depth;
  b.box(M.steel, h.u0 - t, h.u1 + t, y0 - t, y0, h.v0 - t, h.v1 + t);
  b.box(M.steel, h.u0 - t, h.u0, y0, top, h.v0 - t, h.v1 + t); b.box(M.steel, h.u1, h.u1 + t, y0, top, h.v0 - t, h.v1 + t);
  b.box(M.steel, h.u0, h.u1, y0, top, h.v0 - t, h.v0); b.box(M.steel, h.u0, h.u1, y0, top, h.v1, h.v1 + t);
  b.cyl(M.black, (h.u0 + h.u1) / 2, y0 + 0.004, (h.v0 + h.v1) / 2, 0.12, 0.008, 'y', 16);      // drain
  if (!tap) return;
  const u = (h.u0 + h.u1) / 2, v = h.v0 - 0.17, y = top + SLAB;
  b.cyl(M.steel, u, y + 0.04, v, 0.075, 0.08, 'y', 14);
  const pts = [[0, 0], [0, 0.85], [0.03, 1.08], [0.16, 1.26], [0.36, 1.3], [0.52, 1.2], [0.58, 1.02], [0.58, 0.86]].map(([dv, dy]) => new THREE.Vector3(u, y + dy, v + dv));
  b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.04, 8, false), M.steel);
  b.cyl(M.steel, u + 0.16, y + 0.3, v, 0.022, 0.28, 'u', 8);                                        // lever
}

function backsplash(b, M, u0, u1, y0, y1) { b.box(M.backsplash, u0, u1, y0, y1, 0, 0.03, 2); }

// ---- the three kitchen fixtures of the plan
export function buildKitchen(f, data, cfg, lib, group, hooks = {}) {
  const M = lib.m, b = new Batch();
  if (f.type === 'kitchen_counter_south') {
    // wall on the high-y side; u runs from the right-hand end (high x) leftwards
    b.frame(f.x + f.w, f.y + f.d, Math.PI);
    const L = f.w, D = f.d, win = data.openings.find(o => (o.note || '').includes('sink'));
    const uw0 = win ? f.x + f.w - (win.x + win.w) : L, uw1 = win ? f.x + f.w - win.x : L, us = (uw0 + uw1) / 2;
    const hole = win ? { u0: us - 1.2, u1: us + 1.2, v0: 0.55, v1: D - 0.3 } : null;
    const segs = win ? [{ to: us - 1.5, kind: 'door' }, { to: us + 1.5, kind: 'sink' }, { to: us + 3.5, kind: 'dw' }, { to: us + 5.3, kind: 'drawers' }, { to: L, kind: 'door' }] : [{ to: L, kind: 'door' }];
    baseRun(b, M, 0, L, D, segs);
    counter(b, M, 0, L, 0, D + 0.1, hole);
    if (hole) sink(b, M, hole);
    const sill = cfg.kitchen_sink_window_sill_height || 3.5, y0 = COUNTER + SLAB;
    if (win) {
      wallRun(b, M, 0, uw0 - 0.3, 4.5, 7.0, 1.1); wallRun(b, M, uw1 + 0.3, L, 4.5, 7.0, 1.1);
      backsplash(b, M, 0, uw0 - 0.25, y0, 4.5); backsplash(b, M, uw1 + 0.25, L, y0, 4.5); backsplash(b, M, uw0 - 0.25, uw1 + 0.25, y0, sill - 0.15);
    } else { wallRun(b, M, 0, L, 4.5, 7.0, 1.1); backsplash(b, M, 0, L, y0, 4.5); }
  } else if (f.type === 'kitchen_counter_east') {
    // wall on the high-x side; u runs from the low-y end: fridge, wall-oven tower, then base and wall cabinets
    b.frame(f.x + f.w, f.y, -Math.PI / 2);
    const L = f.d, D = f.w, FR = 3.0, OV = 5.5, vf = D - T;
    // fridge bay: side panels and a cabinet over the fridge
    b.box(M.cabinet, 0, 0.06, 0, 7.0, 0, D); b.box(M.cabinet, FR - 0.06, FR, 0, 7.0, 0, D);
    b.box(M.cabinet, 0.06, FR - 0.06, 5.95, 7.0, 0, vf); doors(b, M, 0.06, FR - 0.06, 5.95, 7.0, vf, true);
    if (hooks.model) hooks.model('gen/fridge.gltf.json', 'fridge', FR - 0.2, 2.35, new THREE.Vector3(FR / 2, 0, 2.35 / 2 + 0.02).applyMatrix4(b.m), -Math.PI / 2);
    else b.box(M.steel, 0.1, FR - 0.1, 0, 5.85, 0, D + 0.25);
    // oven tower: a drawer, two ovens in a steel frame, a cabinet above
    b.box(M.cabinet, FR, OV, KICK, 7.0, 0, vf); b.box(M.black, FR, OV, 0, KICK, 0, vf - 0.25);
    front(b, M, FR, OV, KICK, 1.15, vf, 'h');
    b.box(M.steel, FR + 0.08, OV - 0.08, 1.2, 5.25, vf, vf + T);
    for (const [y0, y1] of [[1.3, 3.05], [3.15, 4.9]]) {
      b.box(M.ovenGlass, FR + 0.18, OV - 0.18, y0 + 0.08, y1 - 0.3, vf + T, vf + T + 0.012);
      b.cyl(M.steel, (FR + OV) / 2, y1 - 0.15, vf + T + 0.11, 0.03, OV - FR - 0.5, 'u', 10);
      for (const s of [-1, 1]) b.cyl(M.steel, (FR + OV) / 2 + s * (OV - FR - 0.7) / 2, y1 - 0.15, vf + T + 0.055, 0.02, 0.11, 'v', 6);
    }
    b.box(M.black, FR + 0.18, OV - 0.18, 4.95, 5.18, vf + T, vf + T + 0.008);            // control panel
    doors(b, M, FR, OV, 5.3, 7.0, vf, true);
    b.box(M.cabinet, -0.03, OV + 0.03, 7.0, 7.14, 0, D + 0.04);
    // base and wall cabinets to the end of the run
    baseRun(b, M, OV, L, D, [{ to: OV + 1.5, kind: 'drawers' }, { to: L, kind: 'door' }]);
    counter(b, M, OV, L, 0, D + 0.1);
    wallRun(b, M, OV, L, 4.5, 7.0, 1.15);
    backsplash(b, M, OV, L, COUNTER + SLAB, 4.5);
  } else if (f.type === 'kitchen_island') {
    // cabinets face the high-x side; the low-x side is a panelled back under a counter overhang for stools
    const OH = 0.8, L = f.d, D = f.w - OH;
    b.frame(f.x + OH, f.y + f.d, Math.PI / 2);
    const c = L / 2;
    baseRun(b, M, 0, L, D, [{ to: c - 1.45, kind: 'door' }, { to: c + 1.45, kind: 'drawers' }, { to: L, kind: 'door' }]);
    // panelled back and ends
    b.box(M.cabinet, 0, L, 0, COUNTER, -T * 0.45, 0);
    const n = Math.max(2, Math.round(L / 2.2));
    for (let i = 0; i <= n; i++) { const u = Math.min(L - RAIL, Math.max(0, L * i / n - RAIL / 2)); b.box(M.cabinet, u, u + RAIL, 0, COUNTER, -T, -T * 0.45); }
    b.box(M.cabinet, 0, L, 0, 0.35, -T, -T * 0.45); b.box(M.cabinet, 0, L, COUNTER - RAIL, COUNTER, -T, -T * 0.45);
    for (const [u0, u1] of [[-T, 0], [L, L + T]]) {
      b.box(M.cabinet, u0 + (u0 < 0 ? T * 0.55 : 0), u1 - (u0 < 0 ? 0 : T * 0.55), 0, COUNTER, 0, D);
      for (const [v0, v1] of [[0, RAIL], [D - RAIL, D]]) b.box(M.cabinet, u0, u1, 0, COUNTER, v0, v1);
      b.box(M.cabinet, u0, u1, 0, 0.35, RAIL, D - RAIL); b.box(M.cabinet, u0, u1, COUNTER - RAIL, COUNTER, RAIL, D - RAIL);
    }
    counter(b, M, -0.1, L + 0.1, -OH - 0.1, D + 0.1);
    // cooktop: black glass with four zones
    const y = COUNTER + SLAB, cv = D / 2 + 0.25;
    b.box(M.ovenGlass, c - 1.25, c + 1.25, y, y + 0.02, cv - 0.9, cv + 0.9);
    for (const [du, dv, r] of [[-0.62, -0.42, 0.3], [0.62, -0.42, 0.36], [-0.62, 0.42, 0.36], [0.62, 0.42, 0.3]]) {
      const ring = new THREE.RingGeometry(r - 0.012, r, 32); ring.rotateX(-Math.PI / 2);
      b.add(ring, M.steel, new THREE.Matrix4().makeTranslation(c + du, y + 0.022, cv + dv));
    }
    // island hood: canopy, lip and a chimney to the ceiling
    const top = f.hood_top || 7.9, hy = 5.75;
    b.box(M.steel, c - 1.5, c + 1.5, hy, hy + 0.12, cv - 0.9, cv + 0.9);
    const can = new THREE.CylinderGeometry(0.46, 1, 0.5, 4, 1, false, Math.PI / 4);
    b.add(can, M.steel, new THREE.Matrix4().makeScale(3.0 / Math.SQRT2, 1, 1.8 / Math.SQRT2).setPosition(c, hy + 0.37, cv));
    b.box(M.steel, c - 0.42, c + 0.42, hy + 0.6, top, cv - 0.36, cv + 0.36);
    b.box(M.black, c - 1.3, c + 1.3, hy - 0.006, hy, cv - 0.7, cv + 0.7);                  // filter panel
    for (const s of [-1, 1]) b.cyl(M.lightOn, c + s * 0.9, hy - 0.01, cv, 0.09, 0.012, 'y', 14);
  }
  b.build(group);
}

// ---- free-standing pieces placed as furniture: local frame centred on the footprint, back at -z
export function cabinetRun(g, w, d, lib) {
  const b = new Batch().frame(-w / 2, -d / 2, 0), M = lib.m;
  baseRun(b, M, 0, w, d, [{ to: w, kind: 'door' }]); counter(b, M, -0.05, w + 0.05, 0, d + 0.1); b.build(g);
}
export function upperCabinets(g, w, d, lib) {
  const b = new Batch().frame(-w / 2, -d / 2, 0); wallRun(b, lib.m, 0, w, 4.5, 7.0, Math.min(d, 1.1)); b.build(g);
}
export function pantry(g, w, d, lib) {
  const b = new Batch().frame(-w / 2, -d / 2, 0), M = lib.m, vf = d - T;
  b.box(M.cabinet, 0, w, KICK, 7.0, 0, vf); b.box(M.black, 0, w, 0, KICK, 0, vf - 0.25);
  doors(b, M, 0, w, KICK, 2.9, vf); doors(b, M, 0, w, 2.9, 7.0, vf, true);
  b.box(M.cabinet, -0.03, w + 0.03, 7.0, 7.14, 0, d + 0.04); b.build(g);
}
// Vanity base with fronts and a stone top with one basin cut-out per sink (counter height 2.85).
export function vanityBase(g, w, d, lib, sinks) {
  const b = new Batch().frame(-w / 2, -d / 2, 0), M = lib.m, top = 2.72;
  const holes = sinks.map(u => ({ u0: u + w / 2 - 0.75, u1: u + w / 2 + 0.75, v0: 0.42, v1: d - 0.3 }));
  const segs = []; let a = 0;
  for (const h of holes) { if (h.u0 - 0.2 > a + 0.6) segs.push({ to: h.u0 - 0.2, kind: 'drawers' }); segs.push({ to: h.u1 + 0.2, kind: 'sink' }); a = h.u1 + 0.2; }
  if (w - a > 0.6) segs.push({ to: w, kind: 'drawers' }); else segs[segs.length - 1].to = w;
  baseRun(b, M, 0, w, d - 0.05, segs, top);
  // top: strips around each basin
  let u = 0;
  for (const h of holes) { counter(b, M, u, h.u1, 0, d, { ...h, u0: h.u0, u1: h.u1 }, top); u = h.u1; }
  counter(b, M, u, w, 0, d, null, top);
  b.box(M.granite, 0, w, top + SLAB, top + SLAB + 0.33, 0, 0.06, 1.7);                         // upstand
  for (const h of holes) {
    b.box(M.porcelain, h.u0 - 0.03, h.u1 + 0.03, top - 0.48, top - 0.45, h.v0 - 0.03, h.v1 + 0.03);
    b.box(M.porcelain, h.u0 - 0.03, h.u0, top - 0.45, top, h.v0 - 0.03, h.v1 + 0.03); b.box(M.porcelain, h.u1, h.u1 + 0.03, top - 0.45, top, h.v0 - 0.03, h.v1 + 0.03);
    b.box(M.porcelain, h.u0, h.u1, top - 0.45, top, h.v0 - 0.03, h.v0); b.box(M.porcelain, h.u0, h.u1, top - 0.45, top, h.v1, h.v1 + 0.03);
    const uc = (h.u0 + h.u1) / 2, y = top + SLAB;
    b.cyl(M.steel, uc, y + 0.2, 0.2, 0.035, 0.4, 'y', 10); b.cyl(M.steel, uc, y + 0.38, 0.36, 0.028, 0.36, 'v', 10);
    b.cyl(M.steel, uc, y + 0.44, 0.2, 0.02, 0.2, 'u', 8);
  }
  b.build(g);
}
