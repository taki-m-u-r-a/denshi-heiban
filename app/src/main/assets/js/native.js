/* Android本体との橋渡し。ブラウザで開いたとき（練習・動作確認用）は localStorage とダウンロードで代用する */
(function (root) {
  'use strict';
  const A = root.Android, handlers = {};
  root.onNative = (type, data) => { if (handlers[type]) handlers[type](data); };
  const toB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); };
  const fromB64 = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
  const web = {
    read: k => localStorage.getItem('hb:' + k),
    write: (k, v) => { try { localStorage.setItem('hb:' + k, v); return true; } catch (e) { return false; } },
    remove: k => localStorage.removeItem('hb:' + k),
    list: () => JSON.stringify(Object.keys(localStorage).filter(k => k.startsWith('hb:job-')).map(k => k.slice(3)))
  };
  const N = A || web;
  root.Native = {
    isApp: !!A,
    on(type, fn) { handlers[type] = fn; },
    read: k => N.read(k) || null, write: (k, v) => N.write(k, v), remove: k => N.remove(k), list: () => JSON.parse(N.list()),
    saveFile(name, mime, bytes) {
      if (A) return A.saveFile(name, mime, toB64(bytes));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: mime })); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000); root.onNative('saved', { ok: true });
    },
    openFile() {
      if (A) return A.openFile();
      const i = document.createElement('input'); i.type = 'file';
      i.onchange = () => { const f = i.files[0]; if (f) f.arrayBuffer().then(b => root.onNative('file', { name: f.name, bytes: new Uint8Array(b) })); }; i.click();
    },
    fileBytes: d => d.bytes || fromB64(d.b64),
    btDevices() { if (A) A.btDevices(); else root.onNative('btDevices', { error: 'Bluetooth接続はAndroidアプリでのみ使えます' }); },
    readLog: () => A ? A.readLog() : '', clearLog() { if (A) A.clearLog(); }, addLog(s) { if (A) A.addLog(s); },
    version: () => A ? A.version() : null, checkUpdate(q) { if (A) A.checkUpdate(!!q); }, installUpdate() { if (A) A.installUpdate(); }, openUpdatePage() { if (A) A.openUpdatePage(); },
    share: A ? (t, s) => A.share(t, s) : null,
    port: { open: a => { if (A) A.btOpen(a); }, close: () => { if (A) A.btClose(); } }
  };
})(this);
