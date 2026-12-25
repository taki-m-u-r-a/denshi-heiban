/* 測量計算。座標系は平面直角座標（X=北, Y=東）、角度は内部では全てラジアン。 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const EARTH_R = 6370000, REFRACTION_K = 0.133;

  const norm = a => ((a % TAU) + TAU) % TAU;
  const normPi = a => { a = norm(a); return a > Math.PI ? a - TAU : a; };
  const azimuth = (a, b) => norm(Math.atan2(b.y - a.y, b.x - a.x));
  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

  /** ラジアン → "123-45-06" */
  function fmtDms(rad, signed) {
    let s = signed ? normPi(rad) : norm(rad), sign = '';
    if (s < 0) { sign = '-'; s = -s; }
    let t = Math.round(s * R2D * 3600);
    if (!signed) t %= 1296000;
    const p = n => String(n).padStart(2, '0');
    return sign + Math.floor(t / 3600) + '-' + p(Math.floor(t / 60) % 60) + '-' + p(t % 60);
  }

  /** 手入力の角度。"123-45-06" / "123.4506"(度.分秒) を受け付ける。不正なら NaN */
  function parseDms(str) {
    const s = String(str).trim();
    let m = /^(\d{1,3})[-°\s](\d{1,2})(?:[-'′\s](\d{1,2}(?:\.\d+)?)["″]?)?$/.exec(s);
    let d, mi, se;
    if (m) { d = +m[1]; mi = +m[2]; se = +(m[3] || 0); }
    else {
      m = /^(\d{1,3})(?:\.(\d*))?$/.exec(s);
      if (!m) return NaN;
      const f = (m[2] || '').padEnd(4, '0');
      d = +m[1]; mi = +f.slice(0, 2);
      se = +(f.slice(2, 4) + (f.length > 4 ? '.' + f.slice(4) : ''));
    }
    if (mi >= 60 || se >= 60 || d > 360) return NaN;
    return (d + mi / 60 + se / 3600) * D2R;
  }

  /** 望遠鏡「反」の観測値を「正」に直す */
  function toFace1(o) {
    return o.va > Math.PI ? { ha: norm(o.ha + Math.PI), va: TAU - o.va, sd: o.sd, face: 2 }
                          : { ha: norm(o.ha), va: o.va, sd: o.sd, face: 1 };
  }

  /** 斜距離・天頂角 → 水平距離・高低差（機械中心〜視準点） */
  function reduce(obs, opt) {
    opt = opt || {};
    const o = toFace1(obs), sd = o.sd + (opt.prismConst || 0);
    const hdGround = sd * Math.sin(o.va);
    let vd = sd * Math.cos(o.va);
    if (opt.curvature) vd += (1 - REFRACTION_K) * hdGround * hdGround / (2 * EARTH_R);
    return { ha: o.ha, hd: hdGround * (opt.scale || 1), vd, face: o.face };
  }

  /**
   * 放射観測。station:{x,y,z,ih,orient}
   * off: {fwd,right,up} 器械から見て奥・右・上を正とするオフセット
   */
  function polar(station, obs, th, opt, off) {
    const r = reduce(obs, opt), az = norm(r.ha + station.orient);
    const c = Math.cos(az), s = Math.sin(az), f = (off && off.fwd) || 0, q = (off && off.right) || 0;
    const hasZ = station.z != null;
    return {
      x: station.x + (r.hd + f) * c - q * s,
      y: station.y + (r.hd + f) * s + q * c,
      z: hasZ ? station.z + station.ih + r.vd - th + ((off && off.up) || 0) : null,
      az, hd: r.hd, face: r.face
    };
  }

  /** 既知点設置。後視との距離差・高低差も返す */
  function orientKnown(station, bs, obs, th, opt) {
    const r = reduce(obs, opt), hd = dist(station, bs);
    if (hd < 0.01) throw new Error('器械点と後視点が同じ位置です');
    const zc = station.z != null && bs.z != null
      ? station.z + station.ih + r.vd - th - bs.z : null;
    return { orient: norm(azimuth(station, bs) - r.ha), dHd: r.hd - hd, dZ: zc };
  }

  function solve3(A, b) {
    const M = A.map((r, i) => r.concat([b[i]]));
    for (let i = 0; i < 3; i++) {
      let p = i;
      for (let k = i + 1; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
      if (Math.abs(M[p][i]) < 1e-14) throw new Error('点の配置が悪く計算できません');
      [M[i], M[p]] = [M[p], M[i]];
      for (let k = 0; k < 3; k++) if (k !== i) {
        const f = M[k][i] / M[i][i];
        for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j];
      }
    }
    return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
  }

  /**
   * 後方交会（測距あり・2点以上）。角度と距離を重み付き最小二乗で解く。
   * shots:[{pt:{x,y,z}, obs, th}]
   */
  function resection(shots, ih, opt) {
    if (shots.length < 2) throw new Error('既知点を2点以上観測してください');
    const R = shots.map(s => Object.assign(reduce(s.obs, opt), { pt: s.pt, th: s.th }));
    // 初期値: 縮尺固定のヘルマート変換
    const n = R.length, L = R.map(r => ({ x: r.hd * Math.cos(r.ha), y: r.hd * Math.sin(r.ha) }));
    const mean = (a, k) => a.reduce((t, v) => t + v[k], 0) / n;
    const P = R.map(r => r.pt), lx = mean(L, 'x'), ly = mean(L, 'y'), px = mean(P, 'x'), py = mean(P, 'y');
    let sc = 0, ss = 0;
    for (let i = 0; i < n; i++) {
      const a = L[i].x - lx, b = L[i].y - ly, c = P[i].x - px, d = P[i].y - py;
      sc += a * c + b * d; ss += a * d - b * c;
    }
    if (Math.hypot(sc, ss) < 1e-6) throw new Error('観測した既知点どうしが近すぎます');
    let w = Math.atan2(ss, sc);
    let x = px - (lx * Math.cos(w) - ly * Math.sin(w)), y = py - (lx * Math.sin(w) + ly * Math.cos(w));
    for (let it = 0; it < 20; it++) {
      const N = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], u = [0, 0, 0];
      const add = (row, l, wt) => {
        for (let i = 0; i < 3; i++) { u[i] += wt * row[i] * l; for (let j = 0; j < 3; j++) N[i][j] += wt * row[i] * row[j]; }
      };
      for (const r of R) {
        const dx = r.pt.x - x, dy = r.pt.y - y, h = Math.hypot(dx, dy);
        if (h < 0.01) throw new Error('器械点が既知点と重なっています');
        const sd = 0.002 + 2e-6 * h, sa = 5 / 3600 * D2R + 0.001 / h; // 測距・測角（致心1mm含む）の標準偏差
        add([-dx / h, -dy / h, 0], r.hd - h, 1 / (sd * sd));
        add([dy / (h * h), -dx / (h * h), -1], normPi(r.ha + w - Math.atan2(dy, dx)), 1 / (sa * sa));
      }
      const d = solve3(N, u);
      x += d[0]; y += d[1]; w += d[2];
      if (Math.hypot(d[0], d[1]) < 1e-6 && Math.abs(d[2]) < 1e-9) break;
    }
    const zs = R.filter(r => r.pt.z != null).map(r => r.pt.z + r.th - r.vd - ih);
    const z = zs.length ? zs.reduce((a, b) => a + b, 0) / zs.length : null;
    const st = { x, y, z, ih, orient: norm(w) };
    let spread = 0;
    const residuals = R.map(r => {
      for (const q of R) spread = Math.max(spread, Math.abs(normPi(r.ha - q.ha)));
      const az = r.ha + w;
      return {
        dx: x + r.hd * Math.cos(az) - r.pt.x, dy: y + r.hd * Math.sin(az) - r.pt.y,
        dz: z != null && r.pt.z != null ? z + ih + r.vd - r.th - r.pt.z : null
      };
    });
    const max = Math.max.apply(null, residuals.map(v => Math.hypot(v.dx, v.dy)));
    return { station: st, residuals, max, weak: spread < 20 * D2R };
  }

  /** 測設。目標までの移動量を器械から見た 奥(+)/手前(-)・右(+)/左(-) で返す */
  function stakeDelta(station, cur, target) {
    const az = azimuth(station, target), dx = target.x - cur.x, dy = target.y - cur.y;
    return {
      fwd: dx * Math.cos(az) + dy * Math.sin(az), right: -dx * Math.sin(az) + dy * Math.cos(az),
      up: target.z != null && cur.z != null ? target.z - cur.z : null, dist: Math.hypot(dx, dy)
    };
  }

  /** 測線 a→b に対する追加距離と離れ（右が正） */
  function lineOffset(a, b, p) {
    const az = azimuth(a, b), dx = p.x - a.x, dy = p.y - a.y;
    return { along: dx * Math.cos(az) + dy * Math.sin(az), off: -dx * Math.sin(az) + dy * Math.cos(az), len: dist(a, b) };
  }

  function area(pts) {
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], o = pts[0];
      s += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
    }
    return Math.abs(s) / 2;
  }

  /** 平行四辺形の4点目（建物を3点で閉じる） */
  const fourth = (a, b, c) => ({ x: a.x + c.x - b.x, y: a.y + c.y - b.y, z: a.z != null && b.z != null && c.z != null ? a.z + c.z - b.z : null });

  /** Catmull-Rom 曲線を折れ線にする */
  function curve(pts, closed, div) {
    const n = pts.length;
    if (n < 3) return pts.slice();
    div = div || 8;
    const at = i => closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))], out = [];
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      for (let k = 0; k < div; k++) {
        const t = k / div, f = q => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t);
        out.push({ x: f('x'), y: f('y'), z: b.z });
      }
    }
    if (!closed) out.push(pts[n - 1]);
    return out;
  }

  const api = { TAU, D2R, R2D, norm, normPi, azimuth, dist, fmtDms, parseDms, toFace1, reduce, polar, orientKnown, resection, stakeDelta, lineOffset, area, fourth, curve };
  if (typeof module !== 'undefined') module.exports = api; else root.Survey = api;
})(this);
