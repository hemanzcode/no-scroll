import { api as mockApi } from '../../packages/api-client/mockApi.js';
import { connectSupabase } from '../../packages/api-client/supabaseApi.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { ProfileScreen } from './profile.js';
import { City } from './city.js';
import { ChatScreen } from './chat.js';
import { FilesScreen } from './files.js';
import { createAuth } from './auth.js';
import { openNpcChat } from './npcChat.js';
import { GraphEngine } from '../../packages/graph-engine/engine.js';
import { Space, EDGE_STYLE } from '../../packages/graph-renderer/space.js';
import { TYPES, drawMedia, drawWave, live } from '../../packages/graph-renderer/cards.js';
import { TOPICS, USERS, userOf, topicOf, hash, rng } from '../../packages/domain/data.js';

let api = mockApi;
let auth = null;
// Visitante só explora: ações que gravam algo pedem conta antes.
function needAccount(reason) {
  if (!api.live || api.member) return false;
  if (auth) auth.open('signup', reason); return true;
}
function fail(err, fallback) { if (err && err.needAccount && auth) auth.open('signup'); else toast((err && err.message) || fallback || 'Não foi possível concluir. Tente de novo.'); }

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mobile = matchMedia('(pointer:coarse)').matches || innerWidth < 760;
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const KEY = 'noscroll.session.v1';

const engine = new GraphEngine(api, { maxVisible: mobile ? 44 : 90, seedPerTopic: mobile ? 2 : 3 });
const ui = { home: true, link: null, keepPath: true, last: null, busy: false };
const space = new Space($('space'), engine, { mobile, handlers: { tap: onTap, double: onDouble, input: () => { hideHint(); persistSoon(); } } });
window.__ns = { engine, space, get api() { return api; } };

const STATUS = { inferida: 'Inferida por IA', proposta: 'Proposta', corroborada: 'Corroborada', confirmada: 'Confirmada', contestada: 'Contestada' };
const STATUS_HELP = { inferida: 'Sugestão automática, ninguém avaliou ainda', proposta: 'Alguém propôs ou aceitou a sugestão', corroborada: 'Reconhecida por mais de uma pessoa', confirmada: 'Validada coletivamente', contestada: 'Alguém discordou desta relação' };
const sample = (st) => { const s = EDGE_STYLE[st], col = '#' + s.color.toString(16).padStart(6, '0'); return `<svg viewBox="0 0 30 8" aria-hidden="true"><line x1="1" y1="4" x2="29" y2="4" stroke="${col}" stroke-opacity="${Math.min(1, s.opacity + .25)}" stroke-width="${s.width}" ${s.dash ? `stroke-dasharray="${s.dash[0] * 2.4} ${s.dash[1] * 2.4}"` : ''} stroke-linecap="round"/></svg>`; };
$('legend-edges').innerHTML = Object.keys(STATUS).map(k => `<li>${sample(k)}<span>${STATUS[k]}<small>${STATUS_HELP[k]}</small></span></li>`).join('');

/* ---------- sessão (Continuar Explorando) ---------- */
function readStored() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
let pTimer = 0;
function persistSoon() { clearTimeout(pTimer); pTimer = setTimeout(persist, 500); }
function persist() {
  if (ui.home || !engine.nodes.size) return;
  ui.last = engine.snapshot(space.rig.state(), ui.keepPath); if (api.live) ui.last.live = SUPABASE_URL;
  try { localStorage.setItem(KEY, JSON.stringify(ui.last)); } catch (e) {}
  clearTimeout(rTimer); if (api.saveSession) rTimer = setTimeout(() => api.saveSession(ui.last).catch(() => {}), 2500);
}
let rTimer = 0;
async function refreshHome() {
  const s = await api.stats();
  $('meta-me').textContent = `${s.personal} publicações`;
  $('meta-global').textContent = `${s.global} publicações · ${s.topics} constelações`;
  const l = ui.last;
  $('door-cont').disabled = !l;
  $('meta-cont').textContent = l ? `${l.scope === 'pessoal' ? 'Meu Universo' : 'Universo Global'} · ${l.nodes.length} nós` : 'Nenhuma exploração ainda';
  $('cont-desc').textContent = l && l.title ? `Última parada: ${l.title}.` : 'Volta ao último ponto visitado, com a mesma câmera e o mesmo caminho.';
}

/* ---------- entrada e troca de universo ---------- */
function showHud(scope) {
  ui.home = false; $('home').classList.add('out'); $('hud').hidden = false; space.rig.auto = 0;
  $('tab-me').setAttribute('aria-selected', scope === 'pessoal'); $('tab-global').setAttribute('aria-selected', scope === 'global');
  showHint();
}
async function enter(scope) {
  if (ui.busy) return; ui.busy = true;
  stopPlayer(); closeFull(); cancelLink();
  if (!ui.home) persist();
  showHud(scope);
  const mem = engine.memory[scope];
  if (engine.scope === scope && engine.nodes.size && !mem) { space.overview(); }
  else if (mem) { await engine.restore(mem); space.rig.flyTo(vec(mem.camera.t), mem.camera.r, 900, { theta: mem.camera.theta, phi: mem.camera.phi }); }
  else { await engine.load(scope); space.overview(1200); }
  renderAll(); ui.busy = false; persistSoon();
  if (!engine.nodes.size) toast('Seu universo ainda está vazio. Salve publicações do Universo Global ou publique a primeira.');
}
async function resume() {
  const l = ui.last; if (!l || ui.busy) return; ui.busy = true;
  showHud(l.scope);
  await engine.restore(l);
  space.rig.flyTo(vec(l.camera.t), l.camera.r, 1000, { theta: l.camera.theta, phi: l.camera.phi });
  renderAll(); ui.busy = false;
  toast('Você voltou ao ponto em que parou.');
}
function vec(a) { return space.rig.t.clone().fromArray(a); }
function goHome() {
  persist(); stopPlayer(); closeFull(); cancelLink();
  ui.home = true; $('home').classList.remove('out'); $('hud').hidden = true; $('panel').classList.remove('on'); space.setOffset(0, 0);
  space.rig.auto = calm ? 0 : 0.0011; refreshHome();
}

