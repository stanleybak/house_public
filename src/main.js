import * as THREE from './vendor/three.module.js?v=55ad8ca';
import { OrbitControls } from './vendor/OrbitControls.js?v=55ad8ca';
import { RoomEnvironment } from './vendor/RoomEnvironment.js?v=55ad8ca';
import { EffectComposer } from './vendor/postprocessing/EffectComposer.js?v=55ad8ca';
import { RenderPass } from './vendor/postprocessing/RenderPass.js?v=55ad8ca';
import { GTAOPass } from './vendor/postprocessing/GTAOPass.js?v=55ad8ca';
import { OutputPass } from './vendor/postprocessing/OutputPass.js?v=55ad8ca';
import { MaterialLib, PALETTES } from './materials.js?v=55ad8ca';
import { buildHouse, buildSite, roomAt, floorAt } from './builder.js?v=55ad8ca';
import { WalkControls } from './walk.js?v=55ad8ca';
import { Plan2D, ftIn } from './plan2d.js?v=55ad8ca';
import { sunDirection } from './sun.js?v=55ad8ca';

const params = new URLSearchParams(location.search + '&' + location.hash.replace(/^#/, ''));
const $ = id => document.getElementById(id);

async function loadJSON(p) { const r = await fetch(p + '?v=55ad8ca'); if (!r.ok) throw new Error(p); return r.json(); }

const cfg = await loadJSON('data/config.json');
const schemes = await loadJSON('data/schemes.json');
const terrain = await loadJSON('data/terrain.json').catch(() => null);
for (const s of schemes) s.data = await loadJSON('data/' + s.file);

// ---------- renderer / scene
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.VSMShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9;
const scene = new THREE.Scene();
// image-based lighting from a neutral room environment: gives materials reflections and soft fill
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.3;
scene.background = new THREE.Color('#bcd4ea');
scene.fog = new THREE.Fog('#bcd4ea', 250, 600);
const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);

const hemi = new THREE.HemisphereLight('#dfe8f2', '#6f6a63', 0.45); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff4e0', 2.0);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
const sc = sun.shadow.camera; sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 1; sc.far = 400; sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.02; sun.shadow.radius = 3;
scene.add(sun, sun.target);
const fill = new THREE.AmbientLight('#fff8f0', 0.12); scene.add(fill);

// post-processing: render, ground-truth ambient occlusion (corners and contact shadows), tone-mapped output
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 1, 1);
gtao.updateGtaoMaterial({ radius: 2.0, distanceExponent: 1.0, thickness: 1.0, scale: 1.2, samples: 12, distanceFallOff: 1.0, screenSpaceRadius: false });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1, rings: 2, samples: 12 });
gtao.blendIntensity = 1.0;
composer.addPass(gtao);
composer.addPass(new OutputPass());
let aoOn = true, quality = 'high', autoQuality = true;
// Quality levels: high = AO + shadows + fixture lamps; medium = no AO; low = no shadows, no lamps, lower resolution
function setQuality(q, fromUser = false) {
  quality = q; if (fromUser) autoQuality = false;
  aoOn = q === 'high';
  const shadows = q !== 'low', lamps = q !== 'low';
  renderer.shadowMap.enabled = shadows; sun.castShadow = shadows;
  scene.traverse(o => { if (o.isPointLight) o.visible = lamps; if (o.isMesh && o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
  hemi.intensity = lamps ? 0.45 : 0.9; fill.intensity = lamps ? 0.12 : 0.3;
  renderer.setPixelRatio(q === 'high' ? Math.min(window.devicePixelRatio, 2) : q === 'medium' ? Math.min(window.devicePixelRatio, 1.25) : 0.8);
  $('quality').value = q;
  resize();
}
const lib = new MaterialLib();
const site = buildSite(schemes[0].data, cfg, lib, terrain); scene.add(site);

// build every scheme once; toggle visibility
for (const s of schemes) { s.built = buildHouse(s.data, cfg, lib); s.built.group.visible = false; scene.add(s.built.group); }
// built-in items that stay when Staging is off: plumbing fixtures, appliances and fitted storage
const FIXED_ITEMS = new Set(['toilet', 'vanity', 'vanity_counter', 'tub', 'shower', 'washer', 'dryer', 'utility_sink', 'water_heater', 'furnace', 'fridge', 'range', 'wall_oven', 'cabinet_run', 'upper_cabinets', 'pantry', 'island', 'lockers', 'closet_rod', 'workbench']);
let current = schemes.find(s => s.id === (params.get('scheme') || 'Q')) || schemes[0];

// ---------- controls
const walk = new WalkControls(camera, canvas, cfg, (x, z, feetY) => floorAt(current.data, cfg, x, z, feetY, terrain));
const FFH = cfg.floor_to_floor || 9.25;
const walkLevel = () => Math.max(0, Math.round((walk.pos.y - cfg.eye_height) / FFH));
const orbit = new OrbitControls(camera, canvas); orbit.enabled = false; orbit.target.set(37, 4, 25); orbit.maxPolarAngle = Math.PI / 2 - 0.02;
const plan = new Plan2D($('plan'));
let mode = 'orbit', roofOn = true, furnitureOn = true, ceilOn = true, tapeOn = false, solidWalls = true, upperOn = true;
let tapePts = [];
const tapeLine = new THREE.Group(); scene.add(tapeLine);

function schemeStats(d) {
  const beds = d.rooms.filter(r => /bedroom/.test(r.name) && !/closet/.test(r.name)).length;
  const baths = d.rooms.filter(r => /bath/.test(r.name)).reduce((n, r) => n + (/half/.test(r.name) ? 0.5 : 1), 0);
  const living = d.rooms.filter(r => r.name !== 'garage' && !/porch/.test(r.name)).reduce((a, r) => a + r.rects.reduce((b, q) => b + q.w * q.d, 0), 0);
  const foot = d.rooms.filter(r => (r.level || 0) === 0).reduce((a, r) => a + r.rects.reduce((b, q) => b + q.w * q.d, 0), 0);
  const storeys = Math.max(...d.rooms.map(r => (r.level || 0))) + 1;
  return { beds, baths, living: Math.round(living), foot: Math.round(foot), storeys };
}
function showIntro() {
  const d = current.data, st = schemeStats(d);
  $('intro-title').textContent = `${cfg.title} — ${current.label}`;
  $('intro-stats').innerHTML = [['Bedrooms', st.beds], ['Baths', st.baths], ['Storeys', st.storeys], ['Clear floor, living', st.living.toLocaleString() + ' sf'], ['Clear floor incl. garage', st.foot.toLocaleString() + ' sf']].map(([k, v]) => `<span><b>${v}</b>${k}</span>`).join('');
  $('intro-desc').textContent = d.description || '';
  $('intro').style.display = 'flex';
}
$('intro-go').onclick = () => { $('intro').style.display = 'none'; if (mode !== 'walk') setMode('walk'); canvas.focus(); };
$('help').onclick = showIntro;
// small screens: the panel collapses behind a Menu button; touch buttons drive jump and fly
// hide / show the panel on any screen size; H toggles it too
const setPanelHidden = (h) => { $('panel').classList.toggle('hidden', h); $('menu').style.display = h ? 'block' : ''; };
$('menu').onclick = () => { if ($('panel').classList.contains('hidden')) { setPanelHidden(false); return; } $('panel').classList.toggle('open'); };
$('hide').onclick = () => setPanelHidden(true);
// full screen: the Fullscreen API where it exists (Android, desktop); iPhone Safari has none, so there we say so once
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
async function toggleFullscreen() {
  const root = document.documentElement;
  try {
    if (fsEl()) { await (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen()); }
    else if (root.requestFullscreen) { await root.requestFullscreen({ navigationUI: 'hide' }); }
    else if (root.webkitRequestFullscreen) { root.webkitRequestFullscreen(); }
    else { setStatusNote('Full screen is not available in this browser. On iPhone, use Share > Add to Home Screen and open it from there.'); }
  } catch (e) { setStatusNote('Full screen refused: ' + e.message); }
}
function setStatusNote(msg) { const el = $('status'); const old = el.textContent; el.textContent = msg; setTimeout(() => { if (el.textContent === msg) el.textContent = old; }, 4000); }
const syncFull = () => { const on = !!fsEl(); $('full').textContent = on ? 'Exit full screen' : 'Full screen'; $('t-full').textContent = on ? 'Exit' : 'Full'; $('full').classList.toggle('on', on); $('t-full').classList.toggle('on', on); };
document.addEventListener('fullscreenchange', syncFull); document.addEventListener('webkitfullscreenchange', syncFull);
$('full').onclick = toggleFullscreen;
$('t-full').addEventListener('click', e => { e.preventDefault(); toggleFullscreen(); });
window.addEventListener('keydown', e => { if (e.code === 'KeyF' && !e.repeat && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'SELECT') toggleFullscreen(); });
window.addEventListener('keydown', e => { if (e.code === 'KeyH' && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) setPanelHidden(!$('panel').classList.contains('hidden')); });
$('fov').addEventListener('input', () => { camera.fov = +$('fov').value; camera.updateProjectionMatrix(); $('fov-v').textContent = $('fov').value + '°'; });
$('panel').addEventListener('click', e => { if (e.target.tagName === 'BUTTON' && window.matchMedia('(max-width: 760px), (pointer: coarse)').matches && !/roof|furn|ceil|solid|tape|shot/.test(e.target.id)) $('panel').classList.remove('open'); });
walk.onJoy = (x, y, jx, jz, active) => { const k = $('joy').firstElementChild; k.style.transform = active ? `translate(${jx * 36}px, ${jz * 36}px)` : ''; };
$('t-jump').addEventListener('touchstart', e => { e.preventDefault(); walk.jump(); });
$('t-fly').addEventListener('touchstart', e => { e.preventDefault(); walk.toggleFly(); $('t-fly').classList.toggle('on', walk.flying); });
for (const [id, k] of [['t-up', 'touchUp'], ['t-down', 'touchDown']]) { const b = $(id); const on = e => { e.preventDefault(); walk[k] = true; if (!walk.flying) walk.jump(); }; const off = () => { walk[k] = false; }; b.addEventListener('touchstart', on); b.addEventListener('touchend', off); b.addEventListener('touchcancel', off); }
function setScheme(id) {
  current = schemes.find(s => s.id === id) || schemes[0];
  for (const s of schemes) s.built.group.visible = s === current;
  walk.colliders = current.built.colliders;
  plan.data = current.data; plan.fit(); plan.draw();
  applyToggles(); fillRooms(); runChecks();
}
function applyToggles() {
  for (const s of schemes) { s.built.roofGroup.visible = roofOn; s.built.ceilingGroup.visible = ceilOn && (roofOn || mode === 'walk'); s.built.furnitureGroup.visible = true; s.built.furnitureGroup.traverse(o => { const it = o.userData && o.userData.item; if (it) o.visible = furnitureOn || FIXED_ITEMS.has(it.type); }); }
  walk.colliderFilter = c => !c.furniture && (c.level || 0) === walkLevel();
  for (const s of schemes) for (const lv of s.built.levels) if (lv > 0) { s.built.levelGroups[lv].visible = upperOn; s.built.ceilingGroup.children[s.built.levels.indexOf(lv)].visible = upperOn && ceilOn; s.built.furnitureGroup.children[s.built.levels.indexOf(lv)].visible = upperOn && furnitureOn; }
  $('upper').classList.toggle('on', upperOn); $('upper').style.display = current && current.built.levels.length > 1 ? '' : 'none'; $('plan-levels').style.display = current && current.built.levels.length > 1 ? '' : 'none';
  plan.options.furniture = furnitureOn;
  walk.solidWalls = solidWalls;
  $('roof').classList.toggle('on', roofOn); $('furn').checked = furnitureOn; $('ceil-toggle').classList.toggle('on', ceilOn); $('solid').classList.toggle('on', solidWalls);
}
function setMode(m) {
  mode = m;
  walk.enabled = m === 'walk'; orbit.enabled = m === 'orbit';
  $('plan').style.display = m === 'plan' ? 'block' : 'none';
  $('crosshair').style.display = m === 'walk' ? 'block' : 'none';
  for (const id of ['walk', 'orbit', 'plan']) $('mode-' + id).classList.toggle('on', id === m);
  if (m === 'walk') { walk.pos.y = Math.max(walk.pos.y, walk.floorY()); walk.apply(); canvas.focus(); }
  if (m === 'orbit') { if (document.pointerLockElement) document.exitPointerLock(); if (camera.position.y < 6) camera.position.set(40, 60, 110); orbit.update(); }
  if (m === 'plan') { resize(); plan.fit(); plan.draw(); }
  applyToggles();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  composer.setSize(w, h); // passes are sized by the composer in device pixels
  const pc = $('plan'); pc.width = w; pc.height = h; pc.style.width = w + 'px'; pc.style.height = h + 'px';
  if (mode === 'plan') plan.draw();
}
window.addEventListener('resize', resize);

// ---------- sun
function updateSun() {
  const hour = +$('hour').value, month = +$('month').value, bearing = +$('bearing').value;
  const doy = Math.round((month - 0.5) * 30.4);
  const { dir, altitude, azimuth } = sunDirection(cfg, doy, hour, bearing);
  sun.position.copy(dir).multiplyScalar(200).add(new THREE.Vector3(37, 0, 25)); sun.target.position.set(37, 0, 25);
  const up = Math.max(0, Math.sin(altitude));
  sun.intensity = 2.4 * Math.min(1, up * 3); sun.visible = altitude > 0;
  hemi.intensity = 0.5 + 0.7 * Math.min(1, up * 2 + 0.1);
  const warm = Math.min(1, up * 4); sun.color.setRGB(1, 0.85 + 0.12 * warm, 0.6 + 0.35 * warm);
  scene.background.setHSL(0.58, 0.5, 0.35 + 0.3 * Math.min(1, up * 3)); scene.fog.color.copy(scene.background);
  const hh = Math.floor(hour), mm = Math.round((hour - hh) * 60);
  $('hour-v').textContent = `${hh}:${mm.toString().padStart(2, '0')}`;
  $('month-v').textContent = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month - 1];

  $('sun-info').textContent = `Sun altitude ${(altitude * 180 / Math.PI).toFixed(0)}°, azimuth ${(azimuth * 180 / Math.PI).toFixed(0)}° (solar time).`;
}
for (const id of ['hour', 'month', 'bearing']) $(id).addEventListener('input', updateSun);
$('bearing').value = cfg.front_bearing_deg;
$('eye').value = cfg.eye_height;
$('eye').addEventListener('input', () => { cfg.eye_height = +$('eye').value; $('eye-v').textContent = ftIn(cfg.eye_height); if (!walk.flying) walk.pos.y = walk.floorY(); });

// ---------- UI wiring
for (const s of schemes) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.label; $('scheme').appendChild(o); }
$('scheme').addEventListener('change', e => { setScheme(e.target.value); goStart(); });
$('scheme').value = current.id;
for (const k in PALETTES) { const o = document.createElement('option'); o.value = k; o.textContent = PALETTES[k].label; $('palette').appendChild(o); }
$('palette').addEventListener('change', e => lib.setPalette(e.target.value));
$('quality').addEventListener('change', e => setQuality(e.target.value, true));
$('mode-walk').onclick = () => setMode('walk'); $('mode-orbit').onclick = () => setMode('orbit'); $('mode-plan').onclick = () => setMode('plan');
$('roof').onclick = () => { roofOn = !roofOn; applyToggles(); };
$('furn').onchange = () => { furnitureOn = $('furn').checked; applyToggles(); if (mode === 'plan') plan.draw(); };
$('ceil-toggle').onclick = () => { ceilOn = !ceilOn; applyToggles(); };
$('solid').onclick = () => { solidWalls = !solidWalls; applyToggles(); };
$('upper').onclick = () => { upperOn = !upperOn; applyToggles(); };
$('plan-l0').onclick = () => { plan.level = 0; plan.draw(); $('plan-l0').classList.add('on'); $('plan-l1').classList.remove('on'); };
$('plan-l1').onclick = () => { plan.level = 1; plan.draw(); $('plan-l1').classList.add('on'); $('plan-l0').classList.remove('on'); };
$('shot').onclick = () => {
  renderIfNeeded();
  const src = mode === 'plan' ? $('plan') : canvas;
  const url = src.toDataURL('image/png');
  $('shot-img').src = url; $('shot-box').style.display = 'flex';
  $('shot-copy').onclick = () => { src.toBlob(b => { try { navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]).then(() => { $('shot-copy').textContent = 'Copied'; }, () => { $('shot-copy').textContent = 'Copy refused: right-click the image to save it'; }); } catch (e) { $('shot-copy').textContent = 'Copy refused: right-click the image to save it'; } }); };
  $('shot-close').onclick = () => { $('shot-box').style.display = 'none'; $('shot-copy').textContent = 'Copy to clipboard'; };
};
$('tape').onclick = () => { tapeOn = !tapeOn; tapePts = []; tapeLine.clear(); plan.measure = []; $('tape').classList.toggle('on', tapeOn); $('tape-info').textContent = tapeOn ? 'Click two points (orbit or plan view).' : ''; if (mode === 'plan') plan.draw(); };
function fillRooms() {
  const sel = $('room'); sel.innerHTML = '<option value="">—</option>';
  for (const r of current.data.rooms) if (!/closet|stair_void/.test(r.name) && !/closet|stair_void/.test(r.type || '')) { const o = document.createElement('option'); o.value = r.name; o.textContent = r.name.replace(/_/g, ' ') + ((r.level || 0) > 0 ? ' (upstairs)' : ''); sel.appendChild(o); }
}
$('room').addEventListener('change', e => { if (e.target.value) { goToRoom(e.target.value); setMode('walk'); } });
function roomBounds(r) {
  const rs = r.rects.filter(q => !q.extra);  // "extra" rects are unlabelled strips folded into a room
  const x0 = Math.min(...rs.map(q => q.x)), x1 = Math.max(...rs.map(q => q.x + q.w));
  const y0 = Math.min(...rs.map(q => q.y)), y1 = Math.max(...rs.map(q => q.y + q.d));
  return { x0, x1, y0, y1 };
}
function goToRoom(name, corner = 0) {
  const r = current.data.rooms.find(r => r.name === name); if (!r) return;
  const q = r.rects.reduce((a, b) => a.w * a.d >= b.w * b.d ? a : b);
  const inset = 1.2;
  const corners = [[q.x + inset, q.y + inset], [q.x + q.w - inset, q.y + inset], [q.x + q.w - inset, q.y + q.d - inset], [q.x + inset, q.y + q.d - inset]];
  const c = corners[corner % 4];
  walk.setPose(c[0], c[1], 0, 0, r.level || 0); walk.lookAt(q.x + q.w / 2 + (q.x + q.w / 2 - c[0]) * 0.6, q.y + q.d / 2 + (q.y + q.d / 2 - c[1]) * 0.6);
  walk.pitch = -0.08; walk.apply();
}

