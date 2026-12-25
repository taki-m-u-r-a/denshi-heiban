// 練習モードで一通り操作する画面テスト。node test/ui.js [スクリーンショットの保存先]
const { chromium } = require('playwright'), A = require('assert'), path = require('path'), fs = require('fs');
const out = process.argv[2];
(async () => {
  const root = path.resolve(__dirname, '../app/src/main/assets'), types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
  const srv = require('http').createServer((q, r) => { const f = path.join(root, path.normalize(q.url)); if (!fs.existsSync(f)) { r.writeHead(204); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] }); r.end(fs.readFileSync(f)); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 800 }, acceptDownloads: true }), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`);
  p.setDefaultTimeout(5000);
  const L = t => p.locator('#panel label.f', { hasText: new RegExp('^' + t) }).locator('select');
  const B = (t, r) => (r || p).getByRole('button', { name: t, exact: true }).click(), snap = n => out && p.screenshot({ path: path.join(out, n + '.png') });
  const J = f => p.evaluate(f), idle = () => p.waitForFunction(() => !app.busy);
  // 基準点の読み込み
  const csv = path.join(require('os').tmpdir(), 'kijun.csv'); fs.writeFileSync(csv, '点名,X,Y,Z\nT-1,-36500,-26700,10\nT-2,-36460,-26690,10.5\nT-3,-36490,-26660,9.8\n');
  let [fc] = await Promise.all([p.waitForEvent('filechooser'), B('ファイル読込')]); await fc.setFiles(csv); await B('読み込む');
  A.equal(await J(() => app.job.points.length), 3);
  // 接続 → 既知点設置
  await B('TS未接続'); await B('接続する'); await B('器械');
  await L('器械点').selectOption({ label: 'T-1' }); await L('後視点').selectOption({ label: 'T-2' });
  await B('後視を観測'); await p.getByText('後視点までの較差').waitFor(); await snap('setup'); await B('この結果で設置する');
  // 建物を3点+四角、道路縁を観測
  const aim = async (x, y) => { await B('目標'); const q = await p.evaluate(([x, y]) => { const r = document.getElementById('map').getBoundingClientRect(); return [r.x + map2(x, y)[0], r.y + map2(x, y)[1]]; function map2(x, y) { return [app.map.sx({ x, y }), app.map.sy({ x, y })]; } }, [x, y]); await p.mouse.click(q[0], q[1]); };
  const obs = async (x, y) => { await aim(x, y); await B('観測', p.locator('#panel')); await idle(); };
  await B('建物'); for (const q of [[-36480, -26690], [-36480, -26675], [-36470, -26675]]) await obs(...q);
  await B('3点で四角');
  A.deepEqual(await J(() => { const f = app.job.feats[0]; return [f.pts.length, f.closed, Math.abs(Survey.area(f.pts) - 150) < 3]; }), [4, true, true]);
  await B('道路縁'); for (const q of [[-36495, -26695], [-36494, -26680], [-36488, -26670]]) await obs(...q);
  await p.getByLabel('複数の属性').check(); await B('電柱'); await obs(-36487, -26665); await snap('obs');
  A.deepEqual(await J(() => [app.job.feats.length, app.job.feats[1].pts.length, app.job.feats[2].code]), [3, 4, 'pole']);
  await B('線を終了'); await B('戻す'); A.equal(await J(() => app.isOpen(app.job.feats[1].id)), true); await B('やり直す');
  // 測設
  await B('測設'); await L('目標点').selectOption({ label: 'T-3' }); await aim(-36494, -26664); await B('観測', p.locator('#panel')); await idle(); await p.getByText('平面の残り').waitFor(); await snap('stake');
  A.ok(await J(() => Math.abs(app.stake.res.dist - 4 * Math.SQRT2) < 0.2));
  // 選択と編集、削除と復元
  await B('選択'); let c = await J(() => { const r = document.getElementById('map').getBoundingClientRect(), q = app.job.feats[0].pts, m = { x: (q[0].x + q[1].x) / 2, y: (q[0].y + q[1].y) / 2 }; return [r.x + app.map.sx(m), r.y + app.map.sy(m)]; });
  await p.mouse.click(...c); await p.getByText('面積').waitFor(); await snap('select');
  await p.locator('#selBar').getByRole('button', { name: '削除' }).click(); A.equal(await J(() => app.job.feats.length), 2); await B('戻す'); A.equal(await J(() => app.job.feats.length), 3);
  // 後方交会
  await B('器械'); await B('後方交会');
  for (const n of ['T-1', 'T-2', 'T-3']) { await L('視準する既知点').selectOption({ label: n }); await B('この既知点を観測'); await idle(); }
  await p.getByText('最大残差').waitFor(); await snap('resection'); A.ok(await J(() => app.setup.res.max < 0.01)); await B('この結果で設置する');
  A.equal(await J(() => app.job.station.name), 'S1');
  // 書き出し
  await B('現場', p.locator('#tabs')); await snap('job');
  for (const [t, re] of [['DXF図面', /\.dxf$/], ['SIMA座標', /\.sim$/], ['観測手簿', /手簿\.csv$/]]) { const [d] = await Promise.all([p.waitForEvent('download'), B(t)]); A.match(d.suggestedFilename(), re); if (out) await d.saveAs(path.join(out, d.suggestedFilename())); }
  // 開き直しても残っている
  const n = await J(() => app.job.points.length); await p.reload(); A.equal(await J(() => app.job.points.length), n);
  await p.setViewportSize({ width: 412, height: 870 }); await B('観測', p.locator('#tabs')); await snap('phone');
  A.deepEqual(errs, []); await b.close(); srv.close(); console.log('画面テスト OK');
})().catch(e => { console.error(e); process.exit(1); });
