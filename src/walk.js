// First-person controls, Minecraft style: WASD to move, mouse to look, Space to jump, double-tap Space to
// toggle flying (Space up, Shift down). Walls are passable unless `solidWalls` is on; the floor never is.
import * as THREE from './vendor/three.module.js?v=2573777';

const GRAVITY = 30, JUMP_V = 9.5, WALK = 12, SPRINT = 20, FLY = 24, FLY_V = 12;

export class WalkControls {
  constructor(camera, dom, cfg, floorAt) {
    this.camera = camera; this.dom = dom; this.cfg = cfg;
    this.floorAt = floorAt || (() => 0); // (x, z) -> floor height in world feet
    this.yaw = 0; this.pitch = 0; this.enabled = false;
    this.keys = {}; this.flying = false; this.vy = 0; this.onGround = true; this.lastSpace = 0; this.lastW = 0; this.sprint = false;
    this.colliders = []; this.colliderFilter = () => true; this.solidWalls = false;
    this.pos = new THREE.Vector3(55, cfg.eye_height, 12);
    this.radius = cfg.player_radius;
    dom.tabIndex = 0;
    this._onMove = (e) => { if (document.pointerLockElement !== dom) return; this.look(e.movementX, e.movementY, 0.0025); };
    const keyTargets = /INPUT|SELECT|TEXTAREA/;
    this._onKey = (e) => {
      if (keyTargets.test(e.target.tagName)) return;
      const down = e.type === 'keydown';
      this.keys[e.code] = down;
      if (this.enabled && /Space|Arrow|KeyW|KeyA|KeyS|KeyD|ShiftLeft|ShiftRight/.test(e.code)) e.preventDefault();
      // a tap (key down and up within one frame) still moves a little, so tapping works too
      if (down && this.enabled && !e.repeat) {
        const tap = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] }[e.code];
        if (tap) { const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw); this.move((tap[0] * cos + tap[1] * sin) * 0.5, 0); this.move(0, (-tap[0] * sin + tap[1] * cos) * 0.5); }
      }
      // double-tap W (or up arrow) to sprint until the key is released
      if ((e.code === 'KeyW' || e.code === 'ArrowUp') && this.enabled) {
        if (down && !e.repeat) { const now = performance.now(); if (now - this.lastW < 300) this.sprint = true; this.lastW = now; }
        if (!down) this.sprint = false;
      }
      if (down && e.code === 'Space' && this.enabled && !e.repeat) {
        const now = performance.now();
        if (now - this.lastSpace < 300) { this.flying = !this.flying; this.vy = 0; this.lastSpace = 0; }
        else { this.lastSpace = now; if (!this.flying && this.onGround) { this.vy = JUMP_V; this.onGround = false; } }
      }
    };
    window.addEventListener('keydown', this._onKey); window.addEventListener('keyup', this._onKey);
    window.addEventListener('blur', () => { this.keys = {}; });
    dom.addEventListener('mousedown', e => { if (!this.enabled) return; dom.focus(); this._drag = { x: e.clientX, y: e.clientY }; });
    dom.addEventListener('click', () => {
      if (!this.enabled || document.pointerLockElement === dom || this.lockRefused) return;
      try { const p = dom.requestPointerLock(); if (p && p.catch) p.catch(() => { this.lockRefused = true; }); } catch (e) { this.lockRefused = true; }
    });
    document.addEventListener('mousemove', e => {
      if (document.pointerLockElement === dom) { this.look(e.movementX, e.movementY, 0.0025); return; }
      if (!this._drag || !this.enabled) return;
      this.look(e.clientX - this._drag.x, e.clientY - this._drag.y, 0.005); this._drag = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('mouseup', () => { this._drag = null; });
    // touch: a drag starting in the lower-left corner is the movement joystick; a drag anywhere else looks around
    this.touchMove = { x: 0, z: 0 }; this._joy = null; this._lookTouch = null;
    this.joyZone = (x, y) => x < Math.min(220, window.innerWidth * 0.4) && y > window.innerHeight - Math.min(260, window.innerHeight * 0.45);
    dom.addEventListener('touchstart', e => {
      if (!this.enabled) return;
      for (const t of e.changedTouches) {
        if (!this._joy && this.joyZone(t.clientX, t.clientY)) { this._joy = { id: t.identifier, x: t.clientX, y: t.clientY }; if (this.onJoy) this.onJoy(t.clientX, t.clientY, 0, 0, true); }
        else if (!this._lookTouch) this._lookTouch = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
      e.preventDefault();
    }, { passive: false });
    dom.addEventListener('touchmove', e => {
      if (!this.enabled) return;
      for (const t of e.changedTouches) {
        if (this._joy && t.identifier === this._joy.id) {
          const dx = (t.clientX - this._joy.x) / 60, dy = (t.clientY - this._joy.y) / 60;
          const len = Math.hypot(dx, dy) || 1, k = Math.min(1, len);
          this.touchMove = { x: dx / len * k, z: dy / len * k };
          if (this.onJoy) this.onJoy(this._joy.x, this._joy.y, dx / len * k, dy / len * k, true);
        } else if (this._lookTouch && t.identifier === this._lookTouch.id) {
          this.look(t.clientX - this._lookTouch.x, t.clientY - this._lookTouch.y, 0.006); this._lookTouch.x = t.clientX; this._lookTouch.y = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const endTouch = e => { for (const t of e.changedTouches) { if (this._joy && t.identifier === this._joy.id) { this._joy = null; this.touchMove = { x: 0, z: 0 }; if (this.onJoy) this.onJoy(0, 0, 0, 0, false); } if (this._lookTouch && t.identifier === this._lookTouch.id) this._lookTouch = null; } };
    dom.addEventListener('touchend', endTouch); dom.addEventListener('touchcancel', endTouch);
  }
  jump() { if (!this.flying && this.onGround) { this.vy = JUMP_V; this.onGround = false; } }
  toggleFly() { this.flying = !this.flying; this.vy = 0; }
  look(dx, dy, k) { this.yaw -= dx * k; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * k)); }
  floorY() { return this.floorAt(this.pos.x, this.pos.z, this.pos.y - this.cfg.eye_height) + this.cfg.eye_height; }
  setPose(x, z, yawDeg, pitchDeg = 0, level = 0) { this.pos.set(x, level * (this.cfg.floor_to_floor || 9.25) + this.cfg.eye_height, z); this.pos.y = this.floorY(); this.yaw = yawDeg * Math.PI / 180; this.pitch = pitchDeg * Math.PI / 180; this.vy = 0; this.apply(); }
  lookAt(x, z) { this.yaw = Math.atan2(-(x - this.pos.x), -(z - this.pos.z)); this.apply(); }
  apply() {
    this.camera.position.copy(this.pos);
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
  }
  update(dt) {
    if (!this.enabled) return;
    const k = this.keys;
    let fx = 0, fz = 0;
    if (k.KeyW || k.ArrowUp) fz -= 1; if (k.KeyS || k.ArrowDown) fz += 1;
    if (k.KeyA || k.ArrowLeft) fx -= 1; if (k.KeyD || k.ArrowRight) fx += 1;
    if (k.KeyQ) this.yaw += 1.5 * dt; if (k.KeyE) this.yaw -= 1.5 * dt;
    if (this.touchMove.x || this.touchMove.z) { fx += this.touchMove.x; fz += this.touchMove.z; }
    const shift = k.ShiftLeft || k.ShiftRight;
    const fast = shift || this.sprint;
    const speed = this.flying ? (fast ? FLY * 1.8 : FLY) : (fast ? SPRINT : WALK);
    if (fx || fz) {
      const len = Math.hypot(fx, fz); fx /= len; fz /= len;
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      this.move((fx * cos + fz * sin) * speed * dt, 0); this.move(0, (-fx * sin + fz * cos) * speed * dt);
    }
    const floor = this.floorY();
    if (this.flying) {
      if (k.Space || this.touchUp) this.pos.y += FLY_V * dt;
      if (shift || this.touchDown) this.pos.y -= FLY_V * dt;
      if (this.pos.y < floor) this.pos.y = floor;
      this.onGround = this.pos.y <= floor + 1e-3;
    } else {
      this.vy -= GRAVITY * dt; this.pos.y += this.vy * dt;
      if (this.pos.y <= floor) { this.pos.y = floor; this.vy = 0; this.onGround = true; } else this.onGround = false;
    }
    this.apply();
  }
  move(dx, dz) {
    const nx = this.pos.x + dx, nz = this.pos.z + dz, r = this.radius;
    if (this.solidWalls) for (const c of this.colliders) {
      if (c.open || !this.colliderFilter(c)) continue;
      if (nx + r > c.x0 && nx - r < c.x1 && nz + r > c.z0 && nz - r < c.z1) return;
    }
    this.pos.x = nx; this.pos.z = nz;
  }
}
