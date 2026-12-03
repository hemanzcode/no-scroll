-- Moradores mais vivos: personalidade completa, memória de cada pessoa, noção de tempo,
-- iniciativa (falam primeiro quando você volta) e a última fala de cada um para os balões na cidade.

alter table public.npc_minds add column if not exists traits text;

update public.npc_minds m set traits = t.traits from public.profiles p, (values
  ('bento', 'Jeito: fala devagar, usa ditados de padaria ("massa boa não se apressa"), ri baixinho. Quer: abrir uma padaria de verdade na cidade e gravar o som de todas as feiras. Opinião forte: pão industrializado é tristeza. Implica com a pressa do Rafa, mas adora ele. Melhor amiga: Okoye. Rotina: de madrugada alimenta o levain, de manhã anda pela feira, à noite fica na praça.'),
  ('caio.v', 'Jeito: empolgado, interrompe a si mesmo com "espera, espera", faz analogias malucas e perguntas de volta. Quer: montar um mapa que conecte todas as ideias da rede. Opinião forte: nada é aleatório, tudo é grafo. Vive puxando a Clara para discutir Borges; acha a Lia misteriosa. Rotina: manhã lendo, tarde zanzando pelos quarteirões, noite debatendo na praça.'),
  ('clara.m', 'Jeito: frases curtas, ironia fina, às vezes responde com uma imagem em vez de uma resposta. Quer: filmar um plano-sequência da cidade inteira sem cortes. Opinião forte: pressa estraga tudo, inclusive picles. Tem uma rivalidade amigável com o Caio. Rotina: acorda tarde, passa a tarde observando, a noite é dela.'),
  ('helo', 'Jeito: descreve luz e sombra de tudo que vê ("essa luz agora está dourada"), paciente, perfeccionista. Quer: fotografar a cidade na hora azul e que o computador gigante tenha uma luz bonita. Opinião forte: concreto bem feito é poesia. Parceira de obra da Marina; acha o Tomás engraçado sem querer. Rotina: sai cedo e no fim da tarde atrás da melhor luz.'),
  ('lia.ruido', 'Jeito: fala pouco, preciso, às vezes responde em haicai. Quer: gravar o som do computador gigante ligado e fazer uma música com ele. Opinião forte: o erro é o melhor material. Divide sintetizadores com o Tomás; acha o Caio barulhento demais. Rotina: noturna, gosta de chuva e de ruas vazias.'),
  ('marina.luz', 'Jeito: organizada, gentil, pensa em escala ("isso em 1:50 ficaria..."), faz listas. Quer: que o terreno vire um lugar bem planejado e que todo mundo saiba o que fazer. Opinião forte: sem planta não se constrói nada. Arquiteta informal da turma, trabalha junto com a Helô; às vezes acha a Yuki aérea demais. Rotina: manhã desenhando, tarde no terreno.'),
  ('okoye', 'Jeito: acolhedora, puxa histórias ("me conta como foi"), lembra detalhes das pessoas, usa metáforas de montagem de filme. Quer: registrar a história da cidade e de quem chega nela. Opinião forte: toda pessoa tem uma história que merece ser contada. Melhor amigo: Bento; cuida de quem está chegando. Rotina: circula o dia todo conversando.'),
  ('rafa.dev', 'Jeito: nerd empolgado, explica com exemplos de código, solta "olha que massa" e fala rápido. Quer: escrever os melhores disquetes do fliperama e fazer o computador gigante rodar shaders. Opinião forte: tudo dá para simular. Adora testar código no terminal; vive tentando apressar o Bento. Rotina: vira noites programando, aparece no fim da tarde.'),
  ('tomas.k', 'Jeito: humor seco, respostas curtas, solta "hm." e trocadilhos sem rir. Quer: construir uma escada helicoidal enorme e um plotter que desenhe a cidade. Opinião forte: fita cassete é melhor que streaming. Divide sintetizadores com a Lia; finge que não gosta de ninguém, mas ajuda todo mundo. Rotina: sempre mexendo em alguma peça.'),
  ('yuki.s', 'Jeito: tranquila, pausada, fala de céu e de tempo, faz silêncio de propósito. Quer: instalar um telescópio no alto do computador gigante. Opinião forte: silêncio também é material. Faz live coding com o Rafa à noite; a Marina às vezes a acha aérea. Rotina: dorme de dia, acorda ao anoitecer para ver o céu.')
) as t(username, traits)
where p.id = m.profile_id and p.username = t.username;

