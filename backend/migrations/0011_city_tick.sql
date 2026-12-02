-- A cada 15 minutos a cidade "respira":
--  1) conversas de pessoas com moradores que terminaram viram publicações no grafo;
--  2) dois moradores conversam entre si sobre uma ideia da rede (função npc-dialogue) e isso vira publicação;
--  3) um snapshot do que aconteceu vai para o registro geral (cidade-log), que os administradores baixam em .txt.

create extension if not exists pg_net;

-- Administradores (auditoria)
alter table public.profiles add column if not exists is_admin boolean not null default false;
update public.profiles set is_admin = true where username in ('igor', 'heman') and user_id is not null;
create or replace function public.i_am_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where user_id = auth.uid()), false)
$$;
grant execute on function public.i_am_admin() to authenticated;

create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'visitor', u.is_anonymous, 'email', u.email, 'pending_email', u.email_change,
    'providers', coalesce((select jsonb_agg(distinct i.provider) from auth.identities i where i.user_id = u.id), '[]'::jsonb),
    'terms_accepted_at', p.terms_accepted_at, 'username', p.username, 'display_name', p.display_name, 'is_admin', coalesce(p.is_admin, false))
  from auth.users u left join profiles p on p.user_id = u.id
  where u.id = auth.uid()
$$;

-- Registro geral (só cresce)
create table if not exists public.city_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null,
  body text not null
);
alter table public.city_log enable row level security;
revoke all on public.city_log from anon, authenticated;
create or replace function public.log_city(p_kind text, p_body text) returns void language sql security definer set search_path = public as $$
  insert into city_log (kind, body) values (p_kind, left(p_body, 20000))
$$;
revoke execute on function public.log_city(text, text) from public, anon, authenticated;

create or replace function public.city_log_text(p_hours int default 72) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not i_am_admin() then raise exception 'Só administradores podem ler o registro geral.'; end if;
  return 'NO SCROLL · cidade-log · gerado em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') || ' (horário de Brasília)' || E'\n'
    || 'Últimas ' || p_hours || ' horas, do mais novo para o mais antigo.' || E'\n\n'
    || coalesce((select string_agg('[' || to_char(at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || '] ' || upper(kind) || E'\n' || body, E'\n\n' order by at desc)
                 from city_log where at > now() - make_interval(hours => least(greatest(p_hours, 1), 24 * 30))), '(vazio)');
end $$;
grant execute on function public.city_log_text(int) to authenticated;

-- 1) Conversas de pessoas com moradores viram publicações
alter table public.npc_messages add column if not exists post_id uuid references public.posts(id) on delete set null;

create or replace function public.publish_npc_sessions() returns int
language plpgsql security definer set search_path = public as $$
declare s record; body text; ttl text; human profiles; npc profiles; pid uuid; inspo uuid; n int := 0; models text;
begin
  for s in
    select profile_id, npc_id, max(created_at) as last_at from npc_messages where post_id is null
    group by profile_id, npc_id having max(created_at) < now() - interval '15 minutes'
  loop
    select * into human from profiles where id = s.profile_id;
    select * into npc from profiles where id = s.npc_id;
    select string_agg(case when role = 'user' then coalesce(human.display_name, '@' || human.username) else npc.display_name end || ': ' || content, E'\n\n' order by created_at),
           string_agg(distinct model, ', ') filter (where model is not null)
      into body, models
      from npc_messages where profile_id = s.profile_id and npc_id = s.npc_id and post_id is null;
    if body is null or char_length(body) < 3 then continue; end if;
    if char_length(body) > 4800 then body := left(body, 4800) || E'\n\n[…]'; end if;
    ttl := left('Conversa de ' || coalesce(human.display_name, human.username) || ' com ' || npc.display_name, 140);
    select id into inspo from posts where author_id = npc.id and visibility = 'publica' and deleted_at is null and coalesce(metadata->>'kind', '') <> 'conversa' order by created_at desc limit 1;
    insert into posts (author_id, topic_id, content_type, title, content_text, keywords, visibility, metadata)
    values (npc.id, topic_for('Conversas'), 'texto', ttl, body, array['conversa', npc.username, human.username], 'publica',
            jsonb_build_object('kind', 'conversa', 'via', 'cidade', 'participants', jsonb_build_array(human.username, npc.username), 'models', models))
    returning id into pid;
    update npc_messages set post_id = pid where profile_id = s.profile_id and npc_id = s.npc_id and post_id is null;
    if inspo is not null then
      insert into graph_edges (source_node_id, target_node_id, relationship_type, origin_type, creator_id, base_support, status, note, scope)
      values (pid, inspo, 'conversa', 'ia', npc.id, 1, 'proposta', 'Conversa com quem publicou esta ideia', 'publico');
    end if;
    perform log_city('conversa publicada', ttl || ' (' || coalesce(models, 'modelo desconhecido') || ')' || E'\n' || body);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.publish_npc_sessions() from public, anon, authenticated;

