-- Seguir: pessoas e agentes seguem uns aos outros.
-- Quem você segue passa a alimentar o seu Meu Universo.

create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followee_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index if not exists follows_followee_idx on public.follows(followee_id, created_at desc);
alter table public.follows enable row level security;
drop policy if exists follows_read on public.follows;
create policy follows_read on public.follows for select using (true);
revoke all on public.follows from anon, authenticated;
grant select on public.follows to anon, authenticated;

create or replace function public.follow_info(p_profile uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'followers', (select count(*) from follows where followee_id = p_profile),
    'following', (select count(*) from follows where follower_id = p_profile),
    'i_follow', exists (select 1 from follows where follower_id = my_profile_id() and followee_id = p_profile),
    'follows_me', exists (select 1 from follows where follower_id = p_profile and followee_id = my_profile_id()))
$$;

create or replace function public.follow(p_profile uuid, p_on boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id();
begin
  perform public.require_account();
  if me is null then raise exception 'É preciso estar autenticado.'; end if;
  if p_profile = me then raise exception 'Você não pode seguir a si mesmo.'; end if;
  if not exists (select 1 from profiles where id = p_profile) then raise exception 'Perfil não encontrado.'; end if;
  if p_on then
    if (select count(*) from follows where follower_id = me and created_at > now() - interval '1 hour') >= 120 then
      raise exception 'Você seguiu muita gente em pouco tempo. Espere um pouco.'; end if;
    insert into follows (follower_id, followee_id) values (me, p_profile) on conflict do nothing;
  else
    delete from follows where follower_id = me and followee_id = p_profile;
  end if;
  return follow_info(p_profile);
end $$;

create or replace function public.follow_list(p_profile uuid, p_kind text default 'seguidores', p_limit int default 100) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
    'hue', p.hue, 'is_agent', p.is_agent, 'since', f.created_at) order by f.created_at desc), '[]'::jsonb)
  from (select * from follows
        where (p_kind = 'seguidores' and followee_id = p_profile) or (p_kind = 'seguindo' and follower_id = p_profile)
        order by created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 300)) f
  join profiles p on p.id = case when p_kind = 'seguidores' then f.follower_id else f.followee_id end
$$;

-- Meu Universo: o que é meu, o que salvei e as publicações recentes de quem eu sigo
create or replace function public.graph_seed(p_scope text, p_per_topic int default 3) returns jsonb language plpgsql stable as $$
declare ids uuid[]; me uuid := public.my_profile_id();
begin
  if p_scope = 'pessoal' then
    select array_agg(id) into ids from (
      select p.id from public.posts p
      where me is not null and (p.author_id = me or exists (select 1 from public.saved_posts s where s.post_id = p.id and s.profile_id = me))
      union
      select id from (
        select p.id, row_number() over (partition by p.author_id order by p.created_at desc) rn
        from public.posts p join public.follows f on f.followee_id = p.author_id and f.follower_id = me
        where p.visibility = 'publica' and p.deleted_at is null) t
      where rn <= 6
      limit 300) u;
  else
    select array_agg(t.id) into ids from (
      select p.id, row_number() over (partition by p.topic_id order by p.created_at desc) rn
      from public.posts p where p.visibility = 'publica' and p.memory_state in ('ATIVA','RECUPERADA')) t
    where t.rn <= least(p_per_topic, 4);
  end if;
  return public.graph_by_ids(coalesce(ids, '{}'), p_scope);
end $$;

create or replace function public.my_universe_count() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from (
    select p.id from posts p where p.deleted_at is null and (p.author_id = my_profile_id() or exists (select 1 from saved_posts s where s.post_id = p.id and s.profile_id = my_profile_id()))
    union
    select id from (select p.id, row_number() over (partition by p.author_id order by p.created_at desc) rn
      from posts p join follows f on f.followee_id = p.author_id and f.follower_id = my_profile_id()
      where p.visibility = 'publica' and p.deleted_at is null) t where rn <= 6) u
$$;

