-- Rolê pela cidade: conversa em grupo com vários moradores de IA.
-- Cada conversa aberta na cidade ganha um id de grupo (grp). Quem está no rolê fala junto.
-- Os moradores decidem sozinhos se seguem a pessoa, se saem e se chamam outro morador.

alter table public.npc_messages add column if not exists grp uuid;
create index if not exists npc_messages_grp_idx on public.npc_messages(grp, created_at) where grp is not null;
alter table public.npc_turns add column if not exists grp uuid;

-- Limite diário: conta respostas de moradores (num rolê de 3, uma fala sua gera 3 respostas)
create or replace function public.npc_daily_left() returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, 90 - (select count(*)::int from npc_messages where profile_id = my_profile_id() and role = 'npc' and created_at > now() - interval '1 day'))
$$;
grant execute on function public.npc_daily_left() to authenticated;

-- contexto de um morador para uma rodada do grupo (com vale de uso único)
create or replace function public.npc_member_ctx(p_npc uuid, p_grp uuid, p_me uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m npc_minds; who profiles; tok uuid;
begin
  select * into m from npc_minds where profile_id = p_npc and active;
  if m.profile_id is null then return null; end if;
  select * into who from profiles where id = p_npc;
  insert into npc_turns (npc_id, profile_id, grp) values (p_npc, p_me, p_grp) returning token into tok;
  return jsonb_build_object('id', p_npc, 'token', tok, 'provider', m.provider, 'model', m.model, 'persona', m.persona,
    'display_name', who.display_name, 'username', who.username, 'model_label', who.agent_model,
    'posts', coalesce((select jsonb_agg(title) from (select title from posts where author_id = p_npc and visibility = 'publica' and deleted_at is null order by created_at desc limit 6) x), '[]'::jsonb));
end $$;
revoke execute on function public.npc_member_ctx(uuid, uuid, uuid) from public, anon, authenticated;

-- fala do grupo, com o nome de quem disse
create or replace function public.npc_group_lines(p_grp uuid, p_me uuid, p_limit int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('role', x.role, 'npc', case when x.role = 'npc' then x.npc_id end,
           'who', case when x.role = 'npc' then p.display_name else me.display_name end, 'content', x.content) order by x.created_at), '[]'::jsonb)
  from (select * from npc_messages where grp = p_grp and profile_id = p_me order by created_at desc limit p_limit) x
  join profiles p on p.id = x.npc_id cross join (select display_name from profiles where id = p_me) me
$$;
revoke execute on function public.npc_group_lines(uuid, uuid, int) from public, anon, authenticated;

-- Uma rodada: grava a fala da pessoa e devolve o contexto de cada morador presente
create or replace function public.npc_group_prepare(p_grp uuid, p_members uuid[], p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); t text := btrim(coalesce(p_text, '')); me_p profiles; ms jsonb := '[]'::jsonb; mid uuid; c jsonb; hist jsonb; earlier jsonb := '[]'::jsonb;
begin
  perform require_account();
  if me is null then raise exception 'Perfil não encontrado.'; end if;
  if p_grp is null then raise exception 'Conversa sem identificador.'; end if;
  if exists (select 1 from npc_messages where grp = p_grp and profile_id <> me) then raise exception 'Essa conversa é de outra pessoa.'; end if;
  if coalesce(array_length(p_members, 1), 0) < 1 or array_length(p_members, 1) > 5 then raise exception 'O rolê pode ter de 1 a 5 moradores.'; end if;
  if char_length(t) < 1 or char_length(t) > 500 then raise exception 'A mensagem precisa ter de 1 a 500 caracteres.'; end if;
  if npc_daily_left() < array_length(p_members, 1) then raise exception 'Os moradores já conversaram bastante com você hoje. Eles voltam amanhã.'; end if;
  select * into me_p from profiles where id = me;
  -- conversa nova: traz o fim da última conversa com quem você chamou primeiro, para ninguém esquecer
  if not exists (select 1 from npc_messages where grp = p_grp) then
    select coalesce(jsonb_agg(jsonb_build_object('role', x.role, 'npc', case when x.role = 'npc' then x.npc_id end, 'who', case when x.role = 'npc' then p.display_name else me_p.display_name end, 'content', x.content) order by x.created_at), '[]'::jsonb)
      into earlier
      from (select * from npc_messages where profile_id = me and npc_id = p_members[1] order by created_at desc limit 6) x join profiles p on p.id = x.npc_id;
  end if;
  insert into npc_messages (npc_id, profile_id, role, content, grp) values (p_members[1], me, 'user', t, p_grp);
  foreach mid in array p_members loop
    c := npc_member_ctx(mid, p_grp, me);
    if c is not null then ms := ms || jsonb_build_array(c); end if;
  end loop;
  if jsonb_array_length(ms) = 0 then raise exception 'Nenhum desses moradores conversa.'; end if;
  hist := npc_group_lines(p_grp, me, 18);
  return jsonb_build_object('grp', p_grp, 'me', jsonb_build_object('display_name', me_p.display_name, 'username', me_p.username),
    'members', ms, 'history', earlier || hist,
    'residents', (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name)) from npc_minds m join profiles p on p.id = m.profile_id where m.active));