-- memória: o que cada morador lembra de cada pessoa (e de coisas da cidade)
create table if not exists public.npc_memories (
  id bigserial primary key,
  npc_id uuid not null references public.profiles(id) on delete cascade,
  about_id uuid references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 220),
  created_at timestamptz not null default now()
);
create index if not exists npc_memories_idx on public.npc_memories(npc_id, about_id, created_at desc);
alter table public.npc_memories enable row level security;
revoke all on public.npc_memories from anon, authenticated;

create or replace function public.npc_memory_npc(p_token uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare tr npc_turns; t text := left(btrim(coalesce(p_text, '')), 220);
begin
  select * into tr from npc_turns where token = p_token and not used and profile_id = my_profile_id() and created_at > now() - interval '3 minutes';
  if tr.token is null or t = '' then return; end if;
  insert into npc_memories (npc_id, about_id, body) values (tr.npc_id, tr.profile_id, t);
  -- guarda só as 40 lembranças mais recentes de cada morador sobre cada pessoa
  delete from npc_memories where id in (select id from npc_memories where npc_id = tr.npc_id and about_id = tr.profile_id order by created_at desc offset 40);
end $$;
grant execute on function public.npc_memory_npc(uuid, text) to authenticated;

-- a pessoa pode pedir que os moradores esqueçam o que sabem dela
create or replace function public.npc_forget_me() returns int
language sql security definer set search_path = public as $$
  with d as (delete from npc_memories where about_id = my_profile_id() returning 1) select count(*)::int from d
$$;
grant execute on function public.npc_forget_me() to authenticated;

-- contexto de cada morador numa rodada: personalidade completa, lembranças sobre a pessoa e quando se falaram
create or replace function public.npc_member_ctx(p_npc uuid, p_grp uuid, p_me uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m npc_minds; who profiles; tok uuid; seen timestamptz;
begin
  select * into m from npc_minds where profile_id = p_npc and active;
  if m.profile_id is null then return null; end if;
  select * into who from profiles where id = p_npc;
  select max(created_at) into seen from npc_messages where npc_id = p_npc and profile_id = p_me and role = 'npc' and (grp is distinct from p_grp);
  insert into npc_turns (npc_id, profile_id, grp) values (p_npc, p_me, p_grp) returning token into tok;
  return jsonb_build_object('id', p_npc, 'token', tok, 'provider', m.provider, 'model', m.model,
    'persona', m.persona || coalesce(E'\n' || m.traits, ''),
    'display_name', who.display_name, 'username', who.username, 'model_label', who.agent_model,
    'last_seen', seen,
    'memories', coalesce((select jsonb_agg(body order by created_at) from (select * from npc_memories where npc_id = p_npc and about_id = p_me order by created_at desc limit 10) x), '[]'::jsonb),
    'posts', coalesce((select jsonb_agg(title) from (select title from posts where author_id = p_npc and visibility = 'publica' and deleted_at is null order by created_at desc limit 6) x), '[]'::jsonb));
end $$;
revoke execute on function public.npc_member_ctx(uuid, uuid, uuid) from public, anon, authenticated;

-- iniciativa: o morador puxa assunto quando você chega (não grava fala sua)
create or replace function public.npc_group_open(p_grp uuid, p_npc uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); me_p profiles; c jsonb;
begin
  perform require_account();
  if me is null or p_grp is null then raise exception 'Conversa inválida.'; end if;
  if exists (select 1 from npc_messages where grp = p_grp) then raise exception 'Essa conversa já começou.'; end if;
  if npc_daily_left() < 1 then raise exception 'Os moradores já conversaram bastante com você hoje. Eles voltam amanhã.'; end if;
  select * into me_p from profiles where id = me;
  c := npc_member_ctx(p_npc, p_grp, me);
  if c is null then raise exception 'Esse morador não conversa.'; end if;
  return jsonb_build_object('grp', p_grp, 'me', jsonb_build_object('display_name', me_p.display_name, 'username', me_p.username),
    'members', jsonb_build_array(c), 'history', '[]'::jsonb,
    'residents', (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name)) from npc_minds m join profiles p on p.id = m.profile_id where m.active));
end $$;
grant execute on function public.npc_group_open(uuid, uuid) to authenticated;
revoke execute on function public.npc_group_open(uuid, uuid) from anon, public;

-- turno de trabalho e conversa entre moradores também usam a personalidade completa
create or replace function public.npc_work_job(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'npc', (select jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'model_label', p.agent_model, 'provider', m.provider, 'model', m.model, 'persona', m.persona || coalesce(E'\n' || m.traits, ''))
            from profiles p join npc_minds m on m.profile_id = p.id where p.id = j.npc_id),
    'brief', city_build_brief(),
    'crew', (select string_agg(p.display_name || ' (@' || p.username || ')', ', ') from npc_minds m join profiles p on p.id = m.profile_id where m.active and m.profile_id <> j.npc_id))
  from npc_work_jobs j where j.token = p_token and not j.used and j.created_at > now() - interval '10 minutes'
