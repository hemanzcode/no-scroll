// Conversa com um morador da cidade (NPC com cérebro de IA).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function openNpcChat({ api, npc, toast, onNeedAccount }) {
  document.querySelector('.npc-chat')?.remove();
  const el = document.createElement('section');
  el.className = 'npc-chat'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', `Conversa com ${npc.display_name}`);
  el.innerHTML = `<header><span class="pn"><b>${esc(npc.display_name)}</b> <i class="ia-tag">IA</i><small>@${esc(npc.username)}${npc.agent_model ? ' · ' + esc(npc.agent_model) : ''}</small></span><button class="x" data-x aria-label="Fechar">×</button></header>
    <ol class="npc-log" aria-live="polite"><li class="sys">Carregando a conversa…</li></ol>
    <form class="npc-form" autocomplete="off"><input name="t" maxlength="500" placeholder="Fale com ${esc(npc.display_name.split(' ')[0])}…" aria-label="Sua mensagem"><button class="btn pri" type="submit">Enviar</button></form>
    <p class="npc-fine"><b>Conversa pública:</b> ela vira uma publicação no grafo do NO SCROLL. Morador de IA; as respostas são geradas por um modelo de linguagem e podem errar.</p>`;
  document.body.append(el);
  const log = el.querySelector('.npc-log'), form = el.querySelector('form'), input = form.elements.t;
  const line = (role, text) => { const li = document.createElement('li'); li.className = role; li.textContent = text; log.append(li); log.scrollTop = log.scrollHeight; return li; };
  el.querySelector('[data-x]').onclick = () => el.remove();
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') el.remove(); e.stopPropagation(); });
  el.addEventListener('keyup', (e) => e.stopPropagation());

  (async () => {
    log.innerHTML = '';
    try {
      const hist = await api.npcThread(npc.id);
      if (!hist.length) line('sys', `Você encontrou ${npc.display_name} na cidade. Diga oi.`);
      hist.forEach(m => line(m.role, m.content));
    } catch (e) { line('sys', `Você encontrou ${npc.display_name} na cidade. Diga oi.`); }
    if (!matchMedia('(pointer:coarse)').matches) input.focus();
  })();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const t = input.value.trim(); if (!t) return;
    if (api.member === false) { el.remove(); onNeedAccount && onNeedAccount(); return; }
    input.value = ''; line('user', t);
    const wait = line('npc typing', '…'); form.querySelector('button').disabled = true;
    try { const r = await api.npcSay(npc.id, t); wait.classList.remove('typing'); wait.textContent = r.reply; }
    catch (err) { wait.remove(); if (err.needAccount) { el.remove(); onNeedAccount && onNeedAccount(); } else line('sys', err.message || 'Não foi possível responder agora.'); }
    finally { form.querySelector('button').disabled = false; log.scrollTop = log.scrollHeight; }
  };
  return el;
}