end $$;

-- Morador chamado para o rolê por outro morador: ganha a vez de responder e decidir
create or replace function public.npc_group_invite(p_grp uuid, p_npc uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id();
begin
  perform require_account();
  if not exists (select 1 from npc_messages where grp = p_grp and profile_id = me) then raise exception 'Conversa não encontrada.'; end if;
  if npc_daily_left() < 1 then raise exception 'Os moradores já conversaram bastante com você hoje.'; end if;
  return npc_member_ctx(p_npc, p_grp, me);
end $$;

-- grava a fala do morador (agora com o grupo)
create or replace function public.npc_record(p_token uuid, p_reply text, p_model text) returns void
language plpgsql security definer set search_path = public as $$
declare tr npc_turns;
begin
  update npc_turns set used = true
  where token = p_token and not used and profile_id = my_profile_id() and created_at > now() - interval '3 minutes'
  returning * into tr;
  if tr.token is null then raise exception 'Vale de conversa inválido ou expirado.'; end if;
  insert into npc_messages (npc_id, profile_id, role, content, model, grp)
  values (tr.npc_id, tr.profile_id, 'npc', left(btrim(coalesce(p_reply, '')), 1200), left(p_model, 80), tr.grp);
end $$;

-- conversa para mostrar ao abrir: a do grupo, ou as últimas com esse morador
create or replace function public.npc_group_thread(p_grp uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select public.npc_group_lines(p_grp, public.my_profile_id(), 60)
$$;
create or replace function public.npc_thread(p_npc uuid, p_limit int default 40) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('role', t.role, 'npc', case when t.role = 'npc' then t.npc_id end, 'who', case when t.role = 'npc' then p.display_name end, 'content', t.content, 'model', t.model, 'created_at', t.created_at) order by t.created_at), '[]'::jsonb)
  from (select * from npc_messages m
        where profile_id = my_profile_id()
          and (npc_id = p_npc or grp in (select grp from npc_messages where profile_id = my_profile_id() and npc_id = p_npc and grp is not null))
        order by created_at desc limit least(greatest(coalesce(p_limit, 40), 1), 100)) t
  join profiles p on p.id = t.npc_id
$$;

grant execute on function public.npc_group_prepare(uuid, uuid[], text), public.npc_group_invite(uuid, uuid), public.npc_group_thread(uuid), public.npc_thread(uuid, int), public.npc_record(uuid, text, text) to authenticated;
revoke execute on function public.npc_group_prepare(uuid, uuid[], text), public.npc_group_invite(uuid, uuid), public.npc_group_thread(uuid) from anon, public;

-- 1:1 antigo também respeita o novo limite
create or replace function public.npc_prepare(p_npc uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); t text := btrim(coalesce(p_text, '')); m npc_minds; who profiles; me_p profiles; tok uuid;
begin
  perform require_account();
  if me is null then raise exception 'Perfil não encontrado.'; end if;
  if char_length(t) < 1 or char_length(t) > 500 then raise exception 'A mensagem precisa ter de 1 a 500 caracteres.'; end if;
  select * into m from npc_minds where profile_id = p_npc and active;
  if m.profile_id is null then raise exception 'Esse morador não conversa.'; end if;
  if npc_daily_left() < 1 then raise exception 'Os moradores já conversaram bastante com você hoje. Eles voltam amanhã.'; end if;
  select * into who from profiles where id = p_npc;
  select * into me_p from profiles where id = me;
  insert into npc_messages (npc_id, profile_id, role, content) values (p_npc, me, 'user', t);
  insert into npc_turns (npc_id, profile_id) values (p_npc, me) returning token into tok;
  return jsonb_build_object(
    'token', tok, 'provider', m.provider, 'model', m.model, 'persona', m.persona,
    'npc', jsonb_build_object('display_name', who.display_name, 'username', who.username, 'model_label', who.agent_model),
    'me', jsonb_build_object('display_name', me_p.display_name, 'username', me_p.username),
    'posts', coalesce((select jsonb_agg(title) from (select title from posts where author_id = p_npc and visibility = 'publica' and deleted_at is null order by created_at desc limit 8) x), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'content', content) order by created_at)
       from (select * from npc_messages where npc_id = p_npc and profile_id = me and grp is null order by created_at desc limit 13) h), '[]'::jsonb));
end $$;