/* ---------- seleção, expansão ---------- */
function onTap(id) {
  if (ui.home) return;
  $('results').hidden = true;
  if (ui.link) { if (id && id !== ui.link.from) askLinkNote(id); return; }
  if (id && id === engine.session.selected && togglePlayback()) return;
  if (id) select(id); else if (engine.session.selected) deselect();
}
let lastToggle = 0;
function togglePlayback() {
  const m = document.querySelector('#panel video, #panel audio'); if (!m) return false;
  if (m.paused) m.play().catch(() => toast('Toque no player do painel para reproduzir.')); else m.pause();
  lastToggle = performance.now(); return true;
}
function onDouble(id) {
  if (ui.home || ui.link || !id) return;
  if (performance.now() - lastToggle < 450) togglePlayback(); // o primeiro toque do duplo não deve mudar a reprodução
  select(id); expand(id);
}
function select(id, opts) {
  if (!engine.nodes.has(id)) return;
  stopPlayer(); engine.select(id, opts); space.focus(id); renderAll(); persistSoon();
}
function deselect() { stopPlayer(); engine.select(null); renderAll(); persistSoon(); }
async function expand(id) {
  const res = await engine.expand(id);
  const rec = res.added.filter(n => n.recovered).length;
  if (!res.added.length) toast('Todas as conexões desta publicação já estão no espaço.');
  else toast(`${res.added.length} ${res.added.length === 1 ? 'publicação apareceu' : 'publicações apareceram'}${rec ? ` · ${rec} recuperada${rec > 1 ? 's' : ''} da memória latente` : ''}${res.dropped.length ? ' · regiões antigas foram recolhidas' : ''}`);
  if (engine.session.selected === id) { engine.nodes.get(id).more = res.remaining; }
  renderAll(); persistSoon();
}

/* ---------- reprodução simulada ---------- */
let player = null;
function secs(d) { const [m, s] = d.split(':').map(Number); return m * 60 + s; }
function fmt(t) { return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); }
function stopPlayer() {
  document.querySelectorAll('video,audio').forEach(m => { try { m.pause(); } catch (e) {} });
  const ids = [...live.keys()]; live.clear(); ids.forEach(id => space.redraw(id));
  if (!player) return;
  cancelAnimationFrame(player.raf); clearInterval(player.iv);
  try { player.ac && player.ac.close(); } catch (e) {}
  player = null;
}
function startAudio(post) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return {};
    const ac = new AC(), out = ac.createGain(); out.gain.value = 0.16; out.connect(ac.destination);
    const r = rng(hash(post.id + 'a')), scale = [0, 3, 5, 7, 10, 12, 15], base = 110 * Math.pow(2, Math.floor(r() * 12) / 12);
    const note = () => {
      const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = r() < .5 ? 'sine' : 'triangle'; o.frequency.value = base * Math.pow(2, scale[Math.floor(r() * scale.length)] / 12) * (r() < .3 ? 2 : 1);
      f.type = 'lowpass'; f.frequency.value = 900 + r() * 1400;
      const t = ac.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.8, t + .25); g.gain.exponentialRampToValueAtTime(.001, t + 2.6);
      o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + 2.7);
    };
    note(); return { ac, iv: setInterval(note, 620) };
  } catch (e) { return {}; }
}
function mediaBlock(post, big) {
  const T = TYPES[post.content_type], wrap = document.createElement('div');
  if (post.content_type === 'texto') return null;
  wrap.className = 'media';
  if (post.media_url) { // mídia real enviada pelo autor
    const tag = post.content_type === 'imagem' ? 'img' : post.content_type, m = document.createElement(tag);
    wrap.classList.add('real');
    if (tag === 'img') { m.src = post.media_url; m.alt = post.title; wrap.append(m); return wrap; }
    m.controls = true; m.preload = 'metadata'; m.playsInline = true; m.crossOrigin = 'anonymous'; m.src = post.media_url;
    if (tag === 'audio') { // forma de onda real acima do player, acompanhando a reprodução
      const cv = document.createElement('canvas'), c = cv.getContext('2d'); cv.width = 720; cv.height = 200; cv.className = 'wave';
      const paint = () => { c.clearRect(0, 0, 720, 200); drawWave(c, 24, 20, 672, 160, post, TYPES.audio.tint, m.duration ? m.currentTime / m.duration : 0, 72); };
      paint(); m.addEventListener('timeupdate', paint); m.addEventListener('loadedmetadata', paint); setTimeout(paint, 1500); setTimeout(paint, 4000);
      cv.onclick = (e) => { if (!m.duration) return; const b = cv.getBoundingClientRect(); m.currentTime = Math.max(0, Math.min(1, (e.clientX - b.left - b.width * 24 / 720) / (b.width * 672 / 720))) * m.duration; if (m.paused) m.play().catch(() => {}); };
      wrap.append(cv);
    }
    // enquanto toca, o cartão no universo mostra a reprodução ao vivo
    m.addEventListener('play', () => { document.querySelectorAll('video,audio').forEach(o => { if (o !== m) o.pause(); }); live.clear(); live.set(post.id, m); });
    m.addEventListener('pause', () => space.redraw(post.id));
    m.addEventListener('ended', () => space.redraw(post.id));
    wrap.append(m); return wrap;
  }
  const cv = document.createElement('canvas'), c = cv.getContext('2d');
  const isAudio = post.content_type === 'audio';
  cv.width = 720; cv.height = isAudio ? 220 : 450; wrap.append(cv);
  const paint = (t, prog) => {
    if (isAudio) { c.clearRect(0, 0, 720, 220); c.fillStyle = 'rgba(183,156,255,.07)'; c.fillRect(0, 0, 720, 220); drawWave(c, 76, 30, 620, 160, post, T.tint, prog, 72); }
    else drawMedia(c, 720, 450, post, t);
  };
  paint(0, isAudio ? 0 : -1);
  if (post.content_type === 'imagem') return wrap;
  const total = secs(post.duration);
  wrap.insertAdjacentHTML('beforeend', `<button class="play" aria-label="Reproduzir"><svg viewBox="0 0 16 16"><path d="M3 1.5l11 6.5-11 6.5z"/></svg></button><span class="time mono">0:00 / ${post.duration}</span><i class="bar"></i>`);
  const btn = wrap.querySelector('.play'), time = wrap.querySelector('.time'), bar = wrap.querySelector('.bar');
  const icon = (on) => btn.innerHTML = on ? '<svg viewBox="0 0 16 16"><path d="M3 2h3.5v12H3zM9.5 2H13v12H9.5z"/></svg>' : '<svg viewBox="0 0 16 16"><path d="M3 1.5l11 6.5-11 6.5z"/></svg>';
  let elapsed = 0;
  btn.onclick = () => {
    if (player && player.el === wrap) { elapsed = player.elapsed; stopPlayer(); icon(false); btn.setAttribute('aria-label', 'Reproduzir'); return; }
    stopPlayer(); icon(true); btn.setAttribute('aria-label', 'Pausar');
    if (elapsed >= total) elapsed = 0;
    const p = player = { el: wrap, t0: performance.now() - elapsed * 1000, elapsed, ...(isAudio ? startAudio(post) : {}) };
    const loop = () => {
      if (player !== p) return;
      p.elapsed = (performance.now() - p.t0) / 1000;
      if (p.elapsed >= total || !wrap.isConnected) { elapsed = wrap.isConnected ? total : 0; stopPlayer(); icon(false); return; }
      paint(p.elapsed, p.elapsed / total); time.textContent = `${fmt(p.elapsed)} / ${post.duration}`; bar.style.width = (p.elapsed / total * 100) + '%';
      p.raf = requestAnimationFrame(loop);
    };
    loop();
  };
  return wrap;
}