// tape measure in orbit mode
const ray = new THREE.Raycaster();
canvas.addEventListener('click', e => {
  if (!tapeOn || mode !== 'orbit') return;
  const m = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(m, camera);
  const hits = ray.intersectObjects([current.built.group, site], true).filter(h => h.object.visible);
  if (!hits.length) return;
  addTapePoint(hits[0].point.clone());
});
plan.onClick = ([x, y]) => { if (!tapeOn) return; addTapePoint(new THREE.Vector3(x, 0.1, y)); };
function addTapePoint(p) {
  if (tapePts.length === 2) { tapePts = []; tapeLine.clear(); }
  tapePts.push(p);
  const s = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), new THREE.MeshBasicMaterial({ color: '#00aa77', depthTest: false })); s.position.copy(p); s.renderOrder = 999; tapeLine.add(s);
  plan.measure = tapePts.map(v => [v.x, v.z]);
  if (tapePts.length === 2) {
    const [a, b] = tapePts;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: '#00aa77', depthTest: false })); line.renderOrder = 999; tapeLine.add(line);
    const d = a.distanceTo(b), dxz = Math.hypot(a.x - b.x, a.z - b.z);
    $('tape-info').textContent = `Distance ${ftIn(d)} (${d.toFixed(2)} ft); plan distance ${ftIn(dxz)}; height difference ${ftIn(Math.abs(a.y - b.y))}.`;
  }
  if (mode === 'plan') plan.draw();
}

