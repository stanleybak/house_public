// Builds the three.js scene for one scheme from the plan JSON plus config.
import * as THREE from './vendor/three.module.js?v=e39e100';
import { worldBox, worldPlane, boxAt, pointInRect } from './geom.js?v=e39e100';
import { buildFurniture, loadModel, fitModel } from './furniture.js?v=e39e100';

const EXT_THICK = 0.8; // walls at least this thick are exterior (drawing convention)

export function roomAt(data, px, py, eps = 0.05, level = null) {
  for (const r of data.rooms) {
    if (level !== null && (r.level || 0) !== level) continue;
    for (const q of r.rects) if (pointInRect(px, py, q, eps)) return r;
  }
  return null;
}
// Ground height (world y) from the USGS terrain grid, bilinear, relative to the house pad; the pad itself is
// flattened under and around the footprint so the slab sits level on it.
export function terrainAt(terrain, cfg, x, z, data = null) {
  const slab = cfg.slab_above_grade;
  if (!terrain) return -slab;
  const fx = (x - terrain.x0) / terrain.step, fz = (z - terrain.y0) / terrain.step;
  const i = Math.max(0, Math.min(terrain.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(terrain.ny - 2, Math.floor(fz)));
  const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j));
  const g = terrain.z;
  let h = g[j][i] * (1 - u) * (1 - v) + g[j][i + 1] * u * (1 - v) + g[j + 1][i] * (1 - u) * v + g[j + 1][i + 1] * u * v;
  if (data) { // flatten to the pad within 4 ft of the footprint, blend out over the next 8 ft
    const o = data.overall, dx = Math.max(o.x0 || 0 - x, x - (o.w + (o.x0 || 0)), 0), dz = Math.max(-z, z - o.d, 0);
    const dist = Math.hypot(Math.max(0, dx), Math.max(0, dz));
    const w = dist < 4 ? 0 : dist > 12 ? 1 : (dist - 4) / 8;
    h = h * w;
  }
  return h - slab;
}
// Height (world y) of the roof surface over (x, z): the highest roof whose rect covers the point, or null.
export function roofHeightAt(roofs, cfg, x, z) {
  const H = cfg.ceiling_height, FFH = cfg.floor_to_floor || 9.25;
  let best = null;
  for (const r of roofs || []) {
    if (x < r.x0 - 0.01 || x > r.x1 + 0.01 || z < r.y0 - 0.01 || z > r.y1 + 0.01) continue;
    const s = (r.pitch !== undefined ? r.pitch : cfg[r.pitch_key]) / 12;
    const plate = (r.level || 0) * FFH + (r.plate_height || H) + 0.1;
    const across = r.ridge_axis === 'y' ? x : z, a0 = r.ridge_axis === 'y' ? r.x0 : r.y0, a1 = r.ridge_axis === 'y' ? r.x1 : r.y1;
    const half = (a1 - a0) / 2, c = (a0 + a1) / 2;
    const h = plate + (half - Math.abs(across - c)) * s;
    if (best === null || h > best) best = h;
  }
  return best;
}
// Height of the walkable surface under (x, z) for feet currently at feetY: the highest floor, stair tread or ground
// that is at most one step (1.3 ft) above the feet. Rooms of type stair_void have no floor.
export function floorAt(data, cfg, x, z, feetY, terrain = null) {
  const FFH = cfg.floor_to_floor || 9.25, cands = [terrainAt(terrain, cfg, x, z, data)];
  for (const r of data.rooms) {
    if (r.no_floor || r.type === 'stair_void') continue;
    for (const q of r.rects) if (pointInRect(x, z, q, 0.05)) { cands.push((r.level || 0) * FFH); break; }
  }
  // a doorway is floor too: without this, the strip under a door between two upstairs rooms had no floor and the walker fell through
  for (const o of data.openings || []) if (o.type !== 'window' && pointInRect(x, z, o, 0.05)) cands.push((o.level || 0) * FFH);
  for (const f of data.fixtures || []) {
    if (f.type !== 'stair' || !pointInRect(x, z, f, 0.05)) continue;
    const up = f.up || '+y';
    const t = up === '+x' ? (x - f.x) / f.w : up === '-x' ? (f.x + f.w - x) / f.w : up === '+y' ? (z - f.y) / f.d : (f.y + f.d - z) / f.d;
    const r0 = f.rise0 || 0, r1 = f.rise1 === undefined ? 1 : f.rise1; // partial runs and landings (fractions of a storey)
    cands.push((f.level || 0) * FFH + (r0 + Math.max(0, Math.min(1, t)) * (r1 - r0)) * FFH);
  }
  const ok = cands.filter(c => c <= feetY + 1.3);
  return ok.length ? Math.max(...ok) : Math.min(...cands);
}

function interiorMat(lib, room) {
  if (!room) return lib.m.paint;
  if (room.name === 'garage') return lib.m.garageWall;
  if (room.name.includes('bath')) return lib.m.bathPaint;
  return lib.m.paint;
}

// Material for each face of a wall-like box at plan rect r. Face order +x,-x,+y,-y,+z,-z.
function wallFaceMaterials(data, cfg, lib, r) {
  const probe = 0.35;
  const cx = r.x + r.w / 2, cy = r.y + r.d / 2;
  const faces = [
    [r.x + r.w + probe, cy, 'px'], [r.x - probe, cy, 'nx'],
    null, null,
    [cx, r.y + r.d + probe, 'pz'], [cx, r.y - probe, 'nz'],
  ];
  return faces.map((f, i) => {
    if (!f) return lib.m.paint;
    const room = roomAt(data, f[0], f[1]);
    if (room) return interiorMat(lib, room);
    // a probe inside an opening (door jamb) or buried in another wall is interior
    for (const o of data.openings) if (pointInRect(f[0], f[1], o, 0.05)) return lib.m.paint;
    for (const w of data.walls) if (w !== r && pointInRect(f[0], f[1], w, 0)) return lib.m.paint;
    // exterior face: brick on the street-facing walls, siding elsewhere
    if (cfg.brick_faces === 'street' && !data._level && f[2] === 'pz' && r.y + r.d > data.overall.d - 0.5) return lib.m.brick;
    return lib.m.siding;
  });
}

function wallBox(data, cfg, lib, r, y0, y1, group, colliders) {
  const mats = wallFaceMaterials(data, cfg, lib, r);
  const mesh = new THREE.Mesh(worldBox(r.w, y1 - y0, r.d, 4), mats);
  mesh.position.set(r.x + r.w / 2, (y0 + y1) / 2, r.y + r.d / 2);
  mesh.castShadow = true; mesh.receiveShadow = true;
  group.add(mesh);
  if (colliders) colliders.push({ x0: r.x, x1: r.x + r.w, z0: r.y, z1: r.y + r.d });
  return mesh;
}

function thinBox(group, x, y, z, w, h, d, mat, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = shadow;
  group.add(m); return m;
}

