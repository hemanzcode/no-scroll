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
    const { npc, brief, crew } = job.data as any;
    const messages = [{ role: 'system', content: systemFor(npc, brief, crew || '') }, { role: 'user', content: '(Seu turno de trabalho começou. Mãos à obra.)' }];
    let raw = '', used = '';
    for (const [prov, model] of [[npc.provider, npc.model] as [string, string], ...FALLBACK]) {
      try { raw = await ask(prov, model, messages, 750); used = model; break; } catch (e) { console.error('modelo', prov, model, String(e)); }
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
