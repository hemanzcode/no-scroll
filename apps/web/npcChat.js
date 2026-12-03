// Conversa com um morador da cidade (NPC com cérebro de IA).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Voz grátis do próprio aparelho: cada morador ganha uma voz, um tom e um ritmo seus.
const hash = (t) => { let h = 2166136261; for (const c of String(t)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const synth = typeof window !== 'undefined' && window.speechSynthesis;
const Rec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
let voiceOn = (() => { try { return localStorage.getItem('noscroll.voz') !== '0'; } catch (e) { return true; } })();
function ptVoices() { return synth ? synth.getVoices().filter(v => /^pt(-|_|$)/i.test(v.lang)).sort((a, b) => (/BR/i.test(b.lang) - /BR/i.test(a.lang))) : []; }
function speak(npcId, text, queue = false) {
  if (!synth || !voiceOn || !text) return;
  const vs = ptVoices(), h = hash(npcId), u = new SpeechSynthesisUtterance(text.replace(/[*_#`]/g, ''));
  u.lang = 'pt-BR'; if (vs.length) u.voice = vs[h % vs.length];
  u.pitch = 0.75 + ((h >>> 4) % 60) / 100;   // 0,75 a 1,34
  u.rate = 0.92 + ((h >>> 10) % 25) / 100;   // 0,92 a 1,16
  if (!queue) synth.cancel(); synth.speak(u);
}
if (synth) synth.onvoiceschanged = () => {};

// group (opcional): { grp, members(), following(), name(id), apply(reply) → aviso } — o rolê pela cidade
export function openNpcChat({ api, npc, toast, onNeedAccount, onClose, group }) {
  document.querySelector('.npc-chat')?.remove();
  const el = document.createElement('section');
  el.className = 'npc-chat'; el.setAttribute('role', 'dialog');
  const first = npc.display_name.split(' ')[0];
  const head = () => {
    const ids = group ? group.members() : [npc.id], many = ids.length > 1;
    const names = ids.map(id => group ? group.name(id) : npc.display_name);
    el.setAttribute('aria-label', many ? `Rolê com ${names.join(', ')}` : `Conversa com ${npc.display_name}`);
    el.querySelector('.pn').innerHTML = many
      ? `<b>Rolê · ${ids.length} moradores</b> <i class="ia-tag">IA</i><small>${esc(names.join(', '))}</small>`
      : `<b>${esc(npc.display_name)}</b> <i class="ia-tag">IA</i><small>@${esc(npc.username)}${npc.agent_model ? ' · ' + esc(npc.agent_model) : ''}${group && group.following().includes(npc.id) ? ' · te acompanhando' : ''}</small>`;
    input.placeholder = many ? 'Fale com a roda…' : `Fale com ${first}…`;
  };
  el.innerHTML = `<header><span class="pn"></span>${synth ? `<button class="voz" data-voz aria-pressed="${voiceOn}" title="Ouvir as respostas" aria-label="Ouvir as respostas"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path class="w" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/></svg></button>` : ''}<button class="x" data-x aria-label="Fechar">×</button></header>
    <ol class="npc-log" aria-live="polite"><li class="sys">Carregando a conversa…</li></ol>
    <form class="npc-form" autocomplete="off">${Rec ? '<button type="button" class="mic" data-mic aria-label="Falar em vez de digitar" title="Falar"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>' : ''}<input name="t" maxlength="500" aria-label="Sua mensagem"><button class="btn pri" type="submit">Enviar</button></form>
    <p class="npc-fine"><b>Conversa pública:</b> ela vira uma publicação no grafo do NO SCROLL. Moradores de IA; as respostas são geradas por modelos de linguagem e podem errar. Eles decidem sozinhos se te acompanham ou chamam alguém.</p>`;
  document.body.append(el);
  const log = el.querySelector('.npc-log'), form = el.querySelector('form'), input = form.elements.t;
  head();
  const line = (role, text, who) => { const li = document.createElement('li'); li.className = role; if (who) { const b = document.createElement('b'); b.className = 'who'; b.textContent = who; li.append(b); } li.append(document.createTextNode(text)); log.append(li); log.scrollTop = log.scrollHeight; return li; };
  const close = () => { if (synth) synth.cancel(); if (rec) try { rec.abort(); } catch (e) {} el.remove(); onClose && onClose(); };
  el.querySelector('[data-x]').onclick = close;
  const vb = el.querySelector('[data-voz]');
  if (vb) vb.onclick = () => { voiceOn = !voiceOn; vb.setAttribute('aria-pressed', voiceOn); try { localStorage.setItem('noscroll.voz', voiceOn ? '1' : '0'); } catch (e) {} if (!voiceOn) synth.cancel(); else speak(npc.id, 'Oi! Agora você me ouve.'); };
  // microfone: o próprio navegador transcreve a fala e envia
  let rec = null; const mb = el.querySelector('[data-mic]');
  if (mb) mb.onclick = () => {
    if (rec) { rec.stop(); return; }
    rec = new Rec(); rec.lang = 'pt-BR'; rec.interimResults = true; rec.maxAlternatives = 1;
    mb.classList.add('on'); const ph = input.placeholder; input.placeholder = 'Ouvindo… fale agora'; if (synth) synth.cancel();
    let final = '';
    rec.onresult = (e) => { let t = ''; for (const r of e.results) { t += r[0].transcript; if (r.isFinal) final = t; } input.value = t; };
    rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Permita o uso do microfone para falar com os moradores.'); };
    rec.onend = () => { mb.classList.remove('on'); input.placeholder = ph; rec = null; if ((final || input.value).trim()) form.requestSubmit(); };
    try { rec.start(); } catch (e) { mb.classList.remove('on'); rec = null; }
  };
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); e.stopPropagation(); });
  el.addEventListener('keyup', (e) => e.stopPropagation());

  (async () => {
    log.innerHTML = '';
    try {
      const inRole = group && group.following().length && api.npcGroupThread;
      const hist = inRole ? await api.npcGroupThread(group.grp) : await api.npcThread(npc.id);
      const multi = new Set(hist.filter(m => m.npc).map(m => m.npc)).size > 1;
      hist.forEach(m => line(m.role, m.content, multi && m.role === 'npc' ? m.who : null));
      // iniciativa: depois de um tempo sem conversar, o morador fala primeiro
      const last = hist.length ? new Date(hist[hist.length - 1].created_at || 0).getTime() : 0;
      if (!inRole && group && api.npcGroupSay && api.member !== false && Date.now() - last > 3 * 3600 * 1000) {
        const wait = line('npc typing', '…');
        try {
          const r = await api.npcGroupSay({ grp: group.grp, members: [npc.id], following: [], open: true });
          wait.remove();
          for (const x of r.replies || []) { if (x.error) continue; line('npc', x.text); speak(x.npc, x.text); const note = group.apply(x, (t) => line('sys', t)); if (note) line('sys', note); }
        } catch (e) { wait.remove(); if (!hist.length) line('sys', `Você encontrou ${npc.display_name} na cidade. Diga oi.`); }
      } else if (!hist.length) line('sys', `Você encontrou ${npc.display_name} na cidade. Diga oi.`);
      if (inRole && !group.members().every(id => group.following().includes(id))) line('sys', `${npc.display_name} entrou na roda.`);
    } catch (e) { line('sys', `Você encontrou ${npc.display_name} na cidade. Diga oi.`); }
    if (!matchMedia('(pointer:coarse)').matches) input.focus();
  })();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const t = input.value.trim(); if (!t) return;
    if (api.member === false) { close(); onNeedAccount && onNeedAccount(); return; }
    input.value = ''; line('user', t);
    const wait = line('npc typing', '…'); form.querySelector('button[type=submit]').disabled = true;
    try {
      if (group && api.npcGroupSay) {
        const many = group.members().length > 1;
        const r = await api.npcGroupSay({ grp: group.grp, members: group.members(), following: group.following(), text: t, ...(group.extra ? group.extra() : {}) });
        wait.remove(); if (synth) synth.cancel();
        for (const x of r.replies || []) {
          if (x.error) { line('sys', x.error); continue; }
          line('npc', x.text, many || (r.replies.length > 1) || x.npc !== npc.id ? x.name : null);
          speak(x.npc, x.text, true);
          const note = group.apply(x, (t) => line('sys', t)); if (note) line('sys', note);
        }
        head();
      } else { const r = await api.npcSay(npc.id, t); wait.classList.remove('typing'); wait.textContent = r.reply; speak(npc.id, r.reply); }
    }
    catch (err) { wait.remove(); if (err.needAccount) { close(); onNeedAccount && onNeedAccount(); } else line('sys', err.message || 'Não foi possível responder agora.'); }
    finally { form.querySelector('button[type=submit]').disabled = false; log.scrollTop = log.scrollHeight; }
  };
  return el;
}