export function buildHouse(data, cfg, lib, options = {}) {
  const FFH = cfg.floor_to_floor || 9.25;
  const group = new THREE.Group();
  const roofGroup = new THREE.Group(); roofGroup.name = 'roof';
  const ceilingGroup = new THREE.Group(); ceilingGroup.name = 'ceilings';
  const furnitureGroup = new THREE.Group(); furnitureGroup.name = 'furniture';
  const colliders = [], doors = [], levelGroups = {};
  const all = [...data.walls, ...data.openings, ...data.rooms, ...(data.fixtures || []), ...(data.furniture || [])];
  const levels = [...new Set(all.map(i => i.level || 0))].sort();
  const roofs = data.roofs || cfg.roofs;
  const ridge = r => { const H = cfg.ceiling_height, s = (r.pitch !== undefined ? r.pitch : cfg[r.pitch_key]) / 12; const half = (r.ridge_axis === 'y' ? r.x1 - r.x0 : r.y1 - r.y0) / 2; return (r.level || 0) * FFH + H + 0.1 + half * s; };
  // chimney height: 2.5 ft above the ridge of any roof within 10 ft of it (the code rule), not the tallest roof anywhere
  const chim = (data.fixtures || []).find(f => f.type === 'fireplace_firebox');
  const near = chim ? roofs.filter(r => r.x1 >= chim.x - 10 && r.x0 <= chim.x + chim.w + 10 && r.y1 >= chim.y - 10 && r.y0 <= chim.y + chim.d + 10) : roofs;
  const roofTop = Math.max(...(near.length ? near : roofs).map(ridge));
  for (const lv of levels) {
    const pick = arr => (arr || []).filter(i => (i.level || 0) === lv);
    const sub = { ...data, _level: lv, walls: pick(data.walls), openings: pick(data.openings), rooms: pick(data.rooms), fixtures: pick(data.fixtures), furniture: pick(data.furniture) };
    const lvCeil = new THREE.Group(); lvCeil.position.y = lv * FFH; ceilingGroup.add(lvCeil);
    const lvFurn = new THREE.Group(); lvFurn.position.y = lv * FFH; furnitureGroup.add(lvFurn);
    const n0 = colliders.length, d0 = doors.length;
    const lg = buildLevel(sub, cfg, lib, lv, { roofGroup, colliders, doors, ceilingGroup: lvCeil, furnitureGroup: lvFurn, roofTop, fullData: data, roofs });
    lg.position.y = lv * FFH; lg.name = 'level' + lv; group.add(lg); levelGroups[lv] = lg;
    for (let i = n0; i < colliders.length; i++) colliders[i].level = lv;
    for (let i = d0; i < doors.length; i++) doors[i].world.y += lv * FFH;
  }
  for (const r of roofs) roofGroup.add(buildRoof(r, cfg, lib));
  for (const [px, pz] of (data.porch_posts || cfg.porch_posts || [])) {
    const H = cfg.ceiling_height, slab = cfg.slab_above_grade;
    const post = thinBox(group, px, (H + 0.1 - slab) / 2, pz, 0.5, H + 0.1 + slab, 0.5, lib.m.trim);
    colliders.push({ x0: px - 0.25, x1: px + 0.25, z0: pz - 0.25, z1: pz + 0.25, level: 0 });
  }
  group.add(roofGroup, ceilingGroup, furnitureGroup);
  return { group, roofGroup, ceilingGroup, furnitureGroup, colliders, doors, levelGroups, levels };
}

