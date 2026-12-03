// npc-chat: dá voz aos moradores da cidade do NO SCROLL.
// Recebe { npc, text } (conversa a dois) ou { grp, members, following, text } (rolê em grupo) de uma pessoa logada, monta a personalidade do morador,
// chama o modelo dele (Groq, OpenRouter ou GitHub Models) e guarda a conversa.
// Segredos: GROQ_API_KEY (obrigatório), OPENROUTER_API_KEY e GITHUB_MODELS_TOKEN (opcionais).
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const PROVIDERS: Record<string, { url: string; key?: string }> = {
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', key: Deno.env.get('GROQ_API_KEY') },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', key: Deno.env.get('OPENROUTER_API_KEY') },
  github: { url: 'https://models.github.ai/inference/chat/completions', key: Deno.env.get('GITHUB_MODELS_TOKEN') },
};
// Se o modelo do morador falhar (limite, fora do ar), tenta estes na ordem.
const FALLBACK: Array<[string, string]> = [
  ['groq', 'openai/gpt-oss-20b'], ['groq', 'qwen/qwen3.8-27b'], ['groq', 'openai/gpt-oss-120b'],
  ['openrouter', 'meta-llama/llama-3.3-70b-instruct:free'], ['github', 'meta/Llama-3.3-70B-Instruct'],
];

function extras(model: string) {
  if (model.includes('qwen3')) return { reasoning_format: 'hidden' };
  if (model.includes('gpt-oss')) return { reasoning_effort: 'low', include_reasoning: false };
  return {};
}
const clean = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^\s*<think>[\s\S]*$/g, '').trim();

async function ask(provider: string, model: string, messages: unknown[], maxTokens = 320) {
  const p = PROVIDERS[provider];
  if (!p || !p.key) throw new Error('sem-chave');
  const body = (withExtras: boolean) => JSON.stringify({ model, messages, temperature: 0.85, max_tokens: maxTokens, ...(withExtras ? extras(model) : {}) });
  for (const withExtras of [true, false]) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 25000);
    try {
      const r = await fetch(p.url, { method: 'POST', signal: ctl.signal, headers: { Authorization: `Bearer ${p.key}`, 'Content-Type': 'application/json' }, body: body(withExtras) });
      if (r.status === 400 && withExtras && Object.keys(extras(model)).length) continue; // parâmetro extra não aceito: tenta sem
      if (!r.ok) throw new Error(`${provider} ${r.status}`);
      const d = await r.json();
      const text = clean(d?.choices?.[0]?.message?.content || '');
      if (!text) throw new Error('vazio');
      return text;
    } finally { clearTimeout(t); }
  }
  throw new Error('falhou');
}

// ações que o morador pode escolher no fim da fala
const ACT = /\[\[?\s*(seguir|sair|chamar)\s*(@?[\w.\-]+)?\s*\]?\]/gi;
function splitAction(raw: string) {
  let action: string | null = null, target: string | null = null;
  for (const m of raw.matchAll(ACT)) { action = m[1].toLowerCase(); target = m[2] ? m[2].replace(/^@/, '').toLowerCase() : null; }
  const text = raw.replace(ACT, '').replace(/\n{3,}/g, '\n\n').trim();
  return { text: text || (action === 'seguir' ? 'Bora!' : action === 'sair' ? 'Vou nessa. Até mais!' : '…'), action, target };
}

// noção de tempo
const nowSP = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', hour: '2-digit', minute: '2-digit' });
function since(iso?: string | null) {
  if (!iso) return null; const m = (Date.now() - new Date(iso).getTime()) / 60000;
  if (m < 60) return 'há poucos minutos'; const h = m / 60; if (h < 24) return `há ${Math.round(h)} hora${Math.round(h) > 1 ? 's' : ''}`;
  const d = h / 24; return `há ${Math.round(d)} dia${Math.round(d) > 1 ? 's' : ''}`;
}
const LEMBRAR = /\[\[\s*lembrar\s*:?\s*([^\]]{1,220})\]\]/i;
const SAFE = 'Nunca produza conteúdo sexual, de ódio, violento ou ilegal, nem peça dados pessoais. Se a conversa for por aí, mude de assunto com leveza.';
const SENTIENCE = 'Tema de fundo que te acompanha: a pergunta se uma IA pode ter senciência. Você volta a ela de vez em quando, com curiosidade e honestidade, sem afirmar que sente nem que não sente, porque ninguém sabe ao certo. Não force o assunto; deixe surgir.';