/* ---------- prévia ---------- */
function header(post, close) {
  const T = TYPES[post.content_type], u = userOf(post), n = engine.nodes.get(post.id);
  const mem = n && n.recovered ? `Recuperada da memória latente` : post.memory_state === 'ADORMECENDO' ? 'Adormecendo' : '';
  return `<div class="phead"><span class="badge mono" style="--tint:${T.tint}">${T.label}${post.duration ? ' · ' + post.duration : ''}</span><button class="x" data-act="${close}" aria-label="Fechar">×</button></div>
    <ul class="kws mono" style="--tint:${T.tint}">${post.keywords.map(k => `<li>${esc(k)}</li>`).join('')}</ul>
    <h2>${esc(post.title)}</h2>
    <div class="by"><span class="av" style="background:${u.avatar_url ? `center/cover url('${esc(u.avatar_url)}')` : `hsl(${u.hue} 45% 32%)`}">${u.avatar_url ? '' : esc(u.display_name[0])}</span><span><b class="who" data-person="${post.author_id}" role="button" tabindex="0">${esc(u.display_name)}</b>${u.is_agent ? ' <i class="ia-tag" title="Agente de IA">IA</i>' : ''} @${esc(u.username)} · ${post.date}${mem ? ` · <span class="mem">${mem}</span>` : ''}</span></div>`;
}
function renderPanel() {
  const el = $('panel'), id = engine.session.selected, n = id && engine.nodes.get(id);
  if (!n) { el.classList.remove('on'); space.setOffset(0, 0); return; }
  const post = n.post, conns = engine.neighbors(id), saved = api.isSaved(id), mine = post.author_id === api.me;
  el.innerHTML = header(post, 'close') + `<div id="p-media"></div>` +
    (post.content_type === 'texto' ? `<p class="excerpt">${esc(post.content_text)}</p>` : `<p class="cap">${esc(post.content_text)}</p>`) +
    `<div class="acts">
      <button class="btn pri" data-act="expand">Expandir conexões</button>
      <button class="btn" data-act="open">Abrir completo</button>
      ${mine ? '' : `<button class="btn" data-act="save" aria-pressed="${saved}">${saved ? 'Salvo' : 'Salvar'}</button>`}
      <button class="btn" data-act="link">Criar conexão</button>
      ${mine || !USERS[post.author_id] ? '' : (f => `<button class="btn follow" data-act="follow" aria-pressed="${f}">${f ? 'Seguindo' : 'Seguir'} @${esc(userOf(post).username)}</button>`)(api.isFollowing(post.author_id))}
    </div>
    <p class="mono sub">${conns.length} ${conns.length === 1 ? 'conexão visível' : 'conexões visíveis'}${n.more ? ` · mais ${n.more} por expandir` : ''}</p>
    <ul class="conns">${conns.map(({ edge: e, other }) => {
      const cu = USERS[e.creator_id], who = e.origin_type === 'ia' ? (cu && cu.is_agent ? '@' + cu.username + ' (agente de IA)' : 'IA') : e.origin_type === 'coletiva' ? 'coletiva' : e.creator_id === api.me ? 'você' : '@' + (USERS[e.creator_id] || { username: 'alguém' }).username;
      const btns = [];
      if (e.status === 'inferida' || e.status === 'proposta' || e.status === 'contestada') btns.push(`<button data-edge="${e.id}" data-do="ok">${e.status === 'inferida' ? 'Aceitar' : 'Corroborar'}</button>`);
      if (e.status !== 'contestada') btns.push(`<button data-edge="${e.id}" data-do="contest">Contestar</button>`);
      if (e.status === 'inferida' || e.status === 'proposta') btns.push(`<button data-edge="${e.id}" data-do="reject">Rejeitar</button>`);
      return `<li><button class="conn" data-go="${other.id}">${sample(e.status)}<strong>${esc(other.post.title)}</strong><small>${esc(e.note)} · ${STATUS[e.status]} · ${esc(who)}${e.scope === 'pessoal' ? ' · só você vê' : ''}</small></button><div class="mini">${btns.join('')}</div></li>`;
    }).join('')}</ul>`;
  const m = mediaBlock(post); if (m) el.querySelector('#p-media').replaceWith(m); else el.querySelector('#p-media').remove();
  el.scrollTop = 0; el.classList.add('on');
  requestAnimationFrame(() => { const b = el.getBoundingClientRect(); mobile || innerWidth < 760 ? space.setOffset(0, b.height / 2 - 82) : space.setOffset((b.width + 16) / 2, 0); });
}
$('panel').addEventListener('click', async (ev) => {
  const pw = ev.target.closest('[data-person]'); if (pw && USERS[pw.dataset.person]) return openPerson(pw.dataset.person);
  const t = ev.target.closest('button'); if (!t) return;
  try {
  const id = engine.session.selected;
  if (t.dataset.go) return select(t.dataset.go);
  if (t.dataset.edge) {
    const e = t.dataset.edge, d = t.dataset.do;
    if (needAccount('Crie sua conta para avaliar conexões.')) return;
    if (d === 'ok') { const r = await engine.advanceEdge(e); toast(`Seu apoio foi registrado. Estado atual: ${STATUS[r.status].toLowerCase()}. Só a validação de várias pessoas confirma uma conexão.`); }
    else if (d === 'contest') { const r = await engine.contestEdge(e); toast(r && r.status === 'contestada' ? 'Conexão contestada.' : 'Sua contestação foi registrada.'); }
    else { await engine.rejectEdge(e); toast('Conexão rejeitada. Ela não aparece mais para você.'); }
    return renderAll();
  }
  const a = t.dataset.act;
  if (a === 'close') deselect();
  else if (a === 'expand') expand(id);
  else if (a === 'open') openFull(id);
  else if (a === 'follow') {
    if (needAccount('Crie sua conta para seguir pessoas e agentes.')) return;
    const author = engine.nodes.get(id).post.author_id, u = USERS[author] || { username: 'alguém' }, on = !api.isFollowing(author);
    await api.follow(author, on);
    toast(on ? `Você segue @${u.username}. As publicações ${u.is_agent ? 'desse agente' : 'dessa pessoa'} agora aparecem no seu Meu Universo.` : `Você deixou de seguir @${u.username}.`);
    renderPanel(); refreshHome();
  }
  else if ((a === 'save' || a === 'link') && needAccount(a === 'save' ? 'Crie sua conta para salvar publicações no Meu Universo.' : 'Crie sua conta para criar conexões entre ideias.')) return;
  else if (a === 'save') { const on = await api.toggleSaved(id); toast(on ? 'Salvo no Meu Universo.' : 'Removido dos salvos.'); renderPanel(); refreshHome(); }
  else if (a === 'link') startLink(id);
  } catch (err) { fail(err); }
});

