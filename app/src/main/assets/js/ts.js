/*
 * トータルステーション接続。全ドライバ共通のインターフェース:
 *   caps {measure, aim, turn}, connect(), disconnect(), measure() → Promise<観測値>
 *   観測値は {ha, va, sd}（ラジアン・m）または {x, y, z}（座標受信時）
 *
 * Trimble Sシリーズ本体を直接制御する通信仕様は公開されていないため、ここには含めていない。
 * 正式な仕様または Trimble Precision SDK を入手したら、同じ形のドライバを1つ追加する。
 */
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' ? require('./survey.js') : root.Survey;

  const ANGLE = {
    dms: v => S.parseDms(v), deg: v => Number(v) * S.D2R,
    gon: v => Number(v) * Math.PI / 200, mil: v => Number(v) * Math.PI / 3200
  };

  /**
   * Trimble Access「データ出力」の1行を読む。
   * format: 'gdm'  … ラベル番号=値（7=水平角 8=鉛直角 9=斜距離 37=N 38=E 39=標高）
   *         'hzv'  … "SD 2.76 Hz 253.49 V1 83.47"
   *         'gga'  … 疑似NMEA GGA（N,E,標高）
   * 必要な項目がそろわない行は null
   */
  function parseLine(line, format, unit) {
    const ang = ANGLE[unit] || ANGLE.dms;
    const polar = (ha, va, sd) => {
      if (ha === undefined || va === undefined || sd === undefined) return null;
      const o = { ha: ang(ha), va: ang(va), sd: Number(sd) };
      return isFinite(o.ha) && isFinite(o.va) && o.va > 0 && o.va < S.TAU && isFinite(o.sd) && o.sd > 0 ? o : null;
    };
    if (format === 'gdm') {
      const f = {}, re = /(?:^|[\s,;])(\d{1,3})=\s*(-?\d+(?:\.\d+)?)/g;
      let m; while ((m = re.exec(line))) f[m[1]] = m[2];
      const p = polar(f[7], f[8], f[9]);
      if (p) return p;
      const x = Number(f[37]), y = Number(f[38]);
      // 器械設置前は 0,0,0 が出力される
      if (isFinite(x) && isFinite(y) && (x !== 0 || y !== 0)) return { x, y, z: f[39] === undefined ? null : Number(f[39]) };
      return null;
    }
    if (format === 'hzv') {
      const m = /SD\s*(-?[\d.]+)\s+Hz\s*(-?[\d.]+)\s+V1\s*(-?[\d.]+)/i.exec(line);
      return m ? polar(m[2], m[3], m[1]) : null;
    }
    if (format === 'gga') {
      const i = line.indexOf('$');
      const m = /^\$(..GGA,[^*]*)\*([0-9A-Fa-f]{2})/.exec(i >= 0 ? line.slice(i) : '');
      if (!m) return null;
      let ck = 0; for (const c of m[1]) ck ^= c.charCodeAt(0);
      if (ck !== parseInt(m[2], 16)) return null;
      const c = m[1].split(',');
      if (c[3] !== 'N' || c[5] !== 'E' || !c[2] || !c[4]) return null;
      const x = Number(c[2]), y = Number(c[4]);
      return isFinite(x) && isFinite(y) ? { x, y, z: c[9] ? Number(c[9]) : null } : null;
    }
    return null;
  }

  class LineBuffer {
    constructor() { this.b = ''; }
    /** 受信文字列を足し、完結した行だけ返す */
    push(s) {
      this.b += s;
      const a = this.b.split(/[\r\n\x03\x04]+/);
      this.b = a.pop().slice(-4096);
      return a.filter(l => l.trim());
    }
  }

  /** 受信型。「観測」を押した後に届いた最初の有効な値を採用し、古い値は使わない */
  class ReceiveDriver {
    constructor(port, cfg) {
      this.port = port; this.cfg = cfg; this.caps = { measure: true };
      this.buf = new LineBuffer(); this.wait = null;
    }
    connect() { this.port.open(this.cfg.address); }
    disconnect() { this.cancel('切断しました'); this.port.close(); }
    onData(s) {
      for (const line of this.buf.push(s)) {
        const v = parseLine(line, this.cfg.format, this.cfg.unit);
        if (!v) continue;
        if (this.onReading) this.onReading(v);
        if (this.wait) { const w = this.wait; this.wait = null; clearTimeout(w.t); w.ok(v); }
      }
    }
    measure() {
      this.cancel('観測をやり直しました');
      return new Promise((ok, ng) => {
        this.wait = { ok, ng, t: setTimeout(() => this.cancel('TSから観測値が届きません。データ出力の画面と形式の設定を確認してください'), this.cfg.timeout || 10000) };
      });
    }
    cancel(msg) { if (this.wait) { const w = this.wait; this.wait = null; clearTimeout(w.t); w.ng(new Error(msg)); } }
  }

  /** 練習用の模擬TS。真の器械位置・方向を隠し持ち、誤差付きの観測値を返す */
  class SimDriver {
    constructor(opt) {
      opt = opt || {};
      this.caps = { measure: true, aim: true, turn: true };
      this.pos = null; this.rot = opt.rot == null ? 1.2345 : opt.rot; this.ih = 1.5; this.noise = opt.noise == null ? 1 : opt.noise;
      this.target = null; this.delay = opt.delay == null ? 350 : opt.delay;
    }
    connect() { if (this.onState) this.onState('connected', '模擬TS'); }
    disconnect() { if (this.onState) this.onState('disconnected', ''); }
    place(p, ih) { this.pos = { x: p.x, y: p.y, z: p.z || 0 }; this.ih = ih; }
    aim(p, th) { this.target = { x: p.x, y: p.y, z: p.z == null ? this.pos ? this.pos.z : 0 : p.z, th: th || 0 }; }
    read() {
      if (!this.pos || !this.target) throw new Error('模擬TSの器械点か目標が未設定です');
      const g = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.4 * this.noise;
      const dz = this.target.z + this.target.th - this.pos.z - this.ih, hd = S.dist(this.pos, this.target);
      if (hd < 0.3) throw new Error('器械に近すぎて測距できません');
      return {
        ha: S.norm(S.azimuth(this.pos, this.target) - this.rot + g() * 3 / 3600 * S.D2R),
        va: Math.atan2(hd, dz) + g() * 3 / 3600 * S.D2R, sd: Math.hypot(hd, dz) + g() * 0.0015
      };
    }
    measure() {
      return new Promise((ok, ng) => setTimeout(() => { try { const v = this.read(); if (this.onReading) this.onReading(v); ok(v); } catch (e) { ng(e); } }, this.delay));
    }
  }

  const api = { parseLine, LineBuffer, ReceiveDriver, SimDriver };
  if (typeof module !== 'undefined') module.exports = api; else root.TS = api;
})(this);