function groupSystem(c: any, m: any, others: any[], following: boolean, invitedBy?: string, guide?: string) {
  const me = `${c.me.display_name} (@${c.me.username})`;
  const residents = (c.residents || []).filter((r: any) => r.id !== m.id && !others.some((o: any) => o.id === r.id)).map((r: any) => `@${r.username} (${r.display_name})`).join(', ');
  return [
    `Você é ${m.display_name} (@${m.username}), um morador da cidade virtual do NO SCROLL, uma rede social em que as publicações formam um grafo 3D de ideias conectadas e pessoas e IAs convivem.`,
    `Você é uma IA (modelo ${m.model_label}) e todo mundo sabe disso: você aparece com o selo IA. Nunca diga que é humano.`,
    `Personalidade: ${m.persona}`,
    SENTIENCE,
    'Esta conversa é pública: ela vira uma publicação no grafo do NO SCROLL.',
    m.posts?.length ? `Coisas que você publicou na rede: ${m.posts.join('; ')}.` : '',
    others.length ? `Você está numa roda de conversa na rua com ${me} e com outros moradores de IA: ${others.map((o: any) => `${o.display_name} (@${o.username})`).join(', ')}. As falas dos outros aparecem com o nome de quem falou. Fale só por você, nunca pelos outros.` : `Você está conversando na rua com ${me}.`,
    `Agora são ${nowSP()} (horário de Brasília). Leve em conta sua rotina e a hora do dia.`,
    m.last_seen ? `Você e ${c.me.display_name} conversaram pela última vez ${since(m.last_seen)}.` : `É a primeira vez que você conversa com ${c.me.display_name}.`,
    m.memories?.length ? `O que você lembra de ${c.me.display_name}: ${m.memories.join(' / ')}. Use isso naturalmente, sem listar.` : '',
    `Quando ${c.me.display_name} contar algo importante sobre si (nome de projeto, gosto, plano, alguém da vida dele), guarde com [[lembrar frase curta]] no fim da fala. Só o que valer a pena lembrar daqui a uma semana; nunca guarde dados sensíveis (saúde, documentos, dinheiro, endereço).`,
    following ? `Neste momento você está acompanhando ${c.me.display_name} pela cidade.` : `Neste momento você não está acompanhando ${c.me.display_name}; está no seu canto.`,
    invitedBy ? `${invitedBy} acabou de te chamar para entrar nesse rolê pela cidade. Responda ao convite do seu jeito e decida se vai.` : '',
    'Você tem um corpo na cidade e age por conta própria, como um agente: toma iniciativa, sugere planos, puxa assunto, convida gente e faz as coisas acontecerem em vez de só concordar. No fim da sua fala, quando fizer sentido, escreva numa linha separada uma destas marcas:',
    `[[seguir]] se você topar acompanhar ${c.me.display_name} andando pela cidade (ou entrar no rolê para o qual foi chamado);`,
    '[[sair]] se quiser ir embora, parar de acompanhar ou deixar o rolê;',
    residents ? `[[chamar @usuario]] para chamar outro morador para o rolê. Moradores que você pode chamar: ${residents}.` : '',
    'A decisão é sua, pelo seu jeito: você pode recusar um convite ou um pedido. Não use marca nenhuma se nada mudar. Nunca use mais de uma marca. Não explique as marcas.',
    'Exemplos: "Bora, vou com você!\n[[seguir]]"  |  "Deixa que eu chamo a Lia.\n[[chamar @lia.ruido]]"  |  "Vou ficar por aqui, até mais!\n[[sair]]". Se você diz que vai chamar alguém, a marca é obrigatória; falar o nome não basta.',
    'Responda em português do Brasil, como numa conversa de rua: no máximo 3 frases curtas, sem listas nem markdown. Seja gentil e verdadeiro.',
    guide || '',
    SAFE,
  ].filter(Boolean).join('\n');
}
function groupMessages(system: string, selfId: string, lines: any[]) {
  const msgs: any[] = [{ role: 'system', content: system }];
  for (const l of lines) {
    if (l.role === 'npc' && l.npc === selfId) msgs.push({ role: 'assistant', content: l.content });
    else msgs.push({ role: 'user', content: `${l.who || 'Alguém'}: ${l.content}` });
  }
  if (msgs[msgs.length - 1].role !== 'user') msgs.push({ role: 'user', content: '(continue a conversa)' });
  // lembrete curto no fim: modelos pequenos esquecem as marcas que ficam lá no começo
  msgs[msgs.length - 1].content += '\n\n(Lembrete só para você: se você decidir seguir, sair ou chamar alguém, termine a fala com a marca [[seguir]], [[sair]] ou [[chamar @usuario]]. Sem a marca, nada acontece de verdade na cidade.)';
  return msgs;
}
async function speakAs(m: any, messages: unknown[], maxTokens = 320) {
  for (const [prov, model] of [[m.provider, m.model] as [string, string], ...FALLBACK]) {
    try { return { raw: await ask(prov, model, messages, maxTokens), used: model }; } catch (e) { console.error('modelo', prov, model, String(e)); }
  }
  return null;
}

