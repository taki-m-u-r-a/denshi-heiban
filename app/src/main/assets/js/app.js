(function () {
  'use strict';
  const S = Survey, $ = id => document.getElementById(id);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const f3 = v => v == null ? '－' : v.toFixed(3);
  const mm = v => { if (v == null) return '－'; const n = Math.round(v * 1000); return (n > 0 ? '+' : '') + (n || 0) + ' mm'; };
  const now = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };

  /** DOM生成。文字は必ず textContent で入れる */
  function h(tag, at, ...kids) {
    const e = document.createElement(tag);
    for (const k in at || {}) {
      const v = at[k];
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled') e[k] = v;
      else if (k === 'style') e.style.cssText = v;
      else if (v != null && v !== false) e.setAttribute(k, v);
    }
    kids.flat().forEach(c => { if (c != null && c !== false) e.append(c); });
    return e;
  }
  const btn = (t, fn, cls, at) => h('button', Object.assign({ onclick: fn, class: cls || '' }, at), t);
  const field = (label, el) => h('label', { class: 'f' }, label, el);
  const numIn = (v, on, at) => h('input', Object.assign({ inputmode: 'decimal', value: v == null ? '' : String(v), onchange: e => on(e.target.value) }, at));
  const toNum = (s, name, opt) => {
    s = String(s).trim().replace(/[０-９．－]/g, c => '0123456789.-'['０１２３４５６７８９．－'.indexOf(c)]);
    if (s === '') { if (opt) return null; throw new Error(name + 'を入力してください'); }
    const n = Number(s); if (!isFinite(n)) throw new Error(name + 'が数値ではありません'); return n;
  };
  let toastT; function toast(m, err) { const t = $('toast'); t.textContent = m; t.className = 'show' + (err ? ' err' : ''); clearTimeout(toastT); toastT = setTimeout(() => { t.className = err ? 'err' : ''; }, err ? 5000 : 2200); }
  const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

  function dialog(title, body, buttons) {
    const close = () => m.remove();
    const m = h('div', { class: 'mask' }, h('div', { class: 'dlg' }, h('h3', null, title), body, h('div', { class: 'foot' },
      buttons.map(b => btn(b[0], guard(async () => { if (!b[1] || (await b[1]()) !== false) close(); }), b[2])))));
    $('modal').append(m); return close;
  }
  const confirmDlg = (title, msg, ok, fn) => dialog(title, h('p', null, msg), [['やめる'], [ok, fn, 'danger']]);

  // ---------------------------------------------------------------- 状態
  const DEFAULT_SET = { scale: 1, curvature: true, prismConst: 0, driver: Native.isApp ? 'test' : 'sim', format: 'gdm', unit: 'dms', address: '', btName: '' };
  const app = {
    job: null, sel: null, tab: 'obs', tool: 'select', codes: ['spot'], open: {}, curve: false, th: 1.5, next: '1',
    off: { fwd: 0, right: 0, up: 0 }, view: { names: true, heights: false, hidden: {} }, live: null, last: null, stake: { mode: 'point', target: null, a: null, b: null, res: null },
    setup: { mode: 'known', stn: '', bs: '', ih: 1.5, th: 1.5, shots: [], res: null }, measure: [], simTarget: null, busy: false,
    ts: { state: 'disconnected', text: '', drv: null }, log: [], set: Object.assign({}, DEFAULT_SET), undo: [], redo: [],
    code: id => CODES.find(c => c.id === id) || CODES[CODES.length - 1],
    visible: id => !app.view.hidden[id], isOpen: id => Object.values(app.open).includes(id), onTap
  };
  window.app = app;
  let map;

  // ---------------------------------------------------------------- 保存と取り消し
  const newJob = name => ({ v: 1, id: 'job-' + uid(), name, points: [], feats: [], obs: [], station: null });
  function save() {
    if (!Native.write(app.job.id, JSON.stringify(app.job))) toast('保存に失敗しました。端末の空き容量を確認してください', true);
    Native.write('state', JSON.stringify({ job: app.job.id, set: app.set, view: app.view, codes: app.codes, th: app.th, next: app.next }));
  }
  const shot = () => ({ points: app.job.points, feats: app.job.feats, obs: app.job.obs, station: app.job.station, open: app.open, next: app.next });
  /** 変更は必ず配列・要素を作り直して渡す（取り消し用に古い配列を残すため） */
  function commit(ch, extra) {
    app.undo.push(shot()); if (app.undo.length > 100) app.undo.shift(); app.redo = [];
    Object.assign(app.job, ch); Object.assign(app, extra); save();
  }
  function travel(from, to) {
    const s = from.pop(); if (!s) return;
    to.push(shot());
    app.open = s.open; app.next = s.next; Object.assign(app.job, { points: s.points, feats: s.feats, obs: s.obs, station: s.station });
    app.sel = null; app.last = null; app.live = null; app.stake = { mode: app.stake.mode, target: null, a: null, b: null, res: null }; app.setup.shots = []; app.setup.res = null; save(); refresh();
  }
  function openJob(j) {
    app.job = j; app.undo = []; app.redo = []; app.sel = null; app.open = {}; app.live = null; app.last = null; app.measure = [];
    app.setup = Object.assign(app.setup, { stn: '', bs: '', shots: [], res: null }); app.stake = { mode: 'point', target: null, a: null, b: null, res: null };
    app.next = freeName(app.next); save(); refresh(); map.fit(extent());
  }
  const extent = () => app.job.points.concat(...app.job.feats.map(f => f.pts), app.job.station ? [app.job.station] : []);
  const pt = id => app.job.points.find(p => p.id === id);
  const opt = () => ({ scale: app.set.scale, curvature: app.set.curvature, prismConst: app.set.prismConst });

  const bump = s => { const m = /^(.*?)(\d+)$/.exec(s); return m ? m[1] + String(+m[2] + 1).padStart(m[2].length, '0') : s + '-1'; };
  function freeName(s, pts) { const used = new Set((pts || app.job.points).map(p => p.name)); s = s || '1'; while (used.has(s)) s = bump(s); return s; }

  // ---------------------------------------------------------------- TS
  function setTs(state, text) { app.ts.state = state; app.ts.text = text || ''; refresh(); }
  const isBt = d => d === 'recv' || d === 'test';
  function connect() {
    if (app.ts.drv) disconnect();
    const s = app.set;
    if (s.driver === 'manual') return setTs('connected', '手入力');
    if (isBt(s.driver) && !s.address) throw new Error('接続するBluetooth機器を選んでください');
    if (s.driver === 'test') { app.log = []; Native.addLog('---- 通信テスト開始 ' + s.btName + ' ----'); }
    const d = s.driver === 'sim' ? new TS.SimDriver() : new TS.ReceiveDriver(Native.port, { address: s.address, format: s.format, unit: s.unit });
    app.ts.drv = d; d.onState = setTs; d.onReading = v => { app.reading = v; header(); };
    if (isBt(s.driver)) setTs('connecting', '接続中');
    d.connect();
  }
  function disconnect() { const d = app.ts.drv; app.ts.drv = null; app.reading = null; if (d) d.disconnect(); setTs('disconnected', ''); }
  /** 通信の記録。受信したバイトはそのまま残し、表示のときに16進と文字へ直す */
  let logView = null;
  function addLog(e) { app.log.push(Object.assign({ t: new Date() }, e)); if (app.log.length > 5000) app.log.shift(); if (logView) logView(); }
  const CTRL = { 1: 'SOH', 2: 'STX', 3: 'ETX', 4: 'EOT', 5: 'ENQ', 6: 'ACK', 10: 'LF', 13: 'CR', 21: 'NAK' };
  function logText(list) {
    return list.map(e => {
      const t = e.t.toTimeString().slice(0, 8) + '.' + String(e.t.getMilliseconds()).padStart(3, '0');
      if (e.msg) return `${t}  ${e.msg}`;
      const b = Array.from(e.raw, c => c.charCodeAt(0));
      return `${t}  受信 ${b.length}バイト\n  文字: ${b.map(v => v >= 32 && v < 127 ? String.fromCharCode(v) : `<${CTRL[v] || v.toString(16).padStart(2, '0')}>`).join('')}\n  16進: ${b.map(v => v.toString(16).padStart(2, '0')).join(' ')}`;
    }).join('\n');
  }
  Native.on('btState', d => { if (!(app.ts.drv instanceof TS.ReceiveDriver)) return; addLog({ msg: ({ connecting: '接続を試みています', connected: '接続しました', error: '切断・接続失敗' }[d.state] || d.state) + (d.text ? ': ' + d.text : '') }); setTs(d.state, d.text); });
  Native.on('btData', d => {
    const raw = atob(d.b64), s = Array.from(raw, c => String.fromCharCode(c.charCodeAt(0) & 0x7f)).join('');
    addLog({ raw });
    if (app.ts.drv && app.ts.drv.onData) app.ts.drv.onData(s);
  });

  function manualObs() {
    return new Promise((ok, ng) => {
      const a = h('input', { inputmode: 'decimal', placeholder: '123.4506' }), b = h('input', { inputmode: 'decimal', placeholder: '90.0000' }), c = h('input', { inputmode: 'decimal' });
      dialog('観測値の入力', h('div', null, field('水平角（度.分秒）', a), field('鉛直角・天頂0°（度.分秒）', b), field('斜距離 (m)', c)), [
        ['やめる', () => { ng(new Error('観測をやめました')); }],
        ['決定', () => {
          const ha = S.parseDms(a.value), va = S.parseDms(b.value), sd = toNum(c.value, '斜距離');
          if (isNaN(ha)) throw new Error('水平角は 123.4506 の形で入力してください');
          if (isNaN(va) || Math.sin(va) === 0) throw new Error('鉛直角は 90.0000 の形で入力してください');
          if (sd <= 0) throw new Error('斜距離は正の値で入力してください');
          ok({ ha, va, sd });
        }, 'pri']]);
      a.focus();
    });
  }
  /** 1回観測する。aim は模擬TSで視準する相手 */
  async function shoot(aim, th) {
    if (app.busy) throw new Error('観測中です');
    if (app.set.driver === 'test') throw new Error('S7通信テスト中は観測できません。右上のTSボタンから接続方法を変えてください');
    if (app.ts.state !== 'connected') throw new Error('TSが接続されていません。右上のTSボタンから接続してください');
    app.busy = true; panel();
    try {
      const d = app.ts.drv;
      if (!d) return await manualObs();
      if (d.caps.aim) {
        // 練習の途中でアプリを開き直したとき、保存済みの器械設置から模擬TSを復元する
        if (!aim && !d.pos && app.job.station) { d.place(app.job.station, app.job.station.ih); d.rot = app.job.station.orient; }
        if (aim) d.aim(aim, th); else if (!app.simTarget) throw new Error('練習モードです。図面を「目標」ツールでタップして、プリズムの位置を決めてください'); else d.aim(app.simTarget, th); }
      const v = await d.measure();
      if (navigator.vibrate) navigator.vibrate(60);
      return v;
    } finally { app.busy = false; panel(); }
  }
  const srcName = () => ({ sim: '模擬TS', recv: 'Bluetooth受信', manual: '手入力' })[app.set.driver];

  /** 観測値 → 座標。座標受信のときは器械設置を使わない */
  function toXYZ(v, th, off) {
    if (v.x !== undefined) {
      if (off && (off.fwd || off.right)) throw new Error('座標を受信する形式では、奥・右のオフセットは使えません');
      return { x: v.x, y: v.y, z: v.z == null ? null : v.z + ((off && off.up) || 0) };
    }
    if (!app.job.station) throw new Error('先に「器械」で器械設置をしてください');
    return S.polar(app.job.station, v, th, opt(), off);
  }
  const obsRec = (kind, name, v, th, xyz, off) => {
    const st = app.job.station;
    return Object.assign({ t: now(), kind, name, stn: st ? st.name : '', ih: st ? st.ih : null, th, src: srcName(), ha: v.ha, va: v.va, sd: v.sd, x: xyz && xyz.x, y: xyz && xyz.y, z: xyz && xyz.z }, off);
  };

  // ---------------------------------------------------------------- 現況観測
  const observe = guard(async () => {
    const jobId = app.job.id;
    if (app.set.driver !== 'recv' && !app.job.station) throw new Error('先に「器械」で器械設置をしてください');
    const v = await shoot(null, app.th);
    if (app.job.id !== jobId) return;
    const off = Object.assign({}, app.off), q = toXYZ(v, app.th, off), name = freeName(app.next);
    addPoint(name, q, obsRec('放射', name, v, app.th, q, off));
    app.off = { fwd: 0, right: 0, up: 0 }; app.live = q; app.last = { name, q, v };
    refresh(); map.reveal(q);
  });
  /** 点を1つ作り、選択中の全属性へ同時に作図する */
  function addPoint(name, q, rec) {
    const p = { id: uid(), name, x: q.x, y: q.y, z: q.z, kind: 'obs', code: app.codes[0] };
    let feats = app.job.feats; const open = Object.assign({}, app.open), v = { x: q.x, y: q.y, z: q.z, pid: p.id };
    for (const id of app.codes) {
      const c = app.code(id);
      if (c.type === 'point') { feats = feats.concat({ id: uid(), code: id, type: 'point', pts: [v] }); continue; }
      const cur = open[id] && feats.find(f => f.id === open[id]);
      if (cur) feats = feats.map(f => f === cur ? Object.assign({}, f, { pts: f.pts.concat(v) }) : f);
      else { const f = { id: uid(), code: id, type: 'line', closed: false, curve: app.curve, pts: [v] }; feats = feats.concat(f); open[id] = f.id; }
    }
    commit({ points: app.job.points.concat(p), feats, obs: rec ? app.job.obs.concat(rec) : app.job.obs }, { open, next: freeName(bump(name), app.job.points.concat(p)) });
  }
  const openLines = () => app.codes.map(id => app.job.feats.find(f => f.id === app.open[id])).filter(Boolean);
  function endLine(close) {
    const ids = openLines().map(f => f.id);
    if (!ids.length) throw new Error('描いている途中の線がありません');
    if (close && openLines().some(f => f.pts.length < 3)) throw new Error('閉じるには3点以上必要です');
    const open = Object.assign({}, app.open); app.codes.forEach(c => delete open[c]);
    commit({ feats: app.job.feats.map(f => ids.includes(f.id) ? Object.assign({}, f, { closed: !!close }) : f) }, { open }); refresh();
  }
  function rectClose() {
    const L = openLines();
    if (!L.length || L.some(f => f.pts.length !== 3)) throw new Error('建物の角を3点観測してから押してください');
    const open = Object.assign({}, app.open), ids = L.map(f => f.id); app.codes.forEach(c => delete open[c]);
    commit({ feats: app.job.feats.map(f => ids.includes(f.id) ? Object.assign({}, f, { closed: true, pts: f.pts.concat(S.fourth(...f.pts)) }) : f) }, { open }); refresh();
  }

  function obsPanel() {
    const multi = app.multi, lines = app.codes.some(c => app.code(c).type !== 'point'), L = openLines(), st = app.job.station;
    return [
      h('div', { class: 'codes' }, CODES.map(c => btn(c.name, () => {
        if (!multi) app.codes = [c.id];
        else if (app.codes.includes(c.id)) { if (app.codes.length > 1) app.codes = app.codes.filter(x => x !== c.id); }
        else app.codes = app.codes.concat(c.id);
        panel(); map.redraw();
      }, app.codes.includes(c.id) ? 'sel' : '', { style: '--c:' + c.color }))),
      h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: !!multi, onchange: e => { app.multi = e.target.checked; if (!app.multi) app.codes = app.codes.slice(0, 1); panel(); } }), '複数の属性を1回の観測で同時に作図'),
      lines && h('div', { class: 'row' }, btn('線を終了', guard(() => endLine(false)), '', { disabled: !L.length }), btn('閉じる', guard(() => endLine(true)), '', { disabled: !L.length }), btn('3点で四角', guard(rectClose), '', { disabled: !L.length })),
      lines && h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: app.curve, onchange: e => {
        app.curve = e.target.checked; const ids = L.map(f => f.id);
        if (ids.length) commit({ feats: app.job.feats.map(f => ids.includes(f.id) ? Object.assign({}, f, { curve: app.curve }) : f) }); refresh();
      } }), '曲線でつなぐ'),
      h('div', { class: 'row' }, field('点名', h('input', { value: app.next, onchange: e => { app.next = e.target.value.trim() || app.next; panel(); } })),
        field('目標高 (m)', numIn(app.th, guard(v => { app.th = toNum(v, '目標高'); save(); })))),
      h('div', { class: 'row' }, [['fwd', '奥へ (m)'], ['right', '右へ (m)'], ['up', '上へ (m)']].map(o => field(o[1], numIn(app.off[o[0]] || '', guard(v => { app.off[o[0]] = toNum(v, 'オフセット', true) || 0; }))))),
      btn(app.busy ? '観測中…' : '観測', observe, 'pri shoot', { disabled: app.busy }),
      app.last && h('div', { class: 'res' }, h('b', null, app.last.name), h('div', null, `X ${f3(app.last.q.x)}　Y ${f3(app.last.q.y)}`), h('div', null, `標高 ${f3(app.last.q.z)}` + (app.last.q.hd ? `　水平距離 ${f3(app.last.q.hd)}` : ''))),
      !st && h('p', { class: 'muted' }, '器械設置がまだです。「器械」で設置すると観測できます。')
    ];
  }

  // ---------------------------------------------------------------- 器械設置
  const sortedPts = () => app.job.points.slice().sort((a, b) => (a.kind === 'ctrl' ? 0 : 1) - (b.kind === 'ctrl' ? 0 : 1));
  const ptSelect = (val, on, skip) => h('select', { onchange: e => on(e.target.value) }, h('option', { value: '' }, '選んでください'),
    sortedPts().filter(p => p.id !== skip).map(p => { const o = h('option', { value: p.id }, p.name); o.selected = p.id === val; return o; }));

  const measureBs = guard(async () => {
    const u = app.setup, a = pt(u.stn), b = pt(u.bs), jobId = app.job.id;
    if (u.mode === 'known' && !a) throw new Error('器械点を選んでください');
    if (!b) throw new Error(u.mode === 'known' ? '後視点を選んでください' : '観測する既知点を選んでください');
    const d = app.ts.drv;
    if (d && d.caps.aim) {
      if (u.mode === 'known') d.place(a, u.ih);
      else if (!u.shots.length) { const c = app.job.points.filter(p => p.kind === 'ctrl').concat(b), m = k => c.reduce((s, p) => s + (p[k] || 0), 0) / c.length; d.place({ x: m('x') + 3, y: m('y') - 4, z: m('z') }, u.ih); }
    }
    const v = await shoot(b, u.th);
    if (app.job.id !== jobId) return;
    if (v.ha === undefined) throw new Error('座標を受信する形式では、器械設置はTrimble Access側で行ってください');
    if (u.mode === 'known') {
      const st = { name: a.name, x: a.x, y: a.y, z: a.z, ih: u.ih };
      const r = S.orientKnown(st, b, v, u.th, opt()); st.orient = r.orient;
      u.res = { station: st, dHd: r.dHd, dZ: r.dZ, shots: [{ pt: b, obs: v, th: u.th }] };
    } else {
      u.shots = u.shots.filter(s => s.pt.id !== b.id).concat({ pt: b, obs: v, th: u.th }); u.bs = ''; calcRes();
    }
    panel();
  });
  function calcRes() { const u = app.setup; u.res = null; if (u.shots.length >= 2) { const r = S.resection(u.shots, u.ih, opt()); r.shots = u.shots; r.station.name = '自由器械点'; u.res = r; } }
  function applySetup() {
    const u = app.setup, r = u.res;
    const obs = r.shots.map(s => Object.assign(obsRec(u.mode === 'known' ? '後視' : '後方交会', s.pt.name, s.obs, s.th, null), { stn: r.station.name, ih: r.station.ih }));
    let points = app.job.points, st = r.station;
    if (u.mode === 'free') { st = Object.assign({}, st, { name: freeName('S1') }); obs.forEach(o => { o.stn = st.name; }); points = points.concat({ id: uid(), name: st.name, x: st.x, y: st.y, z: st.z, kind: 'ctrl' }); }
    commit({ station: Object.assign(st, { t: now() }), points, obs: app.job.obs.concat(obs) });
    u.res = null; u.shots = []; app.live = null; app.tab = 'obs'; toast('器械を設置しました'); refresh(); map.fit(extent());
  }
  function setupPanel() {
    const u = app.setup, r = u.res, known = u.mode === 'known', set = k => v => { u[k] = v; u.res = null; panel(); };
    const mode = m => () => { u.mode = m; u.res = null; u.shots = []; panel(); };
    const tol = 0.02;
    return [
      h('div', { class: 'row' }, btn('既知点に設置', mode('known'), known ? 'on' : ''), btn('後方交会', mode('free'), known ? '' : 'on')),
      !app.job.points.length && h('p', { class: 'err' }, '基準点がありません。「点」で読み込むか入力してください。'),
      known && field('器械点', ptSelect(u.stn, set('stn'))),
      h('div', { class: 'row' }, field('器械高 (m)', numIn(u.ih, guard(v => { u.ih = toNum(v, '器械高'); u.res = null; if (!known) calcRes(); panel(); }))), field('目標高 (m)', numIn(u.th, guard(v => { u.th = toNum(v, '目標高'); if (known) u.res = null; panel(); })))),
      field(known ? '後視点' : '視準する既知点', ptSelect(u.bs, v => { u.bs = v; if (known) u.res = null; panel(); }, known ? u.stn : null)),
      btn(app.busy ? '観測中…' : known ? '後視を観測' : 'この既知点を観測', measureBs, r && known ? '' : 'pri', { disabled: app.busy }),
      !known && u.shots.length > 0 && h('table', null, h('tr', null, h('th', null, '既知点'), h('th', null, '残差X'), h('th', null, '残差Y'), h('th', null, '残差Z'), h('th')),
        u.shots.map((s, i) => { const e = r && r.residuals[i]; return h('tr', null, h('td', null, s.pt.name), h('td', null, e ? mm(e.dx) : '－'), h('td', null, e ? mm(e.dy) : '－'), h('td', null, e ? mm(e.dz) : '－'), h('td', null, btn('消す', guard(() => { u.shots = u.shots.filter(q => q !== s); calcRes(); panel(); })))); })),
      !known && u.shots.length < 2 && h('p', { class: 'muted' }, `既知点を2点以上観測してください（現在${u.shots.length}点）。`),
      r && known && h('div', { class: 'res' + (Math.abs(r.dHd) > tol || Math.abs(r.dZ || 0) > tol ? ' bad' : '') }, h('b', null, '後視点までの較差'), h('div', null, `水平距離 ${mm(r.dHd)}　高さ ${mm(r.dZ)}`), Math.abs(r.dHd) > tol && h('div', { class: 'err' }, '20mmを超えています。点の取り違えや高さ・プリズム定数を確認してください。')),
      r && !known && h('div', { class: 'res' + (r.max > tol ? ' bad' : r.weak ? ' warn' : '') }, h('b', null, '器械点'), h('div', null, `X ${f3(r.station.x)}　Y ${f3(r.station.y)}`), h('div', null, `標高 ${f3(r.station.z)}　最大残差 ${(r.max * 1000).toFixed(0)} mm`), r.weak && h('div', null, '既知点の方向が偏っています。離れた方向の点を追加してください。')),
      r && btn('この結果で設置する', guard(applySetup), 'pri')
    ];
  }

  // ---------------------------------------------------------------- 測設
  const stakeObs = guard(async () => {
    const k = app.stake, jobId = app.job.id;
    if (k.mode === 'point' ? !k.target : !(k.a && k.b)) throw new Error(k.mode === 'point' ? '目標点を選んでください' : '測線の2点を選んでください');
    if (k.mode === 'line' && S.dist(k.a, k.b) < 0.001) throw new Error('測線の始点と終点が同じ位置です');
    const v = await shoot(null, app.th); if (app.job.id !== jobId) return;
    const q = toXYZ(v, app.th); app.live = q; k.v = v; k.res = stakeRes(q); refresh(); map.reveal(q);
  });
  function stakeRes(q) {
    const k = app.stake, st = app.job.station;
    if (k.mode === 'line') return Object.assign({ q }, S.lineOffset(k.a, k.b, q));
    return Object.assign({ q, ne: !st }, S.stakeDelta(st || { x: k.target.x - 1, y: k.target.y }, q, k.target));
  }
  function stakePanel() {
    const k = app.stake, r = k.res, pick = f => v => { k[f] = v ? pt(v) : null; k.res = null; if (app.live && (k.mode === 'point' ? k.target : k.a && k.b)) k.res = stakeRes(app.live); refresh(); };
    const mode = m => () => { app.stake = { mode: m, target: null, a: null, b: null, res: null }; refresh(); };
    const mv = (v, p, n) => (Math.abs(v) < 0.0005 ? 'OK' : (v > 0 ? p : n) + ' ' + Math.abs(v).toFixed(3) + ' m');
    return [
      h('div', { class: 'row' }, btn('点へ誘導', mode('point'), k.mode === 'point' ? 'on' : ''), btn('測線からの離れ', mode('line'), k.mode === 'line' ? 'on' : '')),
      k.mode === 'point' ? field('目標点', ptSelect(k.target && k.target.id, pick('target'))) : h('div', { class: 'row' }, field('測線の始点', ptSelect(k.a && k.a.id, pick('a'))), field('測線の終点', ptSelect(k.b && k.b.id, pick('b')))),
      field('目標高 (m)', numIn(app.th, guard(v => { app.th = toNum(v, '目標高'); save(); }))),
      btn(app.busy ? '観測中…' : '観測', stakeObs, 'pri shoot', { disabled: app.busy }),
      r && k.mode === 'point' && h('div', { class: 'res' }, h('div', { class: 'muted' }, r.ne ? '目標までの移動量（方位）' : '目標までの移動量（器械から見て）'),
        h('div', { class: 'big' }, r.ne ? mv(r.fwd, '北へ', '南へ') : mv(r.fwd, '奥へ', '手前へ')), h('div', { class: 'big' }, r.ne ? mv(r.right, '東へ', '西へ') : mv(r.right, '右へ', '左へ')),
        r.up != null && h('div', { class: 'big' }, mv(r.up, '上げ', '下げ')), h('div', null, `平面の残り ${f3(r.dist)} m`)),
      r && k.mode === 'line' && h('div', { class: 'res' }, h('div', { class: 'muted' }, '測線（始点→終点）に対する位置'), h('div', { class: 'big' }, `追加距離 ${f3(r.along)}`),
        h('div', { class: 'big' }, Math.abs(r.off) < 0.0005 ? '線上' : (r.off > 0 ? '右へ ' : '左へ ') + Math.abs(r.off).toFixed(3) + ' m 離れ'), h('div', null, `測線長 ${f3(r.len)}　標高 ${f3(r.q.z)}`)),
      r && btn('この位置を点として記録', guard(() => {
        const name = freeName(app.next), q = r.q, p = { id: uid(), name, x: q.x, y: q.y, z: q.z, kind: 'obs' };
        commit({ points: app.job.points.concat(p), obs: app.job.obs.concat(obsRec('測設', name, k.v, app.th, q)) }, { next: freeName(bump(name), app.job.points.concat(p)) }); toast(name + ' を記録しました'); refresh();
      }), '', { disabled: !k.v })
    ];
  }

  // ---------------------------------------------------------------- 点
  function editPoint(p, at) {
    const i = {}; const inp = (k, l, v) => field(l, i[k] = h('input', { inputmode: k === 'name' ? 'text' : 'decimal', value: v == null ? '' : v }));
    const ctrl = h('input', { type: 'checkbox', checked: p ? p.kind === 'ctrl' : !at });
    const n3 = v => v == null ? '' : v.toFixed(3);
    const src = p || at;
    dialog(p ? '点の編集' : '点の追加', h('div', null, inp('name', '点名', p ? p.name : freeName(at ? app.next : 'T-1')), h('div', { class: 'row' }, inp('x', 'X（北）', src && n3(src.x)), inp('y', 'Y（東）', src && n3(src.y))), inp('z', '標高（空欄可）', src && n3(src.z)), h('label', { class: 'c' }, ctrl, '基準点として使う')), [
      ...(p ? [['削除', () => { delPoint(p.id); }, 'danger']] : []), ['やめる'],
      ['決定', () => {
        const name = i.name.value.trim(); if (!name) throw new Error('点名を入力してください');
        if (app.job.points.some(q => q.name === name && q !== p)) throw new Error('同じ点名があります');
        // 表示桁で丸めた値をそのまま書き戻さない
        const val = (k, l, o) => src && i[k].value === n3(src[k]) ? src[k] : toNum(i[k].value, l, o);
        const q = Object.assign({}, p || { id: uid() }, { name, x: val('x', 'X'), y: val('y', 'Y'), z: val('z', '標高', true), kind: ctrl.checked ? 'ctrl' : 'obs' });
        commit({ points: p ? app.job.points.map(o => o === p ? q : o) : app.job.points.concat(q),
          feats: p ? app.job.feats.map(f => f.pts.some(v => v.pid === p.id) ? Object.assign({}, f, { pts: f.pts.map(v => v.pid === p.id ? { x: q.x, y: q.y, z: q.z, pid: p.id } : v) }) : f) : app.job.feats });
        app.stake = { mode: app.stake.mode, target: null, a: null, b: null, res: null }; app.setup.res = null; app.setup.shots = []; refresh(); if (!p && !at) map.fit(extent());
        if (p && app.job.station && app.job.station.name === p.name && (p.x !== q.x || p.y !== q.y || p.z !== q.z)) toast('器械点の座標が変わりました。器械設置をやり直してください', true);
      }, 'pri']]);
  }
  function delPoint(id) {
    const feats = app.job.feats.map(f => f.pts.some(v => v.pid === id) ? Object.assign({}, f, { pts: f.pts.filter(v => v.pid !== id) }) : f).filter(f => f.pts.length)
      .map(f => f.closed && f.pts.length < 3 ? Object.assign({}, f, { closed: false }) : f);
    commit({ points: app.job.points.filter(p => p.id !== id), feats }); app.sel = null; app.stake = { mode: app.stake.mode, target: null, a: null, b: null, res: null }; app.setup.res = null; app.setup.shots = app.setup.shots.filter(s => s.pt.id !== id); refresh();
  }
  let listQ = '';
  function ptsPanel() {
    const body = h('div');
    const fill = () => {
      const m = sortedPts().filter(p => p.name.includes(listQ));
      body.replaceChildren(h('table', null, h('tr', null, h('th', null, '点名'), h('th', null, 'X'), h('th', null, 'Y'), h('th', null, '標高')),
        m.slice(0, 200).map(p => h('tr', { class: 'tap', onclick: () => { app.sel = { point: p.id }; map.cx = p.x; map.cy = p.y; if (map.scale < 8) map.scale = 20; refresh(); } }, h('td', null, (p.kind === 'ctrl' ? '△ ' : '') + p.name), h('td', null, f3(p.x)), h('td', null, f3(p.y)), h('td', null, f3(p.z))))),
        m.length > 200 ? h('p', { class: 'muted' }, `ほか${m.length - 200}点。点名で絞り込んでください。`) : '');
    };
    fill();
    return [h('div', { class: 'row' }, btn('点を追加', () => editPoint()), btn('ファイル読込', () => Native.openFile())), h('p', { class: 'muted' }, 'SIMA（.sim）、CSV（点名,X,Y,標高）を読み込めます。'),
      h('input', { placeholder: '点名で絞り込み', value: listQ, oninput: e => { listQ = e.target.value.trim(); fill(); } }), body];
  }

  // ---------------------------------------------------------------- 入出力
  Native.on('file', guard(d => {
    if (d.error) throw new Error(d.error);
    const text = Formats.decodeText(Native.fileBytes(d));
    if (/^\s*\{/.test(text)) {
      let j; try { j = JSON.parse(text); } catch (e) { throw new Error('現場データが壊れています'); }
      if (j.v !== 1 || !Array.isArray(j.points) || !Array.isArray(j.feats) || !Array.isArray(j.obs)) throw new Error('この現場データは読み込めません');
      j.id = 'job-' + uid(); j.name = String(j.name || '無題') + '（読込）'; openJob(j); return toast('現場を読み込みました');
    }
    const r = /^\s*A01\s*,/m.test(text) ? Formats.parseSima(text) : Formats.parseCsv(text);
    if (!r.pts.length) throw new Error('座標が見つかりません。SIMAかCSVのファイルを選んでください');
    const ctrl = h('input', { type: 'checkbox', checked: true }), have = new Set(app.job.points.map(p => p.name));
    const dup = r.pts.filter(p => have.has(p.name)).length;
    dialog(`${r.pts.length}点を読み込みます`, h('div', null, h('table', null, h('tr', null, h('th', null, '点名'), h('th', null, 'X（北）'), h('th', null, 'Y（東）'), h('th', null, '標高')), r.pts.slice(0, 5).map(p => h('tr', null, h('td', null, p.name), h('td', null, f3(p.x)), h('td', null, f3(p.y)), h('td', null, f3(p.z))))),
      h('p', { class: 'muted' }, [r.pts.length > 5 ? '先頭5点の表示です。' : '', r.skipped ? `${r.skipped}行は座標として読めないため除きます。` : '', dup ? `同じ名前の${dup}点は番号を付け替えます。` : ''].join('')), h('label', { class: 'c' }, ctrl, '基準点として使う')), [['やめる'], ['読み込む', () => {
      const pts = app.job.points.slice(), used = new Set(have);
      for (const p of r.pts) { let n = p.name || p.no || '1'; while (used.has(n)) n = bump(n); used.add(n); pts.push({ id: uid(), name: n, x: p.x, y: p.y, z: p.z, kind: ctrl.checked ? 'ctrl' : 'obs' }); }
      commit({ points: pts }); app.next = freeName(app.next); refresh(); map.fit(extent()); toast(r.pts.length + '点を読み込みました');
    }, 'pri']]);
  }));
  Native.on('saved', d => toast(d.ok ? '保存しました' : d.error || '保存できませんでした', !d.ok));
  function exportAs(k) {
    const j = app.job, base = j.name.replace(/[\\/:*?"<>|]/g, '_'), nm = id => id ? app.code(id).name : '', E = Formats.encodeSjis;
    const [ext, mime, data] = { sima: ['.sim', 'application/octet-stream', () => E(Formats.writeSima(j))], dxf: ['.dxf', 'application/octet-stream', () => E(Formats.writeDxf(j, CODES))], csv: ['_座標.csv', 'text/csv', () => E(Formats.writeCsv(j, nm))],
      obs: ['_観測手簿.csv', 'text/csv', () => E(Formats.writeObsCsv(j))], json: ['.json', 'application/json', () => new TextEncoder().encode(JSON.stringify(j))] }[k];
    Native.saveFile(base + ext, mime, data());
  }
  // ---------------------------------------------------------------- アプリの更新
  let update = null;
  Native.on('update', d => {
    if (d.state === 'available') { update = d; if (app.asked) updateDialog(); else toast(`新しい版 ${d.text} があります（「現場」から更新）`); if (app.tab === 'job') panel(); }
    else if (d.state === 'latest') toast(`最新の版です（${d.text}）`);
    else if (d.state === 'downloading') toast('ダウンロードしています');
    else if (d.state === 'error') { if (update) updateDialog(d.text); else toast(d.text, true); }
    app.asked = false;
  });
  function updateDialog(err) {
    dialog(`新しい版 ${update.text}`, h('div', null, err ? h('p', { class: 'err' }, err) : '', update.notes ? h('p', null, update.notes) : '', h('p', { class: 'muted' }, '更新するとアプリがいったん閉じます。現場のデータはそのまま残ります。')),
      [['やめる'], ...(err ? [['ブラウザで入れる', () => Native.openUpdatePage()]] : []), ['更新する', () => Native.installUpdate(), 'pri']]);
  }
  function jobPanel() {
    const s = app.set;
    const jobs = Native.list().filter(id => id !== app.job.id).map(id => { try { const j = JSON.parse(Native.read(id)); return { id, name: j.name, n: j.points.length }; } catch (e) { return { id, name: '（読めない現場データ）', n: 0, bad: true }; } });
    return [
      h('h3', null, app.job.name), h('p', { class: 'muted' }, `点 ${app.job.points.length}　図形 ${app.job.feats.length}　観測 ${app.job.obs.length}`),
      h('div', { class: 'row' }, btn('新しい現場', () => nameDlg('新しい現場', '', n => openJob(newJob(n)))), btn('名前を変更', () => nameDlg('名前を変更', app.job.name, n => { app.job.name = n; save(); refresh(); }))),
      h('h3', null, '書き出し'), h('div', { class: 'codes' }, [['DXF図面', 'dxf'], ['SIMA座標', 'sima'], ['CSV座標', 'csv'], ['観測手簿', 'obs'], ['控え(JSON)', 'json']].map(e => btn(e[0], guard(() => exportAs(e[1])), '', { style: '--c:#00695c' }))),
      btn('控え（JSON）・座標を読み込む', () => Native.openFile()),
      jobs.length > 0 && h('h3', null, 'ほかの現場'),
      jobs.map(j => h('div', { class: 'row' }, btn(`${j.name}（${j.n}点）`, guard(() => { if (j.bad) throw new Error('この現場データは読めません'); openJob(JSON.parse(Native.read(j.id))); }), '', { disabled: !!j.bad }), btn('削除', () => confirmDlg('現場の削除', `「${j.name}」を削除します。元に戻せません。`, '削除する', () => { Native.remove(j.id); panel(); }), 'danger fix'))),
      h('h3', null, '計算の設定'),
      h('div', { class: 'row' }, field('縮尺係数', numIn(s.scale, guard(v => { const n = toNum(v, '縮尺係数'); if (n < 0.99 || n > 1.01) throw new Error('縮尺係数は0.99〜1.01で入力してください'); s.scale = n; save(); }))), field('距離への加算 (mm)', numIn(+(s.prismConst * 1000).toFixed(3), guard(v => { s.prismConst = toNum(v, '加算値') / 1000; save(); })))),
      h('p', { class: 'muted' }, 'プリズム定数と気象補正をTS本体で設定している場合、加算は0のままにします。'),
      h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: s.curvature, onchange: e => { s.curvature = e.target.checked; save(); } }), '球差・気差を補正する'),
      ...(Native.version() ? [h('h3', null, 'アプリの更新'), h('p', { class: 'muted' }, `現在の版 ${Native.version()}`),
        update ? btn(`新しい版 ${update.text} に更新`, () => updateDialog(), 'pri') : btn('更新を確認', () => { app.asked = true; Native.checkUpdate(false); })] : [])
    ];
  }
  function nameDlg(t, v, fn) { const i = h('input', { value: v }); dialog(t, field('現場名', i), [['やめる'], ['決定', () => { const n = i.value.trim(); if (!n) throw new Error('現場名を入力してください'); fn(n); }, 'pri']]); i.focus(); }

  // ---------------------------------------------------------------- TS接続画面
  let btFill = null;
  Native.on('btDevices', d => { if (btFill) btFill(d); });
  function tsDialog() {
    const s = Object.assign({}, app.set), body = h('div', { style: 'display:flex;flex-direction:column;gap:12px' });
    const sel = (v, opts, on) => h('select', { onchange: e => on(e.target.value) }, opts.map(o => { const x = h('option', { value: o[0] }, o[1]); x.selected = o[0] === v; return x; }));
    const draw = () => {
      const list = h('div');
      btFill = d => {
        // S7に付けるアダプター（SENA Parani-SD1000U）があれば、はじめから選んでおく
        const sena = d.list && !d.list.some(x => x.address === s.address) && d.list.find(x => /SD1000|Parani|SENA/i.test(x.name));
        if (sena) { s.address = sena.address; s.btName = sena.name; }
        list.replaceChildren(d.error ? h('p', { class: 'err' }, d.error) : d.list.length ? field('接続する機器', sel(s.address, [['', '選んでください']].concat(d.list.map(x => [x.address, x.name || x.address])), v => { s.address = v; const x = d.list.find(q => q.address === v); s.btName = x ? x.name : ''; })) : h('p', null, 'ペアリング済みの機器がありません。Androidの設定のBluetoothで先にペアリングしてください。'));
      };
      body.replaceChildren(field('接続方法', sel(s.driver, [['test', 'S7通信テスト（届いたデータを記録）'], ['sim', '練習（模擬TS）'], ['recv', 'Bluetooth受信（Trimble Accessのデータ出力）'], ['manual', '観測値を手入力']], v => { s.driver = v; draw(); })),
        ...(s.driver === 'test' ? [list, h('p', { class: 'muted' }, 'guiderを終了し、S7をguiderで使うときと同じ画面にしてから接続します。接続したら、S7側の操作で測距してください。このアプリからS7へは何も送りません。')] : []),
        ...(s.driver === 'recv' ? [list, field('出力の形式', sel(s.format, [['gdm', 'GDM（7=水平角 8=鉛直角 9=斜距離）'], ['hzv', 'SD, Hz, V1（mil）'], ['gga', '疑似NMEA GGA（座標）']], v => { s.format = v; s.unit = v === 'hzv' ? 'mil' : 'dms'; draw(); })),
          s.format === 'gdm' && field('角度の単位', sel(s.unit, [['dms', '度.分秒（123.4506）'], ['deg', '度・小数（123.7517）'], ['gon', 'グラード'], ['mil', 'ミル']], v => { s.unit = v; })),
          h('p', { class: 'muted' }, 'Trimble Accessの「データ出力」で同じ形式・単位（m）を選びます。初回は既知点を観測して、角度と距離が正しいことを確認してください。'),
          h('p', { class: 'muted' }, 'Sシリーズ本体との直接接続（観測の指示・自動追尾）にはまだ対応していません。')].filter(Boolean) : []),
        ...(s.driver === 'sim' ? [h('p', { class: 'muted' }, '実機なしで操作を試せます。図面の「目標」ツールでプリズムの位置を決めて観測します。観測値は架空のものです。')] : []));
      if (isBt(s.driver)) Native.btDevices();
    };
    draw();
    dialog('TSとの接続', body, [['通信ログ', () => { logDialog(); return false; }], ...(app.ts.state !== 'disconnected' ? [['切断', disconnect, 'danger']] : []), ['閉じる'], ['接続する', () => { app.set = s; save(); connect(); if (s.driver === 'test') logDialog(); }, 'pri']]);
  }
  function logDialog() {
    const pre = h('pre', { style: 'min-height:30vh' }), sum = h('p', { class: 'muted' });
    const draw = () => {
      if (logView === draw && !pre.isConnected && pre.shown) { logView = null; return; }
      const n = app.log.reduce((a, e) => a + (e.raw ? e.raw.length : 0), 0);
      sum.textContent = n ? `受信 ${n}バイト（最新の40件を表示。保存では全件）` : 'まだデータは届いていません。';
      pre.textContent = logText(app.log.slice(-40)); pre.scrollTop = pre.scrollHeight;
    };
    const full = () => {
      const saved = Native.readLog();
      if (!app.log.length && !saved) throw new Error('まだ記録がありません');
      return (logText(app.log) + (saved ? '\n\n==== 端末に残した記録（前回までの分も含む） ====\n' + saved : '')).replace(/\n/g, '\r\n') + '\r\n';
    };
    logView = draw;
    dialog('通信ログ', h('div', null, sum, pre), [['消去', () => { confirmDlg('記録の消去', '端末に残した記録も消します。元に戻せません。', '消去する', () => { app.log = []; Native.clearLog(); draw(); }); return false; }],
      ...(Native.share ? [['共有', () => { const t = full(); if (t.length > 100000) throw new Error('記録が大きいため共有できません。「保存」を使ってください'); Native.share('S7通信ログ', t); return false; }]] : []),
      ['保存', () => { Native.saveFile('S7通信ログ.txt', 'text/plain', new TextEncoder().encode(full())); return false; }, 'pri'], ['閉じる', () => { logView = null; }]]);
    draw(); pre.shown = true;
  }

  // ---------------------------------------------------------------- 図面の操作
  const TOOLS = [['select', '選択'], ['line', '結線'], ['dist', '測距'], ['text', '文字'], ['sim', '目標']];
  const HINT = { line: '点を順にタップすると、選択中の属性の線でつなぎます', dist: '点か場所をタップすると距離と面積を表示します', text: '文字を置く場所をタップしてください', sim: '練習用プリズムの位置をタップしてください' };
  function onTap(px, py) {
    const p = map.hitPoint(px, py), w = map.world(px, py), t = app.tool;
    if (t === 'select') { const f = p ? null : map.hitFeat(px, py); app.sel = p ? { point: p.id } : f ? { feat: f.id } : null; return refresh(); }
    if (t === 'dist') { app.measure = app.measure.concat(p ? { x: p.x, y: p.y, z: p.z } : { x: w.x, y: w.y, z: null }); return refresh(); }
    if (t === 'sim') { const st = app.job.station; app.simTarget = p ? { x: p.x, y: p.y, z: p.z } : { x: w.x, y: w.y, z: st && st.z != null ? st.z : 0 }; return refresh(); }
    if (t === 'text') { const i = h('input'), z = numIn(0.5, () => {}); dialog('文字を置く', h('div', null, field('文字', i), field('高さ（図面上の m）', z)), [['やめる'], ['決定', () => { const s = i.value.trim(), n = toNum(z.value, '高さ'); if (!s) throw new Error('文字を入力してください'); if (n <= 0) throw new Error('高さは正の値で入力してください'); commit({ feats: app.job.feats.concat({ id: uid(), code: 'misc', type: 'text', text: s, h: n, pts: [{ x: w.x, y: w.y, z: null }] }) }); refresh(); }, 'pri']]); i.focus(); return; }
    if (t === 'line') {
      if (!p) return toast('点をタップしてください', true);
      const code = app.codes.find(c => app.code(c).type !== 'point');
      if (!code) return toast('「観測」で線の属性（道路縁など）を選んでください', true);
      const v = { x: p.x, y: p.y, z: p.z, pid: p.id }, cur = app.job.feats.find(f => f.id === app.open[code]);
      if (cur && cur.pts.length > 2 && cur.pts[0].pid === p.id) { app.codes = [code]; return endLine(true); }
      if (cur && cur.pts[cur.pts.length - 1].pid === p.id) return;
      if (cur) commit({ feats: app.job.feats.map(f => f === cur ? Object.assign({}, f, { pts: f.pts.concat(v) }) : f) });
      else { const f = { id: uid(), code, type: 'line', closed: false, curve: app.curve, pts: [v] }; commit({ feats: app.job.feats.concat(f) }, { open: Object.assign({}, app.open, { [code]: f.id }) }); }
      refresh();
    }
  }
  function selBar() {
    const b = $('selBar'), s = app.sel, box = (...t) => h('div', { class: 'box' }, ...t); b.replaceChildren();
    if (app.tool === 'dist' && app.measure.length) {
      const m = app.measure, n = m.length; let len = 0; for (let i = 1; i < n; i++) len += S.dist(m[i - 1], m[i]);
      const a = m[n - 2], c = m[n - 1];
      b.append(box(n < 2 ? '次の点をタップ' : `最後の2点 ${f3(S.dist(a, c))} m　方向角 ${S.fmtDms(S.azimuth(a, c))}` + (a.z != null && c.z != null ? `　比高 ${f3(c.z - a.z)}` : '') + (n > 2 ? `　延長 ${f3(len)} m　面積 ${S.area(m).toFixed(2)} ㎡` : '')), btn('消去', () => { app.measure = []; refresh(); }));
    } else if (app.tool === 'line' && openLines().length) b.append(btn('線を終了', guard(() => endLine(false))), btn('閉じる', guard(() => endLine(true))));
    else if (s && s.point && pt(s.point)) {
      const p = pt(s.point);
      b.append(box(h('b', null, p.name), ` X ${f3(p.x)}　Y ${f3(p.y)}　標高 ${f3(p.z)}`), btn('編集', () => editPoint(p)), btn('測設する', () => { app.stake = { mode: 'point', target: p, a: null, b: null, res: null }; app.tab = 'stake'; refresh(); }),
        btn('削除', () => { delPoint(p.id); toast('削除しました（「戻す」で復元できます）'); }, 'danger'));
    } else if (s && s.feat) {
      const f = app.job.feats.find(q => q.id === s.feat); if (!f) return;
      const chg = ch => { commit({ feats: app.job.feats.map(q => q === f ? Object.assign({}, f, ch) : q) }); refresh(); };
      const line = f.type === 'line', loop = f.closed ? f.pts.concat(f.pts[0]) : f.pts; let len = 0; for (let i = 1; i < loop.length; i++) len += S.dist(loop[i - 1], loop[i]);
      b.append(box(h('b', null, f.type === 'text' ? f.text : app.code(f.code).name), line ? `　延長 ${f3(len)} m` + (f.closed ? `　面積 ${S.area(f.pts).toFixed(2)} ㎡` : '') : ''));
      if (f.type !== 'text') b.append(h('select', { style: 'width:auto', onchange: e => { const open = {}; for (const k in app.open) if (app.open[k] !== f.id) open[k] = app.open[k]; commit({ feats: app.job.feats.map(q => q === f ? Object.assign({}, f, { code: e.target.value }) : q) }, { open }); refresh(); } }, CODES.filter(c => (c.type === 'point') === !line).map(c => { const o = h('option', { value: c.id }, c.name); o.selected = c.id === f.code; return o; })));
      if (line && f.pts.length > 2) b.append(btn(f.closed ? '開く' : '閉じる', () => chg({ closed: !f.closed })), btn(f.curve ? '直線に' : '曲線に', () => chg({ curve: !f.curve })));
      if (line && !app.isOpen(f.id)) b.append(btn('続きを観測', () => { app.open = Object.assign({}, app.open, { [f.code]: f.id }); app.codes = [f.code]; app.tab = 'obs'; app.sel = null; if (f.closed) chg({ closed: false }); else refresh(); }));
      b.append(btn('削除', () => { commit({ feats: app.job.feats.filter(q => q !== f) }); app.sel = null; refresh(); toast('削除しました（「戻す」で復元できます）'); }, 'danger'));
    }
  }
  function layerDialog() {
    const v = app.view, ck = (t, on, fn) => h('label', { class: 'c' }, h('input', { type: 'checkbox', checked: on, onchange: e => { fn(e.target.checked); save(); map.redraw(); } }), t);
    dialog('表示の切り替え', h('div', null, ck('点名', v.names, c => { v.names = c; }), ck('標高', v.heights, c => { v.heights = c; }), h('h3', null, '属性'), h('div', { style: 'display:grid;grid-template-columns:1fr 1fr' }, CODES.map(c => ck(c.name, !v.hidden[c.id], on => { if (on) delete v.hidden[c.id]; else v.hidden[c.id] = true; })))), [['閉じる', null, 'pri']]);
  }

  // ---------------------------------------------------------------- 画面更新
  function header() {
    $('jobBtn').textContent = app.job.name; const st = app.job.station, r = app.reading;
    $('stn').className = 'stn' + (st ? '' : ' warn');
    $('stn').replaceChildren(h('div', null, st ? `器械点 ${st.name}　器械高 ${f3(st.ih)}` : '器械設置: まだ'), r ? h('div', null, r.sd !== undefined ? `水平角 ${S.fmtDms(r.ha)}　鉛直角 ${S.fmtDms(r.va)}　斜距離 ${f3(r.sd)}` : `受信座標 X ${f3(r.x)}　Y ${f3(r.y)}`) : '');
    const t = $('tsBtn'); t.className = 'ts ' + app.ts.state;
    t.textContent = { connected: (app.set.driver === 'test' ? 'テスト: ' : '') + (app.ts.text || app.set.btName || '接続中'), connecting: '接続しています', error: '接続エラー' }[app.ts.state] || 'TS未接続';
  }
  const PANELS = { obs: ['観測', obsPanel], setup: ['器械', setupPanel], stake: ['測設', stakePanel], pts: ['点', ptsPanel], job: ['現場', jobPanel] };
  function panel() {
    $('tabs').replaceChildren(...Object.keys(PANELS).map(k => btn(PANELS[k][0], () => { app.tab = k; refresh(); $('panel').scrollTop = 0; }, app.tab === k ? 'on' : '')));
    const y = $('panel').scrollTop; $('panel').replaceChildren(...PANELS[app.tab][1]().flat().filter(Boolean)); $('panel').scrollTop = y;
  }
  function tools() {
    const sim = app.set.driver === 'sim' && app.ts.state === 'connected';
    if (app.tool === 'sim' && !sim) app.tool = 'select';
    $('tools').replaceChildren(...TOOLS.filter(t => t[0] !== 'sim' || sim).map(t => btn(t[1], () => { app.tool = t[0]; app.sel = null; app.measure = []; refresh(); }, app.tool === t[0] ? 'on' : '')));
    $('viewTools').replaceChildren(btn('全体', () => map.fit(extent())), btn('＋', () => map.zoomAt(1.5, map.w / 2, map.h / 2)), btn('－', () => map.zoomAt(1 / 1.5, map.w / 2, map.h / 2)), btn('表示', layerDialog),
      btn('戻す', () => travel(app.undo, app.redo), '', { disabled: !app.undo.length }), btn('やり直す', () => travel(app.redo, app.undo), '', { disabled: !app.redo.length }));
    $('hint').replaceChildren(HINT[app.tool] ? h('span', null, HINT[app.tool]) : '');
  }
  function refresh() { header(); panel(); tools(); selBar(); map.redraw(); }

  // ---------------------------------------------------------------- 起動
  function boot() {
    let st = {}; try { st = JSON.parse(Native.read('state')) || {}; } catch (e) { /* 初回 */ }
    Object.assign(app.set, st.set); Object.assign(app.view, st.view);
    if (st.codes) app.codes = st.codes.slice(0, 1); if (typeof st.th === 'number') app.th = st.th; if (st.next) app.next = st.next;
    let j = null;
    for (const id of [st.job].concat(Native.list())) { if (j || !id) continue; try { j = JSON.parse(Native.read(id)); } catch (e) { /* 壊れた現場は飛ばす */ } }
    app.job = j || newJob('新しい現場'); map = new MapView($('map'), app); app.map = map;
    openJob(app.job);
    if (!j) { app.tab = 'pts'; refresh(); }
    $('jobBtn').addEventListener('click', () => { app.tab = 'job'; refresh(); }); $('tsBtn').addEventListener('click', tsDialog);
  }
  /** Androidの戻るボタン。画面側で処理したら true */
  window.onBack = () => { const m = $('modal').lastElementChild; if (m) { const c = [...m.querySelectorAll('.foot button')].find(b => ['やめる', '閉じる'].includes(b.textContent)); if (c) c.click(); return true; } if (app.sel) { app.sel = null; refresh(); return true; } return false; };
  window.addEventListener('error', e => Native.addLog('画面のエラー ' + e.message + ' ' + (e.filename || '').split('/').pop() + ':' + e.lineno));
  window.addEventListener('unhandledrejection', e => Native.addLog('画面のエラー ' + (e.reason && e.reason.message)));
  boot();
  Native.checkUpdate(true);
})();