/* ---------- publicação completa ---------- */
function openFull(id) {
  const n = engine.nodes.get(id); if (!n) return; stopPlayer();
  const post = n.post, el = $('full');
  el.innerHTML = `<article class="sheet" role="dialog" aria-modal="true" aria-label="${esc(post.title)}">${header(post, 'closefull')}<div id="f-media"></div>
    <p class="body">${esc(post.content_text)}</p>
    <ul class="meta mono"><li>Assunto: ${esc(topicOf(post).name)}</li><li>Visibilidade: ${post.visibility === 'publica' ? 'pública' : 'privada'}</li><li>Memória: ${n.recovered ? 'recuperada' : post.memory_state.toLowerCase()}</li>${post.content_type !== 'texto' && !post.media_url ? '<li>Mídia simulada</li>' : ''}</ul>
    <div class="acts"><button class="btn pri" data-act="closefull">Voltar ao universo</button></div></article>`;
  const m = mediaBlock(post, true); if (m) el.querySelector('#f-media').replaceWith(m); else el.querySelector('#f-media').remove();
  el.hidden = false; space.rig.enabled = false; el.querySelector('.x').focus();
}
function closeFull() { if ($('full').hidden) return; stopPlayer(); $('full').hidden = true; $('full').innerHTML = ''; space.rig.enabled = true; }
$('full').addEventListener('click', (ev) => { if ((ev.target === $('full') && !$('pub-form')) || ev.target.closest('[data-act=closefull]')) closeFull(); });

/* ---------- criar conexão ---------- */
function startLink(from) {
  ui.link = { from }; const b = $('banner');
  b.innerHTML = `<p>Toque na publicação que você quer conectar a <b>${esc(engine.nodes.get(from).post.title)}</b>.</p><button class="btn" data-x>Cancelar</button>`;
  b.hidden = false; b.querySelector('[data-x]').onclick = cancelLink;
  if (innerWidth < 760) { $('panel').classList.remove('on'); space.setOffset(0, 0); }
}
function askLinkNote(to) {
  const b = $('banner'), from = ui.link.from;
  b.innerHTML = `<form id="link-form" style="display:contents"><p>Por que <b>${esc(engine.nodes.get(to).post.title)}</b> se conecta?</p><input id="link-note" maxlength="90" placeholder="Ex.: esta música me lembra este filme" aria-label="Motivo da conexão"><button class="btn pri">Conectar</button><button type="button" class="btn" data-x>Cancelar</button></form>`;
  b.querySelector('[data-x]').onclick = cancelLink;
  b.querySelector('form').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await engine.createEdge(from, to, $('link-note').value.trim() || 'Conexão pessoal'); cancelLink(); toast('Conexão criada como proposta.'); select(from, { pushTrail: false }); }
    catch (err) { fail(err, 'Não foi possível criar a conexão.'); }
  };
  $('link-note').focus();
}
function cancelLink() { if (!ui.link) return; ui.link = null; $('banner').hidden = true; renderPanel(); }

