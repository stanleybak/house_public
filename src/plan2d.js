// 2D plan view drawn on a canvas: walls, openings, room labels with sizes, overall dimensions, furniture.
import { roomAt } from './builder.js?v=d8baf64';

export function ftIn(ft) {
  const neg = ft < 0; ft = Math.abs(ft);
  let f = Math.floor(ft), i = Math.round((ft - f) * 12);
  if (i === 12) { f += 1; i = 0; }
  return `${neg ? '-' : ''}${f}'${i}"`;
}

export class Plan2D {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.scale = 12; this.ox = 60; this.oy = 60; // px per ft, origin offset
    this.data = null; this.options = { furniture: true, dims: true }; this.level = 0;
    this.marker = null; this.measure = [];
    this._drag = null;
    canvas.addEventListener('mousedown', e => { this._drag = { x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy, moved: false }; });
    window.addEventListener('mousemove', e => { if (!this._drag) return; const dx = e.clientX - this._drag.x, dy = e.clientY - this._drag.y; if (Math.hypot(dx, dy) > 3) this._drag.moved = true; this.ox = this._drag.ox + dx; this.oy = this._drag.oy + dy; this.draw(); });
    window.addEventListener('mouseup', e => { if (this._drag && !this._drag.moved && this.onClick) this.onClick(this.toPlan(e.clientX, e.clientY)); this._drag = null; });
    // touch: one finger pans, two fingers pinch-zoom
    let tp = null;
    canvas.addEventListener('touchstart', e => { e.preventDefault(); const t = e.touches; tp = t.length === 2 ? { pinch: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), cx: (t[0].clientX + t[1].clientX) / 2, cy: (t[0].clientY + t[1].clientY) / 2, scale: this.scale, ox: this.ox, oy: this.oy } : { x: t[0].clientX, y: t[0].clientY, ox: this.ox, oy: this.oy }; }, { passive: false });
    canvas.addEventListener('touchmove', e => { e.preventDefault(); if (!tp) return; const t = e.touches;
      if (tp.pinch && t.length === 2) { const d = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), f = d / tp.pinch; const r = this.c.getBoundingClientRect(); const mx = tp.cx - r.left, my = tp.cy - r.top; this.scale = tp.scale * f; this.ox = mx - (mx - tp.ox) * f; this.oy = my - (my - tp.oy) * f; }
      else if (!tp.pinch) { this.ox = tp.ox + t[0].clientX - tp.x; this.oy = tp.oy + t[0].clientY - tp.y; }
      this.draw(); }, { passive: false });
    canvas.addEventListener('touchend', () => { tp = null; });
    canvas.addEventListener('wheel', e => { e.preventDefault(); const f = e.deltaY < 0 ? 1.15 : 1 / 1.15; const r = this.c.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top; this.ox = mx - (mx - this.ox) * f; this.oy = my - (my - this.oy) * f; this.scale *= f; this.draw(); }, { passive: false });
  }
  toPlan(cx, cy) { const r = this.c.getBoundingClientRect(); return [(cx - r.left - this.ox) / this.scale, (cy - r.top - this.oy) / this.scale]; }
  fit() {
    const W = this.c.width, H = this.c.height, d = this.data;
    this.scale = Math.min((W - 120) / d.overall.w, (H - 120) / d.overall.d);
    this.ox = (W - d.overall.w * this.scale) / 2; this.oy = (H - d.overall.d * this.scale) / 2;
  }
  draw() {
    const g = this.g, d0 = this.data; if (!d0) return;
    const L = this.level, onL = i => (i.level || 0) === L;
    const d = { ...d0, rooms: d0.rooms.filter(onL), walls: d0.walls.filter(onL), openings: d0.openings.filter(onL), fixtures: (d0.fixtures || []).filter(onL), furniture: (d0.furniture || []).filter(onL) };
    const W = this.c.width, H = this.c.height, s = this.scale;
    const X = x => this.ox + x * s, Y = y => this.oy + y * s;
    g.fillStyle = '#f7f6f2'; g.fillRect(0, 0, W, H);
    // rooms
    for (const r of d.rooms) {
      g.fillStyle = r.name === 'garage' ? '#e2e2de' : /bath|laundry/.test(r.name) ? '#e6eef3' : /closet/.test(r.name) ? '#efe9dc' : '#fbf3e3';
      for (const q of r.rects) g.fillRect(X(q.x), Y(q.y), q.w * s, q.d * s);
    }
    // furniture
    if (this.options.furniture && d.furniture) {
      g.strokeStyle = '#8a7b66'; g.fillStyle = 'rgba(160,140,110,0.25)'; g.lineWidth = 1;
      for (const f of d.furniture) {
        g.save(); g.translate(X(f.x + f.w / 2), Y(f.y + f.d / 2)); g.rotate(-(f.rot || 0) * Math.PI / 180);
        g.fillRect(-f.w * s / 2, -f.d * s / 2, f.w * s, f.d * s); g.strokeRect(-f.w * s / 2, -f.d * s / 2, f.w * s, f.d * s);
        g.restore();
      }
    }
    // fixtures (stairs drawn as treads with an arrow pointing up)
    for (const f of d.fixtures || []) {
      if (f.type === 'solar_panel') continue; // roof items stay off the floor plan
      if (f.type === 'beam') { g.save(); g.setLineDash([6, 4]); g.strokeStyle = '#777'; g.lineWidth = 1; g.strokeRect(X(f.x), Y(f.y), f.w * s, f.d * s); g.restore(); continue; }
      if (f.type === 'skylight') { g.save(); g.setLineDash([4, 3]); g.strokeStyle = '#5b8db8'; g.lineWidth = 1; g.strokeRect(X(f.x), Y(f.y), f.w * s, f.d * s); g.restore(); continue; }
      if (f.type === 'stair') {
        g.strokeStyle = '#333'; g.lineWidth = 1; g.strokeRect(X(f.x), Y(f.y), f.w * s, f.d * s);
        const up = f.up || '+y', ax = up[1] === 'x', flat = f.rise0 !== undefined && f.rise0 === f.rise1, n = flat ? 1 : Math.max(2, Math.round(((f.rise1 === undefined ? 1 : f.rise1) - (f.rise0 || 0)) * 15));
        for (let i = 1; i < n; i++) { g.beginPath(); if (ax) { const x = X(f.x + f.w * i / n); g.moveTo(x, Y(f.y)); g.lineTo(x, Y(f.y + f.d)); } else { const y = Y(f.y + f.d * i / n); g.moveTo(X(f.x), y); g.lineTo(X(f.x + f.w), y); } g.stroke(); }
        g.font = '10px sans-serif'; g.fillStyle = '#333'; g.textAlign = 'center'; if (!flat) g.fillText('UP', X(f.x + f.w / 2), Y(f.y + f.d / 2) + 4);
      } else { g.fillStyle = '#c9c4bb'; g.fillRect(X(f.x), Y(f.y), f.w * s, f.d * s); }
    }
    // walls
    g.fillStyle = '#222';
    for (const w of d.walls) g.fillRect(X(w.x), Y(w.y), w.w * s, w.d * s);
    // openings
    for (const o of d.openings) {
      const ax = o.wall_axis === 'x';
      g.fillStyle = '#f7f6f2'; g.fillRect(X(o.x), Y(o.y), o.w * s, o.d * s);
      g.strokeStyle = '#222'; g.lineWidth = 1;
      if (o.type === 'window') {
        g.strokeStyle = '#1b6aa5'; g.lineWidth = 1.5;
        const n = 3; for (let i = 0; i < n; i++) {
          g.beginPath();
          if (ax) { const y = Y(o.y + o.d * (i + 0.5) / n); g.moveTo(X(o.x), y); g.lineTo(X(o.x + o.w), y); }
          else { const x = X(o.x + o.w * (i + 0.5) / n); g.moveTo(x, Y(o.y)); g.lineTo(x, Y(o.y + o.d)); }
          g.stroke();
        }
      } else if (o.type === 'garage_door' || o.type === 'sliding_glass_door' || (o.note || '').includes('sliding') || (o.type === 'closet_door' && (ax ? o.w : o.d) > 3.6)) {
        g.strokeStyle = '#555'; g.lineWidth = 2; g.beginPath();
        if (ax) { g.moveTo(X(o.x), Y(o.y + o.d / 2)); g.lineTo(X(o.x + o.w), Y(o.y + o.d / 2)); }
        else { g.moveTo(X(o.x + o.w / 2), Y(o.y)); g.lineTo(X(o.x + o.w / 2), Y(o.y + o.d)); }
        g.stroke();
      } else if (o.type !== 'cased_opening') {
        // swing arc
        const wdt = ax ? o.w : o.d;
        g.strokeStyle = '#555'; g.lineWidth = 1; g.beginPath();
        // hinge end and swing side as the 3D builder resolved them (o._hinge, o._into), so plan and model agree
        const into = o._into || 1, lo = (o._hinge || (ax ? 'lo' : 'hi')) === 'lo';
        const mid = ax ? o.y + o.d / 2 : o.x + o.w / 2;
        const hx = ax ? (lo ? o.x : o.x + o.w) : mid, hy = ax ? mid : (lo ? o.y : o.y + o.d);       // hinge
        const cxx = ax ? (lo ? o.x + o.w : o.x) : mid, cyy = ax ? mid : (lo ? o.y + o.d : o.y);    // latch when closed
        const lx = ax ? hx : hx + into * wdt, ly = ax ? hy + into * wdt : hy;                      // leaf end when open
        const a0 = Math.atan2(Y(ly) - Y(hy), X(lx) - X(hx)), a1 = Math.atan2(Y(cyy) - Y(hy), X(cxx) - X(hx));
        const ccw = ((a1 - a0 + 2 * Math.PI) % (2 * Math.PI)) > Math.PI;
        g.moveTo(X(hx), Y(hy)); g.lineTo(X(lx), Y(ly)); g.arc(X(hx), Y(hy), wdt * s, a0, a1, ccw);
        g.stroke();
      }
    }
    // labels
    g.textAlign = 'center'; g.fillStyle = '#222';
    for (const r of d.rooms) {
      if (!r.rects.length) continue;
      const q = r.rects.reduce((a, b) => a.w * a.d >= b.w * b.d ? a : b);
      const bx0 = Math.min(...r.rects.map(q => q.x)), bx1 = Math.max(...r.rects.map(q => q.x + q.w));
      const by0 = Math.min(...r.rects.map(q => q.y)), by1 = Math.max(...r.rects.map(q => q.y + q.d));
      const cx = X(q.x + q.w / 2), cy = Y(q.y + q.d / 2);
      const small = q.w * s < 50 || q.d * s < 40;
      g.font = `${small ? 9 : 12}px sans-serif`; g.fillStyle = '#222';
      const name = r.name.replace(/_/g, ' ');
      if (small) { g.save(); g.translate(cx, cy); if (q.d > q.w) g.rotate(-Math.PI / 2); g.fillText(name, 0, 3); g.restore(); continue; }
      g.fillText(name, cx, cy - 6);
      g.font = '10px sans-serif'; g.fillStyle = '#555';
      g.fillText(`${ftIn(bx1 - bx0)} x ${ftIn(by1 - by0)}  ·  ${Math.round(r.area_sqft)} sf`, cx, cy + 8);
      if (r.labeled_size) g.fillText(`plan: ${r.labeled_size}`, cx, cy + 20);
    }
    // overall dimensions
    if (this.options.dims) {
      g.strokeStyle = '#a33'; g.fillStyle = '#a33'; g.lineWidth = 1; g.font = '11px sans-serif';
      const yb = Y(d.overall.d) + 24, xr = X(d.overall.w) + 24;
      g.beginPath(); g.moveTo(X(0), yb); g.lineTo(X(d.overall.w), yb); g.moveTo(X(0), yb - 6); g.lineTo(X(0), yb + 6); g.moveTo(X(d.overall.w), yb - 6); g.lineTo(X(d.overall.w), yb + 6); g.stroke();
      g.fillText(ftIn(d.overall.w), X(d.overall.w / 2), yb + 14);
      g.beginPath(); g.moveTo(xr, Y(0)); g.lineTo(xr, Y(d.overall.d)); g.moveTo(xr - 6, Y(0)); g.lineTo(xr + 6, Y(0)); g.moveTo(xr - 6, Y(d.overall.d)); g.lineTo(xr + 6, Y(d.overall.d)); g.stroke();
      g.save(); g.translate(xr + 14, Y(d.overall.d / 2)); g.rotate(Math.PI / 2); g.fillText(ftIn(d.overall.d), 0, 0); g.restore();
      g.textAlign = 'left'; g.fillStyle = '#666'; g.font = '11px sans-serif';
      g.fillText((L > 0 ? 'UPPER FLOOR · ' : 'GROUND FLOOR · ') + 'STREET (front)  ↓', X(0), yb + 32);
    }
    // walk marker
    if (this.marker) {
      const [mx, mz, yaw] = this.marker;
      g.fillStyle = '#d33'; g.beginPath(); g.arc(X(mx), Y(mz), 5, 0, 2 * Math.PI); g.fill();
      g.strokeStyle = '#d33'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(mx), Y(mz)); g.lineTo(X(mx - Math.sin(yaw) * 3), Y(mz - Math.cos(yaw) * 3)); g.stroke();
    }
    // tape measure
    if (this.measure.length) {
      g.strokeStyle = '#0a7'; g.fillStyle = '#0a7'; g.lineWidth = 2;
      for (const p of this.measure) { g.beginPath(); g.arc(X(p[0]), Y(p[1]), 4, 0, 2 * Math.PI); g.fill(); }
      if (this.measure.length === 2) {
        const [a, b] = this.measure; g.beginPath(); g.moveTo(X(a[0]), Y(a[1])); g.lineTo(X(b[0]), Y(b[1])); g.stroke();
        g.font = 'bold 12px sans-serif'; g.textAlign = 'center';
        g.fillText(ftIn(Math.hypot(b[0] - a[0], b[1] - a[1])), X((a[0] + b[0]) / 2), Y((a[1] + b[1]) / 2) - 8);
      }
    }
  }
}