function buildLevel(data, cfg, lib, level, ctx) {
  const group = new THREE.Group();
  const { roofGroup, colliders, doors, ceilingGroup, furnitureGroup } = ctx;
  const FFH = cfg.floor_to_floor || 9.25;
  const H = cfg.ceiling_height, slab = cfg.slab_above_grade;
  const base = level > 0 ? -(FFH - H) : -slab; // walls reach down past the floor structure (or to grade)
  // vaulted rooms (ceiling_ft above the standard ceiling) open up to the roof underside
  const roofs = ctx.roofs || cfg.roofs;
  const vaultRooms = data.rooms.filter(r => (r.ceiling_ft || 0) > H + 0.3);
  const ownRoofs = roofs.filter(r => (r.level || 0) <= level);
  const vaultUnder = (x, z) => { const rh = roofHeightAt(ownRoofs, cfg, x, z); return rh === null ? null : Math.max(H, rh - level * FFH - 0.78); };
  const isVaultAt = (x, z) => vaultRooms.some(r => r.rects.some(q => pointInRect(x, z, q, 0.6)));
  // a wall-like rect that touches a vaulted room grows a sloped extension from H up to the roof underside
  const vaultExtend = (r, mat, skipUps = false) => {
    let cx = r.x + r.w / 2, cz = r.y + r.d / 2;
    // run direction follows the side the vaulted room is on (short stubs between openings included)
    const ns = [[cx, r.y - 0.4], [cx, r.y + r.d + 0.4]].some(([px, pz]) => isVaultAt(px, pz));
    const ew = [[r.x - 0.4, cz], [r.x + r.w + 0.4, cz]].some(([px, pz]) => isVaultAt(px, pz));
    if (!ns && !ew) return;
    const alongX = ns && ew ? r.w >= r.d : ns;
    // a long wall that only butts the vaulted room with its end grows just a wall-thickness stub there
    if (alongX && r.d > 1.2) { const north = isVaultAt(cx, r.y - 0.4); r = { ...r, y: north ? r.y : r.y + r.d - 0.87, d: 0.87 }; }
    else if (!alongX && r.w > 1.2) { const west = isVaultAt(r.x - 0.4, cz); r = { ...r, x: west ? r.x : r.x + r.w - 0.87, w: 0.87 }; }
    // Where an upper-floor wall stands on this wall, the extension is rebuilt as a block that starts just proud of
    // the upper wall's room-side face and runs back into the wall below. The upper wall can be thicker than the wall
    // below, so without this its siding, its end and its underside would show inside the vaulted room. The parts of
    // this wall with no upper wall above them keep the plain extension.
    const ups = skipUps ? [] : ((ctx.fullData || {}).walls || []).filter(u => (u.level || 0) > level && u.x < r.x + r.w - 0.05 && u.x + u.w > r.x + 0.05 && u.y < r.y + r.d - 0.05 && u.y + u.d > r.y + 0.05);
    if (ups.length) {
      const lo = alongX ? 'x' : 'y', sz = alongX ? 'w' : 'd', across = alongX ? 'y' : 'x', th = alongX ? 'd' : 'w';
      const a = Math.max(r[lo], Math.min(...ups.map(u => u[lo])) - 0.04), b = Math.min(r[lo] + r[sz], Math.max(...ups.map(u => u[lo] + u[sz])) + 0.04);
      if (a - r[lo] > 0.05) vaultExtend({ ...r, [sz]: a - r[lo] }, mat, true);
      if (r[lo] + r[sz] - b > 0.05) vaultExtend({ ...r, [lo]: b, [sz]: r[lo] + r[sz] - b }, mat, true);
      const low = alongX ? isVaultAt(cx, r.y - 0.4) : isVaultAt(r.x - 0.4, cz); // the vaulted room is on the low-coordinate side
      const f = low ? Math.min(r[across], ...ups.map(u => u[across])) : Math.max(r[across] + r[th], ...ups.map(u => u[across] + u[th]));
      const p0 = low ? f - 0.04 : r[across] + r[th] - 0.02, p1 = low ? r[across] + 0.02 : f + 0.04;
      r = { ...r, [lo]: a, [sz]: b - a, [across]: p0, [th]: Math.max(0.06, p1 - p0) };
    }
    cx = r.x + r.w / 2; cz = r.y + r.d / 2;
    const len = alongX ? r.w : r.d, n = Math.max(2, Math.ceil(len / 1.0));
    const sh = new THREE.Shape(); sh.moveTo(0, H - 0.02);
    let any = false;
    for (let i = 0; i <= n; i++) {
      const t = i / n, px = alongX ? r.x + t * r.w : cx, pz = alongX ? cz : r.y + t * r.d;
      const top = vaultUnder(px, pz); const yv = top === null ? H : top + 0.05; if (yv > H + 0.05) any = true;
      sh.lineTo(t * len, yv);
    }
    sh.lineTo(len, H - 0.02); sh.closePath();
    if (!any) return;
    const g = new THREE.ExtrudeGeometry(sh, { depth: alongX ? r.d : r.w, bevelEnabled: false });
    const m = new THREE.Mesh(g, mat);
    if (alongX) { m.position.set(r.x, 0, r.y); } else { m.rotation.y = -Math.PI / 2; m.position.set(r.x + r.w, 0, r.y); }
    m.castShadow = true; m.receiveShadow = true; group.add(m);
  };

  // ---- walls
  for (const w of data.walls) { wallBox(data, cfg, lib, w, level > 0 && Math.min(w.w, w.d) < EXT_THICK ? base + 0.03 : base, H, group, colliders); vaultExtend(w, lib.m.paint); }

  // ---- openings
  for (const o of data.openings) {
    const alongX = o.wall_axis === 'x';
    const width = alongX ? o.w : o.d;
    const thick = alongX ? o.d : o.w;
    const cx = o.x + o.w / 2, cz = o.y + o.d / 2;
    const exterior = thick >= EXT_THICK;
    let head = cfg.interior_door_height, sill = null;
    switch (o.type) {
      case 'window': head = cfg.window_head_height; sill = (o.note || '').includes('sink') ? cfg.kitchen_sink_window_sill_height : cfg.window_sill_height; break;
      case 'exterior_door': head = cfg.exterior_door_height; break;
      case 'sliding_glass_door': head = cfg.sliding_door_height; break;
      case 'garage_door': head = cfg.garage_door_height; break;
      default: head = cfg.interior_door_height;
    }
    if (o.sill !== undefined) sill = o.sill; if (o.head !== undefined) head = o.head; // e.g. a tall stair window
    // header
    if (head < H) wallBox(data, cfg, lib, o, head, H, group, null); vaultExtend(o, lib.m.paint);
    // sill wall (windows) or foundation stub (exterior doors)
    if (sill !== null) wallBox(data, cfg, lib, o, base, sill, group, colliders);
    else if (exterior) wallBox(data, cfg, lib, o, base, 0, group, null);

    // the opening model, built in a local frame: x along the wall, y up, z across the wall thickness
    const local = new THREE.Group();
    local.position.set(cx, 0, cz);
    if (!alongX) local.rotation.y = Math.PI / 2; // local +x -> world +z... (we only need symmetry)
    group.add(local);
    // which side of the wall is "inside" (for door swing): probe both sides
    const nx = alongX ? 0 : 1, nz = alongX ? 1 : 0;
    const sideA = roomAt(data, cx + nx * (thick / 2 + 0.4), cz + nz * (thick / 2 + 0.4));
    const sideB = roomAt(data, cx - nx * (thick / 2 + 0.4), cz - nz * (thick / 2 + 0.4));
    // local +z corresponds to world +z (alongX) or world +x (rotated by +90deg about y: local z -> world +x)
    const sideLocalPlus = sideA;
    const sideLocalMinus = sideB;

    const t = lib.m.trim, frameW = 0.3, frameD = Math.min(thick, 0.5);
    const casing = (y0, y1) => {
      // jamb lining through the wall thickness (hides the wall end faces inside the opening), then casing on both faces
      const h = y1 - y0, zc = thick / 2 + 0.04, jt = 0.08;
      thinBox(local, -width / 2 + jt / 2, (y0 + y1) / 2, 0, jt, h, thick + 0.1, t, false);
      thinBox(local, width / 2 - jt / 2, (y0 + y1) / 2, 0, jt, h, thick + 0.1, t, false);
      thinBox(local, 0, y1 - jt / 2, 0, width, jt, thick + 0.1, t, false);
      for (const s of [1, -1]) {
        thinBox(local, -width / 2 - frameW / 2, (y0 + y1) / 2, s * zc, frameW, h + frameW, 0.08, t, false);
        thinBox(local, width / 2 + frameW / 2, (y0 + y1) / 2, s * zc, frameW, h + frameW, 0.08, t, false);
        thinBox(local, 0, y1 + frameW / 2, s * zc, width + 2 * frameW, frameW, 0.08, t, false);
      }
    };
    const swingLeaf = (x0, w, hingeSign, intoSign) => {
      // door leaf hinged at local x = x0, opening toward local z * intoSign
      const pivot = new THREE.Group(); pivot.position.set(x0, 0, 0); local.add(pivot);
      const leaf = thinBox(pivot, hingeSign * w / 2, head / 2, 0, w, head - 0.05, 0.14, lib.m.door);
      // six-panel suggestion: two recessed strips
      thinBox(pivot, hingeSign * w / 2, head * 0.7, 0.075, w * 0.7, head * 0.3, 0.01, lib.m.white, false);
      thinBox(pivot, hingeSign * w / 2, head * 0.3, 0.075, w * 0.7, head * 0.35, 0.01, lib.m.white, false);
      thinBox(pivot, hingeSign * (w - 0.3), 3.0, 0.12, 0.15, 0.15, 0.1, lib.m.steel, false);
      doors.push({ pivot, kind: 'swing', openAngle: intoSign * hingeSign * Math.PI / 2 * -1, world: new THREE.Vector3(cx, 0, cz), angle: 0, range: o.type === 'closet_door' ? 3 : undefined }); // closet doors open only when you walk right up to them
      return leaf;
    };
    const slidePanel = (xc, w, h, zoff, mat, slideDir) => {
      const p = thinBox(local, xc, h / 2, zoff, w, h, 0.1, mat);
      if (slideDir) doors.push({ mesh: p, kind: 'slide', home: xc, slideDist: slideDir * w, world: new THREE.Vector3(cx, 0, cz), t: 0, range: o.type === 'closet_door' ? 3 : undefined });
      return p;
    };
    const intoSign = (() => {
      // swing into the more "room-like" side: never into closets, halls, the entry or the garage
      const score = (r) => !r ? 1e9 : ((/closet|hall|entry|garage/.test(r.name) ? 1e6 : 0) + r.area_sqft);
      if (o.swing === '+' || o.swing === '-') return o.swing === '+' ? 1 : -1; // toward +y (x-run wall) or +x (y-run wall)
      return score(sideLocalPlus) <= score(sideLocalMinus) ? 1 : -1;
    })();
    // hinge end in plan terms: 'lo' = the low-x (or low-y) end of the opening. Local x runs toward -y on y-run walls.
    const hingeEnd = o.hinge || (alongX ? 'lo' : 'hi');
    const hingeLocal = (hingeEnd === 'lo') === alongX ? -1 : 1; // -1: hinge at local -width/2
    o._into = intoSign; o._hinge = hingeEnd;

    if (o.type === 'window') {
      casing(sill, head);
      // frame
      const fh = head - sill;
      thinBox(local, -width / 2 + 0.1, sill + fh / 2, 0, 0.2, fh, frameD, t, false);
      thinBox(local, width / 2 - 0.1, sill + fh / 2, 0, 0.2, fh, frameD, t, false);
      thinBox(local, 0, head - 0.1, 0, width, 0.2, frameD, t, false);
      thinBox(local, 0, sill + 0.1, 0, width, 0.2, frameD, t, false);
      thinBox(local, 0, sill - 0.05, thick / 2 + 0.1, width + 0.4, 0.12, 0.3, t, false); // exterior sill
      const units = width > 5.5 ? 2 : 1;
      for (let u = 0; u < units; u++) {
        const uw = width / units, ux = -width / 2 + uw * (u + 0.5);
        thinBox(local, ux, sill + fh / 2, 0, uw - 0.3, fh - 0.3, 0.02, o.privacy ? (ctx.frostMat || (ctx.frostMat = new THREE.MeshStandardMaterial({ color: 0xeef3f5, roughness: 0.9, transparent: true, opacity: 0.93 }))) : lib.m.glass, false).castShadow = false;
        thinBox(local, ux, sill + fh / 2, 0, uw - 0.3, 0.12, frameD * 0.8, t, false); // meeting rail
        if (u > 0) thinBox(local, -width / 2 + uw * u, sill + fh / 2, 0, 0.2, fh, frameD, t, false);
      }
      colliders.push({ x0: o.x, x1: o.x + o.w, z0: o.y, z1: o.y + o.d });
    } else if (o.type === 'garage_door') {
      const door = thinBox(local, 0, head / 2, 0, width, head, 0.15, lib.m.garageDoor);
      const col = { x0: o.x, x1: o.x + o.w, z0: o.y, z1: o.y + o.d, open: false };
      colliders.push(col);
      doors.push({ mesh: door, kind: 'lift', home: head / 2, lift: head - 0.4, collider: col, range: 12, world: new THREE.Vector3(cx, 0, cz), t: 0 });
      thinBox(local, 0, head + 0.1, thick / 2 + 0.05, width + 0.6, 0.4, 0.1, t, false);
      for (const s of [1, -1]) thinBox(local, s * (width / 2 + 0.15), head / 2, thick / 2 + 0.05, 0.3, head, 0.1, t, false);
    } else if (o.type === 'sliding_glass_door') {
      casing(0, head);
      thinBox(local, 0, head - 0.1, 0, width, 0.2, frameD, t, false);
      thinBox(local, -width / 2 + 0.1, head / 2, 0, 0.2, head, frameD, t, false);
      thinBox(local, width / 2 - 0.1, head / 2, 0, 0.2, head, frameD, t, false);
      const pw = width / 2;
      const fixed = slidePanel(-pw / 2, pw, head - 0.2, 0.08, lib.m.glass, 0); fixed.castShadow = false;
      const mov = slidePanel(pw / 2, pw, head - 0.2, -0.08, lib.m.glass, -1); mov.castShadow = false;
      for (const p of [fixed, mov]) {
        // panel frames
        const fr = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.15, 0.12), t); fr.position.set(0, -(head - 0.2) / 2 + 0.08, 0); p.add(fr);
        const fr2 = fr.clone(); fr2.position.y = (head - 0.2) / 2 - 0.08; p.add(fr2);
        const fr3 = new THREE.Mesh(new THREE.BoxGeometry(0.15, head - 0.2, 0.12), t); fr3.position.set(-pw / 2 + 0.08, 0, 0); p.add(fr3);
        const fr4 = fr3.clone(); fr4.position.x = pw / 2 - 0.08; p.add(fr4);
      }
    } else if (o.type === 'cased_opening') {
      casing(0, head);
    } else if ((o.note || '').includes('pocket')) {
      casing(0, head);
      slidePanel(0, width, head - 0.05, 0, lib.m.door, -1);
    } else if (o.type === 'closet_door' && (o.note || '').includes('sliding')) {
      casing(0, head);
      const pw = width / 2 + 0.1;
      slidePanel(-width / 4, pw, head - 0.05, 0.06, lib.m.door, 0);
      slidePanel(width / 4, pw, head - 0.05, -0.06, lib.m.door, -1);
    } else if (o.type === 'closet_door' && width > 3.6) {
      // double swing doors (linen closet, hall closet)
      casing(0, head);
      swingLeaf(-width / 2, width / 2, 1, intoSign);
      swingLeaf(width / 2, width / 2, -1, intoSign);
    } else {
      // single swing door: exterior, interior, closet
      casing(0, head);
      swingLeaf(hingeLocal * width / 2, width, -hingeLocal, intoSign);
    }
  }

  // ---- floors and ceilings
  for (const room of data.rooms) {
    const isVoid = room.no_floor || room.type === 'stair_void';
    for (const q of room.rects) {
      let mat = lib.m.wood, rep = 6;
      if (room.name === 'garage' || room.type === 'garage' || room.type === 'workshop') { mat = lib.m.concrete; rep = 6; }
      else if (/bath|laundry|mudroom/.test(room.name) || /bath|laundry|mudroom/.test(room.type || '')) { mat = lib.m.tile; rep = 4; }
      if (!isVoid) {
        const floor = new THREE.Mesh(worldPlane(q.w, q.d, rep), mat);
        floor.rotation.x = -Math.PI / 2; floor.position.set(q.x + q.w / 2, 0.005, q.y + q.d / 2);
        floor.receiveShadow = true; floor.userData.room = room.name; group.add(floor);
      }
      if (!room.no_ceiling && room.type !== 'stair') {
        if ((room.ceiling_ft || 0) > H + 0.3) {
          // vaulted: a surface that follows the roof underside over the room
          const nx = Math.max(2, Math.ceil(q.w / 0.75)), nz = Math.max(2, Math.ceil(q.d / 0.75));
          const geo = new THREE.PlaneGeometry(q.w, q.d, nx, nz), pos = geo.attributes.position;
          for (let k = 0; k < pos.count; k++) { const x = pos.getX(k) + q.x + q.w / 2, z = pos.getY(k) + q.y + q.d / 2; const top = vaultUnder(x, z); pos.setZ(k, -((top === null ? H : top))); }
          geo.computeVertexNormals();
          const ceil = new THREE.Mesh(geo, lib.m.ceiling); ceil.rotation.x = Math.PI / 2; ceil.position.set(q.x + q.w / 2, 0, q.y + q.d / 2);
          ceil.receiveShadow = true; ceilingGroup.add(ceil);
        } else {
          const ch = room.ceiling_ft || H;
          // a skylight with a light well leaves a hole in the flat ceiling: build the ceiling as strips around it
          const hole = (data.fixtures || []).find(f => f.type === 'skylight' && f.shaft && f.x >= q.x && f.x + f.w <= q.x + q.w && f.y >= q.y && f.y + f.d <= q.y + q.d);
          const parts = !hole ? [q] : [
            { x: q.x, y: q.y, w: q.w, d: hole.y - q.y }, { x: q.x, y: hole.y + hole.d, w: q.w, d: q.y + q.d - hole.y - hole.d },
            { x: q.x, y: hole.y, w: hole.x - q.x, d: hole.d }, { x: hole.x + hole.w, y: hole.y, w: q.x + q.w - hole.x - hole.w, d: hole.d }];
          for (const pq of parts) {
            if (pq.w <= 0.01 || pq.d <= 0.01) continue;
            const ceil = new THREE.Mesh(new THREE.PlaneGeometry(pq.w, pq.d), lib.m.ceiling);
            ceil.rotation.x = Math.PI / 2; ceil.position.set(pq.x + pq.w / 2, ch, pq.y + pq.d / 2);
            ceil.receiveShadow = true; ceilingGroup.add(ceil);
          }
        }
      }
    }
  }

  // thresholds: a floor patch under every opening so the ground never shows through a doorway
  for (const o of data.openings) {
    if (o.type === 'window') continue;
    const sideA = roomAt(data, o.x + o.w / 2 + (o.wall_axis === 'x' ? 0 : 1), o.y + o.d / 2 + (o.wall_axis === 'x' ? 1 : 0));
    const sideB = roomAt(data, o.x + o.w / 2 - (o.wall_axis === 'x' ? 0 : 1), o.y + o.d / 2 - (o.wall_axis === 'x' ? 1 : 0));
    const ref = sideA || sideB; if (!ref) continue;
    const mat = ref.name === 'garage' ? lib.m.concrete : /bath|laundry/.test(ref.name) ? lib.m.tile : lib.m.wood;
    const g = new THREE.Mesh(worldPlane(o.w + 0.2, o.d + 0.2, 6), mat);
    g.rotation.x = -Math.PI / 2; g.position.set(o.x + o.w / 2, 0.004, o.y + o.d / 2); g.receiveShadow = true; group.add(g);
  }

  // ---- trim: baseboard and crown along every room rect edge (slightly inside the clear area)
  const trimGroup = new THREE.Group(); trimGroup.name = 'trim';
  for (const room of data.rooms) {
    if (room.name === 'garage' || /garage|workshop|stair_void|porch/.test(room.type || '')) continue;
    for (const q of room.rects) {
      const edges = [[q.x, q.y, q.w, 0, 0, -1], [q.x, q.y + q.d, q.w, 0, 0, 1], [q.x, q.y, 0, q.d, -1, 0], [q.x + q.w, q.y, 0, q.d, 1, 0]];
      for (const [ex, ey, ew, ed, ox, oz] of edges) {
        const alongX = ew > 0, len = alongX ? ew : ed;
        // sample just outside the edge: baseboard needs a wall or a window sill wall there, crown a wall or any header
        const lvl = room.level || 0, onL = (r) => (r.level || 0) === lvl;
        const hit = (list, px, pz) => list.some(r => onL(r) && px >= r.x - 0.02 && px <= r.x + r.w + 0.02 && pz >= r.y - 0.02 && pz <= r.y + r.d + 0.02);
        const n = Math.max(1, Math.round(len / 0.25)), step = len / n;
        const runs = { base: [], crown: [] }; let cur = { base: null, crown: null };
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) * step, px = ex + (alongX ? t : 0) + ox * 0.3, pz = ey + (alongX ? 0 : t) + oz * 0.3;
          const wall = hit(data.walls, px, pz), win = hit(data.openings.filter(o => o.type === 'window'), px, pz), open = hit(data.openings, px, pz);
          const want = { base: wall || win, crown: wall || open };
          for (const k of ['base', 'crown']) {
            if (want[k]) { if (!cur[k]) { cur[k] = [i * step, (i + 1) * step]; runs[k].push(cur[k]); } else cur[k][1] = (i + 1) * step; }
            else cur[k] = null;
          }
        }
        for (const [t0, t1] of runs.base) {
          const L = t1 - t0, bb = new THREE.Mesh(new THREE.BoxGeometry(alongX ? L : 0.06, 0.45, alongX ? 0.06 : L), lib.m.trim);
          bb.position.set(ex + (alongX ? t0 + L / 2 : 0), 0.225, ey + (alongX ? 0 : t0 + L / 2)); bb.receiveShadow = true; trimGroup.add(bb);
        }
        if ((room.ceiling_ft || 0) <= H + 0.3 && room.type !== 'stair' && !room.no_ceiling) for (const [t0, t1] of runs.crown) {
          const L = t1 - t0, cr = new THREE.Mesh(new THREE.BoxGeometry(alongX ? L : 0.3, 0.3, alongX ? 0.3 : L), lib.m.trim);
          cr.position.set(ex + (alongX ? t0 + L / 2 : 0), H - 0.15, ey + (alongX ? 0 : t0 + L / 2)); trimGroup.add(cr);
        }
      }
    }
  }
  group.add(trimGroup);

  // ---- ceiling lights: fans in bedrooms and the family room, chandelier over the dining area, pendants over the
  // island, recessed cans elsewhere; one modest point light per main room so interiors are not flat
  const lightGroup = new THREE.Group(); lightGroup.name = 'lights';
  const lamp = (x, y, z, intensity, dist) => { const l = new THREE.PointLight('#fff1dc', intensity, dist, 1.7); l.position.set(x, y, z); lightGroup.add(l); return l; };
  const ceilAt = (x, z) => { const v = isVaultAt(x, z) ? vaultUnder(x, z) : null; return v === null ? H : v; };
  const can = (x, z) => { const Hc = ceilAt(x, z); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 16), lib.m.lightOn); m.position.set(x, Hc - 0.02, z); lightGroup.add(m); lamp(x, Hc - 0.35, z, 1.6, 14); };
  const fan = (x, z) => {
    const Hc = ceilAt(x, z);
    const g0 = new THREE.Group(); g0.position.set(x, Hc, z); const g = new THREE.Group(); g0.add(g);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 8), lib.m.bronze); rod.position.y = -0.4; g.add(rod);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.3, 16), lib.m.bronze); hub.position.y = -0.9; g.add(hub);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), lib.m.lightOn); bulb.position.y = -1.2; g.add(bulb);
    lamp(x, Hc - 1.95, z, 3.5, 18);   // just under the fan, so the fan does not shade its own light
    for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.03, 0.45), lib.m.darkWood); b.position.set(Math.cos(i * 1.2566) * 1.2, -0.9, Math.sin(i * 1.2566) * 1.2); b.rotation.y = -i * 1.2566; b.rotation.z = 0.15; g.add(b); }
    // the drawn fan above stands in until the scanned model (Poly Haven, metres, hanging from its origin) has loaded
    loadModel('ph/ceiling_fan.gltf.json').then(src => { const m = src.clone(true); m.scale.setScalar(3.281 * 0.9); m.traverse(o => { if (o.isMesh) o.castShadow = true; }); g0.remove(g); g0.add(m); }, () => {});
    lightGroup.add(g0);
  };
  const pendant = (x, z, drop = 2.5) => { const Hc = ceilAt(x, z); drop = drop + (Hc - H); const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, drop, 6), lib.m.black); rod.position.set(x, Hc - drop / 2, z); lightGroup.add(rod); const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 0.6, 16, 1, true), new THREE.MeshStandardMaterial({ color: '#333', side: THREE.DoubleSide })); sh.position.set(x, Hc - drop, z); lightGroup.add(sh); const b = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), lib.m.lightOn); b.position.set(x, Hc - drop - 0.1, z); lightGroup.add(b); lamp(x, Hc - drop - 0.3, z, 1.8, 12); };
  const point = () => {}; // room-centre lights replaced by per-fixture lamps
  for (const room of data.rooms) {
    if (/closet/.test(room.name) || /closet|^stair$|porch/.test(room.type || '')) continue;
    const q = room.rects.reduce((a, b) => a.w * a.d >= b.w * b.d ? a : b);
    const cx = q.x + q.w / 2, cz = q.y + q.d / 2;
    if (/bedroom|family/.test(room.name) || /bedroom|family|living/.test(room.type || '')) { fan(cx, cz); point(cx, cz, 8, 20); }
    else if (room.name === 'dining_area' || room.type === 'dining') { const tbl = (data.furniture || []).find(f => f.room === room.name && f.type === 'table'); const px = tbl ? tbl.x + tbl.w / 2 : cx, pz = tbl ? tbl.y + tbl.d / 2 : cz; pendant(px, pz, 2.0); can(cx, q.y + q.d - 4); point(px, pz, 8, 20); }
    else if (room.name === 'kitchen' || room.type === 'kitchen') { const isl = (data.fixtures || []).find(f => f.type === 'kitchen_island') || (data.furniture || []).find(f => f.room === room.name && f.type === 'island'); if (isl) { pendant(isl.x + isl.w / 2, isl.y + isl.d * 0.3, 2.3); pendant(isl.x + isl.w / 2, isl.y + isl.d * 0.7, 2.3); } can(q.x + 2, q.y + 3); can(q.x + q.w - 2, q.y + 3); can(q.x + 2, q.y + q.d - 3); can(q.x + q.w - 2, q.y + q.d - 3); point(cx, cz, 9, 20); }
    else if (room.name === 'garage' || room.type === 'garage') { can(q.x + q.w * 0.25, cz); can(q.x + q.w * 0.75, cz); point(cx, cz, 6, 26); }
    else { const n = q.w * q.d > 120 ? 4 : q.w * q.d > 40 ? 2 : 1; for (let i = 0; i < n; i++) can(q.x + q.w * (n === 1 ? 0.5 : n === 2 ? (i + 0.5) / 2 : (i % 2 ? 0.75 : 0.25)), q.y + q.d * (n === 4 ? (i < 2 ? 0.3 : 0.7) : 0.5)); point(cx, cz, q.w * q.d > 120 ? 6 : 3, 14); }
  }
  group.add(lightGroup);

  // ---- fixtures from the plan: fireplace, kitchen, stairs
  for (const f of data.fixtures || []) buildFixture(f, data, cfg, lib, group, roofGroup, colliders, ctx);

  // ---- furniture (staging) from JSON
  if (data.furniture) buildFurniture(data.furniture, data, cfg, lib, furnitureGroup, colliders);
  return group;
}