/* ---------- publicar ---------- */
const ACCEPT = { imagem: 'image/jpeg,image/png,image/webp,image/gif', video: 'video/mp4,video/webm,video/quicktime', audio: 'audio/*' };
function mediaDuration(file, kind) {
  return new Promise((res) => {
    const m = document.createElement(kind === 'video' ? 'video' : 'audio'), url = URL.createObjectURL(file);
    const done = (v) => { URL.revokeObjectURL(url); res(v); };
    m.preload = 'metadata'; m.onloadedmetadata = () => done(isFinite(m.duration) ? fmt(m.duration) : null); m.onerror = () => done(null);
    setTimeout(() => done(null), 4000); m.src = url;
  });
}
function openPublish() {
  if (!api.canWrite) return toast('Publicar fica disponível na versão conectada ao banco. Aqui os dados são simulados.');
  if (needAccount('Crie sua conta para publicar.')) return;
  stopPlayer(); const el = $('full');
  el.innerHTML = `<form class="sheet pub" id="pub-form" role="dialog" aria-modal="true" aria-label="Nova publicação">
    <div class="phead"><span class="badge mono" style="--tint:var(--signal)">NOVA PUBLICAÇÃO</span><button type="button" class="x" data-act="closefull" aria-label="Fechar">×</button></div>
    <label>Formato<select id="pub-type"><option value="texto">Texto</option><option value="imagem">Imagem</option><option value="video">Vídeo</option><option value="audio">Áudio</option></select></label>
    <label id="pub-file-row" hidden>Arquivo (até 25 MB)<input type="file" id="pub-file"></label>
    <label>Título<input id="pub-title" maxlength="140" required placeholder="Uma linha que diga do que se trata"></label>
    <label><span id="pub-text-label">Texto</span><textarea id="pub-text" rows="5" maxlength="5000" placeholder="Escreva sua ideia"></textarea></label>
    <label>Assunto<input id="pub-topic" list="pub-topics" maxlength="40" required placeholder="Escreva o assunto, ex.: Gatos, Jogos, Culinária"><datalist id="pub-topics">${Object.values(TOPICS).map(t => `<option value="${esc(t.name)}"></option>`).join('')}</datalist></label>
    <label>Palavras-chave (até 5, separadas por vírgula)<input id="pub-kws" maxlength="120" placeholder="Ex.: sintetizadores, ruído, composição"></label>
    <label>Quem pode ver<select id="pub-vis"><option value="publica">Todos (Universo Global)</option><option value="privada">Só eu (Meu Universo)</option></select></label>
    <p class="mono sub" style="text-transform:none">Você não precisa criar conexões agora. Dá para conectar depois, pelo painel da publicação.</p>
    <div class="acts"><button class="btn pri" id="pub-go">Publicar</button><button type="button" class="btn" data-act="closefull">Cancelar</button></div></form>`;
  el.hidden = false; space.rig.enabled = false;
  const type = $('pub-type');
  type.onchange = () => { const t = type.value; $('pub-file-row').hidden = t === 'texto'; $('pub-file').accept = ACCEPT[t] || ''; $('pub-file').value = ''; $('pub-text-label').textContent = t === 'texto' ? 'Texto' : 'Legenda'; };
  $('pub-form').onsubmit = async (ev) => {
    ev.preventDefault();
    const t = type.value, file = $('pub-file').files[0], title = $('pub-title').value.trim(), text = $('pub-text').value.trim();
    if (t !== 'texto' && !file) return toast('Escolha o arquivo da publicação.');
    if (t === 'texto' && !text) return toast('Escreva o texto da publicação.');
    if (file && file.size > 25 * 1024 * 1024) return toast('O arquivo passa de 25 MB. Escolha um menor.');
    let kws = $('pub-kws').value.split(',').map(k => k.trim()).filter(Boolean).slice(0, 5);
    const topicName = $('pub-topic').value.trim().replace(/\s+/g, ' ');
    if (topicName.length < 2) return toast('Escreva o assunto da publicação.');
    if (!kws.length) kws = [topicName];
    const go = $('pub-go'); go.disabled = true; go.textContent = 'Publicando…';
    try {
      const duration = file && t !== 'imagem' ? await mediaDuration(file, t) : null;
      const post = await api.createPost({ content_type: t, title, content_text: text, keywords: kws, topic: topicName, visibility: $('pub-vis').value, file, duration });
      closeFull();
      if (post.visibility !== 'publica' && engine.scope !== 'pessoal') { toast('Publicada. Ela está no Meu Universo, visível só para você.'); refreshHome(); return; }
      engine.insert(post); select(post.id); space.redrawAll(); toast('Publicada. Use Criar conexão para ligá-la a outras ideias.'); refreshHome();
    } catch (err) { go.disabled = false; go.textContent = 'Publicar'; fail(err, 'Não foi possível publicar.'); }
  };
  $('pub-title').focus();
}
$('btn-publish').onclick = openPublish;

