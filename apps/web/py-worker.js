// Terminal Python do fliperama: roda o código num Python (Pyodide) isolado dentro deste worker.
// Sem página, sem login, sem rede: o servidor manda este arquivo com uma política que só deixa
// carregar o próprio Python do CDN; depois de carregado, as portas de rede são removidas.
let py = null, ready = null, out = '';
const CUT = 4000;
function lock() {
  for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'Worker', 'SharedWorker', 'BroadcastChannel', 'WebTransport', 'indexedDB', 'caches']) {
    try {
      let o = self; while (o) { const d = Object.getOwnPropertyDescriptor(o, k); if (d && d.configurable) delete o[k]; o = Object.getPrototypeOf(o); }
      Object.defineProperty(self, k, { value: undefined, writable: false, configurable: false });
    } catch (e) {}
  }
}
self.onmessage = async (e) => {
  const { id, code, indexURL } = e.data || {};
  try {
    if (!ready) ready = (async () => {
      const { loadPyodide } = await import(indexURL + 'pyodide.mjs');
      py = await loadPyodide({ indexURL });
      py.setStdout({ batched: (s) => { if (out.length < CUT) out += s + '\n'; } });
      py.setStderr({ batched: (s) => { if (out.length < CUT) out += s + '\n'; } });
      // o Python não enxerga o JavaScript
      py.runPython("import sys\nsys.modules['js'] = None\nsys.modules['pyodide_js'] = None");
      lock();
    })();
    await ready;
    out = '';
    const r = await py.runPythonAsync(String(code || ''));
    if (r !== undefined && r !== null && String(r) !== 'None') out += String(r) + '\n';
    if (r && typeof r.destroy === 'function') r.destroy();
    postMessage({ id, ok: true, out: out.slice(0, CUT) || '(sem saída)' });
  } catch (err) {
    let msg = String((err && err.message) || err); const i = msg.indexOf('File "<exec>"');
    if (i >= 0) msg = 'Erro:\n  ' + msg.slice(i).replace('File "<exec>", ', '');
    postMessage({ id, ok: false, out: (out + msg).slice(-CUT) });
  }
};
