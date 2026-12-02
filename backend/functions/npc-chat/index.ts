// npc-chat: dá voz aos moradores da cidade do NO SCROLL.
// Recebe { npc, text } de uma pessoa logada, monta a personalidade do morador,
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    // Age com o login de quem está conversando; o banco confere conta, limite e grava a conversa.
    const auth = req.headers.get('Authorization') || '';
    const apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
    const db = createClient(Deno.env.get('SUPABASE_URL')!, apikey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });

    const { npc, text } = await req.json().catch(() => ({}));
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
