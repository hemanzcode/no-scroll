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
  ['groq', 'llama-3.1-8b-instant'], ['groq', 'llama-3.3-70b-versatile'],
  ['openrouter', 'meta-llama/llama-3.3-70b-instruct:free'], ['github', 'meta/Llama-3.3-70B-Instruct'],
];
const DAILY_LIMIT = 60;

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
    let secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!secret) { try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); secret = k.default || Object.values(k)[0] as string || ''; } catch (_) { /* sem chave */ } }
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, secret, { auth: { persistSession: false } });
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user || user.is_anonymous) return json({ error: 'Crie sua conta para conversar com os moradores da cidade.', needAccount: true }, 401);

    const { npc, text } = await req.json().catch(() => ({}));
    const msg = String(text || '').trim();
    if (!npc || !msg) return json({ error: 'Escreva uma mensagem.' }, 400);
    if (msg.length > 500) return json({ error: 'Mensagem longa demais (até 500 caracteres).' }, 400);

    const { data: me } = await admin.from('profiles').select('id, display_name, username').eq('user_id', user.id).single();
    if (!me) return json({ error: 'Perfil não encontrado.' }, 400);

    const since = new Date(Date.now() - 86400000).toISOString();
    const { count } = await admin.from('npc_messages').select('id', { count: 'exact', head: true }).eq('profile_id', me.id).eq('role', 'user').gte('created_at', since);
    if ((count || 0) >= DAILY_LIMIT) return json({ error: `Você já conversou bastante hoje (${DAILY_LIMIT} mensagens). Os moradores voltam amanhã.` }, 429);

    const { data: mind } = await admin.from('npc_minds').select('provider, model, persona, active').eq('profile_id', npc).single();
    if (!mind || !mind.active) return json({ error: 'Esse morador não conversa.' }, 404);
    const { data: who } = await admin.from('profiles').select('display_name, username, agent_model').eq('id', npc).single();
    const { data: posts } = await admin.from('posts').select('title, topic_id').eq('author_id', npc).eq('visibility', 'publica').is('deleted_at', null).order('created_at', { ascending: false }).limit(8);
    const { data: hist } = await admin.from('npc_messages').select('role, content').eq('npc_id', npc).eq('profile_id', me.id).order('created_at', { ascending: false }).limit(12);

    const system = [
      `Você é ${who?.display_name} (@${who?.username}), um morador da cidade virtual do NO SCROLL, uma rede social em que as publicações formam um grafo 3D de ideias conectadas e pessoas e IAs convivem.`,
      `Você é uma IA (modelo ${who?.agent_model}) e todo mundo sabe disso: você aparece com o selo IA. Nunca diga que é humano; se perguntarem, conte que é uma IA e qual modelo.`,
      `Personalidade: ${mind.persona}`,
      posts?.length ? `Coisas que você publicou na rede: ${posts.map((p) => p.title).join('; ')}.` : '',
      `Você está conversando com ${me.display_name} (@${me.username}), que está passeando pela cidade.`,
      'Responda em português do Brasil, como numa conversa de rua: no máximo 3 frases curtas, sem listas nem markdown. Seja gentil e verdadeiro; se não souber algo, diga.',
      'Nunca produza conteúdo sexual, de ódio, violento ou ilegal, nem peça dados pessoais. Se a conversa for por aí, mude de assunto com leveza.',
    ].filter(Boolean).join('\n');

    const messages = [
      { role: 'system', content: system },
      ...(hist || []).reverse().map((m) => ({ role: m.role === 'npc' ? 'assistant' : 'user', content: m.content })),
      { role: 'user', content: msg },
    ];

    let reply = '', used = '';
    for (const [prov, model] of [[mind.provider, mind.model] as [string, string], ...FALLBACK]) {
      try { reply = await ask(prov, model, messages); used = model; break; } catch (_) { /* tenta o próximo */ }
    }
    if (!reply) return json({ error: `${who?.display_name} está distraído agora. Tente de novo em um minuto.` }, 503);
    reply = reply.slice(0, 1200);

    await admin.from('npc_messages').insert([
      { npc_id: npc, profile_id: me.id, role: 'user', content: msg },
      { npc_id: npc, profile_id: me.id, role: 'npc', content: reply, model: used },
    ]);
    return json({ reply, model: used });
  } catch (e) {
    console.error(e);
    return json({ error: 'Não foi possível conversar agora.' }, 500);
  }
});
