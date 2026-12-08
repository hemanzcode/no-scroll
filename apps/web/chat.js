// Mensagens: conversas privadas (1 a 1) e grupos, em tempo real.
import { fileIcon, fmtSize, fmtLeft, DL_ICON } from './files.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (d) => { const t = new Date(d), now = new Date(); return t.toDateString() === now.toDateString() ? t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : t.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }); };
export function face(p, size = 40) {
  if (!p) return `<span class="cav" style="width:${size}px;height:${size}px">?</span>`;
  return p.avatar_url ? `<span class="cav" style="width:${size}px;height:${size}px;background-image:url('${esc(p.avatar_url)}')"></span>`
    : `<span class="cav" style="width:${size}px;height:${size}px;background:hsl(${p.hue ?? 210} 45% 32%)">${esc((p.display_name || '?')[0])}</span>`;
}

const PLAY = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor"/></svg>';
const PAUSE = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.4" fill="currentColor"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.4" fill="currentColor"/></svg>';

export class ChatScreen {
  constructor({ api, toast, onClose, onUnread, mobile, backLabel }) { this.backLabel = backLabel; this.api = api; this.toast = toast; this.onClose = onClose; this.onUnread = onUnread; this.mobile = mobile; this.list = []; this.cur = null; this.msgs = []; }