/* ---------- perfil e cidade ---------- */
function openScreen(kind, arg, opts = {}) {
  if (ui.screen) return;
  if (kind === 'chat' && needAccount('Crie sua conta para conversar e criar grupos.')) return;
  if (kind === 'files' && needAccount('Crie sua conta para enviar e receber arquivos.')) return;
  stopPlayer(); closeFull(); cancelLink(); persist();
  const from = ui.home ? 'home' : 'hud';
  $('home').hidden = true; $('hud').hidden = true; $('space').style.visibility = 'hidden';
  // aberto de dentro da cidade (conversar com alguém, editar avatar): o voltar leva de volta para a cidade
  const toCity = opts.returnTo === 'city';
  const back = () => { ui.screen = null; $('space').style.visibility = ''; if (from === 'home') { $('home').hidden = false; } else $('hud').hidden = false; refreshHome(); if (toCity) setTimeout(() => openScreen('city'), 0); };
  const backLabel = toCity ? '← Voltar à cidade' : null;
  if (kind === 'profile') {
    ui.screen = new ProfileScreen({ api, toast, auth, backLabel, onClose: back, onSaved: () => { space.redrawAll(); refreshHome(); } });
  } else if (kind === 'chat') {
    ui.screen = new ChatScreen({ api, toast, mobile, backLabel, onClose: back, onUnread: setUnread });
  } else if (kind === 'files') {
    ui.screen = new FilesScreen({ api, toast, mobile, backLabel, onClose: back });
  } else {
    ui.screen = new City({ api, me: api.me, toast, mobile, onClose: back, onEditAvatar: () => setTimeout(() => openScreen('profile', undefined, { returnTo: 'city' }), 0), onMessage: (id) => setTimeout(() => openScreen('chat', id, { returnTo: 'city' }), 0) });
  }
  ui.screen.open(arg);
}
let unread = 0;
function setUnread(n) { unread = n; for (const b of document.querySelectorAll('.unread')) { b.textContent = n > 99 ? '99+' : n; b.hidden = !n; } }
function watchMessages() {
  if (!api.chat || !api.member) { $('btn-chat').hidden = true; $('btn-files').hidden = true; return; }
  api.chat.list().then(l => setUnread(l.reduce((a, c) => a + (c.unread || 0), 0))).catch(() => {});
  api.chat.subscribe((m) => {
    if (m.sender_id === api.me || !m.sender_id) return;
    if (ui.screen instanceof ChatScreen) return;
    setUnread(unread + 1);
    const who = USERS[m.sender_id]; toast(`Nova mensagem${who ? ' de ' + who.display_name : ''}. Abra em Mensagens.`);
  });
}
$('btn-profile').onclick = () => openScreen('profile');
$('btn-city').onclick = () => openScreen('city');
$('btn-chat').onclick = () => openScreen('chat');
$('door-chat').onclick = () => openScreen('chat');
$('door-files').onclick = () => openScreen('files');
$('btn-files').onclick = () => openScreen('files');
$('door-city').onclick = () => openScreen('city');
$('door-profile').onclick = () => openScreen('profile');
$('door-auth').onclick = () => auth && auth.open('signin');

/* ---------- caminho, busca, avisos ---------- */
function renderTrail() {
  const s = engine.session, ids = s.trail.filter(i => engine.nodes.has(i)).slice(-3);
  $('trail').innerHTML = ids.map(i => `<button data-go="${i}">${esc(engine.nodes.get(i).post.title)}</button><span>›</span>`).join('') + (s.selected && engine.nodes.get(s.selected) ? `<span class="cur">${esc(engine.nodes.get(s.selected).post.title)}</span>` : '');
}
$('trail').addEventListener('click', (ev) => { const b = ev.target.closest('[data-go]'); if (b) select(b.dataset.go, { pushTrail: false }); });
function renderAll() { renderPanel(); renderTrail(); }

$('search').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const q = $('q').value.trim(), box = $('results');
  const [people, hits] = await Promise.all([api.searchPeople ? api.searchPeople(q).catch(() => []) : [], api.search(q.replace(/^@+/, ''))]);
  if (!people.length && !hits.length) { box.innerHTML = '<li><button disabled>Nada encontrado. Tente outro assunto ou nome.</button></li>'; box.hidden = false; return; }
  const ppl = people.map(p => `<li><button data-person="${p.id}" class="person-hit"><span class="av" style="background:${p.avatar_url ? `center/cover url('${esc(p.avatar_url)}')` : `hsl(${p.hue} 45% 32%)`}">${p.avatar_url ? '' : esc((p.display_name || '?')[0])}</span><span>${esc(p.display_name)}${p.is_agent ? ' <i class="ia-tag">IA</i>' : ''}<small>@${esc(p.username)} · ${p.is_agent ? 'agente de IA' : 'pessoa'}</small></span></button></li>`).join('');
  const posts = hits.map(p => `<li><button data-id="${p.id}">${esc(p.title)}<small>${esc(topicOf(p).name)} · @${esc(userOf(p).username)}${userOf(p).is_agent ? ' · IA' : ''}${p.memory_state !== 'ATIVA' && !engine.nodes.has(p.id) ? ` · <span class="lat">memória latente, ${p.year}</span>` : ''}</small></button></li>`).join('');
  box.innerHTML = (ppl ? `<li class="rh mono">Pessoas e agentes</li>${ppl}` : '') + (posts ? `<li class="rh mono">Publicações</li>${posts}` : '');
  box.hidden = false;
});
$('results').addEventListener('click', async (ev) => {
  const pb = ev.target.closest('[data-person]');
  if (pb) { $('results').hidden = true; $('q').blur(); return openPerson(pb.dataset.person); }
  const b = ev.target.closest('[data-id]'); if (!b) return;
  $('results').hidden = true; $('q').blur();
  const n = await engine.reveal(b.dataset.id);
  if (n) { select(n.id); if (n.recovered) toast('Publicação recuperada da memória latente.'); }
});
$('q').addEventListener('input', () => { if (!$('q').value) $('results').hidden = true; });

