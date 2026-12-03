// Roda Python no worker isolado (py-worker.js). Um worker vivo por vez; se passar do tempo, é encerrado.
const PYODIDE = (typeof window !== 'undefined' && window.NOSCROLL_PYODIDE) || 'https://cdn.jsdelivr.net/npm/pyodide@314.0.8/';
let w = null, loaded = false, seq = 0; const pend = new Map();
function worker() {
  if (!w) {
    w = new Worker('py-worker.js', { type: 'module' });
    w.onmessage = (e) => { const p = pend.get(e.data && e.data.id); if (p) { pend.delete(e.data.id); p(e.data); } };
    w.onerror = (e) => { for (const [, p] of pend) p({ ok: false, out: 'O terminal travou: ' + (e.message || 'erro') }); pend.clear(); try { w.terminate(); } catch (x) {} w = null; loaded = false; };
  }
  return w;
}
export function runPython(code, { timeout = 8000 } = {}) {
  return new Promise((res) => {
    const id = ++seq, first = !loaded;
    const t = setTimeout(() => { pend.delete(id); try { w && w.terminate(); } catch (x) {} w = null; loaded = false; res({ ok: false, out: first ? 'O Python não carregou a tempo. Tente de novo.' : `Tempo esgotado: o código passou de ${timeout / 1000} s e foi interrompido.` }); }, first ? timeout + 60000 : timeout);
    pend.set(id, (d) => { clearTimeout(t); loaded = true; res(d); });
    worker().postMessage({ id, code: String(code).slice(0, 6000), indexURL: PYODIDE });
  });
}
export const pythonLoaded = () => loaded;
