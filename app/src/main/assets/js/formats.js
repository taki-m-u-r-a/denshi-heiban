/* 入出力: SIMA座標 / CSV / DXF(R12) / 観測手簿。文字コードは Shift_JIS */
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' ? require('./survey.js') : root.Survey;

  let table = null;
  function sjisTable() {
    if (table) return table;
    table = new Map();
    const dec = new TextDecoder('shift_jis'), b = new Uint8Array(2);
    for (let i = 0xA1; i <= 0xDF; i++) table.set(dec.decode(new Uint8Array([i])), [i]);
    for (let h = 0x81; h <= 0xFC; h++) {
      if (h > 0x9F && h < 0xE0) continue;
      for (let l = 0x40; l <= 0xFC; l++) {
        if (l === 0x7F) continue;
        b[0] = h; b[1] = l;
        const c = dec.decode(b);
        if (c.length === 1 && c !== '\uFFFD' && !table.has(c)) table.set(c, [h, l]);
      }
    }
    // OSやIMEで揺れる記号
    [['〜', '～'], ['−', '－'], ['‖', '∥'], ['—', '―']].forEach(p => { if (!table.has(p[0]) && table.has(p[1])) table.set(p[0], table.get(p[1])); });
    return table;
  }
  function encodeSjis(str) {
    const t = sjisTable(), out = [];
    for (const c of str) {
      const code = c.codePointAt(0);
      if (code < 0x80) out.push(code);
      else { const v = t.get(c); if (v) out.push.apply(out, v); else out.push(0x3F); }
    }
    return new Uint8Array(out);
  }
  /** UTF-8 として正しければ UTF-8、そうでなければ Shift_JIS */
  function decodeText(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
    catch (e) { return new TextDecoder('shift_jis').decode(bytes); }
  }

  const num = v => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : Number(s); };
  const okXY = (x, y) => x !== null && y !== null && isFinite(x) && isFinite(y);
  const clean = s => String(s == null ? '' : s).replace(/[,\r\n]/g, ' ');
  const f3 = v => v == null ? '' : v.toFixed(3);

  function parseSima(text) {
    const pts = []; let skipped = 0;
    for (const line of text.split(/\r\n|\r|\n/)) {
      const c = line.split(',');
      if (c[0].trim() !== 'A01') continue;
      const x = num(c[3]), y = num(c[4]), z = num(c[5]);
      if (okXY(x, y)) pts.push({ no: (c[1] || '').trim(), name: (c[2] || '').trim(), x, y, z: z !== null && isFinite(z) ? z : null });
      else skipped++;
    }
    return { pts, skipped };
  }
  function writeSima(job) {
    const o = ['G00,01,' + clean(job.name) + ',', 'Z00,座標データ,', 'A00,'];
    job.points.forEach((p, i) => o.push(['A01', i + 1, clean(p.name), f3(p.x), f3(p.y), f3(p.z), ''].join(',')));
    o.push('A99,');
    return o.join('\r\n') + '\r\n';
  }

  /** CSV: 点名,X,Y[,Z] または 点番,点名,X,Y[,Z]。見出し行は読み飛ばす */
  function parseCsv(text) {
    const pts = []; let skipped = 0;
    for (const line of text.split(/\r\n|\r|\n/)) {
      if (!line.trim()) continue;
      const c = line.split(/[,\t]/).map(s => s.trim().replace(/^"(.*)"$/, '$1'));
      // 点番が付くのは、2列目が数値でない場合か、5列目まで数値が続く場合
      const isNum = v => { const n = num(v); return n !== null && isFinite(n); };
      const numbered = c.length >= 4 && (!isNum(c[1]) || isNum(c[4]));
      const k = numbered ? 1 : 0;
      const x = num(c[k + 1]), y = num(c[k + 2]), z = num(c[k + 3]);
      if (okXY(x, y)) pts.push({ no: k ? c[0] : '', name: c[k], x, y, z: z !== null && isFinite(z) ? z : null });
      else skipped++;
    }
    return { pts, skipped };
  }
  function writeCsv(job, codeName) {
    const o = ['点名,X,Y,Z,種別,属性'];
    job.points.forEach(p => o.push([clean(p.name), f3(p.x), f3(p.y), f3(p.z), p.kind === 'ctrl' ? '基準点' : '観測点', clean(codeName(p.code))].join(',')));
    return o.join('\r\n') + '\r\n';
  }
  function writeObsCsv(job) {
    const o = ['日時,区分,器械点,器械高,点名,水平角,鉛直角,斜距離,目標高,オフセット奥,オフセット右,オフセット上,X,Y,Z,入力元'];
    const a = v => v == null ? '' : S.fmtDms(v);
    job.obs.forEach(b => o.push([b.t, b.kind, clean(b.stn), f3(b.ih), clean(b.name), a(b.ha), a(b.va), f3(b.sd), f3(b.th),
      f3(b.fwd), f3(b.right), f3(b.up), f3(b.x), f3(b.y), f3(b.z), clean(b.src)].join(',')));
    return o.join('\r\n') + '\r\n';
  }

  /** DXF R12。DXFのX=東(Y座標)、Y=北(X座標) */
  function writeDxf(job, codes) {
    const o = [], g = (c, v) => o.push(String(c), String(v));
    const all = job.points.concat.apply(job.points, job.feats.map(f => f.pts));
    const xs = all.map(p => p.x), ys = all.map(p => p.y);
    const lo = a => a.length ? a.reduce((m, v) => Math.min(m, v), Infinity) : 0, hi = a => a.length ? a.reduce((m, v) => Math.max(m, v), -Infinity) : 0;
    const by = {}; codes.forEach(c => { by[c.id] = c; });
    const layer = id => (by[id] ? by[id].name : 'その他').replace(/[<>\/\\":;?*|=,\s]/g, '_');
    const used = new Map([['0', 7], ['点名', 8], ['基準点', 1]]);
    job.points.forEach(p => { if (p.kind !== 'ctrl') used.set(layer(p.code), (by[p.code] || {}).aci || 7); });
    job.feats.forEach(f => used.set(layer(f.code), (by[f.code] || {}).aci || 7));
    g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$DWGCODEPAGE'); g(3, 'ansi_932');
    g(9, '$EXTMIN'); g(10, lo(ys)); g(20, lo(xs)); g(30, 0); g(9, '$EXTMAX'); g(10, hi(ys)); g(20, hi(xs)); g(30, 0); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'TABLES');
    g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1); g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid'); g(72, 65); g(73, 0); g(40, 0); g(0, 'ENDTAB');
    g(0, 'TABLE'); g(2, 'LAYER'); g(70, used.size);
    used.forEach((aci, n) => { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, aci); g(6, 'CONTINUOUS'); });
    g(0, 'ENDTAB');
    g(0, 'TABLE'); g(2, 'STYLE'); g(70, 1); g(0, 'STYLE'); g(2, 'STANDARD'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 0.5); g(3, 'txt'); g(4, 'bigfont'); g(0, 'ENDTAB');
    g(0, 'ENDSEC'); g(0, 'SECTION'); g(2, 'ENTITIES');
    const xyz = p => { g(10, p.y.toFixed(4)); g(20, p.x.toFixed(4)); g(30, (p.z || 0).toFixed(4)); };
    const text = (ly, p, h, s) => { g(0, 'TEXT'); g(8, ly); xyz(p); g(40, h); g(1, String(s).replace(/[\r\n]/g, ' ')); };
    job.points.forEach(p => {
      const ly = p.kind === 'ctrl' ? '基準点' : layer(p.code);
      g(0, 'POINT'); g(8, ly); xyz(p);
      text('点名', { x: p.x + 0.1, y: p.y + 0.1, z: p.z }, 0.25, p.name);
    });
    job.feats.forEach(f => {
      const ly = layer(f.code);
      if (f.type === 'text') return text(ly, f.pts[0], f.h || 0.5, f.text);
      if (f.type === 'point') { g(0, 'CIRCLE'); g(8, ly); xyz(f.pts[0]); g(40, 0.2); return; }
      const v = f.curve ? S.curve(f.pts, f.closed) : f.pts;
      if (v.length < 2) return;
      g(0, 'POLYLINE'); g(8, ly); g(66, 1); g(70, (f.closed ? 1 : 0) + 8); g(10, 0); g(20, 0); g(30, 0);
      v.forEach(p => { g(0, 'VERTEX'); g(8, ly); xyz(p); g(70, 32); });
      g(0, 'SEQEND'); g(8, ly);
    });
    g(0, 'ENDSEC'); g(0, 'EOF');
    return o.join('\r\n') + '\r\n';
  }

  const api = { encodeSjis, decodeText, parseSima, writeSima, parseCsv, writeCsv, writeObsCsv, writeDxf };
  if (typeof module !== 'undefined') module.exports = api; else root.Formats = api;
})(this);