function buildFixture(f, data, cfg, lib, group, roofGroup, colliders, ctx = {}) {
  const H = cfg.ceiling_height, slab = cfg.slab_above_grade, FFH = cfg.floor_to_floor || 9.25;
  if (f.type === 'stair') {
    // solid straight run: risers from the level floor up one storey, travelling in f.up (+x|-x|+y|-y)
    // rise0/rise1 (fractions of the storey) make a partial run; equal values make a flat landing
    const up = f.up || '+y', alongX = up[1] === 'x', L = alongX ? f.w : f.d;
    const r0 = f.rise0 || 0, r1 = f.rise1 === undefined ? 1 : f.rise1, h0 = r0 * FFH, dh = (r1 - r0) * FFH;
    const T = f.soffit ? 0.3 : null; // slab thickness when the space below is open
    if (dh < 0.01) { const hh = T || h0; const m = new THREE.Mesh(new THREE.BoxGeometry(f.w, hh, f.d), lib.m.woodStep || lib.m.darkWood); m.position.set(f.x + f.w / 2, h0 - hh / 2, f.y + f.d / 2); m.castShadow = m.receiveShadow = true; group.add(m); return; }
    const n = Math.max(1, Math.round(dh / 0.62)), rise = dh / n, run = L / n;
    for (let i = 0; i < n; i++) {
      const t0 = i * run, h = h0 + (i + 1) * rise;
      const hh = T ? Math.min(h, T + rise) : h;
      const m = new THREE.Mesh(new THREE.BoxGeometry(alongX ? run : f.w, hh, alongX ? f.d : run), i % 2 ? lib.m.darkWood : lib.m.woodStep || lib.m.darkWood);
      const along = up[0] === '+' ? t0 + run / 2 : L - t0 - run / 2;
      m.position.set(alongX ? f.x + along : f.x + f.w / 2, h - hh / 2, alongX ? f.y + f.d / 2 : f.y + along);
      m.castShadow = m.receiveShadow = true; group.add(m);
    }
    // handrail on one side
    const SL = Math.hypot(L, dh), ang = (up[0] === '+' ? 1 : -1) * (alongX ? 1 : -1) * Math.atan2(dh, L);
    if (T) { // painted soffit along the underside of the run
      const sf = new THREE.Mesh(new THREE.BoxGeometry(alongX ? SL : f.w, 0.1, alongX ? f.d : SL), lib.m.paint);
      sf.position.set(f.x + f.w / 2, h0 + dh / 2 - T - rise - 0.08, f.y + f.d / 2); sf.rotation[alongX ? 'z' : 'x'] = ang; group.add(sf);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(alongX ? SL : 0.15, 0.15, alongX ? 0.15 : SL), lib.m.darkWood);
    rail.position.set(f.x + (alongX ? f.w / 2 : 0.1), h0 + dh / 2 + 2.9, f.y + (alongX ? 0.1 : f.d / 2));
    rail.rotation[alongX ? 'z' : 'x'] = ang; group.add(rail);
    return;
  }
  if (f.type === 'beam') { // dropped beam under a wall of the storey above
    thinBox(group, f.x + f.w / 2, ((f.z0 || 7.0) + H) / 2, f.y + f.d / 2, f.w, H - (f.z0 || 7.0) + 0.02, f.d, lib.m.trim, false); return;
  }
  if (f.type === 'skylight' || f.type === 'solar_panel') {
    // a quad lying on the roof plane; a skylight also shows as a bright opening in the vaulted ceiling below
    const roofs = ctx.roofs || cfg.roofs;
    const quad = (off, mat, under) => {
      const cs = [[f.x, f.y], [f.x + f.w, f.y], [f.x + f.w, f.y + f.d], [f.x, f.y + f.d]];
      const v = []; for (const [x, z] of cs) { const rh = roofHeightAt(roofs, cfg, x, z); if (rh === null) return; v.push(x, (under ? Math.max(H, rh - 0.78) : rh) + off, z); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex([0, 2, 1, 0, 3, 2]); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); return m;
    };
    if (f.type === 'solar_panel') {
      const m = quad(0.16, ctx.solarMat || (ctx.solarMat = new THREE.MeshStandardMaterial({ color: 0x14203a, roughness: 0.25, metalness: 0.6, side: THREE.DoubleSide })));
      if (m) roofGroup.add(m);
    } else {
      const top = quad(0.14, ctx.skyTopMat || (ctx.skyTopMat = new THREE.MeshStandardMaterial({ color: 0x9fc4dc, roughness: 0.1, metalness: 0.3, side: THREE.DoubleSide })));
      if (top) roofGroup.add(top);
      if (f.shaft) {
        // light well through the attic: four white walls from the flat ceiling up to the glass in the roof
        const wm = ctx.wellMat || (ctx.wellMat = new THREE.MeshBasicMaterial({ color: 0xf4f6f8, side: THREE.DoubleSide }));
        const cs = [[f.x, f.y], [f.x + f.w, f.y], [f.x + f.w, f.y + f.d], [f.x, f.y + f.d]];
        const top = cs.map(([x, z]) => Math.max(H + 0.3, (roofHeightAt(roofs, cfg, x, z) || H + 1) - 0.78));
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4, v = [cs[i][0], H - 0.02, cs[i][1], cs[j][0], H - 0.02, cs[j][1], cs[j][0], top[j], cs[j][1], cs[i][0], top[i], cs[i][1]];
          const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
          const wall = new THREE.Mesh(g, wm); group.add(wall);
          // drywall edge at the ceiling
          const e = new THREE.Mesh(new THREE.BoxGeometry(i % 2 ? 0.08 : f.w + 0.16, 0.05, i % 2 ? f.d + 0.16 : 0.08), lib.m.trim);
          e.position.set((cs[i][0] + cs[j][0]) / 2, H - 0.03, (cs[i][1] + cs[j][1]) / 2); group.add(e);
        }
        const L2 = new THREE.PointLight(0xeaf4ff, 7, 12, 1.6); L2.position.set(f.x + f.w / 2, H - 0.8, f.y + f.d / 2); group.add(L2);
      }
      const glow = quad(-0.04, ctx.skyGlowMat || (ctx.skyGlowMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xdff0ff, emissiveIntensity: 3, side: THREE.DoubleSide })), true);
      if (glow) group.add(glow);
      // white frame around the opening
      const frame = quad(-0.02, lib.m.white, true);
      if (frame) { frame.scale.set(1, 1, 1); const e = new THREE.LineSegments(new THREE.EdgesGeometry(frame.geometry), new THREE.LineBasicMaterial({ color: 0x8a8a8a })); group.add(e); }
      const L = new THREE.PointLight(0xeaf4ff, 10, 16, 1.6); const rh = roofHeightAt(roofs, cfg, f.x + f.w / 2, f.y + f.d / 2); L.position.set(f.x + f.w / 2, (rh || H) - 1.6, f.y + f.d / 2); L.userData.fixtureLight = true; group.add(L);
    }
    return;
  }
  if (f.type === 'fireplace_firebox') {
    // chimney mass covering the firebox and its side walls, from grade to above the ridge, with a real
    // recessed firebox cut into it: five brick blocks around the cavity plus a painted-brick surround
    const r = { x: f.x - 0.9, y: f.y - 0.9, w: f.w + 1.8, d: f.d + 0.9 };
    const top = Math.max(H + 7.0, (ctx.roofTop || 0) + 2.5), zf = f.y + f.d, cx = f.x + f.w / 2;
    const fbW = 3.2, fbH = 2.5, fbY0 = 0.4, fbD = 1.6, pr = 0.3;
    const dark = new THREE.MeshStandardMaterial({ color: '#161311', roughness: 1 });
    const B = lib.m.brick, P = lib.m.fireplace;
    const block = (x0, x1, y0, y1, z0, z1, mats, grp = group) => {
      // texture offset keeps the brick courses continuous across neighbouring blocks
      const m = new THREE.Mesh(worldBox(x1 - x0, y1 - y0, z1 - z0, 4, [(x0 - r.x) / 4, (y0 + slab) / 4]), mats);
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.castShadow = m.receiveShadow = true; grp.add(m); return m;
    };
    // [px, nx, py, ny, pz, nz]; top and bottom blocks span the full width, piers only the firebox height,
    // so no two faces are coplanar
    block(r.x, r.x + r.w, fbY0 + fbH, H, r.y, zf, [B, B, B, B, P, B]);
    block(r.x, r.x + r.w, -slab, fbY0, r.y, zf, [B, B, B, B, P, B]);
    block(r.x, cx - fbW / 2, fbY0, fbY0 + fbH, r.y, zf, [dark, B, B, B, P, B]);
    block(cx + fbW / 2, r.x + r.w, fbY0, fbY0 + fbH, r.y, zf, [B, dark, B, B, P, B]);
    block(cx - fbW / 2, cx + fbW / 2, fbY0, fbY0 + fbH, r.y, zf + pr - fbD, [B, B, B, B, dark, B]);
    block(r.x, r.x + r.w, H, top, r.y, zf, [B, B, B, B, B, B], roofGroup);
    colliders.push({ x0: r.x, x1: r.x + r.w, z0: r.y, z1: r.y + r.d + pr });
    // painted-brick surround proud of the wall, with dark reveals into the firebox
    const sw = f.w + 0.5, PB = lib.m.paintedBrick;
    block(cx - sw / 2, cx + sw / 2, fbY0 + fbH, H, zf, zf + pr, [PB, PB, PB, dark, PB, PB]);
    block(cx - sw / 2, cx + sw / 2, 0, fbY0, zf, zf + pr, [PB, PB, dark, PB, PB, PB]);
    block(cx - sw / 2, cx - fbW / 2, fbY0, fbY0 + fbH, zf, zf + pr, [dark, PB, PB, PB, PB, PB]);
    block(cx + fbW / 2, cx + sw / 2, fbY0, fbY0 + fbH, zf, zf + pr, [PB, dark, PB, PB, PB, PB]);
    // grate and logs
    const grate = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 1.0), lib.m.black); grate.position.set(cx, fbY0 + 0.3, zf + pr - 0.8); group.add(grate);
    for (const leg of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.08), lib.m.black); l.position.set(cx + leg * 1.0, fbY0 + 0.15, zf + pr - 0.8); group.add(l); }
    for (const [dx, dy] of [[-0.42, 0.55], [0.42, 0.55], [0, 0.95]]) { const log = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.9, 8), lib.m.darkWood); log.rotation.z = Math.PI / 2; log.position.set(cx + dx, fbY0 + dy, zf + pr - 0.8); log.castShadow = true; group.add(log); }
    // mantel: shelf on a thicker board
    thinBox(group, cx, 4.55, zf + pr + 0.1, sw + 0.3, 0.5, pr + 0.3, lib.m.mantel);
    thinBox(group, cx, 4.95, zf + pr + 0.2, sw + 0.6, 0.3, pr + 0.6, lib.m.mantel);
  } else if (f.type === 'fireplace_hearth') {
    group.add(boxAt(f, 0, 0.1, lib.m.hearthTile, 3));
  } else if (f.type === 'kitchen_island') {
    group.add(boxAt(f, 0, 2.9, lib.m.cabinet));
    group.add(boxAt({ x: f.x - 0.1, y: f.y - 0.1, w: f.w + 0.2, d: f.d + 0.2 }, 2.9, 3.05, lib.m.granite, 3));
    // cooktop and island hood
    const cx = f.x + f.w / 2, cz = f.y + f.d / 2;
    thinBox(group, cx, 3.07, cz, 2.5, 0.04, 1.8, lib.m.black, false);
    thinBox(group, cx, 5.8, cz, 3.0, 0.25, 1.8, lib.m.steel);
    { const top = f.hood_top || 7.9; thinBox(group, cx, (5.9 + top) / 2, cz, 0.8, top - 5.9, 0.8, lib.m.steel); }
    colliders.push({ x0: f.x, x1: f.x + f.w, z0: f.y, z1: f.y + f.d });
  } else if (f.type === 'kitchen_counter_east') {
    // fridge at the north end, wall-oven tower next, then base cabinet
    group.add(boxAt({ x: f.x, y: f.y, w: f.w, d: 3.0 }, 0, 5.9, lib.m.steel));
    group.add(boxAt({ x: f.x, y: f.y + 3.0, w: f.w, d: 2.5 }, 0, 7.0, lib.m.cabinet));
    thinBox(group, f.x + 0.02, 3.6, f.y + 4.25, 0.05, 2.0, 2.2, lib.m.black, false);
    thinBox(group, f.x + 0.02, 1.6, f.y + 4.25, 0.05, 1.2, 2.2, lib.m.steel, false);
    group.add(boxAt({ x: f.x, y: f.y + 5.5, w: f.w, d: f.d - 5.5 }, 0, 2.9, lib.m.cabinet));
    group.add(boxAt({ x: f.x - 0.1, y: f.y + 5.5, w: f.w + 0.1, d: f.d - 5.5 }, 2.9, 3.05, lib.m.granite, 3));
    group.add(boxAt({ x: f.x + 0.8, y: f.y + 5.5, w: f.w - 0.8, d: f.d - 5.5 }, 4.5, 7.0, lib.m.cabinet));
    colliders.push({ x0: f.x, x1: f.x + f.w, z0: f.y, z1: f.y + f.d });
  } else if (f.type === 'kitchen_counter_south') {
    group.add(boxAt(f, 0, 2.9, lib.m.cabinet));
    group.add(boxAt({ x: f.x, y: f.y - 0.1, w: f.w, d: f.d + 0.1 }, 2.9, 3.05, lib.m.granite, 3));
    // sink under the window
    const win = data.openings.find(o => (o.note || '').includes('sink'));
    if (win) {
      const sx = win.x + win.w / 2;
      thinBox(group, sx, 3.0, f.y + f.d / 2, 2.6, 0.12, 1.6, lib.m.steel, false);
      thinBox(group, sx, 3.5, f.y + f.d - 0.4, 0.1, 0.9, 0.1, lib.m.steel, false);
      // upper cabinets either side of the window
      const left = { x: f.x, y: f.y + f.d - 1.1, w: win.x - 0.3 - f.x, d: 1.1 };
      const right = { x: win.x + win.w + 0.3, y: f.y + f.d - 1.1, w: f.x + f.w - (win.x + win.w + 0.3), d: 1.1 };
      if (left.w > 0.5) group.add(boxAt(left, 4.5, 7.0, lib.m.cabinet));
      if (right.w > 0.5) group.add(boxAt(right, 4.5, 7.0, lib.m.cabinet));
      // dishwasher
      thinBox(group, sx - 2.6, 1.45, f.y + 0.02, 2.0, 2.8, 0.05, lib.m.steel, false);
    }
    colliders.push({ x0: f.x, x1: f.x + f.w, z0: f.y, z1: f.y + f.d });
  }
}