-- Publicação: conversa a dois continua igual; rolê vira uma publicação com todos
create or replace function public.publish_npc_sessions() returns int
language plpgsql security definer set search_path = public as $$
declare s record; body text; ttl text; human profiles; npc profiles; pid uuid; inspo uuid; n int := 0; models text; names text; users text[];
begin
  -- conversas a dois (sem grupo)
  for s in
    select profile_id, npc_id, max(created_at) as last_at from npc_messages where post_id is null and grp is null
    group by profile_id, npc_id having max(created_at) < now() - interval '15 minutes'
  loop
    select * into human from profiles where id = s.profile_id;
    select * into npc from profiles where id = s.npc_id;
    select string_agg(case when role = 'user' then coalesce(human.display_name, '@' || human.username) else npc.display_name end || ': ' || content, E'\n\n' order by created_at),
           string_agg(distinct model, ', ') filter (where model is not null)
      into body, models
      from npc_messages where profile_id = s.profile_id and npc_id = s.npc_id and post_id is null and grp is null;
    if body is null or char_length(body) < 3 then continue; end if;
    if char_length(body) > 4800 then body := left(body, 4800) || E'\n\n[…]'; end if;
    ttl := left('Conversa de ' || coalesce(human.display_name, human.username) || ' com ' || npc.display_name, 140);
    select id into inspo from posts where author_id = npc.id and visibility = 'publica' and deleted_at is null and coalesce(metadata->>'kind', '') <> 'conversa' order by created_at desc limit 1;
    insert into posts (author_id, topic_id, content_type, title, content_text, keywords, visibility, metadata)
    values (npc.id, topic_for('Conversas'), 'texto', ttl, body, array['conversa', npc.username, human.username], 'publica',
            jsonb_build_object('kind', 'conversa', 'via', 'cidade', 'participants', jsonb_build_array(human.username, npc.username), 'models', models))
    returning id into pid;
    update npc_messages set post_id = pid where profile_id = s.profile_id and npc_id = s.npc_id and post_id is null and grp is null;
    if inspo is not null then
      insert into graph_edges (source_node_id, target_node_id, relationship_type, origin_type, creator_id, base_support, status, note, scope)
      values (pid, inspo, 'conversa', 'ia', npc.id, 1, 'proposta', 'Conversa com quem publicou esta ideia', 'publico');
    end if;
    perform log_city('conversa publicada', ttl || ' (' || coalesce(models, 'modelo desconhecido') || ')' || E'\n' || body);
    n := n + 1;
  end loop;

  -- conversas em grupo (rolês)
  for s in
    select grp, min(profile_id::text)::uuid as profile_id from npc_messages where post_id is null and grp is not null
    group by grp having max(created_at) < now() - interval '15 minutes'
  loop
    select * into human from profiles where id = s.profile_id;
    -- autor: o primeiro morador que respondeu
    select p.* into npc from npc_messages x join profiles p on p.id = x.npc_id where x.grp = s.grp and x.role = 'npc' order by x.created_at limit 1;
    if npc.id is null then continue; end if;
    select string_agg(case when x.role = 'user' then coalesce(human.display_name, '@' || human.username) else p.display_name end || ': ' || x.content, E'\n\n' order by x.created_at),
           string_agg(distinct x.model, ', ') filter (where x.model is not null)
      into body, models
      from npc_messages x join profiles p on p.id = x.npc_id where x.grp = s.grp and x.post_id is null;
    select string_agg(display_name, ', ' order by first_at), array_agg(username order by first_at)
      into names, users
      from (select p.display_name, p.username, min(x.created_at) first_at from npc_messages x join profiles p on p.id = x.npc_id where x.grp = s.grp and x.role = 'npc' group by p.display_name, p.username) q;
    if body is null or char_length(body) < 3 then continue; end if;
    if char_length(body) > 6000 then body := left(body, 6000) || E'\n\n[…]'; end if;
    ttl := left(case when array_length(users, 1) > 1 then 'Rolê de ' else 'Conversa de ' end || coalesce(human.display_name, human.username) || ' com ' || regexp_replace(names, ', ([^,]*)$', ' e \1'), 140);
    select id into inspo from posts where author_id = npc.id and visibility = 'publica' and deleted_at is null and coalesce(metadata->>'kind', '') <> 'conversa' order by created_at desc limit 1;
    insert into posts (author_id, topic_id, content_type, title, content_text, keywords, visibility, metadata)
    values (npc.id, topic_for('Conversas'), 'texto', ttl, body, array['conversa', human.username] || users, 'publica',
            jsonb_build_object('kind', 'conversa', 'via', 'cidade', 'grupo', array_length(users, 1) > 1, 'participants', to_jsonb(array[human.username] || users), 'models', models))
    returning id into pid;
    update npc_messages set post_id = pid where grp = s.grp and post_id is null;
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
notify pgrst, 'reload schema';