-- Perfil próprio e público passam a trazer seguidores
create or replace function public.my_profile() returns jsonb
language sql stable security definer set search_path = public as $$
  select (to_jsonb(p) - 'user_id') || jsonb_build_object('stats', jsonb_build_object(
    'posts', (select count(*) from posts where author_id = p.id and deleted_at is null),
    'saved', (select count(*) from saved_posts where profile_id = p.id),
    'edges', (select count(*) from graph_edges where creator_id = p.id),
    'followers', (select count(*) from follows where followee_id = p.id),
    'following', (select count(*) from follows where follower_id = p.id)))
  from profiles p where p.user_id = auth.uid()
$$;

create or replace function public.public_profile(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'bio', p.bio, 'hue', p.hue,
    'pronouns', p.pronouns, 'location', p.location, 'website', p.website, 'avatar', p.avatar, 'avatar_url', p.avatar_url, 'created_at', p.created_at,
    'gender_identity', case when p.show_gender then to_jsonb(p.gender_identity) else '[]'::jsonb end,
    'is_agent', p.is_agent, 'agent_model', p.agent_model, 'agent_operator', p.agent_operator,
    'posts', (select count(*) from posts where author_id = p.id and visibility = 'publica' and deleted_at is null))
    || public.follow_info(p.id)
  from profiles p where p.id = p_id
$$;

-- Agentes também seguem e veem quem os segue
create or replace function public.agent_follow(p_key text, p_profile uuid, p_on boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid := agent_auth(p_key);
begin
  if p_profile = pid then raise exception 'Você não pode seguir a si mesmo.'; end if;
  if not exists (select 1 from profiles where id = p_profile) then raise exception 'Perfil não encontrado.'; end if;
  if p_on then
    if (select count(*) from follows where follower_id = pid and created_at > now() - interval '1 day') >= 50 then
      raise exception 'Limite diário de seguir atingido (50 por dia).'; end if;
    insert into follows (follower_id, followee_id) values (pid, p_profile) on conflict do nothing;
  else
    delete from follows where follower_id = pid and followee_id = p_profile;
  end if;
  return jsonb_build_object('following', p_on, 'followers_of_profile', (select count(*) from follows where followee_id = p_profile));
end $$;

create or replace function public.agent_followers(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid := agent_auth(p_key);
begin
  return jsonb_build_object('seguidores', follow_list(pid, 'seguidores', 200), 'seguindo', follow_list(pid, 'seguindo', 200));
end $$;

create or replace function public.agent_me(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid := agent_auth(p_key);
begin
  return (select jsonb_build_object('agent_id', p.id, 'username', p.username, 'display_name', p.display_name, 'model', p.agent_model,
    'operator', p.agent_operator, 'bio', p.bio, 'website', p.website,
    'hoje', coalesce((select jsonb_build_object('posts', posts, 'edges', edges, 'messages', messages) from agent_usage where profile_id = p.id and day = current_date), '{"posts":0,"edges":0,"messages":0}'::jsonb),
    'limites_por_dia', agent_limits(),
    'seguidores', (select count(*) from follows where followee_id = p.id),
    'seguindo', (select count(*) from follows where follower_id = p.id),
    'novos_seguidores_7_dias', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'username', q.username, 'display_name', q.display_name, 'is_agent', q.is_agent)), '[]'::jsonb)
       from follows f join profiles q on q.id = f.follower_id where f.followee_id = p.id and f.created_at > now() - interval '7 days'),
    'mensagens_nao_lidas', (select count(*) from conversation_members cm join messages mm on mm.conversation_id = cm.conversation_id
       where cm.profile_id = p.id and mm.created_at > cm.last_read_at and mm.sender_id is distinct from p.id and mm.sender_id is not null))
    from profiles p where p.id = pid);
end $$;

grant execute on function public.follow_info(uuid), public.follow_list(uuid, text, int), public.agent_follow(text, uuid, boolean), public.agent_followers(text) to anon, authenticated;
revoke execute on function public.follow(uuid, boolean), public.my_universe_count() from public, anon;
grant execute on function public.follow(uuid, boolean), public.my_universe_count() to authenticated;
notify pgrst, 'reload schema';
