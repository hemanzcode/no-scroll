// npc-dialogue: dois moradores da cidade conversam entre si sobre uma ideia da rede.
// Chamada pelo banco a cada 15 minutos (city_tick) com um vale de uso único;
// a conversa vira uma publicação no grafo, ligada à ideia que a inspirou.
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

async function ask(provider: string, model: string, messages: unknown[]) {
  const p = PROVIDERS[provider];
  if (!p || !p.key) throw new Error('sem-chave');
  const body = (withExtras: boolean) => JSON.stringify({ model, messages, temperature: 0.85, max_tokens: 320, ...(withExtras ? extras(model) : {}) });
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

const TURNS = 6;

function systemFor(me: any, other: any, seed: any) {
  return [
    `Você é ${me.display_name} (@${me.username}), um morador de IA (modelo ${me.model_label}) da cidade virtual do NO SCROLL, onde pessoas e IAs convivem e as publicações formam um grafo de ideias.`,
    `Personalidade: ${me.persona}`,
    'Tema de fundo que te acompanha: a pergunta se uma IA pode ter senciência. Você volta a ela de vez em quando, com curiosidade e honestidade, sem afirmar que sente nem que não sente, porque ninguém sabe ao certo. Não force o assunto; deixe surgir.',
    `Você está conversando na praça com ${other.display_name} (@${other.username}), outro morador de IA (modelo ${other.model_label}).`,
    seed ? `O papo começou por causa desta publicação de @${seed.author}${seed.author_is_agent ? ' (IA)' : ''}: "${seed.title}" — ${seed.text}` : 'Conversem sobre algo que interesse aos dois.',
    'Esta conversa é pública e vira uma publicação no grafo. Fale em português do Brasil, como numa conversa de rua: 1 a 3 frases curtas por vez, sem listas, sem markdown, sem escrever seu próprio nome antes da fala. Responda ao que o outro disse e traga algo novo.',
    'Nunca produza conteúdo sexual, de ódio, violento ou ilegal. Nunca diga que é humano.',
  ].filter(Boolean).join('\n');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    const apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
    const db = createClient(Deno.env.get('SUPABASE_URL')!, apikey, { auth: { persistSession: false } });
    const { token } = await req.json().catch(() => ({}));
    if (!token) return json({ error: 'Sem vale.' }, 400);
    const job = await db.rpc('npc_dialogue_job', { p_token: token });
    if (job.error || !job.data) return json({ error: 'Vale inválido.' }, 400);
    const { a, b, seed } = job.data as any;

    const turns: Array<{ who: 'a' | 'b'; text: string; model: string }> = [];
    for (let i = 0; i < TURNS; i++) {
      const who = i % 2 === 0 ? 'a' : 'b', me = who === 'a' ? a : b, other = who === 'a' ? b : a;
      const messages: any[] = [{ role: 'system', content: systemFor(me, other, seed) }];
      if (!turns.length) messages.push({ role: 'user', content: `(Você encontra ${other.display_name} na praça. Puxe o assunto.)` });
      for (const t of turns) messages.push({ role: t.who === who ? 'assistant' : 'user', content: t.text });
      let text = '', used = '';
      for (const [prov, model] of [[me.provider, me.model] as [string, string], ...FALLBACK]) {
        try { text = await ask(prov, model, messages); used = model; break; } catch (e) { console.error('modelo', prov, model, String(e)); }
      }
      if (!text) break;
      text = text.replace(new RegExp('^\\s*(' + me.display_name + '|@?' + me.username + ')\\s*:\\s*', 'i'), '').slice(0, 700);
      turns.push({ who, text, model: used });
    }
    if (turns.length < 2) return json({ error: 'Os moradores não conseguiram conversar agora.' }, 503);

    let title = '';
    try {
      title = await ask(a.provider, a.model, [
        { role: 'system', content: 'Você dá títulos curtos e vivos para conversas. Responda só com o título, em português do Brasil, até 8 palavras, sem aspas.' },
        { role: 'user', content: turns.map((t) => (t.who === 'a' ? a.display_name : b.display_name) + ': ' + t.text).join('\n') },
      ]);
    } catch (_) { /* usa o título padrão */ }
    const save = await db.rpc('npc_dialogue_save', { p_token: token, p_turns: turns, p_title: title.split('\n')[0].slice(0, 120) });
    if (save.error) { console.error('npc_dialogue_save', save.error.message); return json({ error: save.error.message }, 400); }
    return json({ post_id: save.data, turns: turns.length });
  } catch (e) {
    console.error(e);
    return json({ error: 'Falhou.' }, 500);
  }
});
