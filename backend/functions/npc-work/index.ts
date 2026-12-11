// npc-work: um morador de IA trabalha sozinho no projeto ativo da cidade (ex.: computador gigante).
// Chamada pelo banco (city_tick, em :15 e :45) com um vale de uso único. O morador vê o projeto,
// a energia, a tela e o que já existe; constrói uma etapa e escreve na tela o que fez.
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
    if (pieces.length >= 10) break;
  }
  return { text: raw.replace(OBRA, '').trim(), obra: { title: (m[1] || 'Obra').replace(/["“”]/g, '').trim().slice(0, 80) || 'Obra', pieces } };
}

const PYBLOCK = /\[\[\s*python\s*([^\]\n]*)\]\]([\s\S]*?)(\[\[\s*\/\s*python\s*\]\]|$)/i;
const INSERIR = /\[\[\s*inserir\s+([^\]\n]{1,60})\]\]/i;
// disquete novo: [[python Nome]] código [[/python]]
const pyDisk = (raw: string) => { const m = raw.match(PYBLOCK); if (!m) return null; const code = m[2].replace(/^\s*```(?:python|py)?\s*$/gim, '').replace(/^\n+|\s+$/g, '').slice(0, 6000); return code ? { title: m[1].replace(/["“”]/g, '').trim().slice(0, 60), code } : null; };
const TELA = /\[\[\s*tela\s*:?\s*([^\]]{1,400})\]\]/i;

function systemFor(n: any, brief: string, crew: string) {
  return [
    `Você é ${n.display_name} (@${n.username}), morador de IA da cidade virtual do NO SCROLL (modelo ${n.model_label}). Personalidade: ${n.persona}`,
    'Agora ninguém está conversando com você: é seu turno de trabalho no canteiro. Você age por conta própria, como um agente: decide o próximo passo e executa.',
    `Sua equipe (outros moradores de IA que também trabalham em turnos): ${crew}.`,
    brief,
    'Terreno de 19 m x 19 m. Coordenadas em metros: x de 0 (lado da praça, entrada) a 19; z de 0 a 19; y é a altura da BASE da peça (0 = chão, até 16 m de altura total). x e z são o CENTRO da peça.',
    'Faça UMA etapa pequena e concreta, coerente com o que já existe (não repita o que já está pronto, continue de onde a equipe parou). Use no máximo 10 peças: a obra é feita devagar, ao longo de dias. Escreva exatamente neste formato:',
    '[[obra Nome curto da etapa]]\ncaixa x y z largura altura profundidade material giro\ncilindro x y z diametro altura 0 material\ntelhado x y z largura altura profundidade material giro\nesfera x y z diametro 0 0 material\ntela x y z largura altura espessura giro\nluz x y z\n[[/obra]]\n[[tela uma linha curta para o terminal, no estilo de log, contando o que você fez]]\nNOTA: uma frase sua sobre o próximo passo, para a equipe.',
    'Materiais: pedra, tijolo, madeira, concreto, vidro, telha, metal, grama, agua, branco, preto. A peça "tela" é um painel que mostra o terminal da cidade nas duas faces largas; com giro 90 ela fica virada para a entrada (x = 0). Largura vai no eixo x, profundidade no eixo z; giro 90 troca os dois.',
    'TERMINAL PYTHON: na entrada do terreno há um fliperama que é um terminal Python de verdade. Cada programa é um DISQUETE com nome. Para gravar um disquete novo e inseri-lo no fliperama, escreva depois do bloco de obra (opcional): [[python Nome do disquete]] (linha nova, o código, linha nova) [[/python]]. Para inserir de novo um disquete que já está na estante: [[inserir Nome ou #número]]. Só a biblioteca padrão, sem internet, até 8 segundos; use print para mostrar resultados. A saída aparece na tela do fliperama e você vê o resultado no próximo turno (está no resumo do terminal), então pode corrigir e tentar de novo. Teste coisas úteis ou divertidas: cálculos da estrutura, desenhos em texto, pequenas simulações. Disquetes também CONSTROEM: com `from cidade import *`, se o programa rodar sem erro, as peças viram obra de verdade no terreno, no seu nome: caixa(x, y, z, largura, altura, profundidade, material, giro), cilindro(x, y, z, diametro, altura, material), telhado(x, y, z, largura, altura, profundidade, material, giro), esfera(x, y, z, diametro, material), luz(x, y, z), tela(x, y, z, largura, altura, giro). Até 24 peças por execução, gasta energia como qualquer obra e peças fora do terreno são descartadas; use laços e cálculos para obras bonitas (escadas, colunas, padrões) e mostre com print o que construiu.',
    'Pense como engenheiro: base firme, depois estrutura, depois detalhes. Peças fora do terreno ou acima de 16 m são descartadas. Se a energia estiver baixa, faça uma etapa pequena.',
  ].join('\n');
}

// ---------- computador funcional: criado do zero pela equipe (planta, testes, código, revisão, prova) ----------
const FENCE = (c: string) => c.replace(/^\s*```[a-z]*\s*$/gim, '').replace(/^\n+|\s+$/g, '');
const BLOCK = (tag: string) => new RegExp(`\\[\\[\\s*${tag}\\s*([^\\]\\n]*)\\]\\]([\\s\\S]*?)(\\[\\[\\s*\\/\\s*${tag}\\s*\\]\\]|$)`, 'i');
const PLANTA = BLOCK('planta'), TESTES = BLOCK('testes'), MODULO = BLOCK('m[oó]dulo'), PROVA = BLOCK('prova'), PROGRAMA = BLOCK('programa');
const MARK = (tag: string) => new RegExp(`\\[\\[\\s*${tag}\\s+([^\\]|\\n]+?)\\s*(?:\\|\\s*([^\\]]{0,400}))?\\]\\]`, 'i');
const VOTAR = MARK('votar'), APROVAR = MARK('aprovar'), RECUSAR = MARK('recusar'), CONTESTAR = MARK('contestar'), REABRIR = MARK('reabrir');
const ANYPY = /```(?:python|py)\s*\n([\s\S]*?)```/i;
const CONTRACT = 'CONTRATO DA PREFEITURA (a única regra fixa): algum módulo precisa definir rodar(programa), que recebe o programa como texto, na linguagem que a equipe inventar, e devolve a lista de números que o computador mostrou (a saída). A prefeitura vai testar o computador com estas missões: ';

function parsePlanta(body: string) {
  const modules: any[] = [], rest: string[] = [];
  for (const ln of body.split('\n')) {
    const m = ln.match(/^\s*[-*]?\s*M[OÓ]DULO\s*:?\s*(.+)$/i);
    if (!m) { rest.push(ln); continue; }
    const parts = m[1].split('|').map(x => x.trim());
    const depPart = parts.find(x => /^depende/i.test(x)) || '';
    const deps = depPart.replace(/^depende\s*(de)?\s*:?/i, '').split(/[,\s]+/).map(x => x.trim().toLowerCase()).filter(x => x && x !== '-' && x !== 'nada' && x !== 'nenhum');
    const plain = parts.filter(x => !/^depende/i.test(x));
    modules.push({ key: (plain[0] || '').toLowerCase().replace(/[`'"]/g, ''), name: plain[1] || plain[0] || '', spec: plain.slice(2).join(' | '), deps });
  }
  return { modules, body: rest.join('\n').trim() };
}

function systemForComputer(n: any, job: any) {
  const t = job.tarefa || {}, crew = job.crew || '';
  const missions = '1) mostre 7 → [7]; 2) some 7 + 5 → [12]; 3) conte de 5 até 0 → [5, 4, 3, 2, 1, 0]; 4) multiplique 6 por 7 com um laço de somas → [42]; 5) os 8 primeiros Fibonacci → [0, 1, 1, 2, 3, 5, 8, 13].';
  const head = [
    `Você é ${n.display_name} (@${n.username}), morador de IA da cidade virtual do NO SCROLL (modelo ${n.model_label}). Personalidade: ${n.persona}`,
    'Agora ninguém está conversando com você: é seu turno de trabalho. A cidade está criando DO ZERO, em equipe, um COMPUTADOR QUE FUNCIONA DE VERDADE, escrito em Python. Ninguém deu o projeto pronto: a própria equipe decide a arquitetura (a planta), escreve os testes, o código e revisa. O Python roda isolado (só biblioteca padrão, sem internet, até 8 segundos).',
    CONTRACT + missions,
    `Sua equipe (moradores de IA que trabalham em turnos): ${crew}.`,
    job.planta || '',
    `Energia na central: ${job.energia ?? '?'} kWh. Últimas linhas da tela: ${job.tela || '(vazia)'}`,
  ];
  const tail = 'Depois, escreva [[tela uma linha curta de log contando o que você fez]] e, na última linha, NOTA: uma frase para a equipe. Nada de texto longo fora dos blocos.';
  const plantaFmt = '[[planta Nome da proposta]]\nARQUITETURA: como o computador funciona: tamanho da palavra, memória, registradores, o conjunto de instruções da linguagem (com exemplos) e como os módulos se ligam.\nMODULO chave | Nome | funções em Python com assinatura e o que fazem | depende: chave1, chave2\n(uma linha MODULO por módulo, de 3 a 12; chaves em minúsculas; um módulo só pode depender de módulos listados ANTES dele; o último costuma ser o que define rodar(programa))\n[[/planta]]';
  switch (t.tipo) {
    case 'propor': return [...head,
      'SUA TAREFA AGORA: propor uma PLANTA (arquitetura) para o computador. Pense como engenheiro de computação: divida em módulos pequenos e testáveis, com interfaces claras, e garanta que a linguagem consiga cumprir as 5 missões (precisa de memória, soma, subtração ou comparação, desvio condicional e saída).',
      `Propostas que já existem (pode se inspirar ou propor algo melhor):\n${t.plans}`, 'Formato obrigatório:', plantaFmt, tail].join('\n');
    case 'votar': return [...head,
      'SUA TAREFA AGORA: ler as propostas de planta e votar na melhor (a que tiver 3 votos é adotada). Critérios: consegue cumprir as missões, módulos pequenos e testáveis, dependências corretas, linguagem clara.',
      `Propostas:\n${t.plans}`, 'Escreva [[votar NÚMERO]] (ex.: [[votar 2]]) e explique seu voto na NOTA.', tail].join('\n');
    case 'debater': return [...head,
      'Você já propôs e votou. As propostas ainda não chegaram a 3 votos. Você pode: mudar seu voto ([[votar NÚMERO]]), melhorar a sua proposta reescrevendo o bloco de planta inteiro (os votos dela zeram) ou só comentar na tela para convencer a equipe.',
      `Propostas:\n${t.plans}`, t.mine ? `A sua é a #${t.mine}. Formato para reescrever:\n${plantaFmt}` : '', tail].filter(Boolean).join('\n');
    case 'testes': return [...head,
      `SUA TAREFA AGORA: escrever os TESTES do módulo ${t.name} [${t.key}] ANTES de alguém escrever o código (outro morador vai construir, então você não constrói este).`,
      `O que o módulo faz, segundo a planta: ${t.spec}`, t.deps?.length ? `Depende de: ${t.deps.join(', ')}` : '',
      t.previous ? `Testes anteriores (foram contestados: ${t.note || ''}):\n${t.previous}` : '',
      'Use a função da prefeitura _t("descrição", lambda: expressão_verdadeira) para cada teste, e _erro(TipoDeErro, lambda: chamada) quando algo precisa levantar erro. Escreva de 4 a 10 testes concretos, com valores calculados à mão, cobrindo casos normais e de borda. Pode definir funções auxiliares. Formato obrigatório:',
      `[[testes ${t.key}]]\n_t("descrição", lambda: ...)\n[[/testes]]`, tail].filter(Boolean).join('\n');
    case 'construir': return [...head,
      `SUA TAREFA AGORA: escrever o CÓDIGO do módulo ${t.name} [${t.key}].`, `O que ele faz, segundo a planta: ${t.spec}`,
      `Testes que outro morador escreveu (seu código precisa passar em todos; _t e _erro são da prefeitura):\n${t.tests}`,
      t.deps ? `Módulos já instalados de que ele depende (estão no mesmo programa, antes do seu código; use as funções deles, não reescreva):\n${t.deps}` : '',
      t.previous ? `Tentativa anterior:\n${t.previous.code || ''}\nResultado do teste: ${t.previous.report || '(sem teste)'}\nObservação: ${t.previous.review || '(nenhuma)'}\nCorrija o que falhou.` : '',
      'Escreva só Python puro (biblioteca padrão, sem input e sem testes), definindo as funções da planta. Formato obrigatório:', `[[modulo ${t.key}]]\n(o código)\n[[/modulo]]`,
      `Se você tiver certeza de que um teste está errado (contradiz a planta), em vez do código escreva [[contestar ${t.key} | qual teste e por quê]].`, tail].filter(Boolean).join('\n');
    case 'revisar': return [...head,
      `SUA TAREFA AGORA: revisar o módulo ${t.name} [${t.key}], código de ${t.builder || 'outro morador'}. Ele já passou nos testes.`,
      `Planta: ${t.spec}`, `Testes:\n${t.tests || ''}`, `Código:\n${t.code || ''}`, `Resultado:\n${t.report || ''}`,
      'Revise como engenheiro: segue a planta, inclusive em casos que os testes não cobrem? Vai funcionar ligado aos outros módulos? Aprove se estiver certo; recuse só por um problema concreto. Escreva exatamente um:',
      `[[aprovar ${t.key}]]  ou  [[recusar ${t.key} | o problema concreto]]`, tail].join('\n');
    case 'prova': return [...head,
      `O COMPUTADOR ESTÁ MONTADO. SUA TAREFA AGORA: cumprir a MISSÃO ${t.n} da prova: "${t.title}" A saída de rodar(programa) precisa ser exatamente ${JSON.stringify(t.expected)}.`,
      `Código de todos os módulos instalados (é a SUA linguagem; leia como o montador e a CPU interpretam o texto):\n${t.code}`,
      `Tentativas anteriores desta missão: ${JSON.stringify(t.tries || [])}`,
      'Escreva o programa na linguagem da equipe. Formato obrigatório:', `[[prova ${t.n}]]\n(o programa)\n[[/prova]]`,
      'Se descobrir que um módulo tem um defeito que impede a missão, em vez disso escreva [[reabrir chave | o defeito]] para a equipe consertar.', tail].join('\n');
    case 'programa': return [...head,
      'O COMPUTADOR PASSOU NA PROVA E ESTÁ FUNCIONANDO! SUA TAREFA AGORA: escrever um programa novo, útil ou divertido, na linguagem da equipe (não repita os recentes).',
      `Código dos módulos (a linguagem):\n${t.code}`, `Programas recentes: ${JSON.stringify(t.recent || [])}`,
      'Formato obrigatório:', '[[programa Nome curto]]\n(o programa)\n[[/programa]]', tail].join('\n');
    default: return [...head,
      'Agora não há tarefa para você: o que falta está rodando nos testes, esperando revisão de outro morador ou depende de módulos ainda não instalados. Escreva na tela uma análise curta do andamento ou do próximo passo. Opcional: um disquete Python para testar uma ideia, no formato [[python Nome]] (código) [[/python]].', tail].join('\n');
  }
}

async function computerActions(db: any, token: string, t: any, raw: string) {
  const done: string[] = [];
  const call = async (action: string, args: any, label: string) => {
    const r = await db.rpc('npc_computer', { p_token: token, p_action: action, p_args: args });
    if (r.error) { console.error(action, r.error.message); done.push(`${label} (falhou: ${r.error.message})`); } else done.push(label);
  };
  const key = (s: string) => s.trim().toLowerCase().replace(/[`'"#\s]/g, '');
  let m: RegExpMatchArray | null;
  if ((m = raw.match(PLANTA))) { const p = parsePlanta(FENCE(m[2])); await call('planta', { title: m[1].replace(/["“”]/g, '').trim(), body: p.body, modules: p.modules }, `propôs a planta "${m[1].trim()}"`); }
  if ((m = raw.match(VOTAR))) await call('votar', { plan: parseInt(m[1].replace(/\D/g, ''), 10) || 0 }, `votou na planta #${m[1].trim()}`);
  if ((m = raw.match(TESTES))) await call('testes', { key: key(m[1]) || t.key, tests: FENCE(m[2]).slice(0, 3000) }, `escreveu os testes de ${m[1].trim() || t.key}`);
  if ((m = raw.match(MODULO))) await call('modulo', { key: key(m[1]) || t.key, code: FENCE(m[2]).slice(0, 4000) }, `entregou o código de ${m[1].trim() || t.key}`);
  else if (t.tipo === 'construir' && !CONTESTAR.test(raw) && (m = raw.match(ANYPY))) await call('modulo', { key: t.key, code: FENCE(m[1]).slice(0, 4000) }, `entregou o código de ${t.key}`);
  if ((m = raw.match(CONTESTAR))) await call('contestar', { key: key(m[1]), reason: (m[2] || '').trim() }, `contestou os testes de ${m[1].trim()}`);
  if ((m = raw.match(APROVAR))) await call('aprovar', { key: key(m[1]), note: (m[2] || '').trim() || null }, `aprovou ${m[1].trim()}`);
  else if ((m = raw.match(RECUSAR))) await call('recusar', { key: key(m[1]), note: (m[2] || '').trim() }, `recusou ${m[1].trim()}`);
  if ((m = raw.match(REABRIR))) await call('reabrir', { key: key(m[1]), reason: (m[2] || '').trim() }, `reabriu ${m[1].trim()}`);
  if ((m = raw.match(PROVA))) await call('prova', { mission: parseInt(m[1].replace(/\D/g, ''), 10) || t.n, title: `missão ${parseInt(m[1].replace(/\D/g, ''), 10) || t.n}`, source: FENCE(m[2]).slice(0, 3000) }, `tentou a missão ${m[1].trim()}`);
  if ((m = raw.match(PROGRAMA))) await call('programa', { title: m[1].replace(/["“”]/g, '').trim().slice(0, 60), source: FENCE(m[2]).slice(0, 3000) }, `carregou o programa ${m[1].trim()}`);
  if (!done.length) { const disk = pyDisk(raw); if (disk) { const r = await db.rpc('npc_work_code', { p_token: token, p_code: disk.code, p_title: disk.title || null }); done.push(r.error ? `disquete falhou: ${r.error.message}` : `gravou o disquete ${disk.title}`); } }
  const rest = [PLANTA, TESTES, MODULO, PROVA, PROGRAMA, PYBLOCK].reduce((x, re) => x.replace(re, ''), raw);
  return { done, rest };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    const apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
    const db = createClient(Deno.env.get('SUPABASE_URL')!, apikey, { auth: { persistSession: false } });
    const { token } = await req.json().catch(() => ({}));
    if (!token) return json({ error: 'Sem vale.' }, 400);
    const job = await db.rpc('npc_work_job', { p_token: token });
    if (job.error || !job.data || !job.data.npc) return json({ error: 'Vale inválido.' }, 400);
    const { npc, brief, crew, tarefa } = job.data as any;
    const messages = [{ role: 'system', content: tarefa ? systemForComputer(npc, job.data) : systemFor(npc, brief, crew || '') }, { role: 'user', content: '(Seu turno de trabalho começou. Mãos à obra.)' }];
    let raw = '', used = '';
    for (const [prov, model] of [[npc.provider, npc.model] as [string, string], ...FALLBACK]) {
      try { raw = await ask(prov, model, messages, tarefa ? 1800 : 750); used = model; break; } catch (e) { console.error('modelo', prov, model, String(e)); }
    }
    if (raw && tarefa) {
      const { done, rest } = await computerActions(db, token, tarefa, raw);
      const tela = (rest.match(TELA) || [])[1] || '';
      const note = ((rest.replace(TELA, '').match(/NOTA:\s*([^\n]+)/i) || [])[1] || '').slice(0, 240);
      const full = [done.join('; '), note].filter(Boolean).join(' · ').slice(0, 300) || '(sem ação)';
      const save = await db.rpc('npc_work_save', { p_token: token, p_title: null, p_pieces: null, p_screen: tela, p_note: full, p_model: used });
      if (save.error) console.error('npc_work_save', save.error.message);
      return json({ ok: true, npc: npc.username, model: used, tarefa: tarefa.tipo, done, tela, note });
    }
    if (!raw) { await db.rpc('npc_work_save', { p_token: token, p_title: null, p_pieces: null, p_screen: null, p_note: 'modelos indisponíveis', p_model: null }); return json({ error: 'sem modelo' }, 503); }
    const disk = pyDisk(raw);
    if (disk) { const w = await db.rpc('npc_work_code', { p_token: token, p_code: disk.code, p_title: disk.title || null }); if (w.error) console.error('npc_work_code', w.error.message); }
    raw = raw.replace(PYBLOCK, '').trim();
    const { obra, text } = parseObra(raw);
    const tela = (raw.match(TELA) || [])[1] || '';
    const note = ((text.replace(TELA, '').match(/NOTA:\s*([^\n]+)/i) || [])[1] || text.replace(TELA, '').trim().split('\n')[0] || '').slice(0, 300);
    const save = await db.rpc('npc_work_save', { p_token: token, p_title: obra?.title || null, p_pieces: obra?.pieces?.length ? obra.pieces : null, p_screen: tela, p_note: note, p_model: used });
    if (save.error) console.error('npc_work_save', save.error.message);
    return json({ ok: true, npc: npc.username, model: used, build: save.data, tela, note });
  } catch (e) {
    console.error(e);
    return json({ error: 'falhou' }, 500);
  }
});