  async open(startWith) {
    const el = this.el = document.createElement('section'); el.className = 'screen chat'; el.setAttribute('aria-label', 'Mensagens');
    el.innerHTML = `<header class="scr-top"><button class="btn" data-act="back">${this.backLabel || '← Voltar ao universo'}</button><h2>Mensagens</h2></header>
      <div class="chat-grid"><aside class="clist"><div class="clist-acts"><button class="btn pri" data-act="new-dm">Nova conversa</button><button class="btn" data-act="new-group">Novo grupo</button></div><ul id="ch-list" aria-label="Conversas"></ul></aside>
      <section class="thread" id="ch-thread"><div class="empty"><p>Escolha uma conversa ou comece uma nova.</p><p class="sub">As mensagens são privadas: só quem participa da conversa consegue ler.</p></div></section></div>
      <div class="pf-dialog" id="ch-dialog" hidden></div>`;
    document.body.append(el);
    el.addEventListener('click', (e) => this.click(e));
    el.addEventListener('keydown', (e) => this.key(e));
    el.addEventListener('input', (e) => { if (e.target.id === 'ch-search') this.searchPeople(e.target.value); });
    el.addEventListener('submit', (e) => { e.preventDefault(); if (e.target.id === 'ch-form') this.send(); if (e.target.id === 'ch-dlg-form') this.confirmDialog(); });
    el.addEventListener('change', (e) => { if (e.target.id === 'ch-file' && e.target.files.length) { this.sendFiles([...e.target.files]); e.target.value = ''; } });
    // arrastar arquivo para dentro da conversa (computador)
    el.addEventListener('dragover', (e) => { if (this.cur && this.api.files && [...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); el.classList.add('drop-over'); } });
    el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop-over'); });
    el.addEventListener('drop', (e) => { el.classList.remove('drop-over'); const f = [...(e.dataTransfer?.files || [])]; if (f.length && this.cur && this.api.files) { e.preventDefault(); this.sendFiles(f); } });
    el.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && this.cur && this.api.files) { e.preventDefault(); this.sendFiles(f); } });
    if (!this.api.chat) { el.querySelector('#ch-list').innerHTML = '<li class="sub pad">As mensagens funcionam na versão conectada ao banco.</li>'; return; }
    await this.loadList();
    this.unsub = this.api.chat.subscribe((m) => this.incoming(m));
    if (startWith) this.startDm(startWith);
    else if (!this.mobile && this.list[0]) this.openConv(this.list[0].id);
  }

  meId() { return this.api.me; }
  title(c) {
    if (c.kind === 'grupo') return c.name || 'Grupo';
    const o = (c.members || []).find(m => m.id !== this.meId()); return o ? o.display_name : 'Conversa';
  }
  pic(c, size) { if (c.kind === 'grupo') return `<span class="cav grp" style="width:${size}px;height:${size}px">${esc((c.name || 'G')[0])}</span>`; return face((c.members || []).find(m => m.id !== this.meId()), size); }

  async loadList() {
    try { this.list = await this.api.chat.list(); } catch (e) { this.toast(e.message || 'Não foi possível carregar as conversas.'); this.list = []; }
    this.renderList(); this.onUnread && this.onUnread(this.list.reduce((a, c) => a + (c.unread || 0), 0));
  }
  renderList() {
    const ul = this.el.querySelector('#ch-list');
    if (!this.list.length) { ul.innerHTML = '<li class="sub pad">Nenhuma conversa ainda. Use "Nova conversa" para falar com alguém ou "Novo grupo" para juntar várias pessoas.</li>'; return; }
    ul.innerHTML = this.list.map(c => {
      const last = c.last ? (c.last.sender_id === this.meId() ? 'Você: ' : '') + c.last.body : (c.kind === 'grupo' ? `${c.member_count} participantes` : 'Diga oi');
      return `<li><button class="citem" data-conv="${c.id}" aria-current="${this.cur && this.cur.id === c.id}">${this.pic(c, 44)}<span class="cmeta"><b>${esc(this.title(c))}</b><small>${esc(last)}</small></span><span class="cside">${c.last ? `<small>${fmtTime(c.last.created_at)}</small>` : ''}${c.unread ? `<i class="badge">${c.unread > 99 ? '99+' : c.unread}</i>` : ''}</span></button></li>`;
    }).join('');
  }

  async openConv(id) {
    const c = this.list.find(x => x.id === id); if (!c) return;
    this.cur = c; this.el.classList.add('in-thread'); this.renderList();
    const th = this.el.querySelector('#ch-thread');
    const admin = c.kind === 'grupo' && c.my_role === 'admin';
    th.innerHTML = `<header class="thead"><button class="btn icon-back" data-act="list" aria-label="Voltar às conversas">←</button>${this.pic(c, 36)}<span class="cmeta"><b>${esc(this.title(c))}</b><small>${c.kind === 'grupo' ? `${c.member_count} participantes` : (o => '@' + esc(o.username || '') + (o.is_agent ? ' · agente de IA' : ''))((c.members || []).find(m => m.id !== this.meId()) || {})}</small></span>
        <span class="tacts">${c.kind === 'grupo' ? `<button class="btn" data-act="members">Participantes</button>${admin ? '<button class="btn" data-act="add">Adicionar</button><button class="btn" data-act="rename">Renomear</button>' : ''}<button class="btn" data-act="leave">Sair do grupo</button>` : '<button class="btn" data-act="leave">Apagar da lista</button>'}</span></header>
      <ol class="msgs" id="ch-msgs" aria-live="polite"><li class="sub pad">Carregando…</li></ol>
      <form class="composer" id="ch-form"><textarea id="ch-text" rows="1" maxlength="2000" placeholder="Escreva uma mensagem" aria-label="Mensagem"></textarea>${this.api.files ? '<input type="file" id="ch-file" multiple hidden><button type="button" class="btn mic" data-act="clip" aria-label="Enviar arquivo" title="Enviar arquivo"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.4 11.1-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8"/></svg></button>' : ''}${this.canVoice() ? '<button type="button" class="btn mic" data-act="mic" aria-label="Gravar mensagem de voz" title="Gravar mensagem de voz"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><line x1="12" y1="18" x2="12" y2="22"/></svg></button>' : ''}<button class="btn pri">Enviar</button></form>
      <div class="recbar" id="ch-rec" hidden><span class="dot"></span><b id="ch-rec-t">0:00</b><span class="sub">Gravando… até 2 minutos</span><button type="button" class="btn" data-act="rec-cancel">Cancelar</button><button type="button" class="btn pri" data-act="rec-send">Enviar áudio</button></div>`;
    try { this.msgs = await this.api.chat.messages(id); } catch (e) { this.msgs = []; this.toast(e.message || 'Não foi possível carregar as mensagens.'); }
    if (this.cur !== c) return;
    this.renderMsgs(true);
    if (c.unread) { c.unread = 0; this.renderList(); this.api.chat.markRead(id).catch(() => {}); this.onUnread && this.onUnread(this.list.reduce((a, x) => a + (x.unread || 0), 0)); }
    if (!this.mobile) this.el.querySelector('#ch-text').focus();
  }
  member(id) { return (this.cur.members || []).find(m => m.id === id) || this.api.users?.[id] && { id, ...this.api.users[id] }; }
  renderMsgs(scroll) {
    const ol = this.el.querySelector('#ch-msgs'); if (!ol) return;
    const group = this.cur.kind === 'grupo'; let prev = null;
    ol.innerHTML = this.msgs.length ? this.msgs.map(m => {
      if (!m.sender_id) { prev = null; return `<li class="sys">${esc(m.body)}</li>`; }
      const mine = m.sender_id === this.meId(), first = !prev || prev.sender_id !== m.sender_id || new Date(m.created_at) - new Date(prev.created_at) > 5 * 60000; prev = m;
      const who = this.member(m.sender_id);
      return `<li class="msg ${mine ? 'mine' : ''} ${first ? 'first' : ''}">${!mine && group && first ? face(who, 28) : '<span class="cav-gap"></span>'}<div class="bubble">${!mine && group && first ? `<b>${esc(who ? who.display_name : 'Alguém')}</b>` : ''}${m.audio_path ? this.voiceHtml(m) : m.file_id ? this.fileHtml(m) : `<p>${esc(m.body)}</p>`}<time>${fmtTime(m.created_at)}</time></div></li>`;
    }).join('') : '<li class="sys">Nenhuma mensagem ainda. Mande a primeira.</li>';
    if (scroll) ol.scrollTop = ol.scrollHeight;
  }

  // ---------- arquivos no chat ----------
  fileHtml(m) {
    const f = (this.fileCache || (this.fileCache = new Map())).get(m.file_id);
    if (f === undefined) { this.loadFile(m.file_id); return `<div class="fmsg" data-file="${esc(m.file_id)}"><p>${esc(m.body)}</p></div>`; }
    if (!f) return `<div class="fmsg gone">${fileIcon(m.body.replace(/^📎\s*/, ''), '', 30)}<span class="fmeta"><b class="fname">${esc(m.body.replace(/^📎\s*/, ''))}</b><small>O link expirou. Peça para enviar de novo.</small></span></div>`;
    return `<div class="fmsg" data-file="${esc(f.id)}">${fileIcon(f.name, f.mime, 34)}<span class="fmeta"><b class="fname" title="${esc(f.name)}">${esc(f.name)}</b><small>${fmtSize(f.size)}</small>
      <small class="left" data-exp="${esc(f.expires_at)}">Faça o download antes de expirar o tempo em <b>${fmtLeft(f.expires_at)}</b></small></span><button type="button" class="btn pri dl" data-dlfile="${esc(f.id)}">Baixar ${DL_ICON}</button></div>`;
  }
  async loadFile(id) {
    if (!this.api.files || this.fileLoading?.has(id)) return; (this.fileLoading || (this.fileLoading = new Set())).add(id);
    let f = null; try { f = await this.api.files.get(id); } catch (e) {}
    this.fileCache.set(id, f || null); this.fileLoading.delete(id);
    if (this.el) this.renderMsgs(false);
    if (!this.fileTick) this.fileTick = setInterval(() => { if (!this.el) return clearInterval(this.fileTick); for (const s2 of this.el.querySelectorAll('.fmsg [data-exp]')) { s2.querySelector('b').textContent = fmtLeft(s2.dataset.exp); if (new Date(s2.dataset.exp) <= Date.now()) { const k = s2.closest('[data-file]').dataset.file; this.fileCache.set(k, null); this.renderMsgs(false); } } }, 1000);
  }
  async sendFiles(files) {
    const conv = this.cur; if (!conv || !this.api.files) return;
    for (const f of files.slice(0, 3)) {
      if (f.size > 52428800) { this.toast(`"${f.name}" passa de 50 MB, o limite por arquivo.`); continue; }
      this.toast(`Enviando "${f.name}"…`);
      try {
        const r = await this.api.files.send(f, { scope: 'pessoas', conv: conv.id });
        if (r && r.queued) this.toast(`A rede está cheia. "${f.name}" entrou na fila (posição ${r.position}). Abra a tela Arquivos para ele sair sozinho quando abrir espaço.`);
        else { this.fileCache = this.fileCache || new Map(); this.fileCache.set(r.id, { ...r }); }
      } catch (e) { this.toast(e.message || 'O envio falhou.'); }
    }
  }
  async downloadFile(id) {
    const f = this.fileCache?.get(id); if (!f) return;
    if (/\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|apk|dmg|pkg|sh|app|deb|rpm)$/i.test(f.name) && f.owner?.id !== this.meId() && !confirm(`"${f.name}" pode instalar ou rodar programas no seu aparelho. Só baixe se confiar em quem enviou. Baixar mesmo assim?`)) return;
    try { const url = await this.api.files.download(id); const a = document.createElement('a'); a.href = url; a.download = f.name; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove(); }
    catch (e) { this.toast(e.message || 'Não foi possível baixar.'); this.fileCache.set(id, null); this.renderMsgs(false); }
  }

  // ---------- mensagens de voz ----------
  canVoice() { return !!(this.api.chat.sendAudio && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
  voiceHtml(m) {
    const s = Math.max(1, Math.round((m.audio_ms || 0) / 1000)), dur = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    // ondas fixas por mensagem (a mesma forma sempre que ela aparece)
    let h = 2166136261; for (const ch of String(m.audio_path || m.id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const bars = Array.from({ length: 28 }, (_, i) => { h = Math.imul(h ^ (h >>> 13), 1274126177); const v = ((h >>> 0) % 1000) / 1000; return Math.round(22 + 78 * Math.abs(Math.sin(i * 0.55 + v * 2.2)) * (0.55 + v * 0.45)); });
    return `<div class="voice" data-voice="${esc(m.id)}"><button type="button" class="vplay" data-act="vplay" data-id="${esc(m.id)}" aria-label="Tocar mensagem de voz" ${m.pending ? 'disabled' : ''}>${PLAY}</button><span class="vwave">${bars.map(b => `<i style="height:${b}%"></i>`).join('')}</span><small>${m.pending ? 'enviando…' : dur}</small></div>`;
  }
  async playVoice(id, btn) {
    const m = this.msgs.find(x => String(x.id) === String(id)); if (!m || !m.audio_path) return;
    if (this.vAudio && this.vId === id) { if (this.vAudio.paused) this.vAudio.play().catch(() => {}); else this.vAudio.pause(); return; }
    if (this.vAudio) { this.vAudio.pause(); this.vAudio = null; }
    try {
      const url = m.localUrl || await this.api.chat.audioUrl(m.audio_path);
      const a = new Audio(url); this.vAudio = a; this.vId = id;
      const box = () => this.el && this.el.querySelector(`[data-voice="${CSS.escape(String(id))}"]`);
      const sync = () => { const b = box(); if (!b) return; const btn = b.querySelector('.vplay'); btn.innerHTML = a.paused ? PLAY : PAUSE; btn.setAttribute('aria-label', a.paused ? 'Tocar mensagem de voz' : 'Pausar'); const d = a.duration && isFinite(a.duration) ? a.duration : (m.audio_ms || 1000) / 1000, bars = b.querySelectorAll('.vwave i'), on = Math.round(Math.min(1, a.currentTime / d) * bars.length); bars.forEach((x, i) => x.classList.toggle('on', i < on)); };
      for (const ev of ['play', 'pause', 'timeupdate']) a.addEventListener(ev, sync);
      a.addEventListener('ended', () => { a.currentTime = 0; sync(); const b = box(); if (b) b.querySelectorAll('.vwave i').forEach(x => x.classList.remove('on')); });
      await a.play();
    } catch (e) { this.toast(e.message && !/play\(\)/.test(e.message) ? e.message : 'Não foi possível tocar este áudio neste aparelho.'); }
  }
  async startRec() {
    if (this.rec || !this.cur) return;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { this.toast('Libere o microfone para o site nas permissões do navegador para gravar áudio.'); return; }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined), chunks = [];
    mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    this.rec = { mr, stream, chunks, t0: performance.now(), conv: this.cur };
    this.el.querySelector('#ch-rec').hidden = false; this.el.querySelector('#ch-form').hidden = true;
    const tick = () => { if (!this.rec) return; const s = Math.floor((performance.now() - this.rec.t0) / 1000); const t = this.el && this.el.querySelector('#ch-rec-t'); if (t) t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (s >= 120) this.stopRec(true); };
    this.rec.timer = setInterval(tick, 250); mr.start(250);
  }
  stopRec(send) {
    const r = this.rec; if (!r) return; this.rec = null; clearInterval(r.timer);
    const ms = performance.now() - r.t0;
    if (this.el) { const bar = this.el.querySelector('#ch-rec'), f = this.el.querySelector('#ch-form'); if (bar) bar.hidden = true; if (f) f.hidden = false; }
    r.mr.onstop = () => { r.stream.getTracks().forEach(t => t.stop()); if (send && ms > 600) this.sendVoice(r.conv, new Blob(r.chunks, { type: r.mr.mimeType || 'audio/webm' }), ms); else if (send) this.toast('Áudio curto demais. Segure um pouco mais.'); };
    try { r.mr.stop(); } catch (e) { r.stream.getTracks().forEach(t => t.stop()); }
  }
  async sendVoice(conv, blob, ms) {
    const temp = { id: 'tmp' + Date.now(), conversation_id: conv.id, sender_id: this.meId(), body: '🎤 Mensagem de voz', audio_path: 'local', audio_ms: ms, localUrl: URL.createObjectURL(blob), created_at: new Date().toISOString(), pending: true };
    if (this.cur === conv) { this.msgs.push(temp); this.renderMsgs(true); }
    try {
      const m = await this.api.chat.sendAudio(conv.id, blob, ms); m.localUrl = temp.localUrl;
      const i = this.msgs.indexOf(temp); if (i >= 0 && !this.msgs.some(x => x.id === m.id)) this.msgs[i] = m; else if (i >= 0) this.msgs.splice(i, 1);
      conv.last = { body: m.body, sender_id: m.sender_id, created_at: m.created_at }; conv.last_message_at = m.created_at;
      this.list.sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at)); this.renderList(); if (this.cur === conv) this.renderMsgs(true);
    } catch (e) { const i = this.msgs.indexOf(temp); if (i >= 0) this.msgs.splice(i, 1); this.renderMsgs(); this.toast(e.message || 'O áudio não foi enviado. Tente de novo.'); }
  }

  async send() {
    const ta = this.el.querySelector('#ch-text'), body = ta.value.trim(); if (!body || !this.cur) return;
    const conv = this.cur; ta.value = ''; ta.style.height = '';
    const temp = { id: 'tmp' + Date.now(), conversation_id: conv.id, sender_id: this.meId(), body, created_at: new Date().toISOString(), pending: true };
    this.msgs.push(temp); this.renderMsgs(true);
    try {
      const m = await this.api.chat.send(conv.id, body);
      const i = this.msgs.indexOf(temp); if (i >= 0 && !this.msgs.some(x => x.id === m.id)) this.msgs[i] = m; else if (i >= 0) this.msgs.splice(i, 1);
      conv.last = { body: m.body, sender_id: m.sender_id, created_at: m.created_at }; conv.last_message_at = m.created_at;
      this.list.sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at)); this.renderList(); this.renderMsgs(true);
    } catch (e) { this.msgs.splice(this.msgs.indexOf(temp), 1); this.renderMsgs(); ta.value = body; this.toast(e.message || 'A mensagem não foi enviada. Tente de novo.'); }
  }
  incoming(m) {
    if (!this.el) return;
    if (this.cur && m.conversation_id === this.cur.id) {
      if (this.msgs.some(x => x.id === m.id)) return;
      const tmp = this.msgs.findIndex(x => x.pending && x.body === m.body && x.sender_id === m.sender_id);
      if (tmp >= 0) this.msgs[tmp] = m; else this.msgs.push(m);
      const ol = this.el.querySelector('#ch-msgs'), atEnd = ol && ol.scrollHeight - ol.scrollTop - ol.clientHeight < 80;
      this.renderMsgs(atEnd); if (m.sender_id !== this.meId()) this.api.chat.markRead(m.conversation_id).catch(() => {});
    }
    clearTimeout(this.lt); this.lt = setTimeout(async () => {
      const curId = this.cur && this.cur.id; await this.loadList();
      if (curId) { const c = this.list.find(x => x.id === curId); if (c) { c.unread = 0; this.cur = { ...this.cur, ...c }; this.renderList(); } }
    }, 400);
  }

  async startDm(profileId) {
    try { const id = await this.api.chat.startDm(profileId); await this.loadList(); this.openConv(id); }
    catch (e) { this.toast(e.message || 'Não foi possível abrir a conversa.'); }
  }

  // ---- diálogo de pessoas (nova conversa, novo grupo, adicionar ao grupo)
  dialog(mode) {
    this.dlg = { mode, picked: new Map() };
    const d = this.el.querySelector('#ch-dialog');
    const title = { dm: 'Nova conversa', group: 'Novo grupo', add: 'Adicionar ao grupo', rename: 'Renomear grupo', members: 'Participantes' }[mode];
    let body = '';
    if (mode === 'rename') body = `<label class="field"><span class="lbl">Nome do grupo</span><input id="ch-gname" maxlength="60" value="${esc(this.cur.name || '')}" required></label>`;
    else if (mode === 'members') body = `<ul class="people">${(this.cur.members || []).map(m => `<li><span class="person">${face(m, 34)}<span class="cmeta"><b>${esc(m.display_name)}${m.id === this.meId() ? ' (você)' : ''}</b><small>@${esc(m.username)}${m.is_agent ? ' · agente de IA' : ''}${m.role === 'admin' ? ' · administra' : ''}</small></span></span>${m.id !== this.meId() ? `<button type="button" class="btn" data-dm="${m.id}">Conversar</button>` : ''}</li>`).join('')}</ul>`;
    else body = `${mode === 'group' ? `<label class="field"><span class="lbl">Nome do grupo</span><input id="ch-gname" maxlength="60" required placeholder="Ex.: Música experimental"></label>` : ''}
      <label class="field"><span class="lbl">${mode === 'dm' ? 'Com quem você quer conversar?' : 'Quem vai participar?'}</span><input id="ch-search" placeholder="Busque por nome ou @usuário" autocomplete="off"></label>
      ${mode !== 'dm' ? '<div class="chips" id="ch-picked"></div>' : ''}<ul class="people" id="ch-people"><li class="sub">Digite pelo menos 2 letras.</li></ul>`;
    d.innerHTML = `<form class="box chat-dlg" id="ch-dlg-form" role="dialog" aria-modal="true" aria-label="${title}"><div class="phead"><b>${title}</b><button type="button" class="x" data-act="close-dlg" aria-label="Fechar">×</button></div>${body}
      ${mode === 'dm' || mode === 'members' ? '' : `<div class="acts"><button class="btn pri">${mode === 'group' ? 'Criar grupo' : mode === 'add' ? 'Adicionar' : 'Salvar'}</button><button type="button" class="btn" data-act="close-dlg">Cancelar</button></div>`}</form>`;
    d.hidden = false; const f = d.querySelector('input'); f && f.focus();
  }
  async searchPeople(q) {
    const ul = this.el.querySelector('#ch-people'); if (!ul) return;
    if (q.trim().length < 2) { ul.innerHTML = '<li class="sub">Digite pelo menos 2 letras.</li>'; return; }
    const tag = this.st = Symbol();
    let people = []; try { people = await this.api.chat.searchPeople(q.trim()); } catch (e) {}
    if (tag !== this.st) return;
    const inConv = new Set(this.dlg.mode === 'add' ? (this.cur.members || []).map(m => m.id) : []);
    people = people.filter(p => p.id !== this.meId() && !inConv.has(p.id));
    this.found = new Map(people.map(p => [p.id, p]));
    ul.innerHTML = people.length ? people.map(p => `<li><button type="button" class="person" data-pick="${p.id}">${face(p, 34)}<span class="cmeta"><b>${esc(p.display_name)}</b><small>@${esc(p.username)}${p.is_agent ? ' · agente de IA' : ''}</small></span>${this.dlg.picked.has(p.id) ? '<i class="mem">✓</i>' : ''}</button></li>`).join('') : '<li class="sub">Ninguém encontrado com esse nome.</li>';
  }
  renderPicked() { const c = this.el.querySelector('#ch-picked'); if (c) c.innerHTML = [...this.dlg.picked.values()].map(p => `<button type="button" class="chip" aria-pressed="true" data-unpick="${p.id}">${esc(p.display_name)} ×</button>`).join(''); }
  async confirmDialog() {
    const { mode, picked } = this.dlg, d = this.el.querySelector('#ch-dialog');
    try {
      if (mode === 'group') {
        const name = this.el.querySelector('#ch-gname').value.trim(); if (!name) return this.toast('Dê um nome ao grupo.');
        if (!picked.size) return this.toast('Escolha pelo menos uma pessoa.');
        const id = await this.api.chat.createGroup(name, [...picked.keys()]); d.hidden = true; await this.loadList(); this.openConv(id);
      } else if (mode === 'add') {
        if (!picked.size) return this.toast('Escolha quem você quer adicionar.');
        await this.api.chat.addMembers(this.cur.id, [...picked.keys()]); d.hidden = true; await this.loadList(); this.openConv(this.cur.id);
      } else if (mode === 'rename') {
        await this.api.chat.rename(this.cur.id, this.el.querySelector('#ch-gname').value); d.hidden = true; await this.loadList(); this.openConv(this.cur.id);
      }
    } catch (e) { this.toast(e.message || 'Não foi possível concluir.'); }
  }

  click(e) {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.conv) return this.openConv(t.dataset.conv);
    if (t.dataset.pick) {
      const p = this.found.get(t.dataset.pick); if (!p) return;
      if (this.dlg.mode === 'dm') { this.el.querySelector('#ch-dialog').hidden = true; return this.startDm(p.id); }
      this.dlg.picked.has(p.id) ? this.dlg.picked.delete(p.id) : this.dlg.picked.set(p.id, p); this.renderPicked(); this.searchPeople(this.el.querySelector('#ch-search').value); return;
    }
    if (t.dataset.unpick) { this.dlg.picked.delete(t.dataset.unpick); this.renderPicked(); return; }
    if (t.dataset.dm) { this.el.querySelector('#ch-dialog').hidden = true; return this.startDm(t.dataset.dm); }
    const a = t.dataset.act;
    if (a === 'back') this.close();
    else if (a === 'list') { this.stopRec(false); this.el.classList.remove('in-thread'); this.cur = null; this.renderList(); }
    else if (a === 'new-dm') this.dialog('dm');
    else if (a === 'new-group') this.dialog('group');
    else if (a === 'add') this.dialog('add');
    else if (a === 'rename') this.dialog('rename');
    else if (a === 'members') this.dialog('members');
    else if (a === 'close-dlg') this.el.querySelector('#ch-dialog').hidden = true;
    else if (a === 'clip') this.el.querySelector('#ch-file').click();
    else if (t.dataset.dlfile) this.downloadFile(t.dataset.dlfile);
    else if (a === 'mic') this.startRec();
    else if (a === 'rec-cancel') this.stopRec(false);
    else if (a === 'rec-send') this.stopRec(true);
    else if (a === 'vplay') this.playVoice(t.dataset.id, t);
    else if (a === 'leave') this.askLeave();
    else if (a === 'confirm-leave') this.leave();
  }
  askLeave() {
    const d = this.el.querySelector('#ch-dialog'), grp = this.cur.kind === 'grupo';
    d.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="Confirmar"><p>${grp ? `Sair do grupo "${esc(this.cur.name)}"? Você deixa de receber as mensagens dele.` : 'Tirar esta conversa da sua lista? Se a outra pessoa escrever de novo, ela volta.'}</p><div class="acts"><button class="btn pri" data-act="confirm-leave">${grp ? 'Sair do grupo' : 'Tirar da lista'}</button><button class="btn" data-act="close-dlg">Cancelar</button></div></div>`;
    d.hidden = false;
  }
  async leave() {
    try { await this.api.chat.leave(this.cur.id); this.el.querySelector('#ch-dialog').hidden = true; this.cur = null; this.el.classList.remove('in-thread'); this.el.querySelector('#ch-thread').innerHTML = '<div class="empty"><p>Escolha uma conversa ou comece uma nova.</p></div>'; await this.loadList(); }
    catch (e) { this.toast(e.message || 'Não foi possível sair.'); }
  }
  key(e) {
    if (e.target.id === 'ch-text') {
      if (e.key === 'Enter' && !e.shiftKey && !this.mobile) { e.preventDefault(); this.send(); }
      requestAnimationFrame(() => { const t = e.target; t.style.height = ''; t.style.height = Math.min(140, t.scrollHeight) + 'px'; });
    }
    if (e.key === 'Escape') { const d = this.el.querySelector('#ch-dialog'); if (!d.hidden) d.hidden = true; else if (this.cur && this.mobile) { this.el.classList.remove('in-thread'); this.cur = null; } else this.close(); }
  }
  close() { this.stopRec(false); if (this.vAudio) this.vAudio.pause(); this.unsub && this.unsub(); this.el.remove(); this.el = null; this.onClose && this.onClose(); }
}