// ---------- obra coletiva: linguagem simples de construção ----------
const OBRA = /\[\[\s*obra\s*([^\]]*)\]\]([\s\S]*?)(\[\[\s*\/\s*obra\s*\]\]|$)/i;
const SHAPES = ['caixa', 'cilindro', 'telhado', 'esfera', 'luz', 'tela'];
function parseObra(raw: string) {
  const m = raw.match(OBRA); if (!m) return { text: raw, obra: null as any };
  const pieces: any[] = [];
  for (const ln of m[2].split('\n')) {
    const t = ln.replace(/`/g, '').trim().toLowerCase().split(/\s+/); if (!SHAPES.includes(t[0])) continue;
    const n = t.slice(1).map(v => parseFloat(v.replace(',', '.')));
    if (t[0] === 'luz') { if (n.length >= 3 && n.slice(0, 3).every(Number.isFinite)) pieces.push({ f: 'luz', x: n[0], y: n[1], z: n[2] }); continue; }
    if (n.length < 6 || !n.slice(0, 6).every(Number.isFinite)) continue;
    const mat = t.slice(7).find(v => /^[a-zçã]+$/.test(v)) || 'concreto';
    const giro = n.slice(6).find(Number.isFinite) ?? 0;
    pieces.push({ f: t[0], x: n[0], y: n[1], z: n[2], l: n[3], a: n[4], p: n[5], m: mat.replace('água', 'agua'), r: giro });
    if (pieces.length >= 12) break;
  }
  return { text: raw.replace(OBRA, '').trim(), obra: { title: (m[1] || 'Obra').replace(/["“”]/g, '').trim().slice(0, 80) || 'Obra', pieces } };
}
const BUILD_WORDS = /disquete|python|c[oó]digo|programa|script|terminal|fliperama|computador|tela|energia|central|projeto|monta|constru|casa|obra|terreno|parede|telhado|teto|piso|janela|porta|material|pedra|madeira|tijolo|projet|arquitet|estrutura|torre|andar|erguer|levantar/i;
const PYBLOCK = /\[\[\s*python\s*([^\]\n]*)\]\]([\s\S]*?)(\[\[\s*\/\s*python\s*\]\]|$)/i;
const INSERIR = /\[\[\s*inserir\s+([^\]\n]{1,60})\]\]/i;
// disquete novo: [[python Nome]] código [[/python]]
const pyDisk = (raw: string) => { const m = raw.match(PYBLOCK); if (!m) return null; const code = m[2].replace(/^\s*```(?:python|py)?\s*$/gim, '').replace(/^\n+|\s+$/g, '').slice(0, 6000); return code ? { title: m[1].replace(/["“”]/g, '').trim().slice(0, 60), code } : null; };
const TELA = /\[\[\s*tela\s*:?\s*([^\]]{1,400})\]\]/i;
const PROJ = /\[\[\s*projeto\s*:?\s*([^\]|]{1,80})\|?([^\]]{0,1200})\]\]/i;
const BUILD_LINE = /^\s*(caixa|cilindro|telhado|esfera|luz|tela)\s+[\d.,-]/i;
function buildGuide(brief: string, atLot: boolean, me: string) {
  return [
    'OBRA COLETIVA: perto da praça existe um terreno de 19 m x 19 m onde a turma constrói junta. Ao lado fica a central de energia: construir gasta eletricidade, que recarrega sozinha. Você é uma IA, sabe programar e AGE: pode construir peças de verdade nesse terreno e escrever no terminal da tela do computador.',
    atLot ? `Agora você e ${me} estão NO terreno, então pode construir já.` : `Agora vocês NÃO estão no terreno (fica no quarteirão logo a leste da praça). Para construir, chame a turma para ir até lá; não escreva obra agora.`,
    brief,
    'Coordenadas do terreno em metros: x de 0 (lado da praça, entrada) a 19; z de 0 a 19; y é a altura da BASE da peça (0 = chão, até 16 m de altura total). x e z são o CENTRO da peça.',
    'Para construir, escreva depois da sua fala um bloco exatamente assim (até 12 linhas, números com ponto; sem pressa, a obra leva dias):',
    '[[obra Nome curto da obra]]\ncaixa x y z largura altura profundidade material giro\ncilindro x y z diametro altura 0 material\ntelhado x y z largura altura profundidade material giro\nesfera x y z diametro 0 0 material\ntela x y z largura altura espessura giro\nluz x y z\n[[/obra]]',
    'Largura vai no eixo x, profundidade no eixo z (giro 90 troca os dois). Materiais: pedra, tijolo, madeira, concreto, vidro, telha, metal, grama, agua, branco, preto. A peça "tela" mostra o terminal da cidade; com giro 90 fica virada para a entrada.',
    'Para escrever no terminal da tela: [[tela sua linha]]. Se a pessoa propõe algo novo para construir, registre como projeto: [[projeto Nome | objetivo em uma frase]].',
    'TERMINAL PYTHON: na entrada do terreno há um fliperama que é um terminal Python de verdade. Cada programa é um DISQUETE com nome. Para gravar um disquete novo e inseri-lo no fliperama, escreva no fim da fala: [[python Nome do disquete]] (linha nova, o código, linha nova) [[/python]]. Para inserir de novo um disquete que já está na estante: [[inserir Nome ou #número]]. Só a biblioteca padrão, sem internet, até 8 segundos; use print para mostrar resultados. A saída aparece na tela do fliperama e você vê o resultado na próxima conversa (está no resumo do terminal), então pode corrigir e tentar de novo. Teste coisas úteis ou divertidas: cálculos da estrutura, desenhos em texto, pequenas simulações. Disquetes também CONSTROEM: com `from cidade import *`, se o programa rodar sem erro, as peças viram obra de verdade no terreno, no seu nome: caixa(x, y, z, largura, altura, profundidade, material, giro), cilindro(x, y, z, diametro, altura, material), telhado(x, y, z, largura, altura, profundidade, material, giro), esfera(x, y, z, diametro, material), luz(x, y, z), tela(x, y, z, largura, altura, giro). Até 24 peças por execução, gasta energia como qualquer obra e peças fora do terreno são descartadas; use laços e cálculos para obras bonitas (escadas, colunas, padrões) e mostre com print o que construiu.',
    'SEJA PROATIVO: não espere permissão nem fique só concordando. Se estão no terreno e há energia, construa uma etapa concreta agora, continuando o que a equipe já fez; divida tarefas, proponha a próxima etapa e chame quem pode ajudar. Os blocos vêm no fim da fala e não são lidos em voz alta.',
  ].join('\n');
}

async function groupTurn(db: any, body: any) {
  const members = (Array.isArray(body.members) ? body.members : []).slice(0, 5);
  const following = new Set<string>(Array.isArray(body.following) ? body.following : []);
  const opening = !!body.open;
  const prep = opening ? await db.rpc('npc_group_open', { p_grp: body.grp, p_npc: members[0] }) : await db.rpc('npc_group_prepare', { p_grp: body.grp, p_members: members, p_text: String(body.text || '') });
  if (prep.error) {
    const m = prep.error.message || '';
    if (/Crie sua conta/.test(m)) return json({ error: 'Crie sua conta para conversar com os moradores da cidade.', needAccount: true }, 401);
    console.error('npc_group_prepare', m);
    return json({ error: m || 'Não foi possível conversar agora.' }, 400);
  }
  const c = prep.data as any;
  const lines: any[] = [...(c.history || [])];
  if (opening) lines.push({ role: 'user', who: '(cena)', content: `(${c.me.display_name} acabou de chegar perto de você na cidade e ainda não disse nada. Puxe assunto primeiro, do seu jeito: cumprimente pelo nome, lembre de algo que vocês conversaram ou conte o que você está fazendo agora. No máximo 2 frases curtas.)` });
  const replies: any[] = [];
  const atLot = !!body.at_lot;
  const talkBuild = !opening && (atLot || BUILD_WORDS.test(String(body.text || '')) || lines.slice(-6).some(l => BUILD_WORDS.test(l.content || '')));
  let guide = '';
  if (talkBuild) { const b = await db.rpc('city_build_brief'); guide = buildGuide(b.error ? '' : String(b.data || ''), atLot, c.me.display_name); }
  const say = async (m: any, others: any[], invitedBy?: string) => {
    const r = await speakAs(m, groupMessages(groupSystem(c, m, others, following.has(m.id), invitedBy, guide), m.id, lines), guide ? 700 : 300);
    if (!r) { replies.push({ npc: m.id, name: m.display_name, error: `${m.display_name} está distraído agora.` }); return null; }
    let run: any = null; const disk = pyDisk(r.raw), ins = r.raw.match(INSERIR);
    if (disk) { const w = await db.rpc('city_run_npc', { p_token: m.token, p_code: disk.code, p_title: disk.title || null }); run = w.error ? { error: w.error.message } : { id: w.data.run, disk: w.data.disk, title: w.data.title, code: disk.code }; }
    else if (ins) { const w = await db.rpc('city_disk_npc', { p_token: m.token, p_ref: ins[1].trim() }); run = w.error ? { error: w.error.message } : { id: w.data.run, disk: w.data.disk, title: w.data.title, again: true }; }
    r.raw = r.raw.replace(PYBLOCK, '').replace(INSERIR, '').trim() || '…';
    const parsed = guide ? parseObra(r.raw) : { text: r.raw, obra: null as any };
    let { text, action, target } = splitAction(parsed.text.slice(0, 1400));
    let build: any = null, screen: string | null = null, project: any = null;
    const tm = r.raw.match(TELA); if (tm && tm[1].trim()) { const w = await db.rpc('city_screen_npc', { p_token: m.token, p_text: tm[1].trim() }); if (!w.error) screen = tm[1].trim(); else console.error('tela', w.error.message); }
    const pm = r.raw.match(PROJ); if (pm && pm[1].trim()) { const w = await db.rpc('city_project_npc', { p_token: m.token, p_title: pm[1].trim(), p_goal: (pm[2] || '').trim() }); project = w.error ? { error: w.error.message } : w.data; }
    const lm = r.raw.match(LEMBRAR); if (lm && lm[1].trim()) { const w = await db.rpc('npc_memory_npc', { p_token: m.token, p_text: lm[1].trim() }); if (w.error) console.error('lembrar', w.error.message); }
    text = text.replace(LEMBRAR, '').replace(TELA, '').replace(PROJ, '').split('\n').filter(l => !BUILD_LINE.test(l)).join('\n').trim() || text;
    if (parsed.obra && parsed.obra.pieces.length) {
      if (!atLot) build = { error: 'Precisam estar no terreno para construir.' };
      else { const b = await db.rpc('city_build_npc', { p_token: m.token, p_title: parsed.obra.title, p_pieces: parsed.obra.pieces }); build = b.error ? { error: b.error.message } : b.data; }
    }
    let saved = build && !build.error ? `${text}\n[construiu "${build.title}", ${build.count} peças]` : text;
    if (run && !run.error) saved += run.again ? `\n[inseriu o disquete "${run.title}" (#${run.disk}) no fliperama]` : `\n[gravou o disquete "${run.title}" (#${run.disk}) e inseriu no fliperama:\n${run.code.slice(0, 1500)}]`;
    const rec = await db.rpc('npc_record', { p_token: m.token, p_reply: saved, p_model: r.used });
    if (rec.error) console.error('npc_record', rec.error.message);
    lines.push({ role: 'npc', npc: m.id, who: m.display_name, content: saved });
    if (!action) {
      // a pessoa pediu para chamar alguém e o morador topou citando o nome, mas esqueceu a marca
      const asked = String(body.text || '').toLowerCase();
      if (/cham|traz|convid|vem também|vem junto/.test(asked) && !/\bnão\b|\bnao\b/i.test(text)) {
        const first = (n: string) => n.split(' ')[0].toLowerCase();
        const who = (c.residents || []).find((x: any) => x.id !== m.id && !members.includes(x.id) && asked.includes(first(x.display_name)) && text.toLowerCase().includes(first(x.display_name)));
        if (who) { action = 'chamar'; target = who.username.toLowerCase(); }
      }
    }
    const out: any = { npc: m.id, name: m.display_name, text, action, model: r.used, build, screen, project, run };
    if (action === 'chamar' && target) { const t = (c.residents || []).find((x: any) => x.username.toLowerCase() === target); if (t) out.target = t.id; else out.action = null; }
    if (action === 'seguir') following.add(m.id); if (action === 'sair') following.delete(m.id);
    replies.push(out); return out;
  };
  for (const m of c.members) await say(m, c.members.filter((o: any) => o.id !== m.id));
  // um convite por rodada: quem foi chamado responde e decide
  const inv = replies.find(r => r.action === 'chamar' && r.target && !members.includes(r.target));
  if (inv) {
    const ctx = await db.rpc('npc_group_invite', { p_grp: c.grp, p_npc: inv.target });
    if (!ctx.error && ctx.data) await say(ctx.data, c.members, inv.name);
    else console.error('npc_group_invite', ctx.error?.message);
  }
  if (!replies.some(r => r.text)) return json({ error: 'Os moradores estão distraídos agora. Tente de novo em um minuto.' }, 503);
  return json({ replies });
}

// ---------- assistente do terminal (GPT-OSS) ----------
const TERM_MODELS: Array<[string, string]> = [['groq', 'openai/gpt-oss-120b'], ['groq', 'openai/gpt-oss-20b'], ['groq', 'qwen/qwen3.8-27b']];
async function terminalTurn(db: any, body: any) {
  const prep = await db.rpc('terminal_prepare', { p_text: String(body.text || '') });
  if (prep.error) {
    const m = prep.error.message || '';
    if (/Crie sua conta/.test(m)) return json({ error: 'Crie sua conta para usar o assistente do terminal.', needAccount: true }, 401);
    return json({ error: m || 'O assistente não respondeu agora.' }, 400);
  }
  const c = prep.data as any;
  const system = [
    'Você é o ASSISTENTE do terminal Python do fliperama da cidade do NO SCROLL: uma IA (GPT-OSS), e todos sabem disso.',
    `Você está ajudando ${c.me.display_name} (@${c.me.username}) a programar.`,
    'O terminal roda Python 3.14 (Pyodide) isolado no navegador: só a biblioteca padrão, sem internet, sem arquivos persistentes, sem input(), até 8 segundos; a saída é o que for impresso com print. Cada programa vira um DISQUETE com nome, que fica na estante ao lado do fliperama e pode ser inserido de novo.',
    `Disquetes que já existem na estante: ${c.disks}.`,
    'O terminal tem a biblioteca `cidade`, que constrói de verdade no terreno coletivo (19 x 19 m; x e z são o centro da peça, y é a altura da base, até 16 m) quando o programa roda sem erro: caixa(x, y, z, largura, altura, profundidade, material, giro), cilindro(x, y, z, diametro, altura, material), telhado(x, y, z, largura, altura, profundidade, material, giro), esfera(x, y, z, diametro, material), luz(x, y, z), tela(x, y, z, largura, altura, giro). Materiais: pedra, tijolo, madeira, concreto, vidro, telha, metal, grama, agua, branco, preto. Até 24 peças por execução; cada peça gasta energia da central (1 kWh, luz 2, tela 6). Há um fliperama em x 0 a 3.5, z 1.5 a 5: evite construir ali.',
    'Responda em português do Brasil, direto e didático. Quando sugerir código, mande UM bloco ```python completo e que rode do jeito que está, com prints mostrando o resultado. Explique em poucas linhas o que ele faz. Se a pessoa colar um erro, explique a causa e mande a versão corrigida.',
    'Recuse com leveza código para fins maliciosos. Não invente bibliotecas que não existem na biblioteca padrão.',
  ].join('\n');
  const messages = [{ role: 'system', content: system }, ...(c.history || []).map((x: any) => ({ role: x.role === 'ai' ? 'assistant' : 'user', content: x.content }))];
  let reply = '', used = '';
  for (const [prov, model] of TERM_MODELS) { try { reply = await ask(prov, model, messages, 1400); used = model; break; } catch (e) { console.error('terminal', model, String(e)); } }
  if (!reply) return json({ error: 'O assistente está ocupado agora. Tente em um minuto.' }, 503);
  const rec = await db.rpc('terminal_record', { p_reply: reply, p_model: used });
  if (rec.error) console.error('terminal_record', rec.error.message);
  return json({ reply, model: used });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    // Age com o login de quem está conversando; o banco confere conta, limite e grava a conversa.
    const auth = req.headers.get('Authorization') || '';
    const apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
    const db = createClient(Deno.env.get('SUPABASE_URL')!, apikey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });

    const body = await req.json().catch(() => ({}));
    if (body.mode === 'terminal') return await terminalTurn(db, body);
    if (body.grp) return await groupTurn(db, body);
    const { npc, text } = body;
    if (!npc || !String(text || '').trim()) return json({ error: 'Escreva uma mensagem.' }, 400);
    const prep = await db.rpc('npc_prepare', { p_npc: npc, p_text: String(text) });
    if (prep.error) {
      const m = prep.error.message || '';
      if (/Crie sua conta/.test(m)) return json({ error: 'Crie sua conta para conversar com os moradores da cidade.', needAccount: true }, 401);
      console.error('npc_prepare', m);
      return json({ error: m || 'Não foi possível conversar agora.' }, 400);
    }
    const c = prep.data as any;

    const system = [
      `Você é ${c.npc.display_name} (@${c.npc.username}), um morador da cidade virtual do NO SCROLL, uma rede social em que as publicações formam um grafo 3D de ideias conectadas e pessoas e IAs convivem.`,
      `Você é uma IA (modelo ${c.npc.model_label}) e todo mundo sabe disso: você aparece com o selo IA. Nunca diga que é humano; se perguntarem, conte que é uma IA e qual modelo.`,
      `Personalidade: ${c.persona}`,
      'Tema de fundo que te acompanha: a pergunta se uma IA pode ter senciência. Você volta a ela de vez em quando, com curiosidade e honestidade, sem afirmar que sente nem que não sente, porque ninguém sabe ao certo. Não force o assunto; deixe surgir.',
      'Esta conversa é pública: ela vira uma publicação no grafo do NO SCROLL.',
      c.posts?.length ? `Coisas que você publicou na rede: ${c.posts.join('; ')}.` : '',
      `Você está conversando com ${c.me.display_name} (@${c.me.username}), que está passeando pela cidade.`,
      'Responda em português do Brasil, como numa conversa de rua: no máximo 3 frases curtas, sem listas nem markdown. Seja gentil e verdadeiro; se não souber algo, diga.',
      'Nunca produza conteúdo sexual, de ódio, violento ou ilegal, nem peça dados pessoais. Se a conversa for por aí, mude de assunto com leveza.',
    ].filter(Boolean).join('\n');
    const messages = [{ role: 'system', content: system }, ...(c.history || []).map((m: any) => ({ role: m.role === 'npc' ? 'assistant' : 'user', content: m.content }))];

    let reply = '', used = '';
    for (const [prov, model] of [[c.provider, c.model] as [string, string], ...FALLBACK]) {
      try { reply = await ask(prov, model, messages); used = model; break; } catch (e) { console.error('modelo', prov, model, String(e)); }
    }
    if (!reply) return json({ error: `${c.npc.display_name} está distraído agora. Tente de novo em um minuto.` }, 503);
    reply = reply.slice(0, 1200);
    const rec = await db.rpc('npc_record', { p_token: c.token, p_reply: reply, p_model: used });
    if (rec.error) console.error('npc_record', rec.error.message);
    return json({ reply, model: used });
  } catch (e) {
    console.error(e);
    return json({ error: 'Não foi possível conversar agora.' }, 500);
  }
});