// room-size check shown in the panel
function runChecks() {
  const out = [];
  for (const r of current.data.rooms) {
    if (!r.labeled_size) continue;
    const m = r.labeled_size.match(/(\d+)'(\d+)"\s*x\s*(\d+)'(\d+)"/); if (!m) continue;
    const lw = +m[1] + m[2] / 12, ld = +m[3] + m[4] / 12, b = roomBounds(r);
    const w = b.x1 - b.x0, d = b.y1 - b.y0;
    const err = Math.min(Math.max(Math.abs(w - lw), Math.abs(d - ld)), Math.max(Math.abs(w - ld), Math.abs(d - lw))) * 12;
    if (err > 3) out.push(`${r.name}: off by ${err.toFixed(1)} in`);
  }
  $('checks').textContent = out.length ? out.join('\n') : 'All labelled rooms within 3 in of the plan label.';
}

// ---------- startup from URL (used by the screenshot script)
function applyParams() {
  const m = params.get('mode'); setMode(m || 'walk');
  if (params.get('ui') === '0') { for (const id of ['panel', 'hint', 'status', 'help', 'hud', 'menu', 'touch', 'joy', 'joy-hint']) $(id).style.display = 'none'; }
  if (params.get('intro') === '1' && params.get('ui') !== '0') showIntro(); else $('intro').style.display = 'none'; // the card opens only from the About button
  if (params.get('roof') === '0') roofOn = false;
  if (params.get('furniture') === '0') furnitureOn = false;
  if (params.get('ceil') === '0') ceilOn = false;
  if (params.get('solid') === '0') solidWalls = false;
  if (params.get('upper') === '0') upperOn = false;
  if (params.get('ao') === '0') aoOn = false;
  if (params.get('quality')) setQuality(params.get('quality'));
  if (params.get('eye')) { cfg.eye_height = +params.get('eye'); $('eye').value = cfg.eye_height; $('eye-v').textContent = ftIn(cfg.eye_height); }
  if (params.get('hour')) $('hour').value = params.get('hour');
  if (params.get('month')) $('month').value = params.get('month');
  if (params.get('palette')) { $('palette').value = params.get('palette'); lib.setPalette(params.get('palette')); }
  applyToggles();
  if (params.get('cam') && params.get('look')) {
    const c = params.get('cam').split(',').map(Number), l = params.get('look').split(',').map(Number);
    if (mode === 'walk') { walk.pos.set(c[0], c[1], c[2]); walk.lookAt(l[0], l[2]); walk.pitch = Math.atan2(l[1] - c[1], Math.hypot(l[0] - c[0], l[2] - c[2])); walk.apply(); }
    else { camera.position.set(c[0], c[1], c[2]); orbit.target.set(l[0], l[1], l[2]); orbit.update(); }
  }
  if (params.get('room')) goToRoom(params.get('room'), +(params.get('corner') || 0));
  if (params.get('plan_level')) { plan.level = +params.get('plan_level'); plan.draw(); }
  if (params.get('fov')) { camera.fov = +params.get('fov'); camera.updateProjectionMatrix(); $('fov').value = camera.fov; $('fov-v').textContent = Math.round(camera.fov) + '°'; }
  if (params.get('elev')) {
    // orthographic-style elevation: far camera with a narrow field of view
    const d = current.data.overall, cx = d.w / 2, cz = d.d / 2, dist = 320;
    const dirs = { front: [0, 1], rear: [0, -1], left: [-1, 0], right: [1, 0] };
    const [dx, dz] = dirs[params.get('elev')];
    scene.fog = null;
    camera.position.set(cx + dx * dist, 14, cz + dz * dist); camera.fov = 17; camera.updateProjectionMatrix();
    orbit.target.set(cx, 5, cz); orbit.update();
  }
}

// ---------- loop
let last = performance.now(), frames = 0;
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  walk.update(dt);
  // doors open as the walker approaches
  const p = walk.pos;
  for (const d of current.built.doors) {
    const near = mode === 'walk' && d.world.distanceTo(new THREE.Vector3(p.x, p.y - cfg.eye_height, p.z)) < (d.range || 5);
    if (d.kind === 'swing') { const target = near ? d.openAngle : 0; d.angle += (target - d.angle) * Math.min(1, dt * 4); d.pivot.rotation.y = d.angle; }
    else if (d.kind === 'lift') { const target = near ? 1 : 0; d.t += (target - d.t) * Math.min(1, dt * 1.5); d.mesh.position.y = d.home + d.lift * d.t; d.collider.open = d.t > 0.8; }
    else { const target = near ? 1 : 0; d.t += (target - d.t) * Math.min(1, dt * 4); d.mesh.position.x = d.home + d.slideDist * d.t; }
  }
  if (mode !== 'plan') { if (aoOn) composer.render(); else renderer.render(scene, camera); }
  if (params.get('ui') !== '0') $('hud').style.display = mode === 'walk' ? 'block' : 'none';
  if (mode === 'walk') {
    const lvl = walkLevel();
    const r = roomAt(current.data, p.x, p.z, 0.05, lvl);
    const nice = r ? r.name.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).replace('Master', 'Primary') : 'Outside';
    const q = r && r.rects[0]; const sz = r ? (() => { const x0 = Math.min(...r.rects.map(q => q.x)), x1 = Math.max(...r.rects.map(q => q.x + q.w)), y0 = Math.min(...r.rects.map(q => q.y)), y1 = Math.max(...r.rects.map(q => q.y + q.d)); return `${ftIn(x1 - x0)} × ${ftIn(y1 - y0)} · ${Math.round(r.area_sqft || (x1 - x0) * (y1 - y0))} sf`; })() : (current.label);
    $('hud').innerHTML = `${nice}<small>${sz}</small>`;
    $('status').textContent = `${current.label} · ${r ? r.name.replace(/_/g, ' ') : 'outside'}${lvl > 0 ? ' · upstairs' : ''}${params.get('debug') ? ` · x ${p.x.toFixed(1)} ft, y ${p.z.toFixed(1)} ft, eye ${p.y.toFixed(1)} ft` : ''}${walk.flying ? ' · flying' : ''} · ${fpsAcc.text} · ${quality}`;
    plan.marker = [p.x, p.z, walk.yaw];
  } else $('status').textContent = `${current.label} · ${mode} · ${fpsAcc.text} · ${quality}`;
  frames++; if (frames === 5) window.__ready = true;
  fpsAcc.n++; if (now - fpsAcc.t > 1000) { const fps = fpsAcc.n * 1000 / (now - fpsAcc.t); fpsAcc.n = 0; fpsAcc.t = now; $('fps').textContent = fps.toFixed(0) + ' fps'; fpsAcc.text = fps.toFixed(0) + ' fps';
    if (autoQuality && document.visibilityState === 'visible' && now > 4000) { if (fps < 20 && quality !== 'low') { setQuality(quality === 'high' ? 'medium' : 'low'); $('fps').textContent += ' (lowered)'; } } }
}
const fpsAcc = { n: 0, t: performance.now(), text: '' };
function renderIfNeeded() { if (mode !== 'plan') { if (aoOn) composer.render(); else renderer.render(scene, camera); } }

