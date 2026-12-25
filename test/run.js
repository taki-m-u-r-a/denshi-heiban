const test = require('node:test'), A = require('node:assert');
const J = '../app/src/main/assets/js/', S = require(J + 'survey.js'), F = require(J + 'formats.js'), T = require(J + 'ts.js');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= (e || 1e-6), `${m || ''} ${a} != ${b}`);
const obsFrom = (st, p, th, rot) => { const hd = S.dist(st, p), dz = p.z + th - st.z - st.ih; return { ha: S.norm(S.azimuth(st, p) - rot), va: Math.atan2(hd, dz), sd: Math.hypot(hd, dz) }; };

test('度分秒', () => {
  near(S.parseDms('123-45-06') * S.R2D, 123.751666667, 1e-8); near(S.parseDms('123.4506'), S.parseDms('123-45-06'), 1e-12);
  A.equal(S.fmtDms(S.parseDms('359-59-59')), '359-59-59'); A.equal(S.fmtDms(S.TAU - 1e-9), '0-00-00');
  A.ok(isNaN(S.parseDms('12-75-00'))); A.ok(isNaN(S.parseDms('abc'))); near(S.parseDms('90') * S.R2D, 90);
});
test('既知点設置→放射で元の座標に戻る（正・反）', () => {
  const st = { x: -36500, y: -26700, z: 12.3, ih: 1.52 }, bs = { x: -36450, y: -26660, z: 13 }, p = { x: -36530.123, y: -26711.456, z: 11.2 }, rot = 2.1;
  const r = S.orientKnown(st, bs, obsFrom(st, bs, 1.6, rot), 1.6); near(r.dHd, 0); near(r.dZ, 0);
  st.orient = r.orient;
  const o = obsFrom(st, p, 1.3, rot);
  for (const q of [o, { ha: S.norm(o.ha + Math.PI), va: S.TAU - o.va, sd: o.sd }]) { const v = S.polar(st, q, 1.3); near(v.x, p.x); near(v.y, p.y); near(v.z, p.z); }
});
test('オフセットは器械から見た奥・右', () => {
  const st = { x: 0, y: 0, z: 0, ih: 0, orient: 0 }, o = { ha: 0, va: Math.PI / 2, sd: 10 };
  const v = S.polar(st, o, 0, {}, { fwd: 1, right: 2, up: 0.5 }); near(v.x, 11); near(v.y, 2); near(v.z, 0.5);
});
test('後方交会 2点・3点・誤差あり・悪条件', () => {
  const st = { x: 100, y: 200, z: 5, ih: 1.5 }, P = [{ x: 150, y: 210, z: 6 }, { x: 90, y: 260, z: 4 }, { x: 60, y: 150, z: 5.5 }], rot = 5;
  for (const n of [2, 3]) { const r = S.resection(P.slice(0, n).map(pt => ({ pt, th: 1.4, obs: obsFrom(st, pt, 1.4, rot) })), 1.5); near(r.station.x, 100); near(r.station.y, 200); near(r.station.z, 5); near(S.normPi(r.station.orient - rot), 0); near(r.max, 0); }
  const bad = P.map(pt => ({ pt, th: 1.4, obs: obsFrom(st, pt, 1.4, rot) })); bad[1].obs.sd += 0.05;
  A.ok(S.resection(bad, 1.5).max > 0.015);
  A.throws(() => S.resection(bad.slice(0, 1), 1.5));
  A.throws(() => S.resection([bad[0], bad[0]], 1.5));
});
test('測設・測線・面積・4点目', () => {
  const d = S.stakeDelta({ x: 0, y: 0 }, { x: 9, y: 1, z: 1 }, { x: 10, y: 0, z: 2 }); near(d.fwd, 1); near(d.right, -1); near(d.up, 1);
  const l = S.lineOffset({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: -2, y: 4 }); near(l.along, 4); near(l.off, 2);
  near(S.area([{ x: 0, y: 0 }, { x: 0, y: 4 }, { x: 3, y: 4 }, { x: 3, y: 0 }]), 12);
  const q = S.fourth({ x: 0, y: 0 }, { x: 0, y: 4 }, { x: 3, y: 4 }); near(q.x, 3); near(q.y, 0);
});
test('Shift_JISとSIMA/CSVの往復', () => {
  const job = { name: '現場①〜表', points: [{ name: 'T-1 能ソ表', x: -1.2345, y: 2, z: null, kind: 'ctrl' }, { name: '点2', x: 3, y: 4, z: 5.1, kind: 'obs' }], feats: [], obs: [] };
  const b = F.encodeSjis(F.writeSima(job)); A.ok(!Buffer.from(b).includes('?'));
  const r = F.parseSima(F.decodeText(b)); A.equal(r.pts.length, 2); A.equal(r.pts[0].name, 'T-1 能ソ表'); A.equal(r.pts[0].z, null); near(r.pts[0].x, -1.2345, 0.0006); near(r.pts[1].z, 5.1);
  const c = F.parseCsv(F.decodeText(F.encodeSjis(F.writeCsv(job, () => '')))); A.equal(c.pts.length, 2); A.equal(c.pts[1].name, '点2'); near(c.pts[1].x, 3);
  A.deepEqual(F.parseCsv('1,K1,10,20,30').pts[0], { no: '1', name: 'K1', x: 10, y: 20, z: 30 });
  A.deepEqual(F.parseCsv('1,K1,10,20').pts[0], { no: '1', name: 'K1', x: 10, y: 20, z: null });
  A.deepEqual(F.parseCsv('101,10,20,30').pts[0], { no: '', name: '101', x: 10, y: 20, z: 30 });
});
test('DXFの構造', () => {
  const p = { x: 1, y: 2, z: 3 };
  const s = F.writeDxf({ points: [{ name: 'A', kind: 'obs', code: 'road', x: 1, y: 2, z: 3 }], feats: [{ code: 'road', type: 'line', pts: [p, { x: 5, y: 6, z: null }], closed: false }] }, [{ id: 'road', name: '道路縁', aci: 1 }]);
  const t = s.trim().split('\r\n'); A.equal(t.length % 2, 0);
  const c = k => t.filter((v, i) => i % 2 && v === k).length; A.equal(c('SECTION'), c('ENDSEC')); A.equal(c('TABLE'), c('ENDTAB')); A.equal(c('VERTEX'), 2); A.equal(t.at(-1), 'EOF');
});
test('Trimble Accessデータ出力の解析', () => {
  const g = T.parseLine('$GPGGA,023128.00,832518.67,N,452487.66,E,1,05,1.0,37.48,M,0.0,M,0.0,0001*49', 'gga'); A.deepEqual(g, { x: 832518.67, y: 452487.66, z: 37.48 });
  A.equal(T.parseLine('$GPGGA,023128.00,832518.68,N,452487.66,E,1,05,1.0,37.48,M,0.0,M,0.0,0001*49', 'gga'), null);
  const h = T.parseLine('   SD   2.76  Hz 253.49  V1 1583.47', 'hzv', 'mil'); near(h.sd, 2.76); near(h.ha, 253.49 * Math.PI / 3200);
  const d = T.parseLine('7=123.4506 8=90.0000 9=12.345', 'gdm', 'dms'); near(d.ha, S.parseDms('123-45-06')); near(d.sd, 12.345);
  A.equal(T.parseLine('7=123.4506 8=90.0000', 'gdm', 'dms'), null); A.equal(T.parseLine('37=0 38=0 39=0', 'gdm'), null);
});
test('受信型は押下後の値だけを使う', async () => {
  const d = new T.ReceiveDriver({ open() {}, close() {} }, { format: 'gdm', unit: 'dms', timeout: 30 });
  d.onData('7=1.0000 8=90.0000 9=1.0\r\n7=2.00'); const p = d.measure(); d.onData('00 8=90.0000 9=2.0\r\n'); near((await p).sd, 2);
  await A.rejects(d.measure(), /届きません/);
});
test('模擬TS', async () => {
  const s = new T.SimDriver({ noise: 0, delay: 0 }), st = { x: 0, y: 0, z: 0, ih: 1.5, orient: s.rot }; s.place(st, 1.5); s.aim({ x: 10, y: 5, z: 1 }, 1.3);
  const v = S.polar(st, await s.measure(), 1.3); near(v.x, 10); near(v.y, 5); near(v.z, 1);
});
