// Arquivos: compartilhar arquivos com pessoas, grupos ou a rede toda, por um link que expira.
// No computador: arrastar e soltar ou colar (Ctrl+V). No celular: escolher o arquivo.
// Cada arquivo mostra o tempo que falta para expirar e o botão Baixar. Duas vistas: lista e ícones grandes.
import { face } from './chat.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtSize = (b) => b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1).replace('.', ',') + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B';
export const fmtLeft = (iso) => { const s = Math.max(0, Math.floor((new Date(iso) - Date.now()) / 1000)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const RISKY = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|apk|dmg|pkg|sh|app|deb|rpm)$/i;
export const DL_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>';
// ícone por tipo de arquivo
export function fileIcon(name, mime, size = 40) {
  const ext = (String(name).match(/\.([a-z0-9]{1,5})$/i) || [, ''])[1].toLowerCase();
  const kind = /^image\//.test(mime) || /^(png|jpe?g|gif|webp|svg|heic)$/.test(ext) ? ['IMG', '#5fd4c4'] : /^video\//.test(mime) || /^(mp4|mov|mkv|webm|avi)$/.test(ext) ? ['VID', '#ff7d6b']
    : /^audio\//.test(mime) || /^(mp3|wav|ogg|m4a|flac)$/.test(ext) ? ['SOM', '#b79cff'] : /^(zip|rar|7z|tar|gz)$/.test(ext) ? ['ZIP', '#ffc477'] : ext === 'pdf' ? ['PDF', '#ff6b6b']
    : /^(docx?|odt|rtf|txt|md)$/.test(ext) ? ['DOC', '#7aa8ff'] : /^(xlsx?|ods|csv)$/.test(ext) ? ['XLS', '#5fcf86'] : /^(pptx?|odp|key)$/.test(ext) ? ['PPT', '#ff9a5c'] : [(ext || 'ARQ').slice(0, 4).toUpperCase(), '#8e98b3'];
  return `<span class="ficon" style="--fc:${kind[1]};width:${size}px;height:${Math.round(size * 1.22)}px"><b style="font-size:${Math.max(9, Math.round(size / 4.2))}px">${esc(kind[0])}</b></span>`;
}

export class FilesScreen {
  constructor({ api, toast, onClose, mobile, backLabel }) { this.api = api; this.toast = toast; this.onClose = onClose; this.mobile = mobile; this.backLabel = backLabel; this.view = localStorage.getItem('ns-files-view') || 'lista'; this.items = []; this.waiting = []; }
  async open() {
    const el = this.el = document.createElement('section'); el.className = 'screen files'; el.setAttribute('aria-label', 'Arquivos');
    el.innerHTML = `<header class="scr-top"><button class="btn" data-act="back">${this.backLabel || '← Voltar ao universo'}</button><h2>Arquivos</h2>
        <span class="seg" role="group" aria-label="Vista"><button class="btn" data-view="lista" aria-pressed="${this.view === 'lista'}">Lista</button><button class="btn" data-view="icones" aria-pressed="${this.view === 'icones'}">Ícones grandes</button></span></header>
      <div class="files-body">
        <label class="drop" id="fl-drop"><input type="file" id="fl-input" multiple hidden>
          <b>${this.mobile ? 'Toque para escolher um arquivo' : 'Arraste um arquivo para cá, cole com Ctrl+V ou clique para escolher'}</b>
          <small>Até 50 MB por arquivo · o link vale 48 h · até 10 downloads</small></label>
        <div id="fl-status"></div>
        <ul id="fl-list" class="flist" aria-live="polite"><li class="sub pad">Carregando…</li></ul>
      </div>
      <div class="ov" id="fl-dialog" hidden></div>`;
    document.body.append(el);
    el.addEventListener('click', (e) => this.click(e));
    el.addEventListener('change', (e) => { if (e.target.id === 'fl-input' && e.target.files.length) { this.pick([...e.target.files]); e.target.value = ''; } });
    el.addEventListener('input', (e) => { if (e.target.id === 'fl-search') this.search(e.target.value); });
    el.addEventListener('submit', (e) => { e.preventDefault(); if (e.target.id === 'fl-send') this.confirmSend(); });
    const drop = el.querySelector('#fl-drop');
    el.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    el.addEventListener('dragleave', (e) => { if (e.target === el || !el.contains(e.relatedTarget)) drop.classList.remove('over'); });
    el.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = [...(e.dataTransfer?.files || [])]; if (f.length) this.pick(f); });
    this.onPaste = (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && this.el && !this.el.querySelector('#fl-dialog:not([hidden])')) { e.preventDefault(); this.pick(f); } };
    addEventListener('paste', this.onPaste);
    this.tick = setInterval(() => this.updateTimers(), 1000);
    this.poll = setInterval(() => this.refresh(), 30000);
    await this.refresh();
  }
  async refresh() {
    try { const [items, usage, queue] = await Promise.all([this.api.files.list(), this.api.files.usage().catch(() => null), this.api.files.queue().catch(() => [])]); this.items = items; this.usage = usage; this.queue = queue; }
    catch (e) { this.toast(e.message || 'Não foi possível carregar os arquivos.'); }
    if (!this.el) return;
    this.render(); this.retryQueue();
  }
  render() {
    const ul = this.el.querySelector('#fl-list'); ul.className = 'flist ' + this.view;
    const u = this.usage, st = this.el.querySelector('#fl-status');
    const sending = this.waiting.filter(w => w.state !== 'feito');
    st.innerHTML = (u ? `<p class="usage"><span class="ubar"><i style="width:${Math.min(100, u.pool_used / u.pool * 100)}%"></i></span>Espaço da rede: ${fmtSize(u.pool_used)} de ${fmtSize(u.pool)} · você tem ${u.mine_active} de ${u.per_user} arquivos ativos</p>` : '')
      + sending.map(w => `<p class="sending">${w.state === 'fila' ? `⏳ <b>${esc(w.file.name)}</b> está na fila (posição ${w.position}). Envia sozinho quando abrir espaço, se esta tela estiver aberta.` : `<span class="spin"></span> Enviando <b>${esc(w.file.name)}</b>…`}</p>`).join('');
    if (!this.items.length) { ul.innerHTML = '<li class="sys">Nenhum arquivo por aqui. Os arquivos que você enviar ou receber aparecem nesta tela enquanto o link valer.</li>'; return; }
    ul.innerHTML = this.items.map(f => {
      const who = f.mine ? 'Você enviou' + (f.scope === 'rede' ? ' para a rede' : f.recipients ? ` · ${f.recipients - f.pending} de ${f.recipients} baixaram` : '') : `de ${esc(f.owner?.display_name || 'alguém')}${f.scope === 'rede' ? ' · para a rede' : ''}`;
      const left = `<small class="left" data-exp="${esc(f.expires_at)}">Faça o download antes de expirar o tempo em <b>${fmtLeft(f.expires_at)}</b></small>`;
      const more = f.mine ? `<button class="btn lnk" data-del="${f.id}">Apagar</button>` : `<button class="btn lnk" data-report="${f.id}">Denunciar</button>`;
      return this.view === 'icones'
        ? `<li class="fcard">${fileIcon(f.name, f.mime, 64)}<b class="fname" title="${esc(f.name)}">${esc(f.name)}</b><small>${fmtSize(f.size)} · ${who}</small>${left}<button class="btn pri dl" data-dl="${f.id}">Baixar ${DL_ICON}</button>${more}</li>`
        : `<li class="frow">${fileIcon(f.name, f.mime, 34)}<span class="fmeta"><b class="fname" title="${esc(f.name)}">${esc(f.name)}</b><small>${fmtSize(f.size)} · ${who}</small>${left}</span><span class="facts">${more}<button class="btn pri dl" data-dl="${f.id}">Baixar ${DL_ICON}</button></span></li>`;
    }).join('');
  }
  updateTimers() {
    if (!this.el) return; let gone = false;
    for (const s of this.el.querySelectorAll('[data-exp]')) { const left = new Date(s.dataset.exp) - Date.now(); s.querySelector('b').textContent = fmtLeft(s.dataset.exp); if (left <= 0) gone = true; }
    if (gone) this.refresh();
  }
  // escolheu arquivos: confere o tamanho e abre a escolha de para quem enviar
  pick(files) {
    const ok = files.filter(f => { if (f.size > 52428800) { this.toast(`"${f.name}" passa de 50 MB, o limite por arquivo.`); return false; } if (!f.size) { this.toast(`"${f.name}" está vazio.`); return false; } return true; });
    if (!ok.length) return;
    this.pending = ok.slice(0, 3); if (ok.length > 3) this.toast('Dá para enviar até 3 arquivos ativos por vez. Peguei os 3 primeiros.');
    this.picked = new Map(); this.scope = 'pessoas';
    const d = this.el.querySelector('#fl-dialog'); d.hidden = false;
    d.innerHTML = `<form class="box chat-dlg" id="fl-send" role="dialog" aria-modal="true" aria-label="Enviar arquivo"><div class="phead"><b>Enviar ${this.pending.length > 1 ? this.pending.length + ' arquivos' : 'arquivo'}</b><button type="button" class="x" data-act="close-dlg" aria-label="Fechar">×</button></div>
      <ul class="flist lista mini">${this.pending.map(f => `<li class="frow">${fileIcon(f.name, f.type, 28)}<span class="fmeta"><b class="fname">${esc(f.name)}</b><small>${fmtSize(f.size)}</small></span></li>`).join('')}</ul>
      <div class="seg wide" role="radiogroup"><button type="button" class="btn" data-scope="pessoas" aria-pressed="true">Para pessoas</button><button type="button" class="btn" data-scope="rede" aria-pressed="false">Para a rede toda</button></div>
      <div id="fl-people"><label class="field"><span class="lbl">Para quem?</span><input id="fl-search" placeholder="Busque por nome ou @usuário" autocomplete="off"></label><div class="chips" id="fl-picked"></div><ul class="plist" id="fl-results"></ul></div>
      <p class="sub" id="fl-rede" hidden>Qualquer pessoa com conta na rede vai ver o arquivo na tela Arquivos por 48 horas.</p>
      ${this.pending.some(f => RISKY.test(f.name)) ? '<p class="warn">Este tipo de arquivo pode instalar ou rodar programas. Quem receber vai ver um aviso antes de baixar.</p>' : ''}
      <div class="acts"><button class="btn pri">Enviar</button><button type="button" class="btn" data-act="close-dlg">Cancelar</button></div></form>`;
    if (!this.mobile) d.querySelector('#fl-search').focus();
  }
  async search(q) {
    const ul = this.el.querySelector('#fl-results'); if (!ul) return;
    let r = []; try { r = await this.api.chat.searchPeople(q); } catch (e) {}
    r = r.filter(p => p.id !== this.api.me);
    ul.innerHTML = r.map(p => `<li><button type="button" class="prow" data-pick='${esc(JSON.stringify({ id: p.id, display_name: p.display_name, username: p.username }))}' aria-pressed="${this.picked.has(p.id)}">${face(p, 30)}<span><b>${esc(p.display_name)}</b><small>@${esc(p.username)}${p.is_agent ? ' · IA' : ''}</small></span></button></li>`).join('');
  }
  renderPicked() { this.el.querySelector('#fl-picked').innerHTML = [...this.picked.values()].map(p => `<button type="button" class="chip" aria-pressed="true" data-unpick="${p.id}">${esc(p.display_name)} ×</button>`).join(''); }
  confirmSend() {
    if (this.scope === 'pessoas' && !this.picked.size) { this.toast('Escolha pelo menos uma pessoa, ou envie para a rede toda.'); return; }
    const opts = { scope: this.scope, people: [...this.picked.keys()] };
    this.el.querySelector('#fl-dialog').hidden = true;
    for (const f of this.pending) this.upload({ file: f, opts, state: 'enviando' });
    this.pending = null;
  }
  async upload(w) {
    if (!this.waiting.includes(w)) this.waiting.push(w);
    w.state = 'enviando'; this.render();
    try {
      const r = await this.api.files.send(w.file, w.opts);
      if (r && r.queued) { w.state = 'fila'; w.position = r.position; w.queueId = r.queue_id; }
      else { w.state = 'feito'; this.toast(`"${w.file.name}" enviado. O link vale 48 horas.`); }
    } catch (e) { this.waiting.splice(this.waiting.indexOf(w), 1); this.toast(e.message || 'O envio falhou.'); }
    this.refresh();
  }
  // quem está na fila e ainda tem o arquivo aqui na tela tenta de novo quando abre espaço
  retryQueue() {
    for (const w of this.waiting) {
      if (w.state !== 'fila') continue;
      const q = (this.queue || []).find(x => x.id === w.queueId);
      if (q) w.position = q.position;
      if (q && q.fits && q.position === 1 && !w.retrying) { w.retrying = true; this.upload(w).finally(() => { w.retrying = false; }); }
    }
  }
  async download(id) {
    const f = this.items.find(x => x.id === id); if (!f) return;
    if (!f.mine && RISKY.test(f.name) && !confirm(`"${f.name}" pode instalar ou rodar programas no seu aparelho. Só baixe se confiar em quem enviou. Baixar mesmo assim?`)) return;
    try {
      const url = await this.api.files.download(id);
      const a = document.createElement('a'); a.href = url; a.download = f.name; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
      setTimeout(() => this.refresh(), 1500);
    } catch (e) { this.toast(e.message || 'Não foi possível baixar.'); this.refresh(); }
  }
  async click(e) {
    const t = e.target.closest('button,[data-pick]'); if (!t) return;
    if (t.dataset.view) { this.view = t.dataset.view; localStorage.setItem('ns-files-view', this.view); for (const b of this.el.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === this.view); this.render(); return; }
    if (t.dataset.dl) return this.download(t.dataset.dl);
    if (t.dataset.del) { if (confirm('Apagar este arquivo da rede? O link para de funcionar para todos.')) { try { await this.api.files.remove(t.dataset.del); this.refresh(); } catch (er) { this.toast(er.message); } } return; }
    if (t.dataset.report) { if (confirm('Denunciar este arquivo? Com 3 denúncias ele sai do ar até um administrador olhar.')) { try { await this.api.files.report(t.dataset.report); this.toast('Denúncia enviada. Obrigado.'); this.refresh(); } catch (er) { this.toast(er.message); } } return; }
    if (t.dataset.scope) { this.scope = t.dataset.scope; for (const b of this.el.querySelectorAll('[data-scope]')) b.setAttribute('aria-pressed', b.dataset.scope === this.scope); this.el.querySelector('#fl-people').hidden = this.scope !== 'pessoas'; this.el.querySelector('#fl-rede').hidden = this.scope !== 'rede'; return; }
    if (t.dataset.pick) { const p = JSON.parse(t.dataset.pick); this.picked.has(p.id) ? this.picked.delete(p.id) : this.picked.set(p.id, p); this.renderPicked(); this.search(this.el.querySelector('#fl-search').value); return; }
    if (t.dataset.unpick) { this.picked.delete(t.dataset.unpick); this.renderPicked(); return; }
    const a = t.dataset.act;
    if (a === 'back') this.close();
    else if (a === 'close-dlg') { this.el.querySelector('#fl-dialog').hidden = true; this.pending = null; }
  }
  close() {
    if (this.waiting.some(w => w.state === 'enviando') && !confirm('Um arquivo ainda está sendo enviado. Sair mesmo assim?')) return;
    clearInterval(this.tick); clearInterval(this.poll); removeEventListener('paste', this.onPaste);
    this.el.remove(); this.el = null; this.onClose && this.onClose();
  }
}