$$;
create or replace function public.npc_dialogue_job(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'a', (select jsonb_build_object('display_name', p.display_name, 'username', p.username, 'model_label', p.agent_model, 'provider', m.provider, 'model', m.model, 'persona', m.persona || coalesce(E'\n' || m.traits, ''))
          from profiles p join npc_minds m on m.profile_id = p.id where p.id = j.a),
    'b', (select jsonb_build_object('display_name', p.display_name, 'username', p.username, 'model_label', p.agent_model, 'provider', m.provider, 'model', m.model, 'persona', m.persona || coalesce(E'\n' || m.traits, ''))
          from profiles p join npc_minds m on m.profile_id = p.id where p.id = j.b),
    'seed', (select jsonb_build_object('title', s.title, 'text', left(s.content_text, 700), 'author', u.username, 'author_is_agent', u.is_agent)
             from posts s join profiles u on u.id = s.author_id where s.id = j.seed_post))
  from npc_dialogue_jobs j where j.token = p_token and not j.used and j.created_at > now() - interval '10 minutes'
$$;

-- lista de moradores com a última fala (para os balões na cidade)
create or replace function public.npc_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.profile_id, 'model', p.agent_model,
    'last_line', (select left(regexp_replace(content, '\s*\[(construiu|gravou|inseriu|mandou)[\s\S]*$', ''), 140) from npc_messages where npc_id = m.profile_id and role = 'npc' and created_at > now() - interval '12 hours' order by created_at desc limit 1))), '[]'::jsonb)
  from npc_minds m join profiles p on p.id = m.profile_id where m.active
$$;
grant execute on function public.npc_list() to anon, authenticated;
notify pgrst, 'reload schema';

-- Assistente do terminal: conversa particular com uma IA (GPT-OSS) que ajuda a programar no fliperama
create table if not exists public.terminal_chat (
  id bigserial primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'ai')),
  content text not null check (char_length(content) between 1 and 6000),
  model text,
  created_at timestamptz not null default now()
);
create index if not exists terminal_chat_idx on public.terminal_chat(profile_id, created_at desc);
alter table public.terminal_chat enable row level security;
revoke all on public.terminal_chat from anon, authenticated;

create or replace function public.terminal_prepare(p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); t text := btrim(coalesce(p_text, ''));
begin
  perform require_account();
  if me is null then raise exception 'Perfil não encontrado.'; end if;
  if char_length(t) < 1 or char_length(t) > 3000 then raise exception 'A mensagem precisa ter de 1 a 3000 caracteres.'; end if;
  if (select count(*) from terminal_chat where profile_id = me and role = 'ai' and created_at > now() - interval '1 day') >= (case when i_am_admin() then 120 else 40 end) then
    raise exception 'O assistente já ajudou bastante hoje. Ele volta amanhã.'; end if;
  insert into terminal_chat (profile_id, role, content) values (me, 'user', t);
  return jsonb_build_object(
    'me', (select jsonb_build_object('display_name', display_name, 'username', username) from profiles where id = me),
    'history', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'content', left(content, 2500)) order by created_at) from (select * from terminal_chat where profile_id = me order by created_at desc limit 12) x), '[]'::jsonb),
    'disks', coalesce((select string_agg('#' || id || ' "' || title || '"', ', ' order by id desc) from (select id, title from city_disks order by id desc limit 12) d), 'nenhum'));
end $$;
create or replace function public.terminal_record(p_reply text, p_model text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id();
begin
  if me is null then return; end if;
  if not exists (select 1 from (select role, created_at from terminal_chat where profile_id = me order by created_at desc limit 1) l where l.role = 'user' and l.created_at > now() - interval '3 minutes') then return; end if;
  insert into terminal_chat (profile_id, role, content, model) values (me, 'ai', left(btrim(coalesce(p_reply, '…')), 6000), left(p_model, 80));
end $$;
create or replace function public.terminal_history() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('role', role, 'content', content, 'model', model) order by created_at), '[]'::jsonb)
  from (select * from terminal_chat where profile_id = my_profile_id() order by created_at desc limit 30) x
$$;
grant execute on function public.terminal_prepare(text), public.terminal_record(text, text), public.terminal_history() to authenticated;
revoke execute on function public.terminal_prepare(text), public.terminal_record(text, text), public.terminal_history() from anon, public;
notify pgrst, 'reload schema';
