// Android側を模したブリッジで、Bluetooth受信の経路（権限後の一覧→接続→設置→観測→再接続）を確かめる
const { chromium } = require('playwright'), A = require('assert'), path = require('path');
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 800 } }), errs = [];
  p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    const m = {}, L = window.nlog = []; window.rx = s => onNative('btData', { b64: btoa(s) });
    window.Android = { read: k => m[k] || '', write: (k, v) => { m[k] = v; return true; }, remove: k => delete m[k], list: () => JSON.stringify(Object.keys(m).filter(k => k.startsWith('job-'))),
      saveFile() {}, openFile() { onNative('file', { name: 'a.sim', b64: btoa('A00,\r\nA01,1,K1,0.000,0.000,10.000,\r\nA01,2,K2,50.000,0.000,10.000,\r\nA99,\r\n') }); },
      btDevices() { setTimeout(() => onNative('btDevices', { list: [{ address: '00:11:22:33:44:55', name: 'TSC-TEST' }].concat(window.sena ? [{ address: '00:01:95:00:00:01', name: 'SD1000Uv2.0.4-000001' }] : []) })); }, btOpen(a) { window.opened = a; L.push('open'); setTimeout(() => onNative('btState', { state: 'connected', text: 'TSC-TEST' })); }, btClose() {}, readLog: () => L.join('\n'), clearLog() { L.length = 0; }, addLog(s) { L.push(s); }, share(t, s) { window.shared = s; }, version: () => '0.0.1', checkUpdate(q) { L.push('check ' + q); if (!q) setTimeout(() => onNative('update', { state: 'available', text: '9.9.9', notes: '試験用の版' })); }, installUpdate() { L.push('install'); setTimeout(() => onNative('update', { state: 'error', text: '更新できませんでした: 試験', notes: '' })); }, openUpdatePage() { L.push('browser'); } };
  });
  await p.goto('file://' + path.resolve(__dirname, '../app/src/main/assets/index.html'));
  const B = (t, r) => (r || p).getByRole('button', { name: t, exact: true }).click(), L = (t, r) => p.locator((r || '#panel') + ' label.f', { hasText: new RegExp('^' + t) }).locator('select');
  await B('ファイル読込'); await B('読み込む');
  await B('TS未接続'); await L('接続方法', '.dlg').selectOption('recv'); await L('接続する機器', '.dlg').selectOption({ label: 'TSC-TEST' }); await B('接続する');
  await p.getByRole('button', { name: 'TSC-TEST' }).waitFor(); A.equal(await p.evaluate(() => opened), '00:11:22:33:44:55');
  await B('器械'); await L('器械点').selectOption({ label: 'K1' }); await L('後視点').selectOption({ label: 'K2' });
  await p.evaluate(() => rx('7=10.0000 8=90.0000 9=99.000\r\n')); // 観測前の古い値は使われない
  await B('後視を観測'); await p.evaluate(() => { rx('7=10.0000 8=90.00'); rx('00 9=50.004\r\n'); });
  await p.getByText('水平距離 +4 mm').waitFor(); await B('この結果で設置する');
  await B('観測', p.locator('#panel')); await p.evaluate(() => rx('7=100.0000 8=90.0000 9=20.000\r\n')); await p.waitForFunction(() => app.last);
  const q = await p.evaluate(() => app.last.q); A.ok(Math.abs(q.x) < 0.001 && Math.abs(q.y - 20) < 0.001 && Math.abs(q.z - 10) < 0.001, JSON.stringify(q));
  await p.evaluate(() => onNative('btState', { state: 'error', text: '' })); await B('観測', p.locator('#panel')); await p.getByText('TSが接続されていません').waitFor();
  // S7通信テスト: 制御文字と8ビット目を含むデータを、そのまま記録する。TSへは送らない
  await p.locator('#tsBtn').click(); await L('接続方法', '.dlg').selectOption('test'); await L('接続する機器', '.dlg').selectOption({ label: 'TSC-TEST' }); await B('接続する');
  await p.getByText('接続しました: TSC-TEST').waitFor(); await p.evaluate(() => { window.sf = null; Android.saveFile = (n, m, b) => { sf = new TextDecoder().decode(Uint8Array.from(atob(b), c => c.charCodeAt(0))); }; rx('\x02AB 12\x03\xff\r\n'); });
  await p.getByText('<STX>AB 12<ETX><ff><CR><LF>').waitFor(); if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'bt-test.png') });
  await B('保存'); A.match(await p.evaluate(() => sf), /02 41 42 20 31 32 03 ff 0d 0a[\s\S]*端末に残した記録[\s\S]*通信テスト開始/); await B('共有'); A.match(await p.evaluate(() => shared), /02 41 42/); await B('閉じる');
  await B('観測', p.locator('#panel')); await p.getByText('S7通信テスト中は観測できません').waitFor();
  // まっさらな端末: はじめから通信テストが選ばれ、SD1000Uも自動で選ばれる
  await p.addInitScript(() => { window.sena = true; }); await p.reload(); await p.locator('#tsBtn').click();
  A.equal(await L('接続方法', '.dlg').inputValue(), 'test'); await p.waitForFunction(() => [...document.querySelectorAll('.dlg select')].some(s => s.value === '00:01:95:00:00:01'));
  await B('接続する'); await p.getByText('接続しました').waitFor(); A.equal(await p.evaluate(() => opened), '00:01:95:00:00:01');
  // 更新: 起動時は静かに確認し、入らないときはブラウザで入れる道を出す
  await B('閉じる'); A.ok(await p.evaluate(() => nlog.includes('check true')));
  await B('現場', p.locator('#tabs')); await B('更新を確認'); await p.getByText('試験用の版').waitFor(); await B('更新する');
  await B('ブラウザで入れる'); A.ok(await p.evaluate(() => nlog.includes('install') && nlog.includes('browser')));
  A.deepEqual(errs, []); await b.close(); console.log('Bluetooth受信テスト OK');
})().catch(e => { console.error(e); process.exit(1); });