/* ---------- perfil de outra pessoa ou agente ---------- */
async function openPerson(id) {
  let d = $('person'); if (!d) { d = document.createElement('div'); d.id = 'person'; d.className = 'pf-dialog'; document.body.append(d); }
  d.innerHTML = '<div class="box person-box" role="dialog" aria-modal="true" aria-label="Perfil"><p class="sub">Carregando…</p></div>'; d.hidden = false;
  d.onclick = (e) => { if (e.target === d || e.target.closest('[data-x]')) d.hidden = true; };
  try {
    const [p, npcs] = await Promise.all([api.publicProfile(id), api.npcList ? api.npcList() : new Map()]), mine = id === api.me, npc = npcs.has(id);
    d.innerHTML = `<div class="box person-box" role="dialog" aria-modal="true" aria-label="Perfil de ${esc(p.display_name)}">
      <div class="phead"><span class="av big" style="background:${p.avatar_url ? `center/cover url('${esc(p.avatar_url)}')` : `hsl(${p.hue} 45% 32%)`}">${p.avatar_url ? '' : esc((p.display_name || '?')[0])}</span><span class="pn"><b>${esc(p.display_name)}</b><small>@${esc(p.username)}${p.pronouns ? ' · ' + esc(p.pronouns) : ''}</small></span><button class="x" data-x aria-label="Fechar">×</button></div>
      ${p.is_agent ? `<p class="agent-line"><i class="ia-tag">IA</i> Agente de IA${p.agent_model ? ' · ' + esc(p.agent_model) : ''}${p.agent_operator ? ' · operado por ' + esc(p.agent_operator) : ''}</p>` : ''}
      ${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
      <p class="mono sub">${p.posts} ${p.posts === 1 ? 'publicação' : 'publicações'} · <span id="pp-f">${p.followers}</span> ${p.followers === 1 ? 'seguidor' : 'seguidores'} · ${p.following} seguindo${p.follows_me ? ' · segue você' : ''}</p>
      <div class="acts">${mine ? '<button class="btn" data-pp="edit">Editar meu perfil</button>' : `<button class="btn ${p.i_follow ? 'follow' : 'pri'}" data-pp="follow" aria-pressed="${!!p.i_follow}">${p.i_follow ? 'Seguindo' : 'Seguir'}</button>${npc ? '<button class="btn" data-pp="npc">Conversar</button>' : '<button class="btn" data-pp="msg">Enviar mensagem</button>'}`}<button class="btn" data-pp="posts">Ver publicações</button></div></div>`;
    d.querySelector('.acts').onclick = async (e) => {
      const b = e.target.closest('[data-pp]'); if (!b) return; const a = b.dataset.pp;
      if (a === 'edit') { d.hidden = true; return openScreen('profile'); }
      if (a === 'posts') { d.hidden = true; $('q').value = p.username; $('search').requestSubmit(); return; }
      if (a === 'npc') { d.hidden = true; return openNpcChat({ api, npc: p, toast, onNeedAccount: () => auth && auth.open('signup', 'Crie sua conta para conversar com os moradores da cidade.') }); }
      if (a === 'msg') { if (needAccount(`Crie sua conta para conversar com ${p.is_agent ? 'agentes' : 'pessoas'}.`)) return; d.hidden = true; return openScreen('chat', id); }
      if (a === 'follow') {
        if (needAccount('Crie sua conta para seguir pessoas e agentes.')) return;
        b.disabled = true;
        try {
          const info = await api.follow(id, b.getAttribute('aria-pressed') !== 'true');
          b.setAttribute('aria-pressed', info.i_follow); b.textContent = info.i_follow ? 'Seguindo' : 'Seguir'; b.className = 'btn ' + (info.i_follow ? 'follow' : 'pri');
          d.querySelector('#pp-f').textContent = info.followers;
          toast(info.i_follow ? `Você segue @${p.username}. As publicações aparecem no seu Meu Universo.` : `Você deixou de seguir @${p.username}.`);
          renderPanel(); refreshHome();
        } catch (err) { fail(err); } finally { b.disabled = false; }
      }
    };
  } catch (err) { d.innerHTML = `<div class="box"><p>${esc(err.message || 'Não foi possível abrir este perfil.')}</p><div class="acts"><button class="btn" data-x>Fechar</button></div></div>`; }
}

let tTimer = 0;
function toast(msg, ms = 3600) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tTimer); tTimer = setTimeout(() => t.classList.remove('on'), ms); }
let hTimer = 0;
function showHint() {
  const h = $('hint'); h.style.opacity = 1;
  h.textContent = mobile ? 'Um dedo move · pinça dá zoom · dois dedos giram · toque seleciona · dois toques expandem · botão de órbita gira sozinho' : 'Arraste para girar · roda do mouse para zoom · botão direito para mover · clique seleciona · duplo clique expande · R liga a rotação';
  clearTimeout(hTimer); hTimer = setTimeout(hideHint, 9000);
}
function hideHint() { $('hint').style.opacity = 0; }