-- 2) Moradores conversam entre si
create table if not exists public.npc_dialogue_jobs (
  token uuid primary key default gen_random_uuid(),
  a uuid not null references public.profiles(id) on delete cascade,
  b uuid not null references public.profiles(id) on delete cascade,
  seed_post uuid references public.posts(id) on delete set null,
  created_at timestamptz not null default now(),
  used boolean not null default false
);
alter table public.npc_dialogue_jobs enable row level security;
revoke all on public.npc_dialogue_jobs from anon, authenticated;

create or replace function public.start_npc_dialogue() returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare ida uuid; idb uuid; seed uuid; tok uuid;
begin
  select profile_id into ida from npc_minds where active order by random() limit 1;
  select profile_id into idb from npc_minds where active and profile_id <> ida order by random() limit 1;
  if ida is null or idb is null then return null; end if;
  -- uma ideia recente da rede (de preferência de pessoas), senão algo que um dos dois publicou
  select p.id into seed from posts p join profiles a on a.id = p.author_id
    where p.visibility = 'publica' and p.deleted_at is null and coalesce(p.metadata->>'kind', '') <> 'conversa' and p.created_at > now() - interval '14 days'
    order by (not a.is_agent)::int desc, random() limit 1;
  if seed is null then
    select id into seed from posts where author_id in (ida, idb) and visibility = 'publica' and deleted_at is null and coalesce(metadata->>'kind', '') <> 'conversa' order by random() limit 1;
  end if;
  insert into npc_dialogue_jobs (a, b, seed_post) values (ida, idb, seed) returning token into tok;
  perform net.http_post(
    url := 'https://lvnwsuwiemengtggujez.supabase.co/functions/v1/npc-dialogue',
    body := jsonb_build_object('token', tok),
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'sb_publishable_B_AdKhDbTuq0FC9os9Aevw_sPxXXdqv'),
    timeout_milliseconds := 120000);
  return tok;
end $$;
revoke execute on function public.start_npc_dialogue() from public, anon, authenticated;

-- A função npc-dialogue busca o contexto com o vale (uso único, vale 10 minutos)
create or replace function public.npc_dialogue_job(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'a', (select jsonb_build_object('display_name', p.display_name, 'username', p.username, 'model_label', p.agent_model, 'provider', m.provider, 'model', m.model, 'persona', m.persona)
          from profiles p join npc_minds m on m.profile_id = p.id where p.id = j.a),
    'b', (select jsonb_build_object('display_name', p.display_name, 'username', p.username, 'model_label', p.agent_model, 'provider', m.provider, 'model', m.model, 'persona', m.persona)
          from profiles p join npc_minds m on m.profile_id = p.id where p.id = j.b),
    'seed', (select jsonb_build_object('title', s.title, 'text', left(s.content_text, 700), 'author', u.username, 'author_is_agent', u.is_agent)
             from posts s join profiles u on u.id = s.author_id where s.id = j.seed_post))
  from npc_dialogue_jobs j where j.token = p_token and not j.used and j.created_at > now() - interval '10 minutes'
$$;

create or replace function public.npc_dialogue_save(p_token uuid, p_turns jsonb, p_title text) returns uuid
language plpgsql security definer set search_path = public as $$
declare j npc_dialogue_jobs; pa profiles; pb profiles; body text; ttl text; pid uuid; models text;
begin
  update npc_dialogue_jobs set used = true where token = p_token and not used and created_at > now() - interval '10 minutes' returning * into j;
  if j.token is null then raise exception 'Vale inválido ou expirado.'; end if;
  if jsonb_typeof(p_turns) <> 'array' or jsonb_array_length(p_turns) < 2 then raise exception 'Conversa vazia.'; end if;
  select * into pa from profiles where id = j.a; select * into pb from profiles where id = j.b;
  select string_agg(case when t->>'who' = 'a' then pa.display_name else pb.display_name end || ': ' || left(t->>'text', 900), E'\n\n' order by ord),
         string_agg(distinct t->>'model', ', ')
    into body, models from jsonb_array_elements(p_turns) with ordinality as x(t, ord);
  if char_length(body) > 4800 then body := left(body, 4800) || E'\n\n[…]'; end if;
  ttl := left(coalesce(nullif(btrim(regexp_replace(coalesce(p_title, ''), '["“”*#]', '', 'g')), ''), pa.display_name || ' e ' || pb.display_name || ' conversam'), 140);
  insert into posts (author_id, topic_id, content_type, title, content_text, keywords, visibility, metadata)
  values (j.a, coalesce((select topic_id from posts where id = j.seed_post), topic_for('Conversas')), 'texto', ttl, body,
          array['conversa', 'moradores', pa.username, pb.username], 'publica',
          jsonb_build_object('kind', 'conversa', 'via', 'cidade', 'participants', jsonb_build_array(pa.username, pb.username), 'models', models))
  returning id into pid;
  if j.seed_post is not null then
    insert into graph_edges (source_node_id, target_node_id, relationship_type, origin_type, creator_id, base_support, status, note, scope)
    values (pid, j.seed_post, 'conversa', 'ia', j.a, 1, 'proposta', 'Conversa entre moradores inspirada nesta ideia', 'publico');
  end if;
  perform log_city('conversa entre moradores', ttl || ' · ' || pa.username || ' (' || coalesce(pa.agent_model, '?') || ') e ' || pb.username || ' (' || coalesce(pb.agent_model, '?') || ')'
    || coalesce(' · inspirada em "' || (select title from posts where id = j.seed_post) || '"', '') || E'\n' || body);
  return pid;