document.title = cfg.title + ' — house model'; $('panel-title').textContent = cfg.title;
resize(); setScheme(current.id); updateSun();
setQuality('low'); // the page starts at low quality on every device; the Quality menu raises it
// default walk start: on the front lawn, facing the house and its front door
function goStart() { walk.setPose(37, 93, 0); walk.lookAt(40, 22); walk.pitch = Math.atan2(5.5 - walk.pos.y, 70); walk.apply(); }
goStart();
applyParams();
$('loading').style.display = 'none';
window.app = { scene, camera, renderer, walk, orbit, plan, schemes, cfg, lib, setMode, setScheme, goToRoom, get current() { return current; } };
// ?fitcheck=1: after the models load, list every staged item whose rendered model leaves its footprint (for scripts/check_fit.py)
if (params.get('fitcheck')) setTimeout(() => {
  const out = [];
  current.built.group.traverse(o => {
    const it = o.userData && o.userData.item; if (!it || /rug|mat|picture/.test(it.type)) return;
    const b = new THREE.Box3().setFromObject(o);
    const r = (it.rot || 0) * Math.PI / 180, cw = Math.abs(Math.cos(r)), sw = Math.abs(Math.sin(r));
    const cx = it.x + it.w / 2, cz = it.y + it.d / 2, hw = (it.w * cw + it.d * sw) / 2, hd = (it.w * sw + it.d * cw) / 2;
    const over = Math.max(cx - hw - b.min.x, b.max.x - (cx + hw), cz - hd - b.min.z, b.max.z - (cz + hd));
    if (over > 0.25) out.push(`${it.room}/${it.type}@(${it.x},${it.y}) leaves its footprint by ${over.toFixed(2)} ft; box x ${b.min.x.toFixed(2)}..${b.max.x.toFixed(2)} z ${b.min.z.toFixed(2)}..${b.max.z.toFixed(2)}`);
  });
  const pre = document.createElement('pre'); pre.id = 'fitcheck'; pre.textContent = 'FITCHECK ' + out.length + '\n' + out.join('\n'); document.body.appendChild(pre);
}, 5000);
requestAnimationFrame(animate);

// update check: version.json is rewritten on every publish; when it changes, a green button offers a reload
(async () => {
  const get = async () => { try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); return r.ok ? (await r.json()).version : null; } catch (e) { return null; } };
  const base = params.get('vbase') || await get(); if (!base) return; // ?vbase=x pretends the page was loaded at version x (for testing)
  const timer = setInterval(async () => { const v = await get(); if (v && v !== base) { clearInterval(timer); $('update').style.display = 'block'; } }, 10000);
  $('update').onclick = () => location.reload();
})();