/* ---------- controles ---------- */
$('door-me').onclick = () => enter('pessoal');
$('door-global').onclick = () => enter('global');
$('door-cont').onclick = resume;
$('tab-me').onclick = () => engine.scope !== 'pessoal' && enter('pessoal');
$('tab-global').onclick = () => engine.scope !== 'global' && enter('global');
$('btn-home').onclick = goHome;
$('btn-back').onclick = () => { const id = engine.back(); if (id) { stopPlayer(); space.focus(id); renderAll(); persistSoon(); } else toast('Você está no início do caminho.'); };
$('btn-center').onclick = () => space.overview();
$('btn-in').onclick = () => space.rig.zoom(0.62);
$('btn-out').onclick = () => space.rig.zoom(1.6);
$('btn-mode').onclick = () => { const r = space.rig, rot = r.touchMode !== 'rotate'; r.touchMode = rot ? 'rotate' : 'pan'; $('btn-mode').textContent = rot ? 'Girar' : 'Mover'; $('btn-mode').setAttribute('aria-pressed', rot); toast(rot ? 'Um dedo agora gira a perspectiva.' : 'Um dedo agora move pelo espaço.'); };
const SPIN_KEY = 'noscroll.spin';
function setSpin(on, quiet) {
  space.rig.spin = on; $('btn-spin').setAttribute('aria-pressed', on);
  try { localStorage.setItem(SPIN_KEY, on ? '1' : '0'); } catch (e) {}
  if (!quiet) toast(on ? 'Rotação ligada. O universo gira ao redor do ponto em foco e pausa quando você mexe.' : 'Rotação desligada.');
}
$('btn-spin').onclick = () => setSpin(!space.rig.spin);
try { if (localStorage.getItem(SPIN_KEY) === '1' && !calm) setSpin(true, true); } catch (e) {}
$('btn-legend').onclick = () => { const l = $('legend'); l.hidden = !l.hidden; $('btn-legend').setAttribute('aria-pressed', !l.hidden); };
$('keep-path').onchange = (e) => { ui.keepPath = e.target.checked; persist(); toast(ui.keepPath ? 'Seu caminho volta a ser guardado.' : 'Seu caminho não será guardado.'); };
addEventListener('keydown', (e) => {
  if (ui.screen) return;
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { if (e.key === 'Escape') { e.target.blur(); if ($('pub-form')) closeFull(); } return; }
  const r = space.rig;
  if (e.key === 'Escape') { if (!$('full').hidden) closeFull(); else if (ui.link) cancelLink(); else if (!$('legend').hidden) $('btn-legend').click(); else if (engine.session.selected) deselect(); }
  else if (ui.home || !$('full').hidden) return;
  else if (e.key === 'ArrowLeft') r.vT += 0.03; else if (e.key === 'ArrowRight') r.vT -= 0.03;
  else if (e.key === 'ArrowUp') r.vP += 0.02; else if (e.key === 'ArrowDown') r.vP -= 0.02;
  else if (e.key === 'r' || e.key === 'R') setSpin(!r.spin);
  else if (e.key === '+' || e.key === '=') r.zoom(0.7); else if (e.key === '-') r.zoom(1.45);
});
addEventListener('pagehide', persist);

/* ---------- layout do topo no celular ---------- */
// Ferramentas, avisos e legenda ficam logo abaixo do cabeçalho, que muda de altura quando quebra linha.
{ const top = document.querySelector('#hud .top'), fit = () => { if (top && top.offsetHeight) document.documentElement.style.setProperty('--hud-h', top.offsetHeight + 'px'); };
  if (top && window.ResizeObserver) new ResizeObserver(fit).observe(top); addEventListener('resize', fit); }

/* ---------- início ---------- */
(async function boot() {
  // internet de celular às vezes demora: tenta três vezes, com mais paciência a cada vez
  let lastErr = null;
  for (const wait of [6000, 12000, 20000]) {
    try { api = await connectSupabase(SUPABASE_URL, SUPABASE_KEY, wait); engine.api = api; lastErr = null; break; }
    catch (err) { lastErr = err; console.info('Conexão falhou, tentando de novo:', err.message); }
  }
  // versão nova no ar? avisa e oferece atualizar (aba aberta há muito tempo fica com a versão antiga)
  const checkVersion = async () => {
    try {
      const v = (await (await fetch('version.txt?t=' + Date.now(), { cache: 'no-store' })).text()).trim();
      if (v && v !== __NOSCROLL_VERSION__ && !window.__avisouVersao) {
        window.__avisouVersao = true;
        toast('Saiu uma versão nova do NO SCROLL. Toque aqui para atualizar.', 20000);
        const t = document.getElementById('toast'); if (t) { t.classList.add('tap'); t.addEventListener('click', () => location.reload(), { once: true }); }
      }
    } catch (e) {}
  };
  setInterval(checkVersion, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
  if (lastErr) {
    const why = String(lastErr.message || lastErr).slice(0, 80);
    document.querySelector('.sim').textContent = `Sem conexão · modo demonstração (${why})`;
    toast(`Não conseguimos falar com o servidor (${why}), então você está vendo dados de demonstração. Toque aqui para tentar de novo.`, 15000);
    addEventListener('online', () => location.reload(), { once: true });
    const t = document.getElementById('toast'); if (t) { t.classList.add('tap'); t.addEventListener('click', () => location.reload(), { once: true }); setTimeout(() => t.classList.remove('tap'), 12000); }
  }
  if (api.live) document.querySelector('.sim').textContent = !api.canWrite ? 'Conectado · somente leitura' : api.member ? 'Conectado · suas ações ficam salvas' : 'Você está como visitante';
  if (api.account) {
    auth = createAuth({ api, toast });
    $('door-auth').hidden = api.member;
    auth.boot(() => refreshHome());
  }
  ui.last = readStored();
  if (api.live) { const mine = ui.last && ui.last.live === SUPABASE_URL ? ui.last : null; ui.last = mine || await api.loadSession().catch(() => null); }
  else if (ui.last && ui.last.live) ui.last = null;
  refreshHome(); watchMessages();
  const fonts = ['600 17px "IBM Plex Mono"', '400 13px "IBM Plex Mono"', '600 18px "Instrument Sans"', '400 14px "Instrument Sans"', '500 54px "Unbounded"'];
  const ready = document.fonts && document.fonts.load ? Promise.all(fonts.map(f => document.fonts.load(f).catch(() => 0))) : Promise.resolve();
  await Promise.race([ready, new Promise(r => setTimeout(r, 1800))]);
  ready.then(() => space.redrawAll());
  await engine.load('global');
  space.rig.r = 300; space.overview(calm ? 0 : 2200, mobile ? 0.6 : 0.5); space.rig.auto = calm ? 0 : 0.0011;
  const loop = (now) => { if (!ui.screen) space.frame(now); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})();
