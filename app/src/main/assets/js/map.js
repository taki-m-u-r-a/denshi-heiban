/* 図面の描画と指の操作（移動・拡大・点/線の選択） */
(function (root) {
  'use strict';
  const S = root.Survey;

  class MapView {
    constructor(cv, app) {
      this.cv = cv; this.g = cv.getContext('2d'); this.app = app;
      this.cx = 0; this.cy = 0; this.scale = 20; // px/m
      this.ptr = new Map(); this.moved = false;
      cv.addEventListener('pointerdown', e => this.down(e));
      cv.addEventListener('pointermove', e => this.move(e));
      cv.addEventListener('pointerup', e => this.up(e));
      cv.addEventListener('pointercancel', e => { this.ptr.delete(e.pointerId); this.moved = true; });
      cv.addEventListener('wheel', e => { e.preventDefault(); this.zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
      new ResizeObserver(() => this.resize()).observe(cv);
      this.resize();
    }
    resize() {
      const r = this.cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
      this.w = r.width; this.h = r.height; this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d);
      this.dpr = d; this.redraw();
    }
    sx(p) { return this.w / 2 + (p.y - this.cy) * this.scale; }
    sy(p) { return this.h / 2 - (p.x - this.cx) * this.scale; }
    world(px, py) { return { x: this.cx - (py - this.h / 2) / this.scale, y: this.cy + (px - this.w / 2) / this.scale }; }
    zoomAt(f, px, py) {
      const a = this.world(px, py);
      this.scale = Math.min(5000, Math.max(0.02, this.scale * f));
      const b = this.world(px, py); this.cx += a.x - b.x; this.cy += a.y - b.y; this.redraw();
    }
    fit(pts) {
      if (!pts.length) return;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2;
      this.scale = Math.min(200, Math.max(0.02, Math.min((this.w - 120) / Math.max(y1 - y0, 0.5), (this.h - 120) / Math.max(x1 - x0, 0.5))));
      this.redraw();
    }
    /** 観測した点が画面の外に出たときだけ追いかける */
    reveal(p) {
      const x = this.sx(p), y = this.sy(p);
      if (x < 40 || y < 40 || x > this.w - 40 || y > this.h - 40) { this.cx = p.x; this.cy = p.y; }
      this.redraw();
    }
    down(e) {
      this.cv.setPointerCapture(e.pointerId);
      if (!this.ptr.size) this.moved = false;
      this.ptr.set(e.pointerId, { x: e.offsetX, y: e.offsetY, x0: e.offsetX, y0: e.offsetY });
      if (this.ptr.size > 1) this.moved = true;
    }
    move(e) {
      const p = this.ptr.get(e.pointerId); if (!p) return;
      const nx = e.offsetX, ny = e.offsetY;
      if (!this.moved && Math.hypot(nx - p.x0, ny - p.y0) < 10) return;
      if (this.ptr.size === 1) {
        // 動かし始めの跳びを防ぐ
        if (this.moved) { this.cx += (ny - p.y) / this.scale; this.cy -= (nx - p.x) / this.scale; }
        this.moved = true; p.x = nx; p.y = ny; this.redraw();
      } else if (this.ptr.size === 2) {
        const o = [...this.ptr.entries()].find(k => k[0] !== e.pointerId)[1];
        const d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(nx - o.x, ny - o.y);
        const mx0 = (p.x + o.x) / 2, my0 = (p.y + o.y) / 2, mx = (nx + o.x) / 2, my = (ny + o.y) / 2;
        this.cx += (my - my0) / this.scale; this.cy -= (mx - mx0) / this.scale; p.x = nx; p.y = ny;
        if (d0 > 10) this.zoomAt(d1 / d0, mx, my); else this.redraw();
      }
    }
    up(e) {
      const had = this.ptr.delete(e.pointerId);
      if (had && !this.moved && !this.ptr.size) this.app.onTap(e.offsetX, e.offsetY);
    }
    hitPoint(px, py) {
      let best = null, bd = 24;
      for (const p of this.app.job.points) { const d = Math.hypot(this.sx(p) - px, this.sy(p) - py); if (d < bd) { bd = d; best = p; } }
      return best;
    }
    hitFeat(px, py) {
      let best = null, bd = 18;
      for (const f of this.app.job.feats) {
        if (!this.app.visible(f.code)) continue;
        const v = f.curve ? S.curve(f.pts, f.closed) : f.pts, n = v.length;
        if (n === 1) { const d = Math.hypot(this.sx(v[0]) - px, this.sy(v[0]) - py); if (d < bd) { bd = d; best = f; } continue; }
        for (let i = 0; i < (f.closed ? n : n - 1); i++) {
          const a = v[i], b = v[(i + 1) % n], ax = this.sx(a), ay = this.sy(a), dx = this.sx(b) - ax, dy = this.sy(b) - ay;
          const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
          const d = Math.hypot(ax + t * dx - px, ay + t * dy - py);
          if (d < bd) { bd = d; best = f; }
        }
      }
      return best;
    }
    redraw() { if (!this.pend) { this.pend = true; requestAnimationFrame(() => { this.pend = false; this.draw(); }); } }

    draw() {
      const g = this.g, app = this.app, job = app.job;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, this.w, this.h);
      this.grid();
      if (!job) return;
      const sel = app.sel;
      for (const f of job.feats) {
        if (!app.visible(f.code)) continue;
        const c = app.code(f.code), on = sel && sel.feat === f.id;
        if (f.type === 'text') {
          g.font = `${Math.max(9, (f.h || 0.5) * this.scale)}px sans-serif`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
          g.fillStyle = on ? '#e65100' : '#111'; g.fillText(f.text, this.sx(f.pts[0]), this.sy(f.pts[0])); continue;
        }
        if (f.type === 'point') { this.symbol(c, this.sx(f.pts[0]), this.sy(f.pts[0]), on); continue; }
        const v = f.curve ? S.curve(f.pts, f.closed) : f.pts;
        const path = () => { g.beginPath(); v.forEach((p, i) => i ? g.lineTo(this.sx(p), this.sy(p)) : g.moveTo(this.sx(p), this.sy(p))); if (f.closed) g.closePath(); };
        if (on || app.isOpen(f.id)) { path(); g.setLineDash([]); g.lineWidth = 9; g.strokeStyle = on ? 'rgba(255,152,0,.45)' : 'rgba(3,155,229,.22)'; g.stroke(); }
        path(); g.setLineDash(c.dash || []); g.lineWidth = 2; g.strokeStyle = c.color; g.stroke(); g.setLineDash([]);
      }
      this.points(job, sel);
      this.overlay();
    }
    points(job, sel) {
      const g = this.g, app = this.app, v = app.view; let labels = 0;
      g.textBaseline = 'middle'; g.textAlign = 'left';
      for (const p of job.points) {
        const x = this.sx(p), y = this.sy(p);
        if (x < -20 || y < -20 || x > this.w + 20 || y > this.h + 20) continue;
        const ctrl = p.kind === 'ctrl';
        if (!ctrl && p.code && !app.visible(p.code)) continue;
        if (sel && sel.point === p.id) { g.beginPath(); g.arc(x, y, 14, 0, 7); g.lineWidth = 4; g.strokeStyle = '#ff9800'; g.stroke(); }
        if (ctrl) { g.beginPath(); g.moveTo(x, y - 9); g.lineTo(x + 8, y + 5); g.lineTo(x - 8, y + 5); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#c62828'; g.stroke(); }
        g.beginPath(); g.arc(x, y, ctrl ? 1.6 : 2.6, 0, 7); g.fillStyle = ctrl ? '#c62828' : '#333'; g.fill();
        if ((ctrl || this.scale > 4) && labels++ < 600) {
          let ty = y - 9;
          const label = (s, col, font) => { g.font = font; g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeText(s, x + 11, ty); g.fillStyle = col; g.fillText(s, x + 11, ty); ty += 14; };
          if (v.names) label(p.name, ctrl ? '#b71c1c' : '#37474f', (ctrl ? 'bold ' : '') + '13px sans-serif');
          if (v.heights && p.z != null) label(p.z.toFixed(2), '#1565c0', '12px sans-serif');
        }
      }
    }
    symbol(c, x, y, on) {
      const g = this.g, r = 7; g.lineWidth = 2; g.strokeStyle = c.color; g.fillStyle = c.color;
      if (on) { g.beginPath(); g.arc(x, y, 15, 0, 7); g.fillStyle = 'rgba(255,152,0,.45)'; g.fill(); g.fillStyle = c.color; }
      const ring = q => { g.beginPath(); g.arc(x, y, q, 0, 7); g.stroke(); }, dot = q => { g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); };
      const seg = (...a) => { g.beginPath(); for (let i = 0; i < a.length; i += 4) { g.moveTo(x + a[i], y + a[i + 1]); g.lineTo(x + a[i + 2], y + a[i + 3]); } g.stroke(); };
      switch (c.sym) {
        case 'pole': ring(5); seg(-10, 0, -5, 0, 5, 0, 10, 0); break;
        case 'star': seg(-r, 0, r, 0, 0, -r, 0, r, -5, -5, 5, 5, -5, 5, 5, -5); break;
        case 'ring': ring(r); break;
        case 'ringdot': ring(r); dot(3); break;
        case 'sq': g.strokeRect(x - 6, y - 6, 12, 12); break;
        case 'sqx': g.strokeRect(x - 6, y - 6, 12, 12); seg(-6, -6, 6, 6, -6, 6, 6, -6); break;
        case 'tri': g.beginPath(); g.moveTo(x, y + 7); g.lineTo(x + 7, y - 6); g.lineTo(x - 7, y - 6); g.closePath(); g.stroke(); break;
        case 'tree': ring(r); seg(0, -3, 0, 5, -4, 1, 0, 5, 4, 1, 0, 5); break;
        case 'dot': dot(3.5); break;
        default: seg(-6, 0, 6, 0, 0, -6, 0, 6);
      }
    }
    grid() {
      const g = this.g, step = niceStep(70 / this.scale), a = this.world(0, 0), b = this.world(this.w, this.h);
      g.lineWidth = 1; g.strokeStyle = '#e8edf0'; g.beginPath();
      for (let y = Math.ceil(a.y / step) * step; y <= b.y; y += step) { const s = this.sx({ x: 0, y }); g.moveTo(s, 0); g.lineTo(s, this.h); }
      for (let x = Math.ceil(b.x / step) * step; x <= a.x; x += step) { const s = this.sy({ x, y: 0 }); g.moveTo(0, s); g.lineTo(this.w, s); }
      g.stroke();
      const L = niceStep(100 / this.scale), x0 = 16, y0 = this.h - 18, px = L * this.scale;
      g.strokeStyle = '#263238'; g.fillStyle = '#263238'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y0 - 6); g.lineTo(x0, y0); g.lineTo(x0 + px, y0); g.lineTo(x0 + px, y0 - 6); g.stroke();
      g.font = '13px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText(L >= 1 ? L + ' m' : Math.round(L * 100) + ' cm', x0 + px / 2, y0 - 3);
    }
    overlay() {
      const g = this.g, app = this.app, st = app.job.station;
      const link = (a, b, col) => { g.beginPath(); g.moveTo(this.sx(a), this.sy(a)); g.lineTo(this.sx(b), this.sy(b)); g.setLineDash([6, 6]); g.lineWidth = 1.5; g.strokeStyle = col; g.stroke(); g.setLineDash([]); };
      if (st) {
        const x = this.sx(st), y = this.sy(st);
        g.lineWidth = 3; g.strokeStyle = '#00695c'; g.beginPath(); g.arc(x, y, 12, 0, 7); g.moveTo(x - 17, y); g.lineTo(x + 17, y); g.moveTo(x, y - 17); g.lineTo(x, y + 17); g.stroke();
        if (app.live) link(st, app.live, '#00897b');
      }
      if (app.stake && app.stake.b) link(app.stake.a, app.stake.b, '#ad1457');
      if (app.stake && app.stake.target) {
        const x = this.sx(app.stake.target), y = this.sy(app.stake.target);
        g.lineWidth = 3; g.strokeStyle = '#ad1457'; g.beginPath(); g.arc(x, y, 16, 0, 7); g.moveTo(x - 22, y); g.lineTo(x - 8, y); g.moveTo(x + 8, y); g.lineTo(x + 22, y); g.moveTo(x, y - 22); g.lineTo(x, y - 8); g.moveTo(x, y + 8); g.lineTo(x, y + 22); g.stroke();
        if (app.live) link(app.live, app.stake.target, '#ad1457');
      }
      if (app.live) { const x = this.sx(app.live), y = this.sy(app.live); g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = 'rgba(0,150,136,.85)'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); }
      if (app.simTarget) { const x = this.sx(app.simTarget), y = this.sy(app.simTarget); g.lineWidth = 2; g.strokeStyle = '#ff6f00'; g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 9, y); g.lineTo(x, y + 12); g.lineTo(x - 9, y); g.closePath(); g.stroke(); }
      if (app.measure.length) {
        g.beginPath(); app.measure.forEach((p, i) => i ? g.lineTo(this.sx(p), this.sy(p)) : g.moveTo(this.sx(p), this.sy(p))); g.lineWidth = 3; g.strokeStyle = '#6a1b9a'; g.stroke();
        app.measure.forEach(p => { g.beginPath(); g.arc(this.sx(p), this.sy(p), 5, 0, 7); g.fillStyle = '#6a1b9a'; g.fill(); });
      }
    }
  }
  function niceStep(v) { const e = Math.pow(10, Math.floor(Math.log10(v))), m = v / e; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e; }
  root.MapView = MapView;
})(this);