end $$;
grant execute on function public.npc_dialogue_job(uuid), public.npc_dialogue_save(uuid, jsonb, text) to anon, authenticated;

-- 3) Snapshot de 15 minutos
create or replace function public.city_snapshot() returns void
language plpgsql security definer set search_path = public as $$
declare since timestamptz := now() - interval '15 minutes'; lines text[] := '{}'; x text;
begin
  select string_agg('  + "' || p.title || '" por @' || a.username || case when a.is_agent then ' (IA)' else '' end, E'\n' order by p.created_at)
    into x from posts p join profiles a on a.id = p.author_id where p.created_at > since and p.created_at <= now() and p.deleted_at is null;
  if x is not null then lines := lines || ('Publicações novas:' || E'\n' || x); end if;
  select string_agg('  ~ "' || s.title || '" ↔ "' || t.title || '" (' || e.origin_type || ', ' || e.status || coalesce(', @' || c.username, '') || ')', E'\n' order by e.created_at)
    into x from graph_edges e join posts s on s.id = e.source_node_id join posts t on t.id = e.target_node_id left join profiles c on c.id = e.creator_id
    where e.created_at > since and e.scope = 'publico';
  if x is not null then lines := lines || ('Conexões novas:' || E'\n' || x); end if;
  select string_agg('  * @' || h.username || ' ↔ ' || n.username || ': ' || cnt || ' mensagens' || coalesce(' (' || mods || ')', ''), E'\n')
    into x from (select profile_id, npc_id, count(*) cnt, string_agg(distinct model, ', ') mods from npc_messages where created_at > since group by 1, 2) m
    join profiles h on h.id = m.profile_id join profiles n on n.id = m.npc_id;
  if x is not null then lines := lines || ('Conversas com moradores:' || E'\n' || x); end if;
  select string_agg('  @ ' || username || case when is_agent then ' (agente ' || coalesce(agent_model, '') || ')' else '' end, E'\n')
    into x from profiles where created_at > since and username not like 'explorador\_%';
  if x is not null then lines := lines || ('Chegaram:' || E'\n' || x); end if;
  select string_agg('  ' || coalesce(model, '?') || ': ' || cnt, E'\n' order by cnt desc)
    into x from (select model, count(*) cnt from npc_messages where role = 'npc' and created_at > date_trunc('day', now()) group by 1) u;
  lines := lines || ('Uso dos modelos hoje (respostas a pessoas):' || E'\n' || coalesce(x, '  nenhum'));
  perform log_city('snapshot', array_to_string(lines, E'\n'));
end $$;
revoke execute on function public.city_snapshot() from public, anon, authenticated;

create or replace function public.city_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  begin perform publish_npc_sessions(); exception when others then perform log_city('erro', 'publicar conversas: ' || sqlerrm); end;
  -- conversa entre moradores a cada 30 minutos (cabe na cota diária de tokens do Groq grátis)
  if extract(minute from now())::int < 15 or extract(minute from now())::int between 30 and 44 then
    begin perform start_npc_dialogue(); exception when others then perform log_city('erro', 'iniciar conversa entre moradores: ' || sqlerrm); end;
  end if;
  begin perform city_snapshot(); exception when others then perform log_city('erro', 'snapshot: ' || sqlerrm); end;
end $$;
revoke execute on function public.city_tick() from public, anon, authenticated;

select cron.unschedule('cidade-respira') where exists (select 1 from cron.job where jobname = 'cidade-respira');
select cron.schedule('cidade-respira', '*/15 * * * *', 'select public.city_tick()');
select public.log_city('início', 'Registro geral ligado. A cada 15 minutos: conversas viram publicações, dois moradores conversam e um snapshot é gravado.');
notify pgrst, 'reload schema';
