// Terminal Python do fliperama: roda o código num Python (Pyodide) isolado dentro deste worker.
// Sem página, sem login, sem rede: o servidor manda este arquivo com uma política que só deixa
// carregar o próprio Python do CDN; depois de carregado, as portas de rede são removidas.
let py = null, ready = null, out = '';
// biblioteca "cidade": o programa descreve peças e, se rodar sem erro, elas viram obra no terreno
const CIDADE = `"""Biblioteca da cidade do NO SCROLL: cada chamada adiciona uma peça à obra deste disquete.
Terreno de 19 x 19 m; x e z são o centro da peça, y é a altura da base (até 16 m). Máximo de 24 peças por execução."""
TERRENO = 19
ALTURA_MAX = 16
MATERIAIS = ('pedra', 'tijolo', 'madeira', 'concreto', 'vidro', 'telha', 'metal', 'grama', 'agua', 'branco', 'preto')
_pecas = []
_CORES = {'verde': 'grama', 'azul': 'agua', 'vermelho': 'tijolo', 'vermelha': 'tijolo', 'laranja': 'telha', 'cinza': 'concreto',
          'marrom': 'madeira', 'branca': 'branco', 'preta': 'preto', 'transparente': 'vidro', 'prata': 'metal', 'prateado': 'metal'}
def _mat(m):
    m = str(m).strip().lower()
    if m in MATERIAIS or m == 'luz':
        return m
    if m in _CORES:
        print(f"(cidade: '{m}' virou o material '{_CORES[m]}')")
        return _CORES[m]
    print(f"(cidade: material '{m}' não existe; usei 'concreto'. Opções: {', '.join(MATERIAIS)})")
    return 'concreto'
def _add(f, x, y, z, l, a, p, m, r=0):
    if len(_pecas) >= 24:
        raise RuntimeError('limite de 24 peças por execução')
    _pecas.append({'f': f, 'x': float(x), 'y': float(y), 'z': float(z), 'l': float(l), 'a': float(a), 'p': float(p), 'm': _mat(m), 'r': float(r)})
def caixa(x, y, z, largura, altura, profundidade, material='concreto', giro=0): _add('caixa', x, y, z, largura, altura, profundidade, material, giro)
def cilindro(x, y, z, diametro, altura, material='metal'): _add('cilindro', x, y, z, diametro, altura, diametro, material)
def telhado(x, y, z, largura, altura, profundidade, material='telha', giro=0): _add('telhado', x, y, z, largura, altura, profundidade, material, giro)
def esfera(x, y, z, diametro, material='vidro'): _add('esfera', x, y, z, diametro, diametro, diametro, material)
def luz(x, y, z): _add('luz', x, y, z, 0.3, 0.3, 0.3, 'luz')
def tela(x, y, z, largura, altura, giro=0): _add('tela', x, y, z, largura, altura, 0.2, 'preto', giro)
def pecas(): return len(_pecas)
`;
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
      py.FS.writeFile('/home/pyodide/cidade.py', CIDADE);
      py.runPython("import sys\nif '/home/pyodide' not in sys.path: sys.path.insert(0, '/home/pyodide')\nsys.modules['js'] = None\nsys.modules['pyodide_js'] = None");
      lock();
    })();
    await ready;
    out = '';
    py.runPython("import cidade\ncidade._pecas.clear()");
    const r = await py.runPythonAsync(String(code || ''));
    if (r !== undefined && r !== null && String(r) !== 'None') out += String(r) + '\n';
    if (r && typeof r.destroy === 'function') r.destroy();
    let pieces = []; try { pieces = JSON.parse(py.runPython("import json, cidade\njson.dumps(cidade._pecas)")); } catch (x) {}
    postMessage({ id, ok: true, out: out.slice(0, CUT) || (pieces.length ? '' : '(sem saída)'), pieces });
  } catch (err) {
    let msg = String((err && err.message) || err); const i = msg.indexOf('File "<exec>"');
    if (i >= 0) msg = 'Erro:\n  ' + msg.slice(i).replace('File "<exec>", ', '');
    postMessage({ id, ok: false, out: (out + msg).slice(-CUT) });
  }
};
