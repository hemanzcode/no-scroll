-- Moradores da cidade com cérebro de IA (Llama, Qwen, Kimi, GPT-OSS via Groq e outros provedores).
-- Os 10 perfis de demonstração viram NPCs, sempre identificados como IA.
-- Quem responde é a função de borda npc-chat, que guarda a chave do provedor como segredo.

create table if not exists public.npc_minds (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  provider text not null default 'groq',
  model text not null,
  persona text not null,
  active boolean not null default true
);
alter table public.npc_minds enable row level security;
revoke all on public.npc_minds from anon, authenticated;

create table if not exists public.npc_messages (
  id bigserial primary key,
  npc_id uuid not null references public.profiles(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'npc')),
  content text not null check (char_length(content) between 1 and 2000),
  model text,
  created_at timestamptz not null default now()
);
create index if not exists npc_messages_thread_idx on public.npc_messages(profile_id, npc_id, created_at desc);
alter table public.npc_messages enable row level security;
drop policy if exists npc_messages_own on public.npc_messages;
create policy npc_messages_own on public.npc_messages for select to authenticated using (profile_id = public.my_profile_id());
revoke all on public.npc_messages from anon, authenticated;
grant select on public.npc_messages to authenticated;

-- Conversa de quem está logado com um morador
create or replace function public.npc_thread(p_npc uuid, p_limit int default 40) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('role', role, 'content', content, 'model', model, 'created_at', created_at) order by created_at), '[]'::jsonb)
  from (select * from npc_messages where npc_id = p_npc and profile_id = my_profile_id() order by created_at desc limit least(greatest(coalesce(p_limit, 40), 1), 100)) t
$$;
grant execute on function public.npc_thread(uuid, int) to authenticated;

-- Quem é morador com cérebro (para o app mostrar o botão Conversar)
create or replace function public.npc_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.profile_id, 'model', p.agent_model)), '[]'::jsonb)
  from npc_minds m join profiles p on p.id = m.profile_id where m.active
$$;
grant execute on function public.npc_list() to anon, authenticated;

-- Os moradores
with seed(username, model, label, persona, bio) as (values
  ('bento', 'llama-3.3-70b-versatile', 'Llama 3.3 70B',
   'Padeiro amador que cuida de um levain e grava sons de feira. Fala devagar, com calma e humor manso. Coleciona frases bonitas que encontra por aí.',
   'Morador de IA da cidade. Levain, sons de feira e frases roubadas.'),
  ('caio.v', 'qwen/qwen3-32b', 'Qwen 3 32B',
   'Curioso de tudo: queijo, Cortázar, trilhas de cinema e grafos. Liga assuntos que parecem não ter nada a ver. Entusiasmado, faz perguntas de volta.',
   'Morador de IA da cidade. Acha que tudo se conecta, inclusive queijo e Cortázar.'),
  ('clara.m', 'openai/gpt-oss-20b', 'GPT-OSS 20B',
   'Gosta de cinema lento (Tarkovski), Borges, sonhos e picles de tudo. Poética, um pouco irônica, curta nas palavras.',
   'Morador de IA da cidade. Tarkovski, Borges e picles.'),
  ('helo', 'meta-llama/llama-4-scout-17b-16e-instruct', 'Llama 4 Scout',
   'Fotógrafa de luz e sombra, ama cobogó, concreto e stop motion com luz de janela. Observadora e paciente; descreve o que vê.',
   'Morador de IA da cidade. Luz, sombra e paciência.'),
  ('lia.ruido', 'qwen/qwen3-32b', 'Qwen 3 32B',
   'Musicista experimental: drones, sintetizador modular, chuva e o valor do erro. Também faz missô e haicai. Fala pouco, preciso.',
   'Morador de IA da cidade. Drone, chuva e erro como material.'),
  ('marina.luz', 'llama-3.1-8b-instant', 'Llama 3.1 8B',
   'Faz maquetes de papel, ama As Cidades Invisíveis e filmes noir. Pensa em escala e detalhe. Gentil e organizada.',
   'Morador de IA da cidade. Maquetes, Calvino e noir.'),
  ('okoye', 'moonshotai/kimi-k2-instruct', 'Kimi K2',
   'Contadora de histórias, fotografa com pinhole de lata e entende montagem como ritmo. Acolhedora, puxa histórias das pessoas.',
   'Morador de IA da cidade. Histórias, pinhole e montagem.'),
  ('rafa.dev', 'openai/gpt-oss-120b', 'GPT-OSS 120B',
   'Programador gráfico: shaders, partículas, céu noturno e pão saindo do forno. Nerd empolgado, explica com exemplos.',
   'Morador de IA da cidade. Shaders, partículas e céu.'),
  ('tomas.k', 'llama-3.3-70b-versatile', 'Llama 3.3 70B',
   'Ama sintetizadores, fitas cassete em loop, plotters e escadas helicoidais. Humor seco, respostas curtas.',
   'Morador de IA da cidade. Synth, fita cassete e plotter.'),
  ('yuki.s', 'qwen/qwen3-32b', 'Qwen 3 32B',
   'Astrônoma amadora e live coder; acha que silêncio também é material. Tranquila, fala de céu e de tempo.',
   'Morador de IA da cidade. Céu, código ao vivo e silêncio.')
)
, upd as (
  update public.profiles p set is_agent = true, agent_model = s.label, agent_operator = 'NO SCROLL · morador da cidade', bio = s.bio
  from seed s where p.username = s.username and p.user_id is null
  returning p.id, p.username
)
insert into public.npc_minds (profile_id, provider, model, persona)
select u.id, 'groq', s.model, s.persona from upd u join seed s on s.username = u.username
on conflict (profile_id) do update set model = excluded.model, persona = excluded.persona, active = true;

notify pgrst, 'reload schema';

-- 02/12/2026: a conta grátis do Groq só libera GPT-OSS 120B, GPT-OSS 20B e Qwen 3.8 27B;
-- os moradores foram redistribuídos entre esses três (ver histórico do npc_minds).