function buildRoof(r, cfg, lib) {
  // A gable roof as two sloped slabs (0.7 ft thick) plus gable-end caps at the wall planes. No bottom face, so
  // vaulted rooms see their own ceiling surface, not a lid. Overhangs: eave_overhang [low side, high side] across
  // the ridge, end_overhang [low end, high end] along it.
  const H = cfg.ceiling_height, FFH = cfg.floor_to_floor || 9.25, s = (r.pitch !== undefined ? r.pitch : cfg[r.pitch_key]) / 12;
  const [ovL, ovR] = r.eave_overhang || [cfg.roof_overhang, cfg.roof_overhang];
  const [e0, e1] = r.end_overhang || [cfg.roof_overhang, cfg.roof_overhang];
  const plate = (r.level || 0) * FFH + (r.plate_height || H) + 0.1, T = 0.7;
  const alongY = r.ridge_axis === 'y';
  const a0 = alongY ? r.x0 : r.y0, a1 = alongY ? r.x1 : r.y1, b0 = alongY ? r.y0 : r.x0, b1 = alongY ? r.y1 : r.x1;
  const half = (a1 - a0) / 2, c = (a0 + a1) / 2, ridge = plate + half * s, theta = Math.atan(s);
  const L = (b1 - b0) + e0 + e1, bMid = (b0 - e0 + b1 + e1) / 2;
  const g = new THREE.Group(); g.name = r.id;
  const capMat = r.gable_material === 'shake' ? lib.m.shake : lib.m.siding;
  const slab = (ov, sign) => {
    // sign -1: low-coordinate slope, +1: high-coordinate slope
    const eaveA = c + sign * (half + ov), eaveY = plate - ov * s;
    const len = Math.hypot(half + ov, (half + ov) * s);
    const midA = (eaveA + c) / 2, midY = (eaveY + ridge) / 2;
    const geo = alongY ? worldBox(len, T, L, 5) : worldBox(L, T, len, 5);
    const mats = [lib.m.shingle, lib.m.shingle, lib.m.shingle, lib.m.trim, lib.m.shingle, lib.m.shingle]; // +y top shingle, -y soffit white
    if (ov >= 0) mats[alongY ? (sign < 0 ? 1 : 0) : (sign < 0 ? 5 : 4)] = lib.m.trim; // fascia face at the eave (a trimmed slope has none)
    else mats[3] = lib.m.shingle;
    const m = new THREE.Mesh(geo, mats);
    // normal of the slope surface points up and away from the ridge
    const nA = -sign * Math.sin(theta), nY = Math.cos(theta);
    // Rz(phi) turns +y into (-sin phi, cos phi, 0); Rx(phi) turns +y into (0, cos phi, sin phi)
    if (alongY) { m.rotation.z = -sign * theta; m.position.set(midA - nA * T / 2, midY - nY * T / 2, bMid); }
    else { m.rotation.x = sign * theta; m.position.set(bMid, midY - nY * T / 2, midA - nA * T / 2); }
    m.castShadow = true; m.receiveShadow = true; g.add(m);
  };
  slab(ovL, -1); slab(ovR, +1);
  // gable-end caps at the wall planes (only where the roof actually ends in a gable, i.e. has an end overhang)
  const cap = (bPos, flip) => {
    const sh = new THREE.Shape();
    sh.moveTo(c - half, plate - 0.15); sh.lineTo(c + half, plate - 0.15); sh.lineTo(c, ridge); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false });
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
    const m = new THREE.Mesh(geo, capMat);
    if (alongY) { m.position.set(0, 0, bPos - 0.15); } else { m.rotation.y = -Math.PI / 2; m.position.set(bPos + 0.15, 0, 0); }
    m.castShadow = true; m.receiveShadow = true; g.add(m);
  };
  if (e0 > 0) cap(b0); if (e1 > 0) cap(b1);
  // ridge cap
  const rc = new THREE.Mesh(alongY ? worldBox(0.8, 0.12, L, 5) : worldBox(L, 0.12, 0.8, 5), lib.m.shingle);
  if (alongY) rc.position.set(c, ridge + 0.02, bMid); else rc.position.set(bMid, ridge + 0.02, c);
  g.add(rc);
  return g;
}

export function buildSite(data, cfg, lib, terrain = null) {
  const g = new THREE.Group(); g.name = 'site';
  const S = cfg.site, slab = cfg.slab_above_grade;
  const hAt = (x, z) => terrainAt(terrain, cfg, x, z, data);
  const GE = S.ground_extent || 400, cx = data.overall.w / 2, cz = data.overall.d / 2;
  // ground: subdivided plane with vertex heights from the terrain grid
  const seg = 140, gg = worldPlane(GE, GE, 8, seg);
  const pos = gg.attributes.position;
  for (let k = 0; k < pos.count; k++) { const x = pos.getX(k) + cx, z = -pos.getY(k) + cz; pos.setZ(k, hAt(x, z)); }
  gg.computeVertexNormals();
  const ground = new THREE.Mesh(gg, lib.m.grass);
  ground.rotation.x = -Math.PI / 2; ground.position.set(cx, 0, cz); ground.receiveShadow = true; g.add(ground);
  // paved areas conform to the ground, a hair above it
  const flat = (rect, mat, rep, lift = 0.12) => {
    const n = Math.max(4, Math.min(200, Math.ceil(Math.max(rect.w, rect.d) / 2.5)));
    const geo = worldPlane(rect.w, rect.d, rep, n), p = geo.attributes.position;
    const rcx = rect.x + rect.w / 2, rcz = rect.y + rect.d / 2;
    for (let k = 0; k < p.count; k++) p.setZ(k, hAt(p.getX(k) + rcx, -p.getY(k) + rcz) + lift);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.set(rcx, 0, rcz); m.receiveShadow = true; g.add(m); return m;
  };
  flat(S.driveway, lib.m.asphalt, 8);
  flat(S.patio, lib.m.paver, 4);
  flat(S.walk, lib.m.paver, 4, 0.14);
  flat({ x: 27.16, y: 26.5, w: 3.5, d: 22.63 }, lib.m.paver, 4, 0.14);
  flat({ x: -GE / 2 + cx, y: S.street_y, w: GE, d: 26 }, lib.m.asphalt, 8, 0.12);
  flat({ x: -GE / 2 + cx, y: S.street_y - 3, w: GE, d: 3 }, lib.m.concrete, 6, 0.13);
  // back-yard privacy fence in 8 ft panels that follow the ground
  const lot = S.lot, fenceY = S.fence_y, fh = 6;
  const fenceRun = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(len / 8);
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, ax = x0 + (x1 - x0) * (t0 + t1) / 2, az = z0 + (z1 - z0) * (t0 + t1) / 2;
      const m = new THREE.Mesh(new THREE.BoxGeometry(x1 !== x0 ? len / n : 0.3, fh, z1 !== z0 ? len / n : 0.3), lib.m.fence);
      m.position.set(ax, hAt(ax, az) + fh / 2, az); m.castShadow = true; g.add(m);
    }
  };
  fenceRun(lot.x, fenceY, lot.x + lot.w, fenceY);
  fenceRun(lot.x + 0.15, fenceY, lot.x + 0.15, 30);
  fenceRun(lot.x + lot.w - 0.15, fenceY, lot.x + lot.w - 0.15, 30);
  // Trees are pictures of a real tree model (rendered once by scripts/blender/tree_billboards.py): two side views stood up
  // as crossed planes and a top view laid over the crown. Normals point up so both faces are lit alike.
  const TREE = { H: 19.469, span: 24.905 };   // height of the pictured tree and width of its picture, in the model's units
  const treeMat = n => { const tx = new THREE.TextureLoader().load('assets/models/site/' + n + '.webp'); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4;
    const m = new THREE.MeshStandardMaterial({ map: tx, color: '#8f9a84', alphaTest: 0.4, roughness: 1, metalness: 0 }); m.userData.ptGlow = true; return m; };
  const tm = { side0: treeMat('tree_side0'), side90: treeMat('tree_side90'), top: treeMat('tree_top') };
  const card = (mat, S, x, y, z, rx, ry) => {
    const geo = new THREE.PlaneGeometry(S, S), nrm = geo.attributes.normal; const m = new THREE.Mesh(geo, mat);
    m.rotation.set(rx, ry, 0, 'YXZ'); m.position.set(x, y, z); m.updateMatrixWorld(true);
    // world-up normal expressed in the card's own frame
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(m.quaternion.clone().invert());
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, up.x, up.y, up.z);
    m.castShadow = true; g.add(m);
  };
  const tree = (x, z, h) => {
    const gy = hAt(x, z), S = TREE.span * h / TREE.H;
    for (const ry of [0, Math.PI]) card(tm.side0, S, x, gy + S / 2, z, 0, ry);
    for (const ry of [Math.PI / 2, -Math.PI / 2]) card(tm.side90, S, x, gy + S / 2, z, 0, ry);
    card(tm.top, S, x, gy + h * 0.62, z, -Math.PI / 2, 0); card(tm.top, S, x, gy + h * 0.6, z, Math.PI / 2, 0);
  };
  tree(10, -30, 25); tree(60, -36, 28); tree(90, -20, 22); tree(-12, 5, 24);
  const shrub = (x, z, r) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), lib.m.foliage); m.position.set(x, hAt(x, z) + r * 0.8, z); m.castShadow = true; g.add(m);
    // the plain ball stands in until the generated shrub model has loaded
    loadModel('gen/shrub.gltf.json').then(src => { const s = fitModel(src, 2 * r, 2 * r, { glb: 'gen/shrub.gltf.json', fit: 'xz' }, lib, 'shrub'); s.position.set(x, hAt(x, z) - 0.15, z); s.rotation.y = x * 1.7; g.remove(m); g.add(s); }, () => {});
  };
  for (const x of [50, 54, 58.5, 64, 69, 73]) shrub(x, data.overall.d + 2.2, 1.6);
  shrub(28.5, 48.5, 1.6); shrub(31, 29, 1.4);
  // foundation skirt: fills between the slab edge and falling ground around the footprint
  const skirt = new THREE.Mesh(worldBox(data.overall.w + 0.4, 4, data.overall.d + 0.4, 4), lib.m.concrete);
  skirt.position.set(cx, -slab - 2.05, cz); g.add(skirt);
  return g;
}
